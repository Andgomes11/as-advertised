/**
 * Modelo de domínio do motor de confiança.
 *
 * Referência: Manual de Atendimento v1.0, seções 6 (extração), 7 (regras),
 * 8 (classificação). Os nomes dos tipos são os mesmos usados no manual e na
 * planilha de validação — de propósito. Se um nome mudar aqui, muda lá.
 */

// ─────────────────────────────────────────────── escalas

/** Manual §8.2 */
export const GRAVIDADES = ['Informativa', 'Atenção', 'Alta', 'Crítica'] as const;
export type Gravidade = (typeof GRAVIDADES)[number];

/** Manual §8.3 */
export const CONFIANCAS = ['Baixa', 'Média', 'Alta'] as const;
export type Confianca = (typeof CONFIANCAS)[number];

/** Manual §8.1 */
export const RESULTADOS = [
  'Confirmada',
  'Contradita',
  'Não verificada',
  'Dados insuficientes',
] as const;
export type ResultadoAlegacao = (typeof RESULTADOS)[number];

export const FORCAS_FONTE = ['Insuficiente', 'Baixa', 'Média', 'Alta'] as const;
export type ForcaFonte = (typeof FORCAS_FONTE)[number];

export type RelacaoEvidencia = 'Sustenta' | 'Contradiz' | 'Contextualiza';

// ─────────────────────────────────────────────── categorias e regras

export type Categoria =
  | 'Programas públicos'
  | 'Saúde'
  | 'Investimentos'
  | 'Jornada'
  | 'Comércio'
  /**
   * Saída de primeira classe da triagem, não um balde de sobras.
   *
   * Os três primeiros anúncios reais deste projeto foram educação, imigração e
   * varejo, e nenhum cabia nas categorias que a planilha treinou. Sem esta
   * opção, o extrator encaixa no rótulo mais próximo e o motor responde com
   * confiança uma pergunta que ninguém fez — que é pior que admitir o limite.
   */
  | 'Fora de escopo';

export const CODIGOS_REGRA = [
  'GOV-01',
  'GOV-02',
  'GOV-03',
  'SAU-01',
  'SAU-02',
  'SAU-03',
  'INV-01',
  'INV-02',
  'INV-03',
  'J-01',
  'J-02',
  'J-03',
  'J-04',
  'J-05',
  'OFR-01',
  'OFR-02',
  'OFR-03',
  'OFR-04',
  'COM-01',
  // 'COM-02' foi removida: media 82% de disparo em loja legítima. Virou
  // evidência de contexto em engine/enriquecer.ts.
  'COM-03',
  /**
   * Não é regra: é o carimbo do caso sem regra aplicável. Existe para o laudo
   * não atribuir a uma regra real um veredito que ela não deu.
   */
  'SEM-REGRA',
] as const;
export type CodigoRegra = (typeof CODIGOS_REGRA)[number];

/** Tipos de alegação usados na planilha de validação. */
export type TipoAlegacao =
  | 'Existência de programa'
  | 'Identidade/autoridade'
  | 'Procedimento/cobrança'
  | 'Registro/regularização'
  | 'Compatibilidade de finalidade'
  | 'Autorização/registro'
  | 'Alerta/suspensão'
  | 'Jornada'
  | 'Oferta'
  | 'Fornecedor';

// ─────────────────────────────────────────────── entrada

/**
 * Saída do passo de extração (Manual §6). O extrator ainda não existe: por
 * enquanto este objeto é montado pelo fixture a partir da planilha.
 *
 * Nada aqui é texto livre que o motor interprete. Tudo que o motor decide
 * vem de campo estruturado — se um sinal só existe em prosa, ele tem que
 * virar campo antes de influenciar uma conclusão.
 */
export interface CasoExtraido {
  id: string;
  categoria: Categoria;
  plataforma?: string;
  /** Promessa central do anúncio, como a pessoa a leu. */
  textoPromessa?: string;
  /** Órgão, marca ou pessoa que o material invoca. */
  entidadeMencionada?: string;
  /** Quem efetivamente anuncia, quando identificável. */
  anunciante?: string;
  dominio?: string;
  urlInicial?: string;
  urlFinal?: string;
  alegacoes: AlegacaoExtraida[];
  /** Agravantes observados no material (Manual §8.2). */
  agravantes: Agravantes;
  /** Sinais estruturados da negociação, quando houver (Manual §7.5). */
  jornada?: SinaisJornada;
  /** Anúncio versus página de destino. Regras OFR. */
  oferta?: SinaisOferta;
  /** Identificação e regularidade de quem vende. Regras COM. */
  fornecedor?: SinaisFornecedor;
}

