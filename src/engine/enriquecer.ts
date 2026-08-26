/**
 * Passo de enriquecimento — roda ANTES das regras.
 *
 * Substitui campo marcado à mão por fato verificado com fonte e data. Duas
 * entregas concretas:
 *
 *  1. `agravantes.dominioIncompativel` deixa de ser um booleano que alguém
 *     marcou lendo o anúncio e passa a ser a comparação entre o titular
 *     registrado do domínio e a entidade que o material invoca.
 *  2. `jornada.pagamento.favorecidoVerificado` resolve o documento do
 *     favorecido no cadastro da Receita, o que muda a J-02 de comparação de
 *     strings para comparação com razão social e nome fantasia reais.
 *
 * Restrição de projeto, deliberada e testada: o enriquecimento NUNCA eleva
 * gravidade por conta própria. Domínio de 20 dias e CNPJ recente são
 * compatíveis com negócio honesto começando. Toda evidência produzida aqui
 * sai marcada como contextual, e um agravante só é ligado com prova positiva
 * de incompatibilidade — ausência de dado não liga nada.
 */
import type {
  Agravantes,
  CasoExtraido,
  Evidencia,
  FavorecidoVerificado,
} from '../domain/types.ts';
import { mesmaEntidade } from '../rules/jornada.ts';
import {
  descreverIdade,
  type Consultas,
  type InfoCnpj,
  type InfoDominio,
} from '../sources/consultas.ts';
import { classificarDocumento, formatarCnpj } from '../sources/documento.ts';
import type { DestinoVerificado, SinaisFornecedor, SinaisOferta } from '../domain/types.ts';

export interface Enriquecimento {
  caso: CasoExtraido;
  /** Evidência de contexto, sempre com fonte e data. Nunca eleva gravidade. */
  evidencias: Evidencia[];
  /** O que não foi possível verificar. Vai literalmente para o laudo. */
  limitacoes: string[];
  dominio?: InfoDominio;
  favorecido?: InfoCnpj;
}

/** Abaixo disto o domínio é "muito recente". Contexto, nunca culpa. */
const DIAS_MUITO_RECENTE = 30;
const DIAS_RECENTE = 180;

