/**
 * Vigilância de marca — acha domínio se passando por uma marca e o julga.
 *
 *   npm run vigiar -- "Magazine Luiza" --oficiais magazineluiza.com.br,magalu.com.br
 *   npm run vigiar -- "Marca" --oficiais marca.com.br --hospedados   # + plataformas
 *
 * É o produto B2B do motor: o cliente é a marca, o valor é contável (quantos
 * domínios achados, quantos ativos, quantos com sinal), e nada aqui depende de
 * extrator, de biblioteca de anúncio ou de distribuição para consumidor.
 *
 * Três passos, do barato para o caro:
 *
 *  1. Gerar candidatos (grátis, milissegundos)
 *  2. Resolver DNS (barato, paralelo) — a maioria não existe e morre aqui
 *  3. Verificar o que sobrou no motor (caro: RDAP + leitura de página)
 *
 * O passo 3 é paced de propósito. O rdap.registro.br degrada em rajada e para
 * de publicar o documento do titular — e degrada para MENOS achado, que se lê
 * como "nenhuma imitação encontrada". Ver `titularDocumentoOmitido`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve4, resolveMx } from 'node:dns/promises';

import {
  ehSubdominioHospedado,
  gerarCandidatos,
  limiteParaCobertura,
  normalizarMarca,
} from '../discovery/candidatos.ts';
import { alvoDeStubJs, classificarPagina, type NaturezaDominio } from '../discovery/natureza.ts';
import { agrupar, conjuntos as agruparConjuntos } from '../discovery/resumo.ts';
import { impressaoDaPagina, type ImpressaoDaPagina } from '../discovery/impressao.ts';
import { interpretarMx, type Correio, type EstadoDoCorreio } from '../discovery/correio.ts';
import {
  eventoDominio,
  eventoFase,
  eventoFim,
  eventoResumo,
  type Evento,
} from '../console/eventos.ts';
import { obterTexto } from '../sources/http.ts';
import { enriquecer } from '../engine/enriquecer.ts';
import { analisar } from '../engine/analisar.ts';
import { adaptadorVazio } from '../sources/adapter.ts';
import { criarLeituraDestino } from '../sources/destino.ts';
import { criarConsultaDominioRdap } from '../sources/rdap.ts';
import { SEM_AGRAVANTES } from '../domain/types.ts';
import type { CasoExtraido } from '../domain/types.ts';

const args = process.argv.slice(2);
const marca = args.find((a) => !a.startsWith('--'));
const opcao = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const oficiais = (opcao('oficiais') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
/**
 * O teto de candidatos, derivado de uma afirmação de cobertura.
 *
 * `--cobrir N` diz "todo rótulo nos N TLDs de maior rendimento" e o número sai
 * do gerador. Substitui `--limite`, que era um chute: 800 foi escolhido quando
 * "havaianas" gerava 144 rótulos e, aos 198, passou a truncar a fila no meio de
 * `.shop` — onde estavam as quatro imposturas confirmadas da marca. Ninguém
 * seria avisado, porque candidato que não entra na fila não aparece em lugar
 * nenhum do relatório.
 *
 * `--limite` continua aceito e ganha, para quem quer um orçamento fixo por
 * razão de custo. A diferença é que agora a escolha é declarada em vez de
 * herdada.
 */
const cobrir = Number(opcao('cobrir')) || 0;
const limiteExplicito = Number(opcao('limite')) || 0;
const limite = limiteExplicito || (cobrir && marca ? limiteParaCobertura(marca, cobrir) : 400);
const pausaMs = Number(opcao('pausa')) || 1500;
/**
 * Timeout de HTTP e RDAP.
 *
 * O padrão é curto de propósito: a lista de candidatos é dominada por domínio
 * que resolve em DNS e não atende, e cada um segurava 20 segundos. Loja em
 * funcionamento responde em menos de 8s — a que não responde não é loja ativa,
 * que é justamente o que se quer separar aqui.
 */
