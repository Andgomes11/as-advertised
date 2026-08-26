#!/usr/bin/env node
/**
 * CLI da avaliação.
 *
 *   npm run eval              relatório resumido
 *   npm run eval -- --casos   detalha caso por caso, com a trilha de decisão
 *   npm run eval -- --json    saída estruturada, para versionar e comparar
 */
import { carregarFixture } from './fixture.ts';
import { avaliar } from './harness.ts';
import { formatar, formatarCasos } from './relatorio.ts';

const CAMINHO = process.env.FIXTURE ?? 'fixtures/casos.json';

async function main() {
  const fixture = carregarFixture(CAMINHO);
  const avaliacao = await avaliar(fixture);

  if (process.argv.includes('--json')) {
    console.log(
      JSON.stringify(
        {
          origem: avaliacao.origem,
          metricas: {
            ...avaliacao.metricas,
            divergenciasDeNivel: avaliacao.metricas.divergenciasDeNivel.map((c) => ({
              casoId: c.casoId,
              planilha: c.esperado.nivel,
              motor: c.obtido.nivel,
            })),
          },
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(formatar(avaliacao));
  if (process.argv.includes('--casos')) {
    console.log('');
    console.log(formatarCasos(avaliacao));
  }

  // Falha o processo se a métrica que importa regredir.
  const m = avaliacao.metricas;
  if (m.taxaFalsoPositivo > 0.1 || m.falsosNegativos > 0) {
    console.error('\nMÉTRICA PRIMÁRIA FORA DA META.');
    process.exitCode = 1;
  }
}

main().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
