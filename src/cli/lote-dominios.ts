/**
 * Taxa de disparo das regras COM sobre uma lista de domínios de loja.
 *
 *   npm run lote-dominios -- fixtures/lojas-pequenas.txt
 *
 * Não usa o extrator: as regras COM olham o site, não o criativo. Isso torna a
 * medição barata (sem chamada ao modelo) e permite rodar sobre dezenas de
 * lojas — que é o que responde a pergunta que decide se uma regra serve: **de
 * 50 lojas legítimas, em quantas ela dispara?**
 *
 * Já cobrou uma regra: a COM-02 disparava em 82% e foi removida. A COM-01
 * dispara em 8% e ficou.
 *
 * O vendedor declarado é derivado do domínio — andaime, porque sem criativo
 * ninguém declarou nada. Ver `nomeDeLoja`.
 */
import { readFileSync } from 'node:fs';

import { analisar } from '../engine/analisar.ts';
import { enriquecer } from '../engine/enriquecer.ts';
import { adaptadorVazio } from '../sources/adapter.ts';
import { criarLeituraDestino } from '../sources/destino.ts';
import { criarConsultaDominioRdap } from '../sources/rdap.ts';
import { nomeDeLoja, resumirLote, resumirRegras, type ItemAnalisado } from '../eval/lote.ts';
import { SEM_AGRAVANTES, GRAVIDADES } from '../domain/types.ts';
import type { AchadoRegra, CasoExtraido } from '../domain/types.ts';

const args = process.argv.slice(2);
const arquivo = args.find((a) => !a.startsWith('--'));
const paralelas = Number(args[args.indexOf('--paralelas') + 1]) || 2;
/**
 * Pausa entre consultas de um mesmo trabalhador.
 *
 * Medido em 25/08/2026: o rdap.registro.br devolve `publicIds` nas primeiras
 * chamadas de um IP e para de devolver em rajada, voltando ao normal depois de
 * alguns minutos. Sem ritmo, a conferência de titularidade some — e some para
 * MENOS achado, que se lê como "as lojas estão bem". Toda medição feita em
 * rajada contra essa fonte é otimista por artefato: foi assim que três
 * medições seguidas deram 28, 17 e 14 onde a verdade era 41.
 */
const pausaMs = Number(args[args.indexOf('--pausa') + 1]) || 1200;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (!arquivo) {
  console.error('uso: npm run lote-dominios -- <arquivo com um domínio por linha>');
  process.exit(1);
}

const dominios = readFileSync(arquivo, 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

console.log(
  `\n${dominios.length} domínio(s) · ${paralelas} em paralelo · pausa de ${pausaMs}ms`,
);
console.log('─'.repeat(72));

const rdap = criarConsultaDominioRdap({ timeoutMs: 15_000 });
const destino = criarLeituraDestino({ timeoutMs: 20_000 });

let degradadas = 0;

async function verificar(dominio: string): Promise<{ item: ItemAnalisado; achados: AchadoRegra[] }> {
  const caso: CasoExtraido = {
    id: dominio,
    categoria: 'Comércio',
    dominio,
    alegacoes: [],
    agravantes: { ...SEM_AGRAVANTES },
    fornecedor: { vendedorDeclarado: nomeDeLoja(dominio) },
  };
  const e = await enriquecer(caso, { dominio: rdap, destino });
  if (e.dominio?.titularDocumentoOmitido) degradadas += 1;
  const a = await analisar(e.caso, { fontes: adaptadorVazio });
  return { item: { arquivo: dominio, classificacao: a.classificacao }, achados: a.achados };
}

const resultados: Array<{ item: ItemAnalisado; achados: AchadoRegra[] }> = [];
const fila = [...dominios];
let feitos = 0;

await Promise.all(
  Array.from({ length: Math.min(paralelas, fila.length) }, async () => {
    for (let d = fila.shift(); d !== undefined; d = fila.shift()) {
      const r = await verificar(d);
      resultados.push(r);
      await dormir(pausaMs);
      feitos += 1;
      const disparos = r.achados
        .filter((a) => a.resultado === 'Contradita')
        .map((a) => a.regra);
      console.log(
        `[${String(feitos).padStart(2)}/${dominios.length}] ${d.padEnd(28)} ` +
          `${r.item.classificacao.nivel.padEnd(12)}${disparos.length ? disparos.join(', ') : '—'}`,
      );
    }
  }),
);

const resumo = resumirLote(resultados.map((r) => r.item), []);
const porRegra = resumirRegras(resultados.map((r) => ({ arquivo: r.item.arquivo, achados: r.achados })));

console.log('\nRESUMO');
console.log('─'.repeat(72));
for (const g of GRAVIDADES) {
  const n = resumo.porNivel[g];
  console.log(`  ${g.padEnd(14)} ${String(n).padStart(3)}  ${'█'.repeat(Math.round((n / resumo.analisados) * 30))}`);
}
console.log(`\n  taxa de alerta  ${resumo.alertas}/${resumo.analisados}  ${((resumo.taxaAlerta) * 100).toFixed(1)}%`);

if (degradadas > 0) {
  console.log(
    `\n  ⚠ ${degradadas}/${resumo.analisados} respostas RDAP vieram sem o documento do titular.`,
  );
  console.log(
    '    Para .br isso é degradação da fonte, e ela silencia a conferência de titular —',
  );
  console.log(
    '    ou seja, este resultado é otimista por artefato. Aumente --pausa e rode de novo.',
  );
}

console.log('\n  por regra (sobre os que foram analisados)');
for (const [regra, c] of Object.entries(porRegra).sort()) {
  const pct = ((c.contradita / resumo.analisados) * 100).toFixed(1);
  console.log(
    `   ${regra.padEnd(9)} contradita ${String(c.contradita).padStart(3)}/${resumo.analisados}  ${pct.padStart(5)}%` +
      `   não verificada ${c.naoVerificada}`,
  );
}
console.log();