const timeoutMs = Number(opcao('timeout')) || 8000;
/**
 * Caminho para gravar a rodada em JSON.
 *
 * O texto do relatório é para ler; o JSON é para reprocessar. Quando o
 * classificador muda, sem isto a única forma de reclassificar as 30 marcas é
 * rodar duas horas de rede outra vez — foi o que os consertos de hoje custaram
 * três vezes. Com o arquivo, conserto futuro se valida sobre os dados de hoje,
 * offline, em segundos. É o mesmo papel do fixture da planilha para o motor:
 * transforma rodada em suíte de regressão.
 */
const caminhoJson = opcao('json');
/**
 * Assinatura do classificador que produziu esta rodada.
 *
 * Sem ela, a comparação entre duas rodadas atribui ao mundo o que é do código.
 * Foi o primeiro uso real do diff que mostrou: a `belmontestore.net` apareceu como
 * "não deu para ler (antes era loja)" e o domínio não havia mudado — a regra de
 * loja não lançada havia acabado de nascer. É hash do conteúdo dos arquivos de
 * classificação, e não versão declarada à mão, porque versão declarada depende de
 * alguém lembrar de mudar.
 */
const assinaturaDoMotor = (): string => {
  const h = createHash('sha256');
  for (const f of [
    'src/discovery/natureza.ts',
    'src/discovery/resumo.ts',
    'src/discovery/impressao.ts',
    'src/discovery/candidatos.ts',
  ]) {
    try {
      h.update(readFileSync(f));
    } catch {
      h.update(`ausente:${f}`);
    }
  }
  return h.digest('hex').slice(0, 12);
};
/**
 * Modo de saída para máquina.
 *
 * Com `--eventos`, o stdout carrega NDJSON e nada mais: o console lê evento, não
 * prosa. O relatório bonito continua sendo o padrão, porque é ele que uma pessoa
 * lê no terminal — e é por isso que todo `console.log` deste arquivo passa por
 * `fala`, que se cala no modo máquina.
 */
const modoEventos = args.includes('--eventos');
const fala = (...partes: unknown[]): void => {
  if (!modoEventos) console.log(...partes);
};
const emitir = (e: Evento): void => {
  if (modoEventos) process.stdout.write(JSON.stringify(e) + '\n');
};
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (!marca) {
  console.error('uso: npm run vigiar -- "<marca>" --oficiais dominio1,dominio2 [--cobrir N | --limite N] [--pausa ms]');
  process.exit(1);
}
if (oficiais.length === 0) {
  console.error('--oficiais é obrigatório: sem ele o primeiro alerta seria sobre a própria marca.');
  process.exit(1);
}

const linha = (c = '─') => fala(c.repeat(72));

const candidatos = gerarCandidatos({
  marca,
  oficiais,
  limite,
  incluirHospedados: args.includes('--hospedados'),
});
fala(`\nMARCA     ${marca}  (raiz: ${normalizarMarca(marca)})`);
fala(`OFICIAIS  ${oficiais.join(', ')}`);
linha();
fala(
  `  ${candidatos.length} candidatos gerados` +
    (cobrir && !limiteExplicito
      ? ` (todo rótulo nos ${cobrir} TLDs de maior rendimento; os demais TLDs não foram sondados)`
      : ` (teto fixo de ${limite})`) +
    '. Resolvendo DNS…',
);
// O aviso é só para teto explícito que cortou. Com `--cobrir`, a cauda não
// sondada é o combinado — já está dito na linha acima, e repetir como ⚠ a cada
// rodada gastaria o único aviso que existe para o caso em que a fila foi cortada
// sem ninguém pedir.
if (limiteExplicito && candidatos.length >= limite) {
  fala(`  ⚠ o teto de ${limite} truncou a fila; há candidatos não sondados`);
}
emitir(eventoFase('candidatos', candidatos.length, candidatos.length));

