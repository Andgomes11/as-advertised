/**
 * O console: servidor local para apresentar a vigilância de marca.
 *
 *   npm run console          # abre em http://127.0.0.1:7017
 *
 * Escuta em 127.0.0.1 de propósito e nunca em 0.0.0.0. Este processo executa
 * outro processo a partir de um campo de texto do navegador; numa rede de
 * cliente, escutar em todas as interfaces daria isso a quem estiver no mesmo
 * Wi-Fi. A validação de entrada é a outra camada, em `entrada.ts`.
 *
 * A regra deste arquivo é ser fino: toda decisão testável vive nos módulos puros.
 * Se algo aqui precisar de teste, é sinal de que está no lugar errado.
 */
import { createServer, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

import { agrupar, conjuntos } from '../discovery/resumo.ts';
import { validarSlug, validarVarredura } from './entrada.ts';
import { cruzar, type Conferencia } from './cruzamento.ts';
import { comparar, type RodadaParaDiff } from './diferenca.ts';
import { assinar, emCurso, historico, iniciarVarredura } from './varredura.ts';
import {
  lerRodadas,
  listar,
  separarDescartados,
  slugDe,
  type Conferido,
  type RodadaLida,
} from './relatorios.ts';

const PORTA = Number(process.env.PORTA_CONSOLE) || 7017;
const RAIZ = new URL('.', import.meta.url).pathname;
/**
 * Where the data lives.
 *
 * Configurable because the real results name real domains and, for `.br`
 * registries, real people — they are deliberately not published. `npm run
 * console:demo` points this at a synthetic dataset so that anyone who clones the
 * repository can run the console without third-party data.
 */
const PASTA_DADOS = process.env.PASTA_DADOS || 'resultados';
const DIR_JSON = `${PASTA_DADOS}/json`;
const ARQUIVO_CONFERIDO = `${PASTA_DADOS}/conferido.json`;

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

const json = (res: ServerResponse, codigo: number, corpo: unknown): void => {
  res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(corpo));
};

/** Conferências humanas dos grupos entre marcas. Ausente é estado normal. */
const lerConferido = (): Record<string, Conferencia & Conferido> => {
  try {
    return JSON.parse(readFileSync(ARQUIVO_CONFERIDO, 'utf8')) as Record<
      string,
      Conferencia & Conferido
    >;
  } catch {
    return {};
  }
};

const paraDiff = (r: RodadaLida): RodadaParaDiff => ({
  marca: r.marca,
  rodadaEm: r.rodadaEm,
  respostasRdapDegradadas: r.respostasRdapDegradadas,
  motor: r.motor,
  variacoes: r.candidatosGerados,
  achados: r.achados.map((a) => ({
    dominio: a.dominio,
    natureza: a.natureza,
    ameaca: a.ameaca,
    titular: a.titular,
    destino: a.destino,
    hash: a.impressao?.hash,
    idadeDias: a.idadeDias,
    correio: a.correio,
    correioHosts: a.correioHosts,
  })),
});

/**
 * Uma rodada por marca, a mais recente.
 *
 * Sem isto o cruzamento conta cada domínio uma vez por rodada existente: com duas
 * leituras de cada marca, "19 marcas · 132 domínios" onde a verdade era 66. De
 * manhã havia uma rodada por marca e o defeito era invisível — apareceu no dia em
 * que o histórico passou a existir.
 */
const maisRecentePorMarca = (rodadas: readonly RodadaLida[]): RodadaLida[] => {
  const por = new Map<string, RodadaLida>();
  for (const r of rodadas) {
    const chave = slugDe(r.marca);
    const atual = por.get(chave);
    if (!atual || r.rodadaEm.localeCompare(atual.rodadaEm) > 0) por.set(chave, r);
  }
  return [...por.values()];
};

const paraCruzar = (rodadas: readonly RodadaLida[]) =>
  rodadas.map((r) => ({
    marca: r.marca,
    achados: r.achados.map((a) => ({
      dominio: a.dominio,
      natureza: a.natureza,
      titular: a.titular,
      destino: a.destino,
      hash: a.impressao?.hash,
      idadeDias: a.idadeDias,
    })),
  }));

