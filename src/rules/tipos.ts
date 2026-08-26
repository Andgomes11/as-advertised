import type { SourceAdapter } from '../sources/adapter.ts';
import type {
  AchadoRegra,
  AlegacaoExtraida,
  CasoExtraido,
  Categoria,
  CodigoRegra,
  TipoAlegacao,
} from '../domain/types.ts';

interface Base {
  readonly codigo: CodigoRegra;
  readonly categoria: Categoria;
  /** Pergunta operacional, igual à do Manual §7 e da aba Regras. */
  readonly pergunta: string;
  /** Ressalva de interpretação obrigatória. Vai para o laudo. */
  readonly cuidado: string;
}

/**
 * Regra que responde a uma alegação consultando fonte externa.
 * Assíncrona por natureza: depende de I/O.
 */
export interface RegraDeAlegacao extends Base {
  readonly forma: 'alegacao';
  readonly tipos: readonly TipoAlegacao[];
  avaliar(
    caso: CasoExtraido,
    alegacao: AlegacaoExtraida,
    fontes: SourceAdapter,
  ): Promise<AchadoRegra>;
}

/**
 * Regra que responde à coerência interna do pedido. Não consulta nada:
 * a incoerência está dentro do próprio material. Síncrona e determinística.
 *
 * Devolve null quando o material não traz o sinal necessário — ausência de
 * dado não é achado.
 */
export interface RegraDeJornada extends Base {
  readonly forma: 'jornada';
  avaliar(caso: CasoExtraido): AchadoRegra | null;
}

export type Regra = RegraDeAlegacao | RegraDeJornada;
