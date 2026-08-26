/**
 * Regras GOV, SAU e INV — Manual §7.1 a §7.3.
 *
 * As nove regras têm a mesma mecânica: pergunte à fonte, traduza a relação da
 * evidência em resultado da alegação. O que varia é a pergunta, a fonte e a
 * ressalva de interpretação. Por isso são construídas por fábrica: a lógica de
 * tradução fica em um lugar só, e é ela que carrega o controle de falso
 * positivo.
 */
import { confiancaDeForca, forcaFonte as escalaForca } from '../domain/escalas.ts';
import { gravidadeCandidata } from '../domain/classificacao.ts';
import type { SourceAdapter } from '../sources/adapter.ts';
import type {
  AchadoRegra,
  AlegacaoExtraida,
  CasoExtraido,
  Categoria,
  CodigoRegra,
  Evidencia,
  ForcaFonte,
  TipoAlegacao,
} from '../domain/types.ts';
import type { RegraDeAlegacao } from './tipos.ts';

interface DefRegra {
  codigo: CodigoRegra;
  categoria: Categoria;
  pergunta: string;
  cuidado: string;
  tipos: readonly TipoAlegacao[];
  /** Campos do caso sem os quais a consulta não pode ser montada. */
  camposNecessarios: readonly (keyof CasoExtraido)[];
}

function criar(def: DefRegra): RegraDeAlegacao {
  return {
    forma: 'alegacao',
    codigo: def.codigo,
    categoria: def.categoria,
    pergunta: def.pergunta,
    cuidado: def.cuidado,
    tipos: def.tipos,

    async avaliar(caso, alegacao, fontes): Promise<AchadoRegra> {
      const faltando = def.camposNecessarios.filter((campo) => vazio(caso[campo]));
      if (faltando.length > 0) {
        return achado(def, alegacao, {
          resultado: 'Dados insuficientes',
          confianca: 'Baixa',
          gravidadeCandidata: 'Informativa',
          achado: `Para conferir isso eu preciso de: ${faltando.join(', ')}.`,
          evidencias: [],
          limitacao: `Consulta não realizada — campos ausentes no material: ${faltando.join(', ')}.`,
        });
      }

      const resposta = await fontes.consultar({ regra: def.codigo, caso, alegacao });

      if (resposta.status === 'dados_insuficientes') {
        return achado(def, alegacao, {
          resultado: 'Dados insuficientes',
          confianca: 'Baixa',
          gravidadeCandidata: 'Informativa',
          achado: `Para conferir isso eu preciso de: ${resposta.faltando.join(', ')}.`,
          evidencias: [],
          limitacao: `Consulta incompleta — faltando: ${resposta.faltando.join(', ')}.`,
        });
      }

      if (resposta.status === 'indisponivel') {
        // Fonte fora do ar nunca vira alerta. Manual §8.1.
        return achado(def, alegacao, {
          resultado: 'Não verificada',
          confianca: 'Baixa',
          gravidadeCandidata: 'Informativa',
          achado: 'Não consegui consultar a fonte desta verificação.',
          evidencias: [],
          limitacao: `Fonte indisponível (${resposta.motivo}). Não encontrar não significa que seja falso.`,
        });
      }

      if (resposta.status === 'nada_localizado') {
        return achado(def, alegacao, {
          resultado: 'Não verificada',
          confianca: 'Baixa',
          gravidadeCandidata: 'Informativa',
          achado: 'Não encontrei confirmação para esta afirmação.',
          evidencias: [],
          limitacao:
            resposta.detalhe ??
            'Nada localizado na consulta. Não encontrar não significa que seja falso.',
        });
      }

      return traduzir(def, alegacao, caso, resposta.evidencias);
    },
  };
}

/**
 * Tradução de evidência em resultado. É aqui que mora o controle de falso
 * positivo: contradição só existe se alguma fonte contradiz de fato, e a
 * confiança nunca é maior que a força da fonte que sustenta a conclusão.
 */
function traduzir(
  def: DefRegra,
  alegacao: AlegacaoExtraida,
  caso: CasoExtraido,
  evidencias: Evidencia[],
): AchadoRegra {
  const contradizem = evidencias.filter((e) => e.relacao === 'Contradiz');
  const sustentam = evidencias.filter((e) => e.relacao === 'Sustenta');
  const contextualizam = evidencias.filter((e) => e.relacao === 'Contextualiza');

  if (contradizem.length > 0) {
    const forca = maiorForca(contradizem);
    const conf = confiancaDeForca(forca);
    return achado(def, alegacao, {
      resultado: 'Contradita',
      confianca: conf,
      gravidadeCandidata: gravidadeCandidata(alegacao.tipo, caso.agravantes),
      achado: contradizem[0]!.achadoObjetivo,
      evidencias: contradizem,
    });
  }

  if (sustentam.length > 0) {
    const forca = maiorForca(sustentam);
    return achado(def, alegacao, {
      resultado: 'Confirmada',
      confianca: confiancaDeForca(forca),
      gravidadeCandidata: 'Informativa',
      achado: sustentam[0]!.achadoObjetivo,
      evidencias: sustentam,
    });
  }

  if (contextualizam.length > 0) {
    // Manual §8.4 regra 4: sinal contextual isolado no máximo Atenção.
    return achado(def, alegacao, {
      resultado: 'Não verificada',
      confianca: 'Baixa',
      gravidadeCandidata: 'Atenção',
      achado: contextualizam[0]!.achadoObjetivo,
      evidencias: contextualizam,
      contextualApenas: true,
      limitacao:
        'Só encontrei sinal de contexto, sem fonte que confirme ou contradiga diretamente.',
    });
  }

  return achado(def, alegacao, {
    resultado: 'Não verificada',
    confianca: 'Baixa',
    gravidadeCandidata: 'Informativa',
    achado: 'Não encontrei confirmação para esta afirmação.',
    evidencias: [],
    limitacao: 'Consulta realizada sem evidência utilizável.',
  });
}

