/**
 * Harness de avaliação.
 *
 * Duas métricas, deliberadamente separadas:
 *
 *  PRIMÁRIA — decisão de alerta. O caso gera alerta (Alta/Crítica) ou não
 *  (Atenção/Informativa)? É a única decisão que o produto realmente toma: a
 *  pessoa é interrompida ou não. Nos 15 legítimos, é a taxa de falso positivo.
 *
 *  SECUNDÁRIA — nível exato. Crítica ou Alta? Isso muda o texto do laudo, não
 *  a decisão. Divergência aqui não é bug: é lista de calibração. A amostra foi
 *  rotulada por uma pessoa sem regra de desempate escrita, e casos com sinais
 *  parecidos receberam níveis diferentes.
 */
import { analisar } from '../engine/analisar.ts';
import { selecionarRegra } from '../rules/registry.ts';
import { criarFixtureAdapter } from '../sources/fixture-adapter.ts';
import type { FixtureCarregado, Gabarito } from './fixture.ts';
import type { Analise, Gravidade, ResultadoAlegacao } from '../domain/types.ts';

export interface ResultadoCaso {
  casoId: string;
  grupoAlvo: Gabarito['grupoAlvo'];
  esperado: { alerta: boolean; nivel: Gravidade };
  obtido: { alerta: boolean; nivel: Gravidade };
  alertaCorreto: boolean;
  nivelCorreto: boolean;
  falsoPositivo: boolean;
  falsoNegativo: boolean;
  rastreavel: boolean;
  alegacoes: Array<{
    id: string;
    esperado: ResultadoAlegacao;
    obtido: ResultadoAlegacao;
    correto: boolean;
    regraEsperada: string | null;
    regraSelecionada: string | null;
  }>;
  analise: Analise;
  justificativa: string[];
}

export interface Metricas {
  total: number;
  problematicos: number;
  legitimos: number;

  // Métrica primária
  alertaCorreto: number;
  falsosPositivos: number;
  falsosNegativos: number;
  taxaFalsoPositivo: number;
  taxaFalsoNegativo: number;

  // Métrica secundária
  nivelExatoCorreto: number;
  divergenciasDeNivel: ResultadoCaso[];

  // Alegações
  totalAlegacoes: number;
  alegacoesCorretas: number;
  resolucao: number;
  distribuicaoObtida: Record<ResultadoAlegacao, number>;
  distribuicaoEsperada: Record<ResultadoAlegacao, number>;

  // Higiene
  rastreaveis: number;
  regraDivergente: Array<{ alegacaoId: string; esperada: string | null; selecionada: string | null }>;
  regrasNaoExercitadas: string[];
  casosComTempoRegistrado: number;
}

export interface Avaliacao {
  origem: string;
  natureza: string;
  adaptador: string;
  casos: ResultadoCaso[];
  metricas: Metricas;
}

export async function avaliar(fixture: FixtureCarregado): Promise<Avaliacao> {
  const fontes = criarFixtureAdapter(fixture.evidenciasPorAlegacao);
  const casos: ResultadoCaso[] = [];
  const regrasExercitadas = new Set<string>();

  for (const entrada of fixture.entradas) {
    const gabarito = fixture.gabaritos.get(entrada.id);
    if (!gabarito) throw new Error(`sem gabarito para o caso ${entrada.id}`);

    const analise = await analisar(entrada, { fontes });
    analise.achados.forEach((a) => regrasExercitadas.add(a.regra));

    const obtido = { alerta: analise.classificacao.emiteAlerta, nivel: analise.classificacao.nivel };
    const esperado = { alerta: gabarito.deveAlertar, nivel: gabarito.gravidade };

    const alegacoes = entrada.alegacoes.map((al) => {
      const achado = analise.achados.find((a) => a.alegacaoId === al.id);
      const esp = gabarito.porAlegacao.get(al.id);
      const selecionada = selecionarRegra(entrada.categoria, al.tipo)?.codigo ?? null;
      return {
        id: al.id,
        esperado: esp?.resultado ?? 'Dados insuficientes',
        obtido: achado?.resultado ?? 'Dados insuficientes',
        correto: (esp?.resultado ?? null) === (achado?.resultado ?? null),
        regraEsperada: esp?.regra ?? null,
        regraSelecionada: selecionada,
      };
    });

    casos.push({
      casoId: entrada.id,
      grupoAlvo: gabarito.grupoAlvo,
      esperado,
      obtido,
      alertaCorreto: esperado.alerta === obtido.alerta,
      nivelCorreto: esperado.nivel === obtido.nivel,
      falsoPositivo: !esperado.alerta && obtido.alerta,
      falsoNegativo: esperado.alerta && !obtido.alerta,
      rastreavel: analise.evidenciaRastreavel,
      alegacoes,
      analise,
      justificativa: analise.classificacao.justificativa,
    });
  }

  return {
    origem: fixture.origem,
    natureza: fixture.natureza,
    adaptador: fontes.nome,
    casos,
    metricas: calcular(casos, regrasExercitadas, fixture),
  };
}

