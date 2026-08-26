/**
 * Fronteira entre o motor e o mundo.
 *
 * O motor nunca faz I/O. Ele pede uma consulta e recebe evidências. Isso
 * existe por três motivos concretos:
 *
 *  1. O harness de avaliação pode reproduzir as consultas gravadas na
 *     planilha e medir o motor sem rede.
 *  2. As fontes reais têm maturidade muito diferente — RDAP e CNPJ são APIs
 *     limpas, CVM é dado aberto para ingerir, gov.br e Anvisa não têm API. Cada
 *     uma pode ser implementada em ritmo próprio atrás da mesma interface.
 *  3. Fonte indisponível é um estado de primeira classe, não uma exceção.
 *     "Não consegui consultar" tem que virar "Não verificada" no laudo, nunca
 *     um alerta.
 */
import type { AlegacaoExtraida, CasoExtraido, CodigoRegra, Evidencia } from '../domain/types.ts';

export interface PedidoConsulta {
  regra: CodigoRegra;
  caso: CasoExtraido;
  alegacao: AlegacaoExtraida;
}

export type RespostaConsulta =
  | { status: 'ok'; evidencias: Evidencia[] }
  /** A consulta rodou e não achou nada. Diferente de ter falhado. */
  | { status: 'nada_localizado'; detalhe?: string }
  /** Faltam campos no material para montar a consulta. */
  | { status: 'dados_insuficientes'; faltando: string[] }
  /** Fonte fora do ar, sem API, bloqueada ou fora de escopo desta versão. */
  | { status: 'indisponivel'; motivo: string };

export interface SourceAdapter {
  readonly nome: string;
  consultar(pedido: PedidoConsulta): Promise<RespostaConsulta>;
}

/** Adaptador que nunca sabe nada. Útil para testar as regras de jornada. */
export const adaptadorVazio: SourceAdapter = {
  nome: 'vazio',
  async consultar() {
    return { status: 'indisponivel', motivo: 'nenhuma fonte configurada' };
  },
};
