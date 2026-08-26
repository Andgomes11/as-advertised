/**
 * Modo lote — o pipeline sobre uma pasta de anúncios.
 *
 *   npm run lote -- ./anuncios --conferir   # confere o manifesto, não gasta nada
 *   npm run lote -- ./anuncios
 *   npm run lote -- ./anuncios --limite 20
 *
 * Para medir a taxa de alerta sobre material comum, que é o número que decide
 * se o produto é usável. Coloque as imagens numa pasta e, opcionalmente, um
 * `urls.json` ao lado mapeando arquivo → link de destino:
 *
 *   { "anuncio-01.png": "https://loja.exemplo/produto" }
 *
 * O link é o que a Ad Library da Meta entrega junto de cada anúncio e o que o
 * screenshot não tem. Sem ele as regras OFR ficam mudas por falta de dado.
 *
 * Roda em série de propósito: cada imagem é uma chamada paga ao modelo, e ver
 * o progresso item a item é o que permite interromper quando algo está errado.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

import { criarExtrator } from '../extractor/extrair.ts';
import { verificarMaterial, midiaDe } from '../app/verificar.ts';
import {
  formatarResumo,
  planejarLote,
  resumirLote,
  urlDoArquivo,
  type ItemAnalisado,
  type ItemFalho,
  type Manifesto,
} from '../eval/lote.ts';

const args = process.argv.slice(2);
const pasta = args.find((a) => !a.startsWith('--'));
const limite = Number(args[args.indexOf('--limite') + 1]) || Infinity;
const semRede = args.includes('--sem-rede');

if (!pasta || !existsSync(pasta)) {
  console.error('uso: npm run lote -- <pasta com imagens> [--limite N] [--sem-rede]');
  process.exit(1);
}

const arquivos = readdirSync(pasta)
  .filter((f) => midiaDe(f) !== undefined)
  .sort()
  .slice(0, limite);

if (arquivos.length === 0) {
  console.error(`nenhuma imagem em ${pasta}`);
  process.exit(1);
}

const caminhoManifesto = join(pasta, 'urls.json');
let manifesto: Manifesto = {};
if (existsSync(caminhoManifesto)) {
  try {
    manifesto = JSON.parse(readFileSync(caminhoManifesto, 'utf8')) as Manifesto;
  } catch (erro) {
    console.error(`urls.json existe mas não é JSON válido: ${(erro as Error).message}`);
    process.exit(1);
  }
}

const plano = planejarLote(arquivos, manifesto);
const conferir = args.includes('--conferir');

console.log(`\n${plano.total} imagem(ns) em ${pasta} · ${plano.comLink.length} com link de destino`);
if (plano.semLink.length > 0) {
  console.log(
    `\n  ${plano.semLink.length} sem link — as regras OFR ficam mudas nesses:`,
  );
  for (const a of plano.semLink) console.log(`   · ${a}`);
  console.log('  Falta de dado, não ausência de problema.');
}
if (plano.urlsInvalidas.length > 0) {
  console.log(`\n  ⚠ ${plano.urlsInvalidas.length} entrada(s) do urls.json não são endereço http(s):`);
  for (const a of plano.urlsInvalidas) console.log(`   · ${a} → ${manifesto[a]}`);
}
if (plano.orfaos.length > 0) {
  console.log(`\n  ⚠ ${plano.orfaos.length} entrada(s) do urls.json não casam com nenhum arquivo.`);
  console.log('    Quase sempre é erro de digitação — e o efeito é a imagem rodar SEM link,');
  console.log('    com o relatório saindo limpo. Confira antes de gastar:');
  for (const o of plano.orfaos) console.log(`   · ${o}`);
}

if (conferir) {
  console.log(
    `\n  Conferência apenas. Rodar de verdade custaria ${plano.chamadasModelo} chamada(s) ao modelo.`,
  );
  console.log('  Tire o --conferir para executar.\n');
  process.exit(plano.orfaos.length + plano.urlsInvalidas.length > 0 ? 1 : 0);
}

console.log('─'.repeat(72));

const extrator = criarExtrator();
const analisados: ItemAnalisado[] = [];
const falhas: ItemFalho[] = [];

for (const [i, arquivo] of arquivos.entries()) {
  const posicao = `[${String(i + 1).padStart(String(arquivos.length).length)}/${arquivos.length}]`;
  const id = basename(arquivo, extname(arquivo)).replace(/[^\w]+/g, '-').slice(0, 40).toUpperCase();

  const r = await verificarMaterial(join(pasta, arquivo), {
    extrator,
    id,
    url: urlDoArquivo(manifesto, arquivo),
    semRede,
  });

  if (r.status !== 'ok') {
    falhas.push({ arquivo, motivo: r.motivo });
    console.log(`${posicao} ${arquivo}  ✗ ${r.motivo}`);
    continue;
  }

  const c = r.analise.classificacao;
  analisados.push({ arquivo, classificacao: c });
  const regras = [...new Set(r.analise.achados.filter((a) => a.resultado === 'Contradita').map((a) => a.regra))];
  console.log(
    `${posicao} ${arquivo}  ${c.nivel}${c.emiteAlerta ? ' · ALERTA' : ''}` +
      `${regras.length ? `  (${regras.join(', ')})` : ''}`,
  );
}

console.log(formatarResumo(resumirLote(analisados, falhas)));