// ── passo 2: quem existe ───────────────────────────────────────────────────
const vivos: string[] = [];
const lote = 40;
for (let i = 0; i < candidatos.length; i += lote) {
  const fatia = candidatos.slice(i, i + lote);
  const r = await Promise.all(
    fatia.map(async (d) => {
      try {
        // `resolve4` não aceita timeout e pode pendurar indefinidamente. Sem
        // esta corrida, uma única consulta que não responde congela o lote
        // inteiro no Promise.all — foi o que travou a rodada de 20 marcas por
        // 1h38 sem produzir nada nem falhar.
        const ips = await Promise.race([
          resolve4(d),
          new Promise<null>((r) => setTimeout(() => r(null), 5000)),
        ]);
        return ips && ips.length > 0 ? d : null;
      } catch {
        return null;
      }
    }),
  );
  vivos.push(...r.filter((d): d is string => d !== null));
}

const hospedadosVivos = vivos.filter(ehSubdominioHospedado).length;
fala(`  ${vivos.length} resolvem em DNS (${((vivos.length / candidatos.length) * 100).toFixed(1)}%)`);
emitir(eventoFase('dns', vivos.length, candidatos.length));
if (hospedadosVivos > 0) {
  fala(
    `  ${hospedadosVivos} são subdomínio de plataforma — DNS não filtra (wildcard) e não há`,
  );
  fala('  RDAP próprio. Quem separa ativo de inexistente é a página.\n');
} else {
  fala('');
}
/**
 * Grava a rodada em JSON.
 *
 * Existe como função porque há DOIS caminhos de saída, e o de zero domínios
 * ativos não gravava nada: quem reprocessasse depois via 28 arquivos para 30
 * marcas e não sabia se as outras duas deram zero ou nunca rodaram. Zero é
 * resultado — o relatório em texto já dizia isso, o arquivo não.
 */
const gravarJson = (achados: unknown[], degradados: number): void => {
  if (!caminhoJson) return;
  // `achados` cru, e não as categorias: agrupamento é derivação, e gravar
  // derivação congelaria no arquivo a versão de hoje do classificador — que é
  // exatamente o que se quer poder refazer.
  writeFileSync(
    caminhoJson,
    JSON.stringify(
      {
        marca,
        oficiais,
        rodadaEm: new Date().toISOString(),
        motor: assinaturaDoMotor(),
        candidatosGerados: candidatos.length,
        ativosEmDns: vivos.length,
        respostasRdapDegradadas: degradados,
        achados,
      },
      null,
      2,
    ),
  );
  fala(`  JSON gravado em ${caminhoJson}\n`);
};

if (vivos.length === 0) {
  fala('  Nenhum candidato ativo. Isso é um resultado, não uma falha.\n');
  gravarJson([], 0);
  emitir(eventoResumo({ candidatos: candidatos.length, vivos: 0 }, caminhoJson ?? null));
  emitir(eventoFim(0));
  process.exit(0);
}

// ── passo 3: julgar ────────────────────────────────────────────────────────
const rdap = criarConsultaDominioRdap({ timeoutMs });
const destino = criarLeituraDestino({ timeoutMs });

interface Achado {
  dominio: string;
  natureza: NaturezaDominio;
  ameaca: boolean;
  usaMarca: boolean;
  motivo: string;
  destino?: string;
  nivel: string;
  idadeDias?: number;
  titular?: string;
  incompativel: boolean;
  regras: string[];
  degradado: boolean;
  /** URL depois de seguir redirecionamentos, como lida. */
  urlFinal?: string;
  /** Título, cabeçalhos e hash — para cruzar operadores depois, sobre o arquivo. */
  impressao?: ImpressaoDaPagina;
  /** Estado da caixa de correio, do MX. Ortogonal à página. */
  correio?: EstadoDoCorreio;
  /** Hosts de e-mail em ordem de entrega, quando há. */
  correioHosts?: string[];
}

