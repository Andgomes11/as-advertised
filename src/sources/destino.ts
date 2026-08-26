/**
 * Leitor da página de destino do anúncio.
 *
 * É a fonte que faltava para as regras OFR e COM saírem do papel: elas leem
 * campo estruturado, e até aqui ninguém preenchia esse campo.
 *
 * A leitura é baseada em **schema.org**, não em plataforma. `AggregateOffer`
 * com `lowPrice`/`highPrice` é o que Shopify, Nuvemshop, VTEX, WooCommerce e
 * Dooca emitem igualmente — quem publica catálogo publica isso, porque é o que
 * o Google lê. Raspar o JSON interno de cada plataforma seria mais preciso hoje
 * e quebraria a cada deploy delas.
 *
 * Regra de ouro do parser: **nunca chutar**. Uma página cheia de "R$" visível
 * não vira faixa de preço. Se o dado estruturado não está lá, o campo fica
 * vazio e a OFR-01 se cala — que é o comportamento certo, porque o preço
 * visível de uma vitrine é de outro produto na maioria das vezes.
 */
import { obterTexto } from './http.ts';
import { cnpjValido, cpfValido, normalizarCnpj } from './documento.ts';
import type { DestinoVerificado, SinaisFornecedor } from '../domain/types.ts';
import type { OpcoesHttp } from './http.ts';

export interface LeituraDestino {
  destino: DestinoVerificado;
  fornecedor: Partial<SinaisFornecedor>;
}

export interface Onde {
  url: string;
  dataAcesso: string;
}

// ─────────────────────────────────────────────── JSON-LD

type No = Record<string, unknown>;

/**
 * Todo objeto JSON-LD da página, achatado. `@graph`, array na raiz e blocos
 * múltiplos são todos comuns; um bloco malformado não pode derrubar os outros,
 * porque basta um script de terceiro quebrado para cegar a leitura inteira.
 */
function blocosJsonLd(html: string): No[] {
  const achados: No[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    let bruto: unknown;
    try {
      bruto = JSON.parse((m[1] ?? '').trim());
    } catch {
      continue;
    }
    achatar(bruto, achados);
  }
  return achados;
}

function achatar(valor: unknown, saida: No[]): void {
  if (Array.isArray(valor)) {
    for (const v of valor) achatar(v, saida);
    return;
  }
  if (!valor || typeof valor !== 'object') return;
  const no = valor as No;
  saida.push(no);
  if ('@graph' in no) achatar(no['@graph'], saida);
}

function ehTipo(no: No, tipo: string): boolean {
  const t = no['@type'];
  if (typeof t === 'string') return t === tipo;
  if (Array.isArray(t)) return t.includes(tipo);
  return false;
}

