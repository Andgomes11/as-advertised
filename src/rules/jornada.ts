/**
 * Regras J — Manual §7.5.
 *
 * São as regras mais baratas do produto e provavelmente as mais úteis: não
 * consultam fonte nenhuma. A incoerência está dentro do próprio pedido — o
 * favorecido do Pix não é o vendedor, existe taxa para liberar algo já pago,
 * alguém pede um código de autenticação. Rodam offline, em milissegundos, e
 * cobrem marketplace e WhatsApp, que o motor regulatório não alcança.
 *
 * Status: proposta v1. Revisar depois dos dez primeiros casos reais.
 */
import type { AchadoRegra, CasoExtraido, Evidencia } from '../domain/types.ts';
import type { RegraDeJornada } from './tipos.ts';

/** Evidência cuja fonte é o material que a pessoa enviou. */
export const FONTE_MATERIAL = 'Material enviado pelo usuário';

function evidenciaDoMaterial(achadoObjetivo: string): Evidencia {
  return {
    fonte: FONTE_MATERIAL,
    forca: 'Alta',
    relacao: 'Contradiz',
    achadoObjetivo,
  };
}

const J01: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'J-01',
  categoria: 'Jornada',
  pergunta: 'A negociação está sendo levada para fora da plataforma?',
  cuidado:
    'Combinar por fora não é ilícito e acontece em negócios legítimos. O sinal é a insistência com justificativa de desconto, agilidade ou taxa.',
  avaliar(caso) {
    const saida = caso.jornada?.pedidoDeSaida;
    if (!saida?.ocorreu) return null;
    const destino = saida.canalDestino ? ` para ${saida.canalDestino}` : '';
    const motivo = saida.justificativaAlegada
      ? ` com a justificativa de ${saida.justificativaAlegada}`
      : '';
    return {
      regra: 'J-01',
      tipoAlegacao: 'Jornada',
      resultado: 'Contradita',
      confianca: 'Média',
      gravidadeCandidata: 'Atenção',
      achado: `A negociação está sendo levada para fora da plataforma${destino}${motivo}.`,
      evidencias: [
        {
          fonte: FONTE_MATERIAL,
          forca: 'Média',
          relacao: 'Contextualiza',
          achadoObjetivo: `Pedido de saída da plataforma${destino}.`,
        },
      ],
      cuidado: this.cuidado,
      limitacao:
        'Sair da plataforma não prova má-fé; significa que você perde a proteção da plataforma se algo der errado.',
    };
  },
};

