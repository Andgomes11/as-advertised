/**
 * Modo lote — o pipeline sobre uma pasta de anúncios.
 *
 * Existe para medir o número que ainda não existe neste projeto: **a taxa de
 * alerta sobre material comum**. Os 15 casos legítimos do fixture vieram de
 * notícia, ou seja, de uma amostra que já chegou rotulada. Anúncio coletado do
 * Ad Library é a mangueira de comércio comum, majoritariamente legítimo — é o
 * banco de teste certo para a pergunta que decide se o produto é usável: de 100
 * anúncios normais, em quantos o motor interrompe a pessoa?
 *
 * Viés que precisa ficar escrito no relatório: essas bibliotecas mostram o que
 * está no ar, e a plataforma remove o que viola política. Servem para o
 * conjunto negativo e são sistematicamente ruins para o positivo.
 */
import { limparDominio } from '../sources/rdap.ts';
import { GRAVIDADES } from '../domain/types.ts';
import type { CasoExtraido, Classificacao, Gravidade } from '../domain/types.ts';

// ─────────────────────────────────────────────── URL informada

export function urlValida(bruta: string | undefined): boolean {
  if (!bruta) return false;
  try {
    const u = new URL(bruta);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Anexa ao caso a URL que a pessoa informou junto do print.
 *
 * É o que o Ad Library entrega e o screenshot não: o navegador in-app mostra só
 * o domínio, e sem a URL da página as regras OFR ficam mudas por falta de dado,
 * não por ausência de problema.
 *
 * O domínio lido do material tem prioridade sobre o derivado da URL. Não é
 * detalhe: o extrator leu o domínio da barra de endereço como ele aparece para
 * a pessoa, enquanto a URL pode vir com host de rastreamento ou redirecionador.
 */
export function aplicarUrlInformada(caso: CasoExtraido, url: string): CasoExtraido {
  return {
    ...caso,
    urlInicial: url,
    dominio: caso.dominio ?? limparDominio(url),
  };
}

/** Manifesto opcional na pasta: `{ "anuncio-01.png": "https://..." }`. */
export type Manifesto = Record<string, string>;

export function urlDoArquivo(manifesto: Manifesto, arquivo: string): string | undefined {
  const bruta = manifesto[arquivo];
  return urlValida(bruta) ? bruta : undefined;
}

/**
 * Nome de vendedor derivado do domínio.
 *
 * Andaime honesto, e vale dizer por quê: sem criativo não existe "vendedor
 * declarado" — ninguém declarou nada. As checagens de titularidade só exigem
 * que haja um vendedor nomeado, não comparam nomes, então o domínio serve de
 * proxy para medir com que frequência elas disparam.
 */
export function nomeDeLoja(dominio: string): string {
  const raiz = dominio.replace(/^www\./, '').split('.')[0] ?? dominio;
  return raiz
    .split('-')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

export interface ItemComAchados {
  arquivo: string;
  achados: readonly { regra: string; resultado: string }[];
}

export type ResumoRegras = Record<string, { contradita: number; naoVerificada: number }>;

/**
 * Quantas vezes cada regra disparou, e em que estado.
 *
 * A separação entre "contradita" e "não verificada" é o ponto: uma regra que
 * quase sempre volta "não verificada" não é uma regra rigorosa, é uma regra que
 * não está conseguindo consultar — e as duas coisas se leem igual no total.
 */
export function resumirRegras(itens: readonly ItemComAchados[]): ResumoRegras {
  const r: ResumoRegras = {};
  for (const item of itens) {
    for (const a of item.achados) {
      const linha = (r[a.regra] ??= { contradita: 0, naoVerificada: 0 });
      if (a.resultado === 'Contradita') linha.contradita += 1;
      else if (a.resultado === 'Não verificada') linha.naoVerificada += 1;
    }
  }
  return r;
}

/**
 * Conferência antes de gastar: o que o lote vai fazer, sem fazer.
 *
 * Existe por causa de um modo de falha específico. Um nome digitado errado no
 * `urls.json` não dá erro: o arquivo simplesmente fica sem link, as regras OFR
 * ficam mudas por falta de dado, e o relatório sai limpo. Você leria "nenhum
 * problema" onde na verdade não houve verificação — o mesmo desenho de erro que
 * a degradação silenciosa do RDAP já produziu neste projeto, e pela mesma razão
 * ele é perigoso: falha para o lado otimista.
 */
export interface PlanoLote {
  total: number;
  comLink: string[];
  semLink: string[];
  /** Entradas do manifesto que não casam com nenhum arquivo — quase sempre typo. */
  orfaos: string[];
  /** Arquivos cuja entrada existe mas não é endereço http(s). */
  urlsInvalidas: string[];
  chamadasModelo: number;
}

export function planejarLote(arquivos: readonly string[], manifesto: Manifesto): PlanoLote {
  const comLink: string[] = [];
  const semLink: string[] = [];
  const urlsInvalidas: string[] = [];

  for (const a of arquivos) {
    const bruta = manifesto[a];
    if (bruta === undefined) semLink.push(a);
    else if (urlValida(bruta)) comLink.push(a);
    else urlsInvalidas.push(a);
  }

  const conhecidos = new Set(arquivos);
  const orfaos = Object.keys(manifesto).filter((k) => !conhecidos.has(k));

  return { total: arquivos.length, comLink, semLink, orfaos, urlsInvalidas, chamadasModelo: arquivos.length };
}

// ─────────────────────────────────────────────── agregação

export interface ItemAnalisado {
  arquivo: string;
  classificacao: Classificacao;
}

export interface ItemFalho {
  arquivo: string;
  motivo: string;
}

export interface ResumoLote {
  analisados: number;
  porNivel: Record<Gravidade, number>;
  alertas: number;
  /** Fração de 0 a 1 sobre o que foi analisado, não sobre o que foi tentado. */
  taxaAlerta: number;
  falhas: ItemFalho[];
  comAlerta: string[];
}

/**
 * Falha de extração fica FORA da taxa, de propósito.
 *
 * Contá-la como "não alertou" esconderia o problema pela ponta errada: um
 * extrator quebrado produziria taxa de alerta zero e pareceria excelente.
 */
export function resumirLote(
  analisados: readonly ItemAnalisado[],
  falhas: readonly ItemFalho[],
): ResumoLote {
  const porNivel = Object.fromEntries(GRAVIDADES.map((g) => [g, 0])) as Record<Gravidade, number>;
  for (const a of analisados) porNivel[a.classificacao.nivel] += 1;

  const comAlerta = analisados.filter((a) => a.classificacao.emiteAlerta).map((a) => a.arquivo);

  return {
    analisados: analisados.length,
    porNivel,
    alertas: comAlerta.length,
    taxaAlerta: analisados.length === 0 ? 0 : comAlerta.length / analisados.length,
    falhas: [...falhas],
    comAlerta,
  };
}

export function formatarResumo(r: ResumoLote): string {
  const linhas: string[] = [];
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const barra = (n: number) =>
    '█'.repeat(r.analisados === 0 ? 0 : Math.round((n / r.analisados) * 30));

  linhas.push('', 'RESUMO DO LOTE', '─'.repeat(72));
  linhas.push(`  analisados        ${r.analisados}`);
  for (const g of GRAVIDADES) {
    linhas.push(`  ${g.padEnd(16)}  ${String(r.porNivel[g]).padStart(3)}  ${barra(r.porNivel[g])}`);
  }
  linhas.push('');
  linhas.push(`  taxa de alerta    ${r.alertas}/${r.analisados}  ${pct(r.taxaAlerta)}`);
  if (r.comAlerta.length > 0) {
    linhas.push('', '  interrompeu a pessoa em:');
    for (const a of r.comAlerta) linhas.push(`   · ${a}`);
  }
  if (r.falhas.length > 0) {
    linhas.push('', `  falhas de extração (fora da taxa): ${r.falhas.length}`);
    for (const f of r.falhas) linhas.push(`   · ${f.arquivo} — ${f.motivo}`);
  }
  linhas.push(
    '',
    '  Leia com o viés em mente: biblioteca de anúncio mostra o que está no ar,',
    '  e a plataforma remove o que viola política. Esta amostra serve para medir',
    '  falso positivo; não serve para medir se o motor pega golpe.',
    '',
  );
  return linhas.join('\n');
}