export async function enriquecer(
  caso: CasoExtraido,
  consultas: Consultas,
): Promise<Enriquecimento> {
  const evidencias: Evidencia[] = [];
  const limitacoes: string[] = [];
  const agravantes: Agravantes = { ...caso.agravantes };
  let infoDominio: InfoDominio | undefined;
  let infoDominioOnde: { url: string; dataAcesso: string } | undefined;
  let infoFavorecido: InfoCnpj | undefined;

  // ── domínio ────────────────────────────────────────────────────────────
  if (caso.dominio && consultas.dominio) {
    const r = await consultas.dominio.consultar(caso.dominio);

    if (r.status === 'ok') {
      infoDominio = r.dados;
      infoDominioOnde = { url: r.url, dataAcesso: r.dataAcesso };
      const base = { fonte: r.fonte, url: r.url, dataAcesso: r.dataAcesso } as const;

      if (r.dados.idadeDias !== undefined) {
        evidencias.push({
          ...base,
          forca: 'Alta',
          relacao: 'Contextualiza',
          achadoObjetivo: `O domínio ${r.dados.dominio} foi registrado há ${descreverIdade(
            r.dados.idadeDias,
          )} (${r.dados.criadoEm?.slice(0, 10)}).`,
        });
      } else {
        limitacoes.push(`A fonte RDAP não informou a data de registro de ${caso.dominio}.`);
      }

      // O agravante só liga com prova positiva de incompatibilidade.
      if (r.dados.titular && caso.entidadeMencionada) {
        if (!mesmaEntidade(r.dados.titular, caso.entidadeMencionada)) {
          agravantes.dominioIncompativel = true;
          evidencias.push({
            ...base,
            forca: 'Alta',
            relacao: 'Contradiz',
            achadoObjetivo:
              `O domínio ${r.dados.dominio} está registrado em nome de "${r.dados.titular}", ` +
              `que não é "${caso.entidadeMencionada}", a entidade citada no material.`,
          });
        } else {
          evidencias.push({
            ...base,
            forca: 'Alta',
            relacao: 'Sustenta',
            achadoObjetivo:
              `O domínio ${r.dados.dominio} está registrado em nome de "${r.dados.titular}", ` +
              `compatível com a entidade citada no material.`,
          });
        }
      }

      // Titularidade como CONTEXTO, nunca como achado. Era a regra COM-02, que
      // disparava em 82% das lojas pequenas legítimas medidas em 25/08/2026 —
      // uma descrição da população, não um sinal. Aqui ela informa sem mover a
      // classificação, que é o mesmo tratamento da idade de domínio.
      const quemVende = caso.fornecedor?.vendedorDeclarado ?? caso.anunciante;
      if (quemVende && r.dados.tipoTitular === 'pessoa_fisica') {
        evidencias.push({
          ...base,
          forca: 'Alta',
          relacao: 'Contextualiza',
          achadoObjetivo:
            `O domínio ${r.dados.dominio} está registrado em nome de pessoa física` +
            `${r.dados.titular ? ` (${r.dados.titular})` : ''}, não da empresa "${quemVende}". ` +
            `Loja pequena costuma registrar o domínio no nome do dono; sozinho isso não indica nada.`,
        });
      }

      if (r.dados.titularDocumentoOmitido) {
        limitacoes.push(
          `O RDAP devolveu o titular de ${caso.dominio} sem o documento. Para .br isso é ` +
            `resposta degradada da fonte — o registro publica o documento —, então a ` +
            `conferência de titularidade não foi feita. Ausência dessa conferência não é ` +
            `ausência de problema.`,
        );
      }

      if (r.dados.titularRedigido) {
        limitacoes.push(
          `O titular de ${caso.dominio} não é público no RDAP (redigido por privacidade), ` +
            `então não foi possível conferir se ele corresponde à entidade citada. ` +
            `Isso é a regra do registro, não um sinal por si só.`,
        );
      } else if (r.dados.titularAusenteNaFonte) {
        // Registry "thin": .com e .net não guardam titular no registry. A
        // checagem de incompatibilidade simplesmente não existe para eles, e
        // isso tem que aparecer no laudo — senão a ausência de achado é lida
        // como ausência de problema.
        const tld = caso.dominio.split('.').pop();
        const thin = tld === 'com' || tld === 'net';
        limitacoes.push(
          thin
            ? `O registro de .${tld} não publica o titular do domínio (é o registrador que o guarda, ` +
                `não o registry), então a conferência de titular não se aplica a ${caso.dominio}. ` +
                `Ausência dessa conferência não é ausência de problema.`
            : `O RDAP de ${caso.dominio} respondeu sem entidade de titular, então não foi ` +
                `possível conferir se ele corresponde à entidade citada.`,
        );
      } else if (!caso.entidadeMencionada) {
        limitacoes.push(
          `O material não nomeia uma entidade, então o titular de ${caso.dominio} ` +
            `("${r.dados.titular}") não pôde ser comparado com nada.`,
        );
      }
    } else if (r.status === 'nada_localizado') {
      evidencias.push({
        fonte: r.fonte,
        url: r.url,
        dataAcesso: r.dataAcesso,
        forca: 'Média',
        relacao: 'Contextualiza',
        achadoObjetivo: `Não há registro RDAP para ${caso.dominio}.`,
      });
    } else if (r.status === 'indisponivel') {
      limitacoes.push(`Não foi possível consultar o registro de ${caso.dominio}: ${r.motivo}.`);
    } else {
      limitacoes.push(
        `Não foi possível consultar o domínio — falta: ${r.faltando.join(', ')}.`,
      );
    }
  } else if (caso.dominio && !consultas.dominio) {
    limitacoes.push('A consulta de domínio não está configurada nesta execução.');
  }

  // ── favorecido do pagamento ────────────────────────────────────────────
  const pagamento = caso.jornada?.pagamento;
  let favorecidoVerificado: FavorecidoVerificado | undefined;

  if (pagamento?.favorecidoDocumento) {
    const doc = pagamento.favorecidoDocumento;
    const tipo = classificarDocumento(doc);

    if (tipo === 'cnpj' && consultas.cnpj) {
      const r = await consultas.cnpj.consultar(doc);
      if (r.status === 'ok') {
        infoFavorecido = r.dados;
        favorecidoVerificado = {
          documento: formatarCnpj(r.dados.cnpj),
          tipo: 'cnpj',
          razaoSocial: r.dados.razaoSocial,
          nomeFantasia: r.dados.nomeFantasia,
          situacaoCadastral: r.dados.situacaoCadastral,
        };
        evidencias.push({
          fonte: r.fonte,
          url: r.url,
          dataAcesso: r.dataAcesso,
          forca: 'Alta',
          relacao: 'Contextualiza',
          achadoObjetivo:
            `O CNPJ ${formatarCnpj(r.dados.cnpj)} corresponde a "${r.dados.razaoSocial}"` +
            `${r.dados.nomeFantasia ? ` (nome fantasia "${r.dados.nomeFantasia}")` : ''}` +
            `${r.dados.situacaoCadastral ? `, situação cadastral ${r.dados.situacaoCadastral}` : ''}.`,
        });
        if (r.dados.ativa === false) {
          evidencias.push({
            fonte: r.fonte,
            url: r.url,
            dataAcesso: r.dataAcesso,
            forca: 'Alta',
            relacao: 'Contradiz',
            achadoObjetivo:
              `A inscrição ${formatarCnpj(r.dados.cnpj)} não está ativa na Receita Federal ` +
              `(situação: ${r.dados.situacaoCadastral}).`,
          });
        }
      } else if (r.status === 'nada_localizado') {
        favorecidoVerificado = { documento: doc, tipo: 'cnpj', naoResolvido: r.detalhe };
        evidencias.push({
          fonte: r.fonte,
          url: r.url || undefined,
          dataAcesso: r.dataAcesso,
          forca: 'Alta',
          relacao: 'Contradiz',
          achadoObjetivo: `O CNPJ informado como favorecido não existe: ${r.detalhe}.`,
        });
      } else if (r.status === 'indisponivel') {
        favorecidoVerificado = { documento: doc, tipo: 'cnpj', naoResolvido: r.motivo };
        limitacoes.push(`Não foi possível conferir o CNPJ do favorecido: ${r.motivo}.`);
      }
    } else if (tipo === 'cpf') {
      favorecidoVerificado = {
        documento: doc,
        tipo: 'cpf',
        naoResolvido: 'consulta de CPF não é pública e não é feita por este motor',
      };
      limitacoes.push(
        'O favorecido é identificado por CPF. Não há consulta pública de CPF, ' +
          'então a titularidade não pode ser conferida por aqui.',
      );
    } else {
      favorecidoVerificado = {
        documento: doc,
        tipo: 'desconhecido',
        naoResolvido: 'o identificador não é um CNPJ nem um CPF válido',
      };
      evidencias.push({
        fonte: 'Validação local de dígito verificador (módulo 11)',
        forca: 'Alta',
        relacao: 'Contradiz',
        achadoObjetivo:
          `O identificador do favorecido ("${doc}") não é um CNPJ nem um CPF válido.`,
      });
    }
  }

  // ── página de destino ──────────────────────────────────────────────────
  //
  // Segue o link do anúncio e lê o que a loja publica. É o que tira as regras
  // OFR e COM do papel: até aqui elas liam campo que ninguém preenchia.
  //
  // Isto não contradiz a restrição do topo do arquivo. O enriquecimento
  // continua sem elevar gravidade por conta própria — ele entrega fato, e quem
  // decide o que o fato significa é a regra. É o mesmo arranjo do
  // `favorecidoVerificado`, que habilita a J-02 sem julgar nada.
  let oferta: SinaisOferta | undefined = caso.oferta;
  let fornecedor: SinaisFornecedor | undefined = caso.fornecedor;
  /**
   * Duas leituras diferentes, e a distinção veio do primeiro print real.
   *
   * O navegador in-app do Facebook mostra só o domínio, não a URL da página —
   * então o material chega com `dominio` e sem `urlInicial`. Preço exige a
   * página do anúncio e fica sem resposta nesse caso. Mas CNPJ publicado e
   * canal de contato são fatos do SITE, não do produto, e a raiz do domínio
   * responde por eles. Ler a raiz e aproveitar o preço dela seria pior que não
   * ler: o preço da vitrine não é o preço do anúncio.
   */
  const urlDoAnuncio = caso.urlFinal ?? caso.urlInicial;
  const url = urlDoAnuncio ?? (caso.dominio ? `https://${caso.dominio}` : undefined);
  const soFornecedor = urlDoAnuncio === undefined;

  if (consultas.destino && url) {
    const r =
      soFornecedor && caso.dominio
        ? await consultas.destino.lerRaizDoDominio(caso.dominio)
        : await consultas.destino.ler(url);

    if (r.status === 'ok') {
      // A extração vence o enriquecimento em campo já preenchido: quem leu o
      // criativo viu coisa que o parser da página não vê.
      if (!soFornecedor) {
        const lido = r.leitura.destino;
        const jaTinha = caso.oferta?.destino;
        const destino: DestinoVerificado = {
          ...lido,
          ...semVazios(jaTinha ?? {}),
          url: jaTinha?.url ?? lido.url,
          dataAcesso: jaTinha?.dataAcesso ?? lido.dataAcesso,
        };
        oferta = { ...(caso.oferta ?? {}), destino };
      } else if (caso.oferta) {
        limitacoes.push(
          `O material não traz a URL da página anunciada, só o domínio ${caso.dominio}. ` +
            `O preço anunciado não pôde ser conferido no destino — a raiz do site foi lida ` +
            `apenas para identificar o fornecedor.`,
        );
      }
      // Acumula sobre o `fornecedor` corrente, não sobre `caso.fornecedor`:
      // a titularidade do domínio já foi anexada acima e não pode ser perdida.
      // A extração continua vencendo — é ela que está no lado direito.
      fornecedor = { ...r.leitura.fornecedor, ...semVazios(fornecedor ?? {}) };
    } else {
      // Fonte fora do ar nunca vira alerta: vira limitação escrita e `null`,
      // que as regras leem como "não foi possível checar".
      limitacoes.push(
        `Não foi possível abrir a página de destino (${url}): ${r.motivo}. ` +
          `Ausência dessa conferência não é ausência de problema.`,
      );
      if (!soFornecedor) {
        oferta = {
          ...(caso.oferta ?? {}),
          destino: {
            url,
            dataAcesso: '',
            ...(caso.oferta?.destino ?? {}),
            ofertaLocalizada: caso.oferta?.destino?.ofertaLocalizada ?? null,
          },
        };
      }
      fornecedor = {
        ...(fornecedor ?? {}),
        documentoPublicadoEncontrado: fornecedor?.documentoPublicadoEncontrado ?? null,
      };
    }
  }

  // ── monta o caso enriquecido sem mutar a entrada ────────────────────────
  const casoEnriquecido: CasoExtraido = {
    ...caso,
    agravantes,
    oferta,
    fornecedor,
    jornada: caso.jornada
      ? {
          ...caso.jornada,
          pagamento: pagamento ? { ...pagamento, favorecidoVerificado } : undefined,
        }
      : undefined,
  };

  return {
    caso: casoEnriquecido,
    evidencias,
    limitacoes,
    dominio: infoDominio,
    favorecido: infoFavorecido,
  };
}

/**
 * Só as chaves com valor. Espalhar um objeto com `undefined` explícito apaga o
 * que veio antes — que é exatamente o contrário de "a extração tem prioridade".
 */
function semVazios<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

/**
 * Descrição textual da idade do domínio para o laudo, se houver.
 * Separado porque é decisão de redação, não de classificação.
 */
export function faixaDeIdade(dias: number | undefined): 'muito recente' | 'recente' | 'estabelecido' | undefined {
  if (dias === undefined) return undefined;
  if (dias < DIAS_MUITO_RECENTE) return 'muito recente';
  if (dias < DIAS_RECENTE) return 'recente';
  return 'estabelecido';
}
