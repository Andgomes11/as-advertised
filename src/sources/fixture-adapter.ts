/**
 * Adaptador que reproduz as consultas gravadas na planilha.
 *
 * O que ele mede: dada a extração correta e a evidência correta, o motor de
 * regras chega ao veredito certo? Isso valida a parte determinística — regras,
 * tradução de evidência e classificação — sem rede e em milissegundos.
 *
 * O que ele NÃO mede: se o extrator identifica as alegações, e se as fontes
 * reais devolvem essa evidência. Essas duas coisas exigem os adaptadores
 * ao vivo (RDAP, CNPJ, CVM) e o extrator.
 */
import type { PedidoConsulta, RespostaConsulta, SourceAdapter } from './adapter.ts';
import type { Evidencia } from '../domain/types.ts';

export interface OpcoesFixtureAdapter {
  /**
   * Simula indisponibilidade de fonte para os códigos de regra listados.
   * Serve para verificar que fonte fora do ar nunca vira alerta.
   */
  indisponiveis?: readonly string[];
}

export function criarFixtureAdapter(
  evidenciasPorAlegacao: Map<string, Evidencia[]>,
  opcoes: OpcoesFixtureAdapter = {},
): SourceAdapter {
  const indisponiveis = new Set(opcoes.indisponiveis ?? []);

  return {
    nome: 'fixture (evidências gravadas na planilha)',

    async consultar(pedido: PedidoConsulta): Promise<RespostaConsulta> {
      if (indisponiveis.has(pedido.regra)) {
        return { status: 'indisponivel', motivo: `fonte de ${pedido.regra} simulada como fora do ar` };
      }

      const evidencias = evidenciasPorAlegacao.get(pedido.alegacao.id);
      if (!evidencias || evidencias.length === 0) {
        return {
          status: 'nada_localizado',
          detalhe: 'Nenhuma evidência gravada para esta alegação no fixture.',
        };
      }

      const utilizaveis = evidencias.filter((e) => e.achadoObjetivo.trim().length > 0);
      if (utilizaveis.length === 0) {
        return { status: 'dados_insuficientes', faltando: ['achado objetivo da evidência'] };
      }

      return { status: 'ok', evidencias: utilizaveis };
    },
  };
}