/**
 * Sinais de oferta — regras OFR.
 *
 * Existem porque publicidade enganosa não se pega alegação por alegação. No
 * anúncio que originou estas regras, "50 itens", "R$ 17,90" e "44% OFF" eram
 * todos verdadeiros isoladamente: o kit de 50 itens existe, o preço de R$ 17,90
 * existe. A enganação está em juntá-los, e em omitir o "a partir de" que a
 * própria página de destino escreve. CDC art. 37 §1º e §3º.
 *
 * Por isso a comparação aqui não é alegação contra fonte oficial, e sim
 * criativo contra destino — dois artefatos que a pessoa já tem em mãos.
 */
export interface SinaisOferta {
  /** Preço em destaque no criativo. */
  precoAnunciado?: number;
  /** Preço riscado ("de R$ X") no criativo. */
  ancoraAnunciada?: number;
  /** O criativo qualifica o preço como piso ("a partir de", "por apenas X o menor")? */
  indicaFaixa?: boolean;
  /** Atributo em destaque no criativo, ex.: "50 itens", "12 meses", "frete grátis". */
  atributoDestaque?: string;
  /** O que a página de destino mostra. Preenchido pelo enriquecimento. */
  destino?: DestinoVerificado;
}

/**
 * Leitura da página de destino. Toda evidência OFR sai daqui, então `url` e
 * `dataAcesso` são obrigatórios: sem eles o laudo não é rastreável.
 */
export interface DestinoVerificado {
  url: string;
  dataAcesso: string;
  /** Faixa de preço quando o produto tem variações. */
  precoMinimo?: number;
  precoMaximo?: number;
  /** Preço da variação que corresponde ao atributo destacado no criativo. */
  precoDoAtributo?: number;
  /** Preço de referência publicado no destino, para conferir a âncora. */
  ancora?: number;
  /** null = não foi possível checar; false = a oferta anunciada não existe lá. */
  ofertaLocalizada?: boolean | null;
}

/**
 * Sinais de fornecedor — regras COM.
 *
 * A idade do domínio não entra aqui de propósito: `engine/enriquecer.ts` já a
 * trata como contexto, e transformá-la em regra a transformaria em culpa.
 * Domínio novo é compatível com negócio honesto começando.
 */
export interface SinaisFornecedor {
  /** Vendedor como se apresenta no anúncio e no site. */
  vendedorDeclarado?: string;
  /** CNPJ (ou CPF) publicado no site — Decreto 7.962/2013, art. 2º, I. */
  documentoPublicado?: string;
  /** null = não foi possível abrir a página; false = página aberta, sem documento. */
  documentoPublicadoEncontrado?: boolean | null;
  /** URL e data da conferência acima. */
  paginaConferida?: { url: string; dataAcesso: string };
  /** Canal de contato divulgado no anúncio e o divulgado no site. */
  contatoNoAnuncio?: string;
  contatoNoSite?: string;
}

export interface AlegacaoExtraida {
  id: string;
  ordem: number;
  /** Transcrição literal ou paráfrase fiel. */
  texto: string;
  tipo: TipoAlegacao;
  entidade?: string;
}

/**
 * Agravantes que permitem escalar uma contradição de Alta para Crítica.
 *
 * Manual §8.2: Crítica exige "contradição envolvendo identidade de órgão ou
 * marca, pagamento, autorização ou programa inexistente". Na prática, o tipo
 * da alegação diz *o que* foi contradito; os agravantes dizem se existe um
 * mecanismo de dano concreto e presente.
 */
export interface Agravantes {
  /** Valor, Pix, boleto ou taxa identificados no material. */
  cobrancaConcreta: boolean;
  /** CPF, documento, dados bancários ou de saúde sendo pedidos. */
  coletaDadosSensiveis: boolean;
  /** Identidade de órgão público ou marca sendo personificada. */
  identidadePublicaUsada: boolean;
  /** Ato oficial restritivo: apreensão, proibição, suspensão, multa. */
  atoOficialRestritivo: boolean;
  /** Domínio incompatível com a entidade invocada. */
  dominioIncompativel: boolean;
  /** Risco à saúde: via de administração incompatível, uso injetável, produto sem registro em uso humano. */
  riscoSanitario: boolean;
}