function achado(
  def: DefRegra,
  alegacao: AlegacaoExtraida,
  parcial: Omit<AchadoRegra, 'regra' | 'alegacaoId' | 'tipoAlegacao' | 'cuidado'>,
): AchadoRegra {
  return {
    regra: def.codigo,
    alegacaoId: alegacao.id,
    tipoAlegacao: alegacao.tipo,
    cuidado: def.cuidado,
    ...parcial,
  };
}

function maiorForca(evidencias: Evidencia[]): ForcaFonte {
  return escalaForca.maiorDe(
    evidencias.map((e) => e.forca),
    'Insuficiente',
  ) as ForcaFonte;
}

function vazio(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === 'string') return v.trim().length === 0;
  return false;
}

// ─────────────────────────────────────────────── as nove regras

export const REGRAS_REGULATORIAS: readonly RegraDeAlegacao[] = [
  criar({
    codigo: 'GOV-01',
    categoria: 'Programas públicos',
    pergunta: 'O programa ou benefício anunciado existe em fonte oficial?',
    cuidado:
      'Ausência na busca não prova inexistência. Testar variações do nome e a esfera correta de governo.',
    tipos: ['Existência de programa', 'Compatibilidade de finalidade'],
    camposNecessarios: ['textoPromessa'],
  }),
  criar({
    codigo: 'GOV-02',
    categoria: 'Programas públicos',
    pergunta: 'Domínio, conta e anunciante correspondem ao órgão oficialmente identificado?',
    cuidado:
      'Empresa privada pode prestar serviço público legitimamente. O problema é se apresentar como o órgão.',
    tipos: ['Identidade/autoridade'],
    camposNecessarios: ['entidadeMencionada'],
  }),
  criar({
    codigo: 'GOV-03',
    categoria: 'Programas públicos',
    pergunta: 'A cobrança e a coleta de dados correspondem ao procedimento oficial?',
    cuidado:
      'Taxa pode existir em serviço público. Verificar o procedimento específico, não assumir gratuidade.',
    tipos: ['Procedimento/cobrança'],
    camposNecessarios: ['textoPromessa'],
  }),
  criar({
    codigo: 'SAU-01',
    categoria: 'Saúde',
    pergunta: 'O produto, registro ou empresa é localizado nas consultas aplicáveis?',
    cuidado:
      '"Não localizado" não significa ilegal. Algumas categorias são notificadas ou dispensadas de registro.',
    tipos: ['Registro/regularização', 'Identidade/autoridade'],
    camposNecessarios: ['textoPromessa'],
  }),
  criar({
    codigo: 'SAU-02',
    categoria: 'Saúde',
    pergunta: 'Qual é a situação regulatória do produto ou da empresa?',
    cuidado:
      'Confirmar se o número exibido pertence ao mesmo produto anunciado — número de outro produto é o achado mais frequente.',
    tipos: ['Procedimento/cobrança'],
    camposNecessarios: ['textoPromessa'],
  }),
  criar({
    codigo: 'SAU-03',
    categoria: 'Saúde',
    pergunta: 'A finalidade anunciada é compatível com a categoria e a documentação encontrada?',
    cuidado:
      'Eficácia exige análise técnica. Limitar-se à incompatibilidade entre categoria e promessa, sem discutir se o produto funciona.',
    tipos: ['Compatibilidade de finalidade'],
    camposNecessarios: ['textoPromessa'],
  }),
  criar({
    codigo: 'INV-01',
    categoria: 'Investimentos',
    pergunta: 'A empresa ou pessoa aparece nos cadastros aplicáveis?',
    cuidado:
      'Não toda atividade financeira é da mesma competência regulatória. Identificar o regime antes de concluir ausência.',
    tipos: ['Autorização/registro'],
    camposNecessarios: ['textoPromessa'],
  }),
  criar({
    codigo: 'INV-02',
    categoria: 'Investimentos',
    pergunta: 'A atividade anunciada corresponde à autorização encontrada?',
    cuidado:
      'CNPJ ativo não é autorização para ofertar investimento. Essa confusão é explorada de propósito.',
    tipos: ['Compatibilidade de finalidade'],
    camposNecessarios: ['textoPromessa'],
  }),
  criar({
    codigo: 'INV-03',
    categoria: 'Investimentos',
    pergunta: 'Há alerta, ato ou determinação de suspensão relacionada à entidade?',
    cuidado:
      'Conferir se o alerta se refere à mesma entidade e continua válido. Homonímia gera falso positivo grave.',
    tipos: ['Alerta/suspensão'],
    camposNecessarios: ['textoPromessa'],
  }),
];