const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORTA}`);
  const caminho = url.pathname;

  try {
    if (caminho === '/api/relatorios') {
      return json(res, 200, { marcas: listar(lerRodadas(DIR_JSON), lerConferido()) });
    }

    if (caminho === '/api/cruzamento') {
      return json(res, 200, {
        grupos: cruzar(paraCruzar(maisRecentePorMarca(lerRodadas(DIR_JSON))), lerConferido()),
      });
    }

    if (caminho.startsWith('/api/relatorio/')) {
      const v = validarSlug(decodeURIComponent(caminho.slice('/api/relatorio/'.length)));
      if (!v.ok) return json(res, 400, { erro: v.motivo, campo: v.campo });
      // Casa pelo slug derivado da marca de DENTRO do arquivo, e não pelo nome do
      // arquivo: é o que faz o slug funcionar para as duas convenções de nome.
      const rodadas = lerRodadas(DIR_JSON).filter((r) => slugDe(r.marca) === v.valor);
      if (rodadas.length === 0) return json(res, 404, { erro: 'relatório não encontrado' });
      const ordenadas = [...rodadas].sort((a, b) => b.rodadaEm.localeCompare(a.rodadaEm));
      const r = ordenadas[0]!;
      // A comparação vive no relatório da marca, e não em aba própria: ela só faz
      // sentido ao lado do estado atual, e é aqui que o contexto está.
      const diferenca =
        ordenadas.length > 1 ? comparar(paraDiff(ordenadas[1]!), paraDiff(r)) : null;
      const g = agrupar(r.achados);
      // As imposturas derrubadas na conferência saem da lista de urgência e vão
      // para `descartados`, com o veredito e a nota. Saem da conta, nunca do
      // relatório: mostrar o que foi retirado é o que torna o resto crível.
      const { sobraram, descartados } = separarDescartados(g.lojas, lerConferido());
      return json(res, 200, {
        rodada: r,
        agrupado: { ...g, lojas: sobraram },
        descartados,
        diferenca,
        conjuntos: conjuntos(r.achados),
        rodadasDaMarca: rodadas.length,
      });
    }

    if (caminho === '/api/varredura' && req.method === 'GET') {
      // Quem é a varredura em curso. Sem isto, recarregar a página no meio de uma
      // apresentação perde o stream: o navegador não teria como descobrir o id
      // para reassinar, e a tela ficaria vazia com a varredura rodando.
      const v = emCurso();
      return json(res, 200, { emCurso: v ?? null });
    }

    if (caminho === '/api/varredura' && req.method === 'POST') {
      const emAndamento = emCurso();
      if (emAndamento) {
        // 409 nomeando a marca: numa apresentação, "já tem uma rodando" precisa
        // dizer QUAL, senão parece defeito.
        return json(res, 409, {
          erro: `já há uma varredura em curso: ${emAndamento.marca}`,
          id: emAndamento.id,
        });
      }
      let corpo = '';
      req.setEncoding('utf8');
      req.on('data', (p: string) => {
        corpo += p;
        if (corpo.length > 4096) req.destroy();
      });
      req.on('end', () => {
        let bruto: unknown;
        try {
          bruto = JSON.parse(corpo);
        } catch {
          return json(res, 400, { erro: 'corpo não é JSON válido', campo: 'corpo' });
        }
        const v = validarVarredura(bruto);
        if (!v.ok) return json(res, 400, { erro: v.motivo, campo: v.campo });
        const iniciada = iniciarVarredura(v.valor, slugDe);
        return json(res, 202, {
          id: iniciada.id,
          marca: iniciada.marca,
          arquivoJson: iniciada.arquivoJson,
        });
      });
      return;
    }

    if (caminho.startsWith('/api/varredura/') && caminho.endsWith('/eventos')) {
      const id = caminho.slice('/api/varredura/'.length, -'/eventos'.length);
      if (!/^v\d{1,6}$/.test(id)) return json(res, 400, { erro: 'identificador inválido' });
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      const escrever = (e: unknown) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      // O histórico vai primeiro: recarregar a página no meio da varredura não
      // pode zerar a tela na frente do cliente.
      for (const e of historico(id)) escrever(e);
      const cancelar = assinar(id, escrever);
      req.on('close', cancelar);
      return;
    }

    // Estáticos por lista fixa. Nenhum trecho de URL entra em caminho de disco.
    const estaticos: Record<string, string> = {
      '/': 'index.html',
      '/index.html': 'index.html',
      '/estilo.css': 'estilo.css',
      '/app.js': 'app.js',
      '/desvio.js': 'desvio.js',
    };
    const arquivo = estaticos[caminho];
    if (arquivo) {
      const corpo = readFileSync(join(RAIZ, 'publico', arquivo));
      res.writeHead(200, {
        'content-type': TIPOS[extname(arquivo)] ?? 'application/octet-stream',
      });
      res.end(corpo);
      return;
    }

    return json(res, 404, { erro: 'rota não encontrada' });
  } catch (e) {
    // Falha inesperada vira 500 com o motivo. Silêncio aqui viraria tela em
    // branco no meio de uma apresentação.
    return json(res, 500, { erro: e instanceof Error ? e.message : String(e) });
  }
});

/**
 * Porta ocupada precisa dizer o que fazer.
 *
 * Sem isto, subir o console com uma instância velha no ar despeja um stack trace
 * e — pior — deixa a instância ANTIGA respondendo, com o código antigo. Foi assim
 * que uma rota nova apareceu como 404 durante a verificação: o servidor que
 * respondeu não era o que eu tinha acabado de mudar.
 */
servidor.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n  A porta ${PORTA} já está ocupada — provavelmente por outro console.`);
    console.error('  Encerre o anterior com:  pkill -f src/console/servidor.ts');
    console.error(`  Ou use outra porta:      PORTA_CONSOLE=7018 npm run console\n`);
    process.exit(1);
  }
  console.error(`\n  o console não conseguiu subir: ${e.message}\n`);
  process.exit(1);
});

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`\n  console em http://127.0.0.1:${PORTA}\n`);
});