export const SEM_AGRAVANTES: Agravantes = {
  cobrancaConcreta: false,
  coletaDadosSensiveis: false,
  identidadePublicaUsada: false,
  atoOficialRestritivo: false,
  dominioIncompativel: false,
  riscoSanitario: false,
};

/** Manual §7.5 — regras J. Estruturado, não prosa. */
export interface SinaisJornada {
  pedidoDeSaida?: {
    ocorreu: boolean;
    canalDestino?: string;
    justificativaAlegada?: string;
  };
  pagamento?: {
    favorecido?: string;
    vendedorDeclarado?: string;
    meio?: string;
    valor?: string;
    /**
     * Documento do favorecido quando o material o traz — chave Pix do tipo
     * CNPJ/CPF, boleto, comprovante. Preenchido pela extração.
     */
    favorecidoDocumento?: string;
    /** Preenchido pelo enriquecimento a partir do documento acima. */
    favorecidoVerificado?: FavorecidoVerificado;
  };
  taxaDeLiberacao?: {
    ocorreu: boolean;
    finalidadeAlegada?: string;
    valor?: string;
  };
  credencial?: {
    pediuCodigo?: boolean;
    pediuSenha?: boolean;
    pediuInstalacao?: boolean;
    pediuAcessoRemoto?: boolean;
  };
  documento?: {
    tipo?: string;
    /** null = não foi possível checar; false = não confere na origem. */
    conferivelNaOrigem?: boolean | null;
  };
}

/**
 * Identificação do favorecido conferida no cadastro público, preenchida pelo
 * passo de enriquecimento (engine/enriquecer.ts).
 *
 * Existe para tirar a J-02 da comparação de strings. "MP*COMERCIO DIGITAL"
 * versus "Loja do João" é indistinguível de fraude quando só se compara texto;
 * com o CNPJ resolvido, compara-se razão social e nome fantasia reais.
 */
export interface FavorecidoVerificado {
  documento: string;
  tipo: 'cnpj' | 'cpf' | 'desconhecido';
  /** Só para CNPJ resolvido. */
  razaoSocial?: string;
  nomeFantasia?: string;
  situacaoCadastral?: string;
  /** Motivo, quando não foi possível resolver. Vai para a limitação do laudo. */
  naoResolvido?: string;
}

// ─────────────────────────────────────────────── evidência e achado

export interface Evidencia {
  fonte: string;
  forca: ForcaFonte;
  relacao: RelacaoEvidencia;
  /** O que a fonte mostra, em uma frase, sem adjetivo. */
  achadoObjetivo: string;
  url?: string;
  dataAcesso?: string;
}

/** Resultado da aplicação de uma regra a uma alegação. */
export interface AchadoRegra {
  regra: CodigoRegra;
  alegacaoId?: string;
  tipoAlegacao: TipoAlegacao;
  resultado: ResultadoAlegacao;
  confianca: Confianca;
  /** Gravidade que esta contradição isolada sustenta. */
  gravidadeCandidata: Gravidade;
  /** Uma linha, linguagem do manual §10.3. */
  achado: string;
  evidencias: Evidencia[];
  /** Ressalva de interpretação obrigatória da regra (Manual §7). */
  cuidado: string;
  /** O que não foi possível verificar. Vai para o laudo. */
  limitacao?: string;
  /** true quando o achado é só sinal de contexto — nunca soma para Alta. */
  contextualApenas?: boolean;
}

export interface Classificacao {
  nivel: Gravidade;
  confianca: Confianca;
  /** Decisão binária que o produto realmente toma: interromper ou não. */
  emiteAlerta: boolean;
  /** Regras que determinaram o nível. */
  determinadoPor: CodigoRegra[];
  /** Trilha auditável de cada limite aplicado. */
  justificativa: string[];
}

export interface Analise {
  casoId: string;
  categoria: Categoria;
  achados: AchadoRegra[];
  classificacao: Classificacao;
  /** Toda evidência tem URL e data? Manual: laudo não sai sem isso. */
  evidenciaRastreavel: boolean;
  limitacoes: string[];
  cuidados: string[];
}