/** schema.org aceita número e string em `price`. Os dois aparecem em campo. */
function numero(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function faixaDaOferta(oferta: No): { minimo?: number; maximo?: number } {
  const baixo = numero(oferta['lowPrice']);
  const alto = numero(oferta['highPrice']);
  if (baixo !== undefined || alto !== undefined) return { minimo: baixo, maximo: alto };
  // Offer simples: um preço só, que é ao mesmo tempo piso e teto. Modelar assim
  // faz a OFR-01 se calar sozinha, porque piso e teto coincidem.
  const p = numero(oferta['price']);
  return p !== undefined ? { minimo: p, maximo: p } : {};
}

// ─────────────────────────────────────────────── documento no corpo

/**
 * CNPJ ou CPF publicado na página.
 *
 * Só conta documento que fecha o dígito verificador. Página de e-commerce é
 * cheia de número de 14 dígitos — id de produto, código de rastreio, chave de
 * pixel — e tratar qualquer um deles como CNPJ publicado transformaria a
 * COM-01 em ruído. O rótulo "Informe um CNPJ válido" de mensagem de formulário
 * também não conta: rótulo não é documento.
 */
const RE_CNPJ = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;
const RE_CPF = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
/** Documento imediatamente após o rótulo — o jeito que lojista honesto publica. */
const RE_ROTULADO = /\b(?:CNPJ|CPF)\b[\s:.\u2013\u2014-]*(\d[\d.\/-]{10,19}\d)/gi;

export function documentoPublicado(html: string): string | undefined {
  const texto = soTextoVisivel(html);

  // Duas passadas, e a ordem é o que separa sinal de acaso. Documento colado no
  // rótulo "CNPJ"/"CPF" é declaração do lojista; documento solto no meio da
  // página pode ser de parceiro logístico, de selo, ou coincidência numérica.
  const rotulados = [...texto.matchAll(RE_ROTULADO)]
    .map((m) => m[1])
    .filter((d): d is string => d !== undefined);
  for (const bruto of rotulados) {
    if (cnpjValido(normalizarCnpj(bruto))) return bruto;
    if (cpfValido(bruto)) return bruto;
  }

  for (const m of texto.matchAll(RE_CNPJ)) {
    if (cnpjValido(normalizarCnpj(m[0]))) return m[0];
  }
  for (const m of texto.matchAll(RE_CPF)) {
    if (cpfValido(m[0])) return m[0];
  }
  return undefined;
}

/**
 * Só o que a pessoa lê na tela.
 *
 * `<script>` saiu desde o início: id de tag de conversão virava candidato.
 * `<style>` saiu depois de `skyhill.com.br`, cujo CSS minificado traz centenas
 * de percentuais como `91.45299145299145` — sequências de dígitos suficientes
 * para uma acabar passando no dígito verificador por acaso, e aí a COM-01
 * afirmaria que a loja publica um CNPJ que ela não publica.
 */
function soTextoVisivel(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
}

// ─────────────────────────────────────────────── leitura

export function interpretarDestino(html: string, onde: Onde): LeituraDestino {
  const blocos = blocosJsonLd(html);

  const produto = blocos.find((b) => ehTipo(b, 'Product'));
  const oferta = produto?.['offers'];
  const primeira = Array.isArray(oferta) ? (oferta[0] as No | undefined) : (oferta as No | undefined);
  const faixa = primeira && typeof primeira === 'object' ? faixaDaOferta(primeira) : {};

  const destino: DestinoVerificado = {
    url: onde.url,
    dataAcesso: onde.dataAcesso,
    precoMinimo: faixa.minimo,
    precoMaximo: faixa.maximo,
    // Sem `precoDoAtributo`: casar a variação que o criativo destaca com o
    // preço dela exige a API de variações da plataforma, que não é padrão.
    // A OFR-02 fica em silêncio até isso existir, o que é melhor que errar.

    // schema.org não tem campo de "preço riscado". Deixar `ancora` vazia é
    // honesto; preenchê-la com `price` faria a OFR-03 comparar coisas
    // diferentes e acusar desconto inflado onde não há.
    ofertaLocalizada: faixa.minimo !== undefined ? true : null,
  };

  const doc = documentoPublicado(html);
  const organizacao = blocos.find((b) => ehTipo(b, 'Organization'));
  const telefone = organizacao?.['telephone'];

  const fornecedor: Partial<SinaisFornecedor> = {
    documentoPublicado: doc,
    documentoPublicadoEncontrado: doc !== undefined,
    paginaConferida: { url: onde.url, dataAcesso: onde.dataAcesso },
    contatoNoSite: typeof telefone === 'string' && telefone.trim() ? telefone : undefined,
  };

  return { destino, fornecedor };
}

// ─────────────────────────────────────────────── cliente

export type RespostaDestino =
  | { status: 'ok'; leitura: LeituraDestino }
  | { status: 'indisponivel'; motivo: string };

export interface ConsultaDestino {
  ler(url: string): Promise<RespostaDestino>;
  /**
   * Lê a raiz de um domínio, tentando `www` se o apex recusar conexão.
   *
   * Não é tolerância genérica a falha: é um fato do parque brasileiro. Muito
   * site só termina o TLS no `www` e deixa o apex atendendo só na porta 80 —
   * `karamellstore.com.br` é assim. Sem esta segunda tentativa, o laudo
   * escreve "não consegui abrir a página" para uma loja que está no ar, e
   * `indisponivel` nunca vira alerta: o erro sumiria em silêncio.
   */
  lerRaizDoDominio(dominio: string): Promise<RespostaDestino>;
}

export function criarLeituraDestino(
  opcoes: OpcoesHttp & { agora?: () => Date } = {},
): ConsultaDestino {
  const agora = opcoes.agora ?? (() => new Date());
  const consulta: ConsultaDestino = {
    async ler(url) {
      const r = await obterTexto(url, { timeoutMs: 12_000, ...opcoes });
      if (!r.ok) {
        const motivo = r.tipo === 'nao_encontrado' ? 'página não encontrada (404)' : r.motivo;
        return { status: 'indisponivel', motivo };
      }
      const dataAcesso = agora().toISOString().slice(0, 10);
      return { status: 'ok', leitura: interpretarDestino(r.dados, { url: r.url, dataAcesso }) };
    },

    async lerRaizDoDominio(dominio) {
      const apex = await consulta.ler(`https://${dominio}`);
      if (apex.status === 'ok' || dominio.startsWith('www.')) return apex;

      const comWww = await consulta.ler(`https://www.${dominio}`);
      // O motivo reportado é o do apex, de propósito: é o endereço que o
      // material mostrava, e é sobre ele que o laudo fala.
      return comWww.status === 'ok' ? comWww : apex;
    },
  };

  return consulta;
}