/**
 * Consulta MX de um domínio vivo, sem nunca derrubar a rodada.
 *
 * Só nos vivos: são poucas dezenas contra centenas de candidatos, então o custo
 * é ruído ao lado do que a rodada já gasta. Erro de resolução vira `ausente` e
 * não `recusa` — não saber e o dono ter declarado que não recebe e-mail são
 * frases diferentes, e a segunda não pode ser inventada a partir da primeira.
 */
async function lerCorreio(dominio: string): Promise<Correio> {
  try {
    const registros = await Promise.race([
      resolveMx(dominio),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs)),
    ]);
    return interpretarMx(registros.map((r) => ({ prioridade: r.priority, exchange: r.exchange })));
  } catch {
    return { estado: 'ausente', hosts: [], motivo: 'não foi possível consultar o MX' };
  }
}

const ROTULO: Record<NaturezaDominio, string> = {
  loja: 'LOJA ATIVA',
  redireciona: 'redireciona',
  estacionado: 'estacionado',
  redireciona_para_oficial: 'defensivo',
  conteudo: 'conteúdo',
  inacessivel: 'inacessível',
};

const achados: Achado[] = [];

emitir(eventoFase('julgando', 0, vivos.length));

for (const [i, dominio] of vivos.entries()) {
  const hospedadoAqui = ehSubdominioHospedado(dominio);
  const caso: CasoExtraido = {
    id: dominio,
    categoria: 'Comércio',
    dominio,
    // O que faz o `dominioIncompativel` funcionar: o material invoca a marca.
    entidadeMencionada: marca,
    alegacoes: [],
    agravantes: { ...SEM_AGRAVANTES },
    fornecedor: { vendedorDeclarado: marca },
  };

  // Subdomínio de plataforma não tem RDAP próprio: a idade e o titular seriam
  // os do myshopify.com, e diriam zero sobre quem montou a loja. Consultar
  // seria pior que não consultar — encheria o laudo de "domínio de 10 anos"
  // para uma loja criada ontem.
  const hospedado = ehSubdominioHospedado(dominio);
  const e = await enriquecer(caso, { dominio: hospedado ? undefined : rdap, destino });
  const a = await analisar(e.caso, { fontes: adaptadorVazio });

  // O que o domínio É, além do que o motor acha dele. Uma leitura só, aqui,
  // porque a classificação precisa do HTML cru e da URL final.
  let pagina = await obterTexto(`https://${dominio}`, { timeoutMs, tentativas: 1 });

  // Corpo que é só um desvio em JavaScript não é página: é instrução para ir a
  // outro lugar, escrita numa linguagem que o leitor de HTML não executa. Uma
  // segunda leitura, e o destino cai nas regras que já existem — parking vira
  // `estacionado`, site oficial vira defensivo, terceiro vira `redireciona`.
  // Sem isto, os quatro `cortez.*` de parking saíram como `conteudo`, que não
  // aparece no relatório. Ver `alvoDeStubJs`.
  if (pagina.ok) {
    const alvo = alvoDeStubJs(pagina.dados);
    if (alvo) {
      try {
        const seguida = await obterTexto(new URL(alvo, pagina.url).toString(), {
          timeoutMs,
          tentativas: 1,
        });
        // Só uma vez, e só se der certo: stub que aponta para stub, ou para
        // página fora do ar, deixa a leitura original de pé.
        if (seguida.ok) pagina = seguida;
      } catch {
        // Alvo que não forma URL não é destino. Fica a leitura original.
      }
    }
  }

  const nat = pagina.ok
    ? classificarPagina(pagina.dados, {
        marca,
        oficiais,
        urlFinal: pagina.url,
        candidato: dominio,
        idadeDias: e.dominio?.idadeDias,
        titular: e.dominio?.titular,
      })
    : {
        natureza: 'inacessivel' as const,
        ameaca: false,
        usaMarca: false,
        motivo: `não foi possível abrir: ${'motivo' in pagina ? pagina.motivo : pagina.tipo}`,
      };

  const correio = await lerCorreio(dominio);

  achados.push({
    dominio,
    natureza: nat.natureza,
    ameaca: nat.ameaca,
    usaMarca: nat.usaMarca,
    motivo: nat.motivo,
    destino: 'destino' in nat ? nat.destino : undefined,
    nivel: a.classificacao.nivel,
    idadeDias: e.dominio?.idadeDias,
    titular: e.dominio?.titular,
    incompativel: e.caso.agravantes.dominioIncompativel,
    regras: [...new Set(a.achados.filter((x) => x.resultado === 'Contradita').map((x) => x.regra))],
    degradado: e.dominio?.titularDocumentoOmitido === true,
    urlFinal: pagina.ok ? pagina.url : undefined,
    impressao: pagina.ok ? impressaoDaPagina(pagina.dados) : undefined,
    correio: correio.estado,
    correioHosts: correio.hosts.length > 0 ? correio.hosts : undefined,
  });

  const u = achados.at(-1)!;
  emitir(
    eventoDominio(i + 1, vivos.length, {
      dominio: u.dominio,
      natureza: u.natureza,
      ameaca: u.ameaca,
      usaMarca: u.usaMarca,
      idadeDias: u.idadeDias,
      titular: u.titular,
      motivo: u.motivo,
    }),
  );
  const idade = u.idadeDias !== undefined ? `${u.idadeDias}d` : '—';
  fala(
    `  [${String(i + 1).padStart(2)}/${vivos.length}] ${dominio.padEnd(32)} ` +
      `${ROTULO[u.natureza].padEnd(12)} idade ${idade.padStart(6)}  ` +
      `${u.incompativel ? 'titular≠marca ' : ''}${u.usaMarca ? 'usa-a-marca ' : ''}` +
      `${u.correio === 'configurado' ? '✉ caixa-de-correio' : ''}`,
  );
  if (i < vivos.length - 1) await dormir(pausaMs);
}

