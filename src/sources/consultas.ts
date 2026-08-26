/**
 * Consultas de enriquecimento: domínio e CNPJ.
 *
 * Estas NÃO são regras. Elas não respondem a uma alegação e, por decisão de
 * projeto, não podem elevar gravidade sozinhas — domínio novo e CNPJ recente
 * são compatíveis com negócio honesto começando, e tratar idade como culpa é
 * a forma mais rápida de encher o produto de falso positivo.
 *
 * O que elas fazem é outra coisa, e mais valiosa: transformam campo digitado
 * à mão em fato verificado com fonte e data. Hoje `agravantes.dominioIncompativel`
 * é um booleano que alguém marcou lendo o anúncio. Depois disto, passa a ser
 * uma comparação entre o titular registrado do domínio e a entidade que o
 * material invoca — com URL e data de acesso no laudo.
 *
 * Efeito colateral que importa mais que o principal: com CNPJ resolvido, a
 * J-02 deixa de comparar duas strings e passa a comparar a razão social real
 * do favorecido com o vendedor declarado.
 */

/** Estado de uma consulta. As quatro formas de "não sei" são distintas. */
export type Consulta<T> =
  | { status: 'ok'; dados: T; fonte: string; url: string; dataAcesso: string }
  /** A fonte respondeu e não existe registro. Fato negativo. */
  | { status: 'nada_localizado'; fonte: string; url: string; dataAcesso: string; detalhe: string }
  /** Falta dado no material para montar a consulta. */
  | { status: 'dados_insuficientes'; faltando: string[] }
  /** Fonte fora do ar, bloqueada, sem suporte ao formato ou fora de escopo. */
  | { status: 'indisponivel'; fonte: string; motivo: string };

export interface InfoDominio {
  dominio: string;
  /** ISO 8601, quando a fonte informa. */
  criadoEm?: string;
  atualizadoEm?: string;
  expiraEm?: string;
  idadeDias?: number;
  /** Nome do titular, quando público. Em muitos TLDs vem redigido por LGPD/GDPR. */
  titular?: string;
  /**
   * Identificador do titular. Em .br é o CNPJ, publicado inteiro. CPF de
   * pessoa física vem mascarado pelo registro e por isso NÃO entra aqui:
   * documento que não dá para consultar não é documento.
   */
  titularDocumento?: string;
  /**
   * Natureza do titular, quando a fonte a revela.
   *
   * Existe porque `titularDocumento` vazio tinha dois significados muito
   * diferentes — "o registro não publica" e "o titular é pessoa física, e o
   * CPF vem mascarado". O segundo é informação para o laudo; o primeiro é
   * limitação. `indeterminado` é o padrão honesto para tudo que não é .br.
   */
  tipoTitular?: 'pessoa_juridica' | 'pessoa_fisica' | 'indeterminado';
  /**
   * true quando um domínio `.br` volta com titular nomeado e SEM `publicIds`.
   *
   * O registro.br sempre publica o documento do titular para `.br` — quando ele
   * some, a fonte degradou, não o registro. Medido em 25/08/2026: as duas ou
   * três primeiras consultas de um IP trazem `publicIds` e as seguintes não.
   *
   * Sem esta marca, "a fonte parou de responder o documento" fica idêntico a
   * "o titular não tem documento", e a conferência desaparece do laudo em
   * silêncio — o modo de falha que este projeto existe para não ter.
   */
  titularDocumentoOmitido?: boolean;
  registrador?: string;
  servidoresNome: string[];
  status: string[];
  /** true quando a fonte devolveu o titular, mas redigido por privacidade. */
  titularRedigido: boolean;
  /**
   * true quando a resposta não traz entidade de titular NENHUMA.
   *
   * Não é falha nem privacidade: é a arquitetura do registro. `.com` e `.net`
   * são registries "thin" — a Verisign não guarda dados do titular, quem
   * guarda é o registrador. O RDAP do registry responde 200, completo e
   * correto, simplesmente sem titular.
   *
   * Consequência para o produto: a checagem de titular incompatível é, na
   * prática, só para `.br`. Precisa estar explícito ou alguém vai acreditar
   * que ela cobre todo domínio.
   */
  titularAusenteNaFonte: boolean;
}

export interface InfoCnpj {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia?: string;
  situacaoCadastral?: string;
  /** true só quando a fonte diz explicitamente que está ativa. */
  ativa?: boolean;
  dataSituacao?: string;
  aberturaEm?: string;
  idadeDias?: number;
  naturezaJuridica?: string;
  cnaePrincipal?: { codigo: string; descricao: string };
  municipio?: string;
  uf?: string;
  capitalSocial?: number;
  socios: string[];
}

export interface ConsultaDominio {
  readonly nome: string;
  consultar(dominio: string): Promise<Consulta<InfoDominio>>;
}

export interface ConsultaCnpj {
  readonly nome: string;
  consultar(cnpj: string): Promise<Consulta<InfoCnpj>>;
}

export interface Consultas {
  dominio?: ConsultaDominio;
  cnpj?: ConsultaCnpj;
  /** Leitor da página de destino do anúncio. Alimenta as regras OFR e COM. */
  destino?: import('./destino.ts').ConsultaDestino;
}

// ─────────────────────────────────────────────── utilidades de data

export function diasEntre(inicio: string, agora: Date): number | undefined {
  const t = Date.parse(inicio);
  if (Number.isNaN(t)) return undefined;
  return Math.floor((agora.getTime() - t) / 86_400_000);
}

/** "23 dias" / "1 ano e 2 meses" — para texto de laudo, não para cálculo. */
export function descreverIdade(dias: number): string {
  if (dias < 0) return 'data futura';
  if (dias < 31) return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  const meses = Math.floor(dias / 30.44);
  if (meses < 24) return `${meses} ${meses === 1 ? 'mês' : 'meses'}`;
  return `${Math.floor(dias / 365.25)} anos`;
}