const J02: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'J-02',
  categoria: 'Jornada',
  pergunta: 'O favorecido do pagamento é o mesmo vendedor declarado?',
  cuidado:
    'Empresas usam intermediadores de pagamento legítimos. Divergência exige explicação, não é prova de fraude por si só.',
  avaliar(caso) {
    const pag = caso.jornada?.pagamento;
    if (!pag?.vendedorDeclarado) return null;

    const verificado = pag.favorecidoVerificado;
    const vendedor = pag.vendedorDeclarado;

    // Caminho forte: o documento do favorecido foi resolvido no cadastro
    // público. Compara-se contra razão social E nome fantasia, porque
    // "Loja do João" é nome fantasia de "JOAO SILVA COMERCIO LTDA" — bater
    // só na razão social produziria falso positivo em vendedor honesto.
    if (verificado?.razaoSocial) {
      const candidatos = [verificado.razaoSocial, verificado.nomeFantasia].filter(
        (n): n is string => Boolean(n),
      );
      if (candidatos.some((n) => mesmaEntidade(n, vendedor))) return null;

      const fantasia = verificado.nomeFantasia ? ` / "${verificado.nomeFantasia}"` : '';
      return {
        regra: 'J-02',
        tipoAlegacao: 'Jornada',
        resultado: 'Contradita',
        confianca: 'Alta',
        gravidadeCandidata: 'Crítica',
        achado:
          `O pagamento vai para o CNPJ ${verificado.documento}, registrado como ` +
          `"${verificado.razaoSocial}"${fantasia}, que não é o vendedor declarado ("${vendedor}").`,
        evidencias: [
          evidenciaDoMaterial(
            `Favorecido do pagamento: ${verificado.documento}. Vendedor declarado: ${vendedor}.`,
          ),
        ],
        cuidado: this.cuidado,
      };
    }

    // Favorecido é CPF mas o vendedor se apresenta como empresa. Sinal
    // próprio: não é divergência de nome, é divergência de natureza.
    if (verificado?.tipo === 'cpf') {
      return {
        regra: 'J-02',
        tipoAlegacao: 'Jornada',
        resultado: 'Contradita',
        confianca: 'Média',
        gravidadeCandidata: 'Alta',
        achado:
          `O pagamento vai para uma pessoa física (CPF), enquanto o vendedor se ` +
          `apresenta como "${vendedor}".`,
        evidencias: [
          evidenciaDoMaterial(
            `Favorecido identificado por CPF. Vendedor declarado: ${vendedor}.`,
          ),
        ],
        cuidado: this.cuidado,
        limitacao:
          'Não há consulta pública de CPF, então não foi possível conferir de quem é o documento. ' +
          'Autônomo e MEI recebem em CPF legitimamente.',
      };
    }

    // Caminho fraco: só nomes. Mantido porque a maior parte do material real
    // não traz documento, mas com confiança menor — comparação de string não
    // distingue intermediador de pagamento legítimo de favorecido estranho.
    if (!pag.favorecido) return null;
    if (mesmaEntidade(pag.favorecido, vendedor)) return null;
    return {
      regra: 'J-02',
      tipoAlegacao: 'Jornada',
      resultado: 'Contradita',
      confianca: 'Média',
      gravidadeCandidata: 'Crítica',
      achado: `O pagamento vai para "${pag.favorecido}", que não é o vendedor declarado ("${vendedor}").`,
      evidencias: [
        evidenciaDoMaterial(
          `Favorecido do pagamento: ${pag.favorecido}. Vendedor declarado: ${vendedor}.`,
        ),
      ],
      cuidado: this.cuidado,
      limitacao:
        'A comparação foi feita apenas entre os nomes escritos no material, sem documento. ' +
        'Intermediadores de pagamento aparecem com nome próprio no comprovante.',
    };
  },
};

const J03: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'J-03',
  categoria: 'Jornada',
  pergunta: 'Existe taxa para liberar algo que já deveria estar liberado?',
  cuidado:
    'Frete, imposto de importação e taxa de serviço existem. O sinal é a cobrança para "liberar" entrega, saque, prêmio, venda ou reembolso.',
  avaliar(caso) {
    const taxa = caso.jornada?.taxaDeLiberacao;
    if (!taxa?.ocorreu) return null;
    const fim = taxa.finalidadeAlegada ? ` para liberar ${taxa.finalidadeAlegada}` : '';
    const valor = taxa.valor ? ` (${taxa.valor})` : '';
    return {
      regra: 'J-03',
      tipoAlegacao: 'Jornada',
      resultado: 'Contradita',
      confianca: 'Alta',
      gravidadeCandidata: 'Crítica',
      achado: `Está sendo cobrada uma taxa${fim}${valor}. Liberação de valor, entrega ou prêmio não se paga por fora.`,
      evidencias: [evidenciaDoMaterial(`Cobrança de taxa de liberação${fim}${valor}.`)],
      cuidado: this.cuidado,
    };
  },
};