function calcular(
  casos: ResultadoCaso[],
  regrasExercitadas: Set<string>,
  fixture: FixtureCarregado,
): Metricas {
  const legitimos = casos.filter((c) => c.grupoAlvo === 'Legítimo');
  const problematicos = casos.filter((c) => c.grupoAlvo === 'Problemático');
  const alegacoes = casos.flatMap((c) => c.alegacoes);

  const vazio = (): Record<ResultadoAlegacao, number> => ({
    Confirmada: 0,
    Contradita: 0,
    'Não verificada': 0,
    'Dados insuficientes': 0,
  });
  const distribuicaoObtida = vazio();
  const distribuicaoEsperada = vazio();
  for (const a of alegacoes) {
    distribuicaoObtida[a.obtido] += 1;
    distribuicaoEsperada[a.esperado] += 1;
  }

  const fp = legitimos.filter((c) => c.falsoPositivo).length;
  const fn = problematicos.filter((c) => c.falsoNegativo).length;

  const TODAS = [
    'GOV-01', 'GOV-02', 'GOV-03',
    'SAU-01', 'SAU-02', 'SAU-03',
    'INV-01', 'INV-02', 'INV-03',
    'J-01', 'J-02', 'J-03', 'J-04', 'J-05',
  ];

  return {
    total: casos.length,
    problematicos: problematicos.length,
    legitimos: legitimos.length,

    alertaCorreto: casos.filter((c) => c.alertaCorreto).length,
    falsosPositivos: fp,
    falsosNegativos: fn,
    taxaFalsoPositivo: legitimos.length ? fp / legitimos.length : 0,
    taxaFalsoNegativo: problematicos.length ? fn / problematicos.length : 0,

    nivelExatoCorreto: casos.filter((c) => c.nivelCorreto).length,
    divergenciasDeNivel: casos.filter((c) => !c.nivelCorreto),

    totalAlegacoes: alegacoes.length,
    alegacoesCorretas: alegacoes.filter((a) => a.correto).length,
    resolucao:
      alegacoes.length === 0
        ? 0
        : alegacoes.filter((a) => a.obtido === 'Contradita' || a.obtido === 'Confirmada').length /
          alegacoes.length,
    distribuicaoObtida,
    distribuicaoEsperada,

    rastreaveis: casos.filter((c) => c.rastreavel).length,
    regraDivergente: alegacoes
      .filter((a) => a.regraEsperada && a.regraSelecionada !== a.regraEsperada)
      .map((a) => ({ alegacaoId: a.id, esperada: a.regraEsperada, selecionada: a.regraSelecionada })),
    regrasNaoExercitadas: TODAS.filter((r) => !regrasExercitadas.has(r)),
    casosComTempoRegistrado: [...fixture.gabaritos.values()].filter(
      (g) => typeof g.tempoAnaliseMin === 'number',
    ).length,
  };
}
