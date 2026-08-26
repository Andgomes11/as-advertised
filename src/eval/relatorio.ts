import type { Avaliacao } from './harness.ts';

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function linha(char = '─', n = 74) {
  return char.repeat(n);
}

function titulo(texto: string): string[] {
  return ['', texto.toUpperCase(), linha()];
}

export function formatar(av: Avaliacao): string {
  const m = av.metricas;
  const out: string[] = [];

  out.push(linha('═'));
  out.push('AVALIAÇÃO DO MOTOR DE CONFIANÇA');
  out.push(linha('═'));
  out.push(`fixture:    ${av.origem}`);
  out.push(`natureza:   ${av.natureza}`);
  out.push(`fontes:     ${av.adaptador}`);
  out.push(`casos:      ${m.total} (${m.problematicos} problemáticos, ${m.legitimos} legítimos)`);

  out.push(...titulo('Métrica primária — decisão de alerta'));
  out.push('A única decisão que o produto toma: interromper a pessoa ou não.');
  out.push('');
  out.push(`  acerto de decisão          ${m.alertaCorreto}/${m.total}   ${pct(m.alertaCorreto / m.total)}`);
  out.push(`  falso positivo (legítimos) ${m.falsosPositivos}/${m.legitimos}   ${pct(m.taxaFalsoPositivo)}   meta ≤ 10%`);
  out.push(`  falso negativo (problem.)  ${m.falsosNegativos}/${m.problematicos}   ${pct(m.taxaFalsoNegativo)}`);

  out.push(...titulo('Métrica secundária — nível exato'));
  out.push('Crítica ou Alta? Muda o texto do laudo, não a decisão.');
  out.push('');
  out.push(`  nível exato                ${m.nivelExatoCorreto}/${m.total}   ${pct(m.nivelExatoCorreto / m.total)}`);

  if (m.divergenciasDeNivel.length > 0) {
    out.push('');
    out.push('  Divergências (lista de calibração, não lista de bugs):');
    for (const c of m.divergenciasDeNivel) {
      out.push(`    ${c.casoId.padEnd(9)} planilha: ${c.esperado.nivel.padEnd(11)} motor: ${c.obtido.nivel}`);
      const agr = c.analise.achados
        .filter((a) => a.resultado === 'Contradita')
        .map((a) => `${a.regra}→${a.gravidadeCandidata}`)
        .join(', ');
      out.push(`    ${' '.repeat(9)} candidatas: ${agr}`);
    }
  }

  out.push(...titulo('Alegações'));
  out.push(`  resultado igual ao gabarito ${m.alegacoesCorretas}/${m.totalAlegacoes}   ${pct(m.alegacoesCorretas / m.totalAlegacoes)}`);
  out.push(`  taxa de resolução           ${pct(m.resolucao)}   (contradita ou confirmada)`);
  out.push('');
  out.push('  distribuição            motor    planilha');
  for (const k of ['Contradita', 'Confirmada', 'Não verificada', 'Dados insuficientes'] as const) {
    out.push(
      `    ${k.padEnd(20)} ${String(m.distribuicaoObtida[k]).padStart(5)}    ${String(m.distribuicaoEsperada[k]).padStart(5)}`,
    );
  }

  out.push(...titulo('Higiene e cobertura'));
  out.push(`  casos com evidência rastreável   ${m.rastreaveis}/${m.total}`);
  out.push(`  casos com tempo de análise       ${m.casosComTempoRegistrado}/${m.total}`);
  if (m.regrasNaoExercitadas.length > 0) {
    out.push(`  regras não exercitadas           ${m.regrasNaoExercitadas.join(', ')}`);
  }
  if (m.regraDivergente.length > 0) {
    out.push(
      `  seleção de regra divergente      ${m.regraDivergente.length}/${m.totalAlegacoes} (informativo — não afeta o veredito)`,
    );
  }

  out.push(...titulo('O que esta avaliação NÃO mede'));
  for (const item of [
    'Extração: as alegações vieram prontas da planilha, não de um print.',
    'Fontes reais: a evidência foi reproduzida do que já estava gravado.',
    'Casos cegos: os 30 casos vieram de notícias que já traziam o desfecho.',
    'Jornada: a planilha não tem sinais de negociação, então as regras J não dispararam.',
    'Tempo e utilidade: só medíveis com entrada de gente real.',
  ]) {
    out.push(`  · ${item}`);
  }

  out.push('');
  out.push(linha('═'));
  return out.join('\n');
}

export function formatarCasos(av: Avaliacao): string {
  const out: string[] = [];
  for (const c of av.casos) {
    const marca = c.alertaCorreto ? (c.nivelCorreto ? 'ok  ' : 'nvl ') : 'ERRO';
    out.push(
      `[${marca}] ${c.casoId.padEnd(9)} ${c.grupoAlvo.padEnd(13)} planilha=${c.esperado.nivel.padEnd(11)} motor=${c.obtido.nivel.padEnd(11)} alerta=${c.obtido.alerta ? 'sim' : 'não'}`,
    );
    for (const j of c.justificativa) out.push(`            ${j}`);
  }
  return out.join('\n');
}
