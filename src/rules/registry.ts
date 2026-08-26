import { REGRAS_JORNADA } from './jornada.ts';
import { REGRAS_FORNECEDOR } from './fornecedor.ts';
import { REGRAS_OFERTA } from './oferta.ts';
import { REGRAS_REGULATORIAS } from './regulatorias.ts';
import type { RegraDeAlegacao, RegraDeJornada } from './tipos.ts';
import type { Categoria, CodigoRegra, TipoAlegacao } from '../domain/types.ts';

export const REGRAS = [...REGRAS_REGULATORIAS, ...REGRAS_JORNADA, ...REGRAS_OFERTA, ...REGRAS_FORNECEDOR] as const;

const POR_CODIGO = new Map<CodigoRegra, (typeof REGRAS)[number]>(
  REGRAS.map((r) => [r.codigo, r]),
);

export function regraPorCodigo(codigo: CodigoRegra) {
  const r = POR_CODIGO.get(codigo);
  if (!r) throw new Error(`regra desconhecida: ${codigo}`);
  return r;
}

/**
 * Seleção de regra a partir de (categoria, tipo de alegação).
 *
 * Cuidado: na amostra documental a mesma combinação recebeu códigos
 * diferentes em casos diferentes — "Autorização/registro" aparece como INV-01
 * em três casos e INV-02 em outros dois, por exemplo. A escolha abaixo é o
 * mapeamento canônico deste motor, não uma reprodução da planilha.
 *
 * Isso não afeta o veredito: o resultado de uma alegação vem da evidência, não
 * do código da regra. O código determina apenas a pergunta feita à fonte e a
 * ressalva impressa no laudo.
 */
const MAPA: Record<Categoria, Partial<Record<TipoAlegacao, CodigoRegra>>> = {
  'Programas públicos': {
    'Existência de programa': 'GOV-01',
    'Compatibilidade de finalidade': 'GOV-01',
    'Identidade/autoridade': 'GOV-02',
    'Procedimento/cobrança': 'GOV-03',
  },
  Saúde: {
    'Registro/regularização': 'SAU-01',
    'Identidade/autoridade': 'SAU-01',
    'Procedimento/cobrança': 'SAU-02',
    'Compatibilidade de finalidade': 'SAU-03',
  },
  Investimentos: {
    'Autorização/registro': 'INV-01',
    'Compatibilidade de finalidade': 'INV-02',
    'Alerta/suspensão': 'INV-03',
    'Registro/regularização': 'INV-01',
  },
  Jornada: {},
  /**
   * Vazio de propósito: em caso de comércio o veredito vem das regras OFR e
   * COM, que leem sinal estruturado, não alegação contra fonte oficial.
   */
  Comércio: {},
  /** Vazio e assim deve permanecer: toda alegação aqui sai como SEM-REGRA. */
  'Fora de escopo': {},
};

export function selecionarRegra(
  categoria: Categoria,
  tipo: TipoAlegacao,
): RegraDeAlegacao | null {
  const codigo = MAPA[categoria]?.[tipo];
  if (!codigo) return null;
  const regra = regraPorCodigo(codigo);
  return regra.forma === 'alegacao' ? regra : null;
}

export function regrasDeJornada(): readonly RegraDeJornada[] {
  return REGRAS_JORNADA;
}

export function regrasDeOferta(): readonly RegraDeJornada[] {
  return REGRAS_OFERTA;
}

export function regrasDeFornecedor(): readonly RegraDeJornada[] {
  return REGRAS_FORNECEDOR;
}
