/**
 * Classificação de gravidade e confiança — Manual §8.
 *
 * Toda decisão aqui é explícita e produz uma linha de justificativa. O motor
 * nunca devolve um nível sem dizer qual limite foi aplicado: é o que permite
 * revisar uma classificação sem reler o código.
 */
import { confianca as escalaConfianca, gravidade as escalaGravidade } from './escalas.ts';
import type {
  Agravantes,
  AchadoRegra,
  Classificacao,
  Confianca,
  Gravidade,
  TipoAlegacao,
} from './types.ts';

/**
 * Tipos de alegação cuja contradição atinge o núcleo do dano: identidade,
 * pagamento, autorização ou existência. Manual §8.2.
 *
 * Contradição nesses tipos vale Crítica — mas só na presença de um agravante,
 * isto é, de um mecanismo de dano concreto e presente no material. Sem
 * agravante, uma contradição de núcleo vale Alta.
 */
const TIPOS_DE_NUCLEO: ReadonlySet<TipoAlegacao> = new Set<TipoAlegacao>([
  'Existência de programa',
  'Identidade/autoridade',
  'Procedimento/cobrança',
  'Autorização/registro',
  'Alerta/suspensão',
  'Registro/regularização',
]);

/**
 * Tipos cuja contradição é séria mas interpretativa: dependem de leitura
 * técnica da promessa contra a documentação. Nunca chegam a Crítica sozinhos.
 */
const TIPOS_INTERPRETATIVOS: ReadonlySet<TipoAlegacao> = new Set<TipoAlegacao>([
  'Compatibilidade de finalidade',
]);

export function temAgravante(a: Agravantes): boolean {
  return (
    a.cobrancaConcreta ||
    a.coletaDadosSensiveis ||
    a.identidadePublicaUsada ||
    a.atoOficialRestritivo ||
    a.dominioIncompativel ||
    a.riscoSanitario
  );
}

export function agravantesAtivos(a: Agravantes): string[] {
  const rotulos: Array<[keyof Agravantes, string]> = [
    ['cobrancaConcreta', 'cobrança concreta identificada'],
    ['coletaDadosSensiveis', 'coleta de dados sensíveis'],
    ['identidadePublicaUsada', 'identidade pública ou marca personificada'],
    ['atoOficialRestritivo', 'ato oficial restritivo'],
    ['dominioIncompativel', 'domínio incompatível com a entidade'],
    ['riscoSanitario', 'risco sanitário'],
  ];
  return rotulos.filter(([k]) => a[k]).map(([, rotulo]) => rotulo);
}

/**
 * Gravidade que uma única contradição sustenta, antes de qualquer teto de
 * confiança. Usada pelas regras ao montar um AchadoRegra.
 */
export function gravidadeCandidata(tipo: TipoAlegacao, agravantes: Agravantes): Gravidade {
  if (TIPOS_DE_NUCLEO.has(tipo)) {
    return temAgravante(agravantes) ? 'Crítica' : 'Alta';
  }
  if (TIPOS_INTERPRETATIVOS.has(tipo)) {
    return 'Alta';
  }
  return 'Atenção';
}

/**
 * Manual §8.4. As seis regras de combinação, aplicadas nesta ordem:
 *
 *  1. O nível é a maior gravidade candidata entre as alegações CONTRADITAS.
 *  2. "Não verificada" e "Dados insuficientes" nunca somam para Alta ou Crítica.
 *  3. Sem nenhuma contradita, o máximo possível é Atenção.
 *  4. Sinal apenas contextual, isolado, no máximo Atenção.
 *  5. Crítica exige confiança Alta.
 *  6. Confiança Baixa nunca passa de Atenção.
 */
export function classificar(achados: readonly AchadoRegra[]): Classificacao {
  const justificativa: string[] = [];

  const contraditas = achados.filter(
    (a) => a.resultado === 'Contradita' && !a.contextualApenas,
  );
  const naoResolvidas = achados.filter(
    (a) => a.resultado === 'Não verificada' || a.resultado === 'Dados insuficientes',
  );
  const contextuais = achados.filter((a) => a.contextualApenas);

  if (contraditas.length === 0) {
    // Regras 2, 3 e 4.
    const nivel: Gravidade = contextuais.length > 0 ? 'Atenção' : 'Informativa';
    const conf = maiorConfianca(achados);
    justificativa.push(
      contextuais.length > 0
        ? `Nenhuma alegação contradita; ${contextuais.length} sinal(is) apenas contextual(is) — teto de Atenção (regras 3 e 4).`
        : 'Nenhuma alegação contradita na consulta realizada — Informativa (regra 3).',
    );
    if (naoResolvidas.length > 0) {
      justificativa.push(
        `${naoResolvidas.length} alegação(ões) sem evidência suficiente; não somam para o nível (regra 2).`,
      );
    }
    return {
      nivel,
      confianca: conf,
      emiteAlerta: false,
      determinadoPor: contextuais.map((c) => c.regra),
      justificativa,
    };
  }

  // Regra 1.
  let nivel = escalaGravidade.maiorDe(
    contraditas.map((c) => c.gravidadeCandidata),
    'Atenção',
  ) as Gravidade;
  const confMax = maiorConfianca(contraditas);
  justificativa.push(
    `Maior gravidade candidata entre ${contraditas.length} contradita(s): ${nivel} (regra 1).`,
  );

  // Regra 5.
  if (nivel === 'Crítica' && confMax !== 'Alta') {
    nivel = 'Alta';
    justificativa.push(`Crítica exige confiança Alta; confiança máxima é ${confMax} — rebaixado para Alta (regra 5).`);
  }

  // Regra 6.
  if (escalaGravidade.aoMenos(nivel, 'Alta') && confMax === 'Baixa') {
    nivel = 'Atenção';
    justificativa.push('Confiança Baixa não passa de Atenção (regra 6).');
  }

  if (naoResolvidas.length > 0) {
    justificativa.push(
      `${naoResolvidas.length} alegação(ões) sem evidência suficiente; não somam para o nível (regra 2).`,
    );
  }

  const determinadoPor = contraditas
    .filter((c) => c.gravidadeCandidata === nivel || escalaGravidade.aoMenos(c.gravidadeCandidata, nivel))
    .map((c) => c.regra);

  return {
    nivel,
    confianca: confMax,
    emiteAlerta: escalaGravidade.aoMenos(nivel, 'Alta'),
    determinadoPor: determinadoPor.length > 0 ? determinadoPor : contraditas.map((c) => c.regra),
    justificativa,
  };
}

function maiorConfianca(achados: readonly AchadoRegra[]): Confianca {
  if (achados.length === 0) return 'Baixa';
  return escalaConfianca.maiorDe(
    achados.map((a) => a.confianca),
    'Baixa',
  ) as Confianca;
}