// ── relatório ──────────────────────────────────────────────────────────────
const degradados = achados.filter((a) => a.degradado).length;

// O agrupamento vive em `discovery/resumo.ts` porque aqui não dava para testar,
// e foi exatamente aqui que "retidos sem operar" ficou zerado para todo TLD que
// não publica titular. Ver o comentário de `parados` naquele arquivo.
const { lojas, homonimos, parados, redirecionam, defensivos, inacessiveis, correio: comCaixa } =
  agrupar(achados);
const conjuntos = agruparConjuntos(achados);

fala('\nRESUMO');
linha();
fala(`  candidatos gerados     ${candidatos.length}`);
fala(`  ativos em DNS          ${vivos.length}`);
fala(`  imitando a marca       ${lojas.length}   ← urgência`);
fala(`  loja de nome parecido  ${homonimos.length}   ← não invoca a marca; provável homônimo`);
fala(`  retidos sem operar     ${parados.length}   ← negociação / UDRP`);
fala(`  redirecionam           ${redirecionam.length}   ← ver para onde antes de julgar`);
fala(`  defensivos da marca    ${defensivos.length}   ← nada a fazer`);
fala(`  conjuntos de um dono   ${conjuntos.length}   ← mesmo destino, titular ou data`);
fala(`  não classificáveis     ${inacessiveis.length}   ← fora do ar, erro, ou loja trancada`);
fala(
  `  com caixa de correio   ${comCaixa.length}   ← montados para e-mail; ameaça independente da página`,
);

function detalhar(titulo: string, itens: Achado[], nota: string): void {
  if (itens.length === 0) return;
  fala(`\n  ${titulo}`);
  fala(`  ${nota}`);
  for (const s of itens) {
    const novo = s.idadeDias !== undefined && s.idadeDias <= 90 ? '  ⚡ RECÉM-REGISTRADO' : '';
    fala(`   · ${s.dominio}${s.usaMarca ? '  [usa o nome da marca]' : ''}${novo}`);
    fala(
      `       titular: ${s.titular ?? '—'}` +
        `${s.idadeDias !== undefined ? ` · registrado há ${s.idadeDias} dias` : ''}`,
    );
    fala(`       ${s.motivo}`);
    if (s.correio === 'configurado') {
      fala(`       ✉ caixa de correio: ${(s.correioHosts ?? []).join(', ')}`);
    }
    if (s.regras.length) fala(`       regras: ${s.regras.join(', ')}`);
  }
}

