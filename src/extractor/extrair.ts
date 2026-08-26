/**
 * Extrator — Manual §6. Print de anúncio → `CasoExtraido`.
 *
 * A fronteira deste arquivo é a mesma dos clientes em `sources/`: a chamada de
 * rede fica num invólucro fino, e tudo que decide alguma coisa é função pura
 * testável sem chave de API. `interpretarExtracao` é onde mora o comportamento
 * — inclusive os limites do que o extrator tem permissão de fazer.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

import { EsquemaExtracao, INSTRUCAO, type ExtracaoBruta } from './esquema.ts';
import { SEM_AGRAVANTES } from '../domain/types.ts';
import type {
  AlegacaoExtraida,
  Agravantes,
  CasoExtraido,
  Categoria,
  SinaisFornecedor,
  SinaisOferta,
} from '../domain/types.ts';

export interface OpcoesInterpretacao {
  /** Identificador do caso. Injetado para o resultado ser determinístico. */
  id: string;
}

/**
 * "R$ 1.234,56" → 1234.56.
 *
 * Separado do modelo de propósito: ler a imagem precisa de um modelo, converter
 * formato de número não precisa — e o que não precisa de modelo deve ser
 * determinístico, porque é o que entra na conta que gera o alerta.
 */
export function precoParaNumero(bruto: string | null | undefined): number | undefined {
  if (!bruto) return undefined;
  const so = bruto.replace(/[^\d.,]/g, '');
  if (!so) return undefined;
  // Vírgula presente ⇒ formato brasileiro: ponto é milhar, vírgula é decimal.
  const normalizado = so.includes(',') ? so.replace(/\./g, '').replace(',', '.') : so;
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : undefined;
}

function limpo(v: string | null | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

/**
 * Traduz a resposta do modelo para o modelo de domínio.
 *
 * Faz três coisas que o modelo não pode fazer sozinho, e é por isso que existe:
 *
 *  1. **Recusa `dominioIncompativel`.** O agravante só liga por comparação com
 *     o titular do RDAP (`engine/enriquecer.ts`). Se o modelo mandar `true`,
 *     é descartado — sem erro, sem log dramático, simplesmente não passa.
 *  2. **Descarta alegação vazia e renumera.** Alegação sem texto não é
 *     alegação; deixá-la entrar produziria um "Dados insuficientes" fantasma
 *     no laudo, que se lê como verificação feita.
 *  3. **Não inventa bloco.** Sem preço e sem atributo, não existe `oferta` —
 *     um bloco vazio faria as regras OFR rodarem sobre nada.
 */
export function interpretarExtracao(
  bruta: ExtracaoBruta,
  opcoes: OpcoesInterpretacao,
): CasoExtraido {
  const alegacoes: AlegacaoExtraida[] = bruta.alegacoes
    .filter((a) => limpo(a.texto) !== undefined)
    .map((a, i) => ({
      id: `${opcoes.id}-A${i + 1}`,
      ordem: i + 1,
      texto: a.texto.trim(),
      tipo: a.tipo,
      entidade: limpo(a.entidade),
    }));

  const marcados = bruta.agravantes ?? {};
  const agravantes: Agravantes = {
    ...SEM_AGRAVANTES,
    cobrancaConcreta: marcados.cobrancaConcreta === true,
    coletaDadosSensiveis: marcados.coletaDadosSensiveis === true,
    identidadePublicaUsada: marcados.identidadePublicaUsada === true,
    atoOficialRestritivo: marcados.atoOficialRestritivo === true,
    riscoSanitario: marcados.riscoSanitario === true,
    // dominioIncompativel fica em false, sempre. Ver o cabeçalho.
  };

  const precoAnunciado = precoParaNumero(bruta.oferta?.precoAnunciado);
  const atributoDestaque = limpo(bruta.oferta?.atributoDestaque);
  const oferta: SinaisOferta | undefined =
    precoAnunciado !== undefined || atributoDestaque !== undefined
      ? {
          precoAnunciado,
          ancoraAnunciada: precoParaNumero(bruta.oferta?.ancoraAnunciada),
          indicaFaixa: bruta.oferta?.indicaFaixa === true,
          atributoDestaque,
          // `destino` fica vazio: quem lê a página é o enriquecimento.
        }
      : undefined;

  const vendedorDeclarado = limpo(bruta.fornecedor?.vendedorDeclarado) ?? limpo(bruta.anunciante);
  const contatoNoAnuncio = limpo(bruta.fornecedor?.contatoNoAnuncio);
  const fornecedor: SinaisFornecedor | undefined =
    vendedorDeclarado !== undefined || contatoNoAnuncio !== undefined
      ? { vendedorDeclarado, contatoNoAnuncio }
      : undefined;

  return {
    id: opcoes.id,
    categoria: bruta.categoria as Categoria,
    plataforma: limpo(bruta.plataforma),
    textoPromessa: limpo(bruta.textoPromessa),
    entidadeMencionada: limpo(bruta.entidadeMencionada),
    anunciante: limpo(bruta.anunciante),
    dominio: limpo(bruta.dominio),
    urlInicial: limpo(bruta.urlInicial),
    alegacoes,
    agravantes,
    oferta,
    fornecedor,
  };
}

// ─────────────────────────────────────────────── chamada ao modelo

export type MidiaSuportada = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

export interface Imagem {
  /** Conteúdo do arquivo em base64, sem quebra de linha. */
  base64: string;
  midia: MidiaSuportada;
}

export type RespostaExtracao =
  | { status: 'ok'; caso: CasoExtraido }
  /** O modelo respondeu, mas fora do esquema. Não é caso de tentar adivinhar. */
  | { status: 'invalida'; motivo: string }
  | { status: 'indisponivel'; motivo: string };

export interface Extrator {
  extrair(imagem: Imagem, opcoes: OpcoesInterpretacao): Promise<RespostaExtracao>;
}

const MODELO = 'claude-opus-5';

export function criarExtrator(opcoes: { client?: Anthropic } = {}): Extrator {
  const client = opcoes.client ?? new Anthropic();

  return {
    async extrair(imagem, interpretacao) {
      let resposta;
      try {
        resposta = await client.messages.parse({
          model: MODELO,
          max_tokens: 16000,
          system: INSTRUCAO,
          thinking: { type: 'adaptive' },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  source: { type: 'base64', media_type: imagem.midia, data: imagem.base64 },
                },
                { type: 'text', text: 'Extraia os fatos deste material.' },
              ],
            },
          ],
          output_config: { format: zodOutputFormat(EsquemaExtracao) },
        });
      } catch (erro) {
        // Mesma disciplina das outras fontes: falha vira valor, nunca exceção
        // solta. Extração indisponível tem que virar "não consegui ler o
        // print", não um alerta e não um stack trace.
        return { status: 'indisponivel', motivo: descrever(erro) };
      }

      if (resposta.stop_reason === 'refusal') {
        return { status: 'indisponivel', motivo: 'o modelo recusou processar este material' };
      }
      if (!resposta.parsed_output) {
        return { status: 'invalida', motivo: 'a resposta não corresponde ao esquema de extração' };
      }

      return { status: 'ok', caso: interpretarExtracao(resposta.parsed_output, interpretacao) };
    },
  };
}

function descrever(erro: unknown): string {
  if (erro instanceof Anthropic.APIError) return `${erro.status ?? '—'} ${erro.message}`;
  return erro instanceof Error ? erro.message : String(erro);
}