const J04: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'J-04',
  categoria: 'Jornada',
  pergunta: 'Estão pedindo código, senha, instalação ou acesso remoto?',
  cuidado:
    'Suporte legítimo nunca pede código de autenticação, senha ou instalação de programa de acesso remoto.',
  avaliar(caso) {
    const c = caso.jornada?.credencial;
    if (!c) return null;
    const pedidos: string[] = [];
    if (c.pediuCodigo) pedidos.push('código de autenticação');
    if (c.pediuSenha) pedidos.push('senha');
    if (c.pediuInstalacao) pedidos.push('instalação de aplicativo');
    if (c.pediuAcessoRemoto) pedidos.push('acesso remoto ao aparelho');
    if (pedidos.length === 0) return null;
    return {
      regra: 'J-04',
      tipoAlegacao: 'Jornada',
      resultado: 'Contradita',
      confianca: 'Alta',
      gravidadeCandidata: 'Crítica',
      achado: `Estão pedindo ${pedidos.join(', ')}. Nenhum atendimento legítimo pede isso.`,
      evidencias: [evidenciaDoMaterial(`Pedido de: ${pedidos.join(', ')}.`)],
      cuidado: this.cuidado,
    };
  },
};

const J05: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'J-05',
  categoria: 'Jornada',
  pergunta: 'O documento apresentado pode ser conferido na origem?',
  cuidado:
    'Não conseguir conferir não é o mesmo que documento falso. Conferir no app oficial correspondente antes de concluir.',
  avaliar(caso) {
    const doc = caso.jornada?.documento;
    if (!doc || doc.conferivelNaOrigem === undefined) return null;
    const tipo = doc.tipo ?? 'documento';

    if (doc.conferivelNaOrigem === false) {
      return {
        regra: 'J-05',
        tipoAlegacao: 'Jornada',
        resultado: 'Contradita',
        confianca: 'Alta',
        gravidadeCandidata: 'Alta',
        achado: `O ${tipo} apresentado não aparece no canal oficial correspondente.`,
        evidencias: [evidenciaDoMaterial(`${tipo} não localizado na origem.`)],
        cuidado: this.cuidado,
      };
    }

    if (doc.conferivelNaOrigem === null) {
      return {
        regra: 'J-05',
        tipoAlegacao: 'Jornada',
        resultado: 'Não verificada',
        confianca: 'Baixa',
        gravidadeCandidata: 'Informativa',
        achado: `Não consegui conferir o ${tipo} na origem.`,
        evidencias: [],
        cuidado: this.cuidado,
        limitacao: `Não foi possível checar o ${tipo} no canal oficial. Isso não significa que seja falso.`,
      };
    }

    return {
      regra: 'J-05',
      tipoAlegacao: 'Jornada',
      resultado: 'Confirmada',
      confianca: 'Alta',
      gravidadeCandidata: 'Informativa',
      achado: `O ${tipo} confere no canal oficial.`,
      evidencias: [
        {
          fonte: FONTE_MATERIAL,
          forca: 'Alta',
          relacao: 'Sustenta',
          achadoObjetivo: `${tipo} localizado na origem.`,
        },
      ],
      cuidado: this.cuidado,
    };
  },
};

export const REGRAS_JORNADA: readonly RegraDeJornada[] = [J01, J02, J03, J04, J05];

// ─────────────────────────────────────────────── comparação de entidades

const SUFIXOS = [
  'ltda',
  'me',
  'eireli',
  'sa',
  's a',
  'epp',
  'mei',
  'comercio',
  'servicos',
  'e servicos',
];

export function normalizarNome(nome: string): string {
  const base = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = base.split(' ').filter((t) => t.length > 0 && !SUFIXOS.includes(t));
  return tokens.join(' ');
}

/**
 * Duas grafias designam a mesma entidade? Conservador de propósito: em dúvida,
 * responde "sim" e a regra não dispara. Falso negativo aqui custa menos que
 * acusar um intermediador de pagamento legítimo.
 */
export function mesmaEntidade(a: string, b: string): boolean {
  const na = normalizarNome(a);
  const nb = normalizarNome(b);
  if (!na || !nb) return true;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;

  const ta = new Set(na.split(' '));
  const tb = new Set(nb.split(' '));
  const comuns = [...ta].filter((t) => tb.has(t) && t.length >= 3);
  const menor = Math.min(ta.size, tb.size);
  return menor > 0 && comuns.length / menor >= 0.5;
}