detalhar(
  'MONTADOS PARA RECEBER E-MAIL',
  comCaixa,
  'Caixa configurada num domínio parecido — conversa com fornecedor, cliente e o financeiro da marca. ' +
    'Ameaça independente da página: o domínio pode não ter site nenhum. É capacidade instalada, não prova de envio.',
);
detalhar(
  'IMITANDO A MARCA — revisar primeiro',
  lojas,
  'Vende num domínio que não é da marca E se apresenta como ela. É o caso com prazo.',
);
detalhar(
  'LOJA DE NOME PARECIDO — provável homônimo',
  homonimos,
  'Vende de verdade, mas não se apresenta como a marca — ou o titular tem o mesmo nome. Conferir antes de agir.',
);
detalhar(
  'REDIRECIONAM PARA OUTRO DOMÍNIO',
  redirecionam,
  'O conteúdo é do destino, não deste domínio. Pode ser afiliado da própria marca.',
);
detalhar(
  'RETIDOS SEM OPERAR',
  parados,
  'Domínio parado em nome de terceiro. Vira inventário e negociação, não incidente.',
);
detalhar(
  'NÃO FOI POSSÍVEL CLASSIFICAR',
  inacessiveis,
  'Fora do ar, erro, ou loja montada e trancada. Não é ausência de problema — é ausência de leitura.',
);

// Conjuntos atravessam as categorias de propósito: o mesmo detentor pode ter um
// domínio estacionado e outro vendendo, e é esse cruzamento que a marca precisa
// ver. Por isso bloco próprio, e depois das categorias — é leitura, não ação.
if (conjuntos.length > 0) {
  fala('\n  PROVÁVEL DETENTOR ÚNICO');
  fala('  Domínios que são um dono só, do sinal mais forte para o mais fraco: mesmo');
  fala('  destino, mesmo titular, mesma data de registro. Nenhum dos três diz');
  fala('  INTENÇÃO — marca que se defende e quem retém para revender registram');
  fala('  igual. Quem decide é a natureza de cada membro.');
  for (const c of conjuntos) {
    const porque =
      c.motivo === 'destino'
        ? `apontam para ${c.destino}`
        : c.motivo === 'titular'
          ? `titular: ${c.titular}`
          : `registrados no mesmo dia (${c.idadeDias} dias)` +
            (c.titular ? ` · titular: ${c.titular}` : ' · titular não publicado pela fonte');
    fala(`   · ${c.dominios.length} domínios — ${porque}`);
    for (const d of c.dominios) {
      fala(`       ${d.dominio.padEnd(32)} ${ROTULO[d.natureza]}`);
    }
  }
}

if (degradados > 0) {
  fala(
    `\n  ⚠ ${degradados}/${achados.length} respostas RDAP vieram sem documento do titular —`,
  );
  fala('    degradação da fonte. Este resultado é otimista por artefato; aumente --pausa.');
}

fala(
  '\n  Nada aqui é veredito. Domínio parecido pode ser revendedor autorizado ou',
);
fala('  parceiro. É lista de revisão humana, não de derrubada automática.\n');

gravarJson(achados, degradados);

emitir(
  eventoResumo(
    {
      candidatos: candidatos.length,
      vivos: vivos.length,
      imitando: lojas.length,
      homonimos: homonimos.length,
      retidos: parados.length,
      redirecionam: redirecionam.length,
      defensivos: defensivos.length,
      conjuntos: conjuntos.length,
      inacessiveis: inacessiveis.length,
      degradadas: degradados,
    },
    caminhoJson ?? null,
  ),
);
emitir(eventoFim(0));
