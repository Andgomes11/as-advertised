/**
 * Regras COM — quem é o fornecedor, e ele se identifica?
 *
 * As OFR perguntam se a oferta é o que parece. Estas perguntam quem está
 * vendendo. Duas fontes abertas bastam: a própria página do lojista e o RDAP
 * do domínio.
 *
 * Restaram duas regras, e a que saiu ensina mais que as que ficaram.
 *
 * **A COM-02 (titularidade do domínio) foi removida.** Medida sobre 50 lojas
 * pequenas legítimas em 25/08/2026, com RDAP não degradado, ela disparava em
 * **41 — 82%**. Não era um sinal, era uma descrição da população: registrar o
 * domínio no próprio nome é como pequeno negócio funciona no Brasil. Mesmo
 * rebaixada a `contextualApenas`, levava 41 de 50 lojas honestas a sair com
 * "Atenção", o que treina a pessoa a ignorar o produto.
 *
 * Ela virou evidência de contexto em `engine/enriquecer.ts` — onde a idade de
 * domínio já morava, sob a mesma restrição: o enriquecimento nunca eleva
 * gravidade por conta própria. A titularidade continua no laudo, com fonte e
 * data; ela só parou de mover a classificação.
 *
 * A COM-01, medida na mesma amostra, dispara em 8% e discrimina. A diferença é
 * instrutiva: publicar CNPJ é obrigação legal que a maioria cumpre; registrar
 * domínio em nome próprio não é obrigação de ninguém.
 */
import type { AchadoRegra, Evidencia } from '../domain/types.ts';
import type { RegraDeJornada } from './tipos.ts';

/** Só os dígitos, para que formatação não vire divergência. */
export function digitos(v: string): string {
  return v.replace(/\D+/g, '');
}

function evidencia(
  fonte: string,
  achadoObjetivo: string,
  onde: { url: string; dataAcesso: string },
  relacao: Evidencia['relacao'] = 'Contradiz',
): Evidencia {
  return { fonte, forca: 'Alta', relacao, achadoObjetivo, url: onde.url, dataAcesso: onde.dataAcesso };
}

const COM01: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'COM-01',
  categoria: 'Comércio',
  pergunta: 'A loja publica CNPJ ou CPF no site, como a lei exige?',
  cuidado:
    'Ausência de CNPJ no site é irregularidade, não prova de fraude. Loja honesta esquece; golpe também omite. Serve para pedir o dado antes de pagar, não para concluir.',
  avaliar(caso) {
    const f = caso.fornecedor;
    if (!f || f.documentoPublicadoEncontrado === undefined) return null;
    if (f.documentoPublicadoEncontrado === true || f.documentoPublicado) return null;

    if (f.documentoPublicadoEncontrado === null) {
      return {
        regra: 'COM-01',
        tipoAlegacao: 'Fornecedor',
        resultado: 'Não verificada',
        confianca: 'Baixa',
        gravidadeCandidata: 'Informativa',
        achado: 'Não consegui abrir a página da loja para procurar o CNPJ.',
        evidencias: [],
        cuidado: this.cuidado,
        limitacao:
          'A página não pôde ser lida. Ausência de conferência não é ausência de problema.',
      };
    }

    const onde = f.paginaConferida;
    return {
      regra: 'COM-01',
      tipoAlegacao: 'Fornecedor',
      resultado: 'Contradita',
      confianca: onde ? 'Alta' : 'Média',
      gravidadeCandidata: 'Atenção',
      achado:
        'O site não publica CNPJ nem CPF do fornecedor. O Decreto 7.962/2013, art. 2º, I, ' +
        'exige essa identificação em local de destaque no comércio eletrônico.',
      evidencias: onde
        ? [evidencia('Site do fornecedor', 'Nenhum CNPJ ou CPF localizado nas páginas institucionais.', onde)]
        : [],
      cuidado: this.cuidado,
      limitacao: onde
        ? undefined
        : 'A conferência não registrou qual página foi lida, então não é rastreável.',
    };
  },
};

const COM03: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'COM-03',
  categoria: 'Comércio',
  pergunta: 'O canal de contato do anúncio é o mesmo que o site divulga?',
  cuidado:
    'Empresa usa números diferentes para vendas e suporte. O sinal ganha peso junto de outros, nunca sozinho.',
  avaliar(caso) {
    const f = caso.fornecedor;
    if (!f?.contatoNoAnuncio || !f.contatoNoSite) return null;
    if (digitos(f.contatoNoAnuncio) === digitos(f.contatoNoSite)) return null;

    return {
      regra: 'COM-03',
      tipoAlegacao: 'Fornecedor',
      resultado: 'Contradita',
      confianca: 'Média',
      gravidadeCandidata: 'Atenção',
      contextualApenas: true,
      achado:
        `O contato no anúncio (${f.contatoNoAnuncio}) não é o que o site divulga ` +
        `(${f.contatoNoSite}).`,
      evidencias: [
        {
          fonte: 'Material enviado pelo usuário',
          forca: 'Média',
          relacao: 'Contextualiza',
          achadoObjetivo: `Contato no anúncio: ${f.contatoNoAnuncio}. No site: ${f.contatoNoSite}.`,
        },
      ],
      cuidado: this.cuidado,
      limitacao:
        'Número diferente entre anúncio e site é comum em empresa com mais de um canal.',
    };
  },
};

export const REGRAS_FORNECEDOR: readonly RegraDeJornada[] = [COM01, COM03];
