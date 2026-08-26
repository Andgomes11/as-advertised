/**
 * O produto inteiro em um comando: print entra, análise sai.
 *
 *   npm run verificar -- print.png
 *   npm run verificar -- print.png --url https://loja.exemplo/produto
 *   npm run verificar -- print.png --sem-rede
 *
 * O `--url` existe porque o print sozinho não carrega o destino: o navegador
 * in-app mostra só o domínio. Com o link — que é o que a Ad Library da Meta
 * entrega junto de cada anúncio — as regras OFR conseguem comparar o preço
 * anunciado com o preço real.
 */
import { basename, extname } from 'node:path';

import { criarExtrator } from '../extractor/extrair.ts';
import { verificarMaterial, MIDIA, midiaDe } from '../app/verificar.ts';
import { urlValida } from '../eval/lote.ts';
import type { Analise, CasoExtraido, Evidencia } from '../domain/types.ts';

const linha = (c = '─') => console.log(c.repeat(72));

const args = process.argv.slice(2);
const opcao = (nome: string) => {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const caminho = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--url');
const url = opcao('url');
const semRede = args.includes('--sem-rede');

if (!caminho) {
  console.error('uso: npm run verificar -- <imagem> [--url <link do anúncio>] [--sem-rede]');
  process.exit(1);
}
if (!midiaDe(caminho)) {
  console.error(`extensão não suportada. Use ${Object.keys(MIDIA).join(', ')}.`);
  process.exit(1);
}
if (url !== undefined && !urlValida(url)) {
  console.error(`--url precisa ser um endereço http(s): recebi "${url}"`);
  process.exit(1);
}

const ext = extname(caminho);
const id = basename(caminho, ext).replace(/[^\w]+/g, '-').slice(0, 40).toUpperCase();

console.log(`\nMATERIAL  ${basename(caminho)}`);
if (url) console.log(`LINK      ${url}`);
linha();

const r = await verificarMaterial(caminho, { extrator: criarExtrator(), id, url, semRede });

if (r.status !== 'ok') {
  console.error(`\n  ${r.motivo}`);
  if (r.motivo.includes('indisponivel')) {
    console.error('\n  Defina ANTHROPIC_API_KEY em .env, ou rode `ant auth login`.');
  }
  process.exit(2);
}

mostrarExtracao(r.caso);
mostrarAnalise(r.analise, r.limitacoes, r.contexto);

function mostrarExtracao(caso: CasoExtraido): void {
  console.log(`  categoria    ${caso.categoria}`);
  console.log(`  plataforma   ${caso.plataforma ?? '—'}`);
  console.log(`  anunciante   ${caso.anunciante ?? '—'}`);
  console.log(`  entidade     ${caso.entidadeMencionada ?? '—'}`);
  console.log(`  domínio      ${caso.dominio ?? '—'}`);
  if (caso.oferta) {
    const o = caso.oferta;
    console.log(
      `  oferta       ${o.precoAnunciado ?? '—'}` +
        `${o.ancoraAnunciada ? ` (de ${o.ancoraAnunciada})` : ''}` +
        `${o.atributoDestaque ? ` · "${o.atributoDestaque}"` : ''}` +
        `${o.indicaFaixa ? ' · diz "a partir de"' : ''}`,
    );
  }
  const ligados = Object.entries(caso.agravantes).filter(([, v]) => v).map(([k]) => k);
  console.log(`  agravantes   ${ligados.length ? ligados.join(', ') : '—'}`);
  console.log(`\n  alegações extraídas (${caso.alegacoes.length})`);
  for (const a of caso.alegacoes) console.log(`   ${a.ordem}. [${a.tipo}] ${a.texto}`);
}

function mostrarAnalise(analise: Analise, limitacoes: string[], contexto: Evidencia[]): void {
  const c = analise.classificacao;
  console.log('\nANÁLISE');
  linha();
  console.log(`  nível        ${c.nivel}`);
  console.log(`  confiança    ${c.confianca}`);
  console.log(`  alerta       ${c.emiteAlerta ? 'SIM — a pessoa deve ser interrompida' : 'não'}`);
  console.log(`  rastreável   ${analise.evidenciaRastreavel ? 'sim' : 'não — sem evidência com fonte e data'}`);

  if (analise.achados.length > 0) {
    console.log('\n  achados');
    for (const a of analise.achados) {
      console.log(`   · [${a.regra}]${a.contextualApenas ? ' (contexto)' : ''} ${a.resultado} — ${a.achado}`);
    }
  }
  if (contexto.length > 0) {
    console.log('\n  contexto (não move a classificação)');
    for (const e of contexto) console.log(`   · ${e.achadoObjetivo}`);
  }
  console.log('\n  trilha de decisão');
  for (const j of c.justificativa) console.log(`   · ${j}`);
  if (limitacoes.length > 0) {
    console.log('\n  o que NÃO foi verificado');
    for (const l of limitacoes) console.log(`   · ${l}`);
  }
  console.log();
}
