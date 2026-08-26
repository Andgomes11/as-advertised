/**
 * Cliente HTTP mínimo, sem dependência externa.
 *
 * Existe para uma coisa só: garantir que falha de rede nunca vire exceção
 * solta no motor. Toda falha volta como valor, com motivo legível, porque o
 * laudo precisa escrever "não foi possível consultar a fonte X" em vez de
 * estourar ou — pior — omitir a consulta e parecer que ela passou.
 */

export type RespostaHttp<T> =
  | { ok: true; dados: T; status: number; url: string }
  /** O servidor respondeu que não existe. Fato negativo, não falha. */
  | { ok: false; tipo: 'nao_encontrado'; status: number }
  /** Tudo o mais: timeout, DNS, 5xx, JSON inválido, rate limit. */
  | { ok: false; tipo: 'falha'; motivo: string; status?: number };

export interface OpcoesHttp {
  timeoutMs?: number;
  tentativas?: number;
  headers?: Record<string, string>;
  /** Injetável para teste. Assinatura de fetch. */
  fetchImpl?: typeof fetch;
}

const PADRAO = { timeoutMs: 8000, tentativas: 2 };

const UA = 'motor-confianca/0.1 (verificador de ofertas digitais)';

/**
 * User-agent de navegador, só para páginas HTML.
 *
 * Com o UA honesto acima, a primeira loja lida ao vivo devolveu 403 do CDN e
 * 200 com header de Chrome. Isso importa mais do que parece: por decisão de
 * projeto `indisponivel` nunca vira alerta, então todo site atrás de WAF
 * degradaria em silêncio para "não verificado" — errando justamente do lado
 * que não aparece na métrica.
 *
 * As APIs (RDAP, BrasilAPI) continuam recebendo o UA honesto: elas aceitam, e
 * identificar-se para quem publica dado aberto é o comportamento correto.
 */
const UA_NAVEGADOR =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function esperar(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * O laço: timeout, retry e tradução de toda falha em valor.
 *
 * Retry só em falha transitória (timeout, rede, 5xx, 429). Nunca em 404 —
 * "não existe" é resposta, e insistir nela é só desperdício.
 *
 * Devolve o corpo cru. Quem decide o que ele significa são os dois invólucros
 * abaixo, porque "200 que não é JSON" e "200 com corpo vazio" são falhas
 * diferentes em contextos diferentes.
 */
async function obterBruto(
  url: string,
  opcoes: OpcoesHttp,
  cabecalhos: Record<string, string>,
): Promise<RespostaHttp<string>> {
  const { timeoutMs, tentativas } = { ...PADRAO, ...opcoes };
  const f = opcoes.fetchImpl ?? fetch;
  let ultimoMotivo = 'motivo não registrado';

  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    const controle = new AbortController();
    const alarme = setTimeout(() => controle.abort(), timeoutMs);
    try {
      const resposta = await f(url, {
        signal: controle.signal,
        redirect: 'follow',
        headers: { ...cabecalhos, ...opcoes.headers },
      });

      if (resposta.status === 404) return { ok: false, tipo: 'nao_encontrado', status: 404 };

      const transitorio = resposta.status === 429 || resposta.status >= 500;
      if (!resposta.ok) {
        ultimoMotivo = `HTTP ${resposta.status}`;
        if (transitorio && tentativa < tentativas) {
          await esperar(300 * tentativa);
          continue;
        }
        return { ok: false, tipo: 'falha', motivo: ultimoMotivo, status: resposta.status };
      }

      return {
        ok: true,
        dados: await resposta.text(),
        status: resposta.status,
        url: resposta.url || url,
      };
    } catch (erro) {
      const abortado = erro instanceof Error && erro.name === 'AbortError';
      ultimoMotivo = abortado ? `timeout após ${timeoutMs}ms` : descreverErro(erro);
      if (tentativa < tentativas) {
        await esperar(300 * tentativa);
        continue;
      }
    } finally {
      clearTimeout(alarme);
    }
  }

  return { ok: false, tipo: 'falha', motivo: ultimoMotivo };
}

/** GET de API. Identifica-se honestamente e exige JSON de volta. */
export async function obterJson<T>(url: string, opcoes: OpcoesHttp = {}): Promise<RespostaHttp<T>> {
  const r = await obterBruto(url, opcoes, { accept: 'application/json', 'user-agent': UA });
  if (!r.ok) return r;
  try {
    return { ok: true, dados: JSON.parse(r.dados) as T, status: r.status, url: r.url };
  } catch {
    // Resposta 200 que não é JSON quase sempre é portal de captura, página de
    // erro ou bloqueio. Não é retentável.
    return {
      ok: false,
      tipo: 'falha',
      motivo: `resposta não é JSON (${r.dados.slice(0, 60).replace(/\s+/g, ' ')}…)`,
      status: r.status,
    };
  }
}

function descreverErro(erro: unknown): string {
  if (erro instanceof Error) {
    const causa = (erro as { cause?: { code?: string } }).cause;
    return causa?.code ? `${erro.message} (${causa.code})` : erro.message;
  }
  return String(erro);
}

/**
 * GET de página HTML.
 *
 * Duas diferenças do `obterJson`, e as duas são o motivo desta função existir:
 * cabeçalho de navegador (veja `UA_NAVEGADOR`) e nenhuma tentativa de
 * interpretar o corpo — quem interpreta é o parser.
 *
 * Corpo vazio com 200 é falha, não página em branco: é a assinatura de bloqueio
 * silencioso e de página que só monta no cliente. Deixar passar como sucesso
 * produziria "a loja não publica CNPJ" a partir de uma página nunca lida.
 */
export async function obterTexto(url: string, opcoes: OpcoesHttp = {}): Promise<RespostaHttp<string>> {
  const r = await obterBruto(url, opcoes, {
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
    'user-agent': UA_NAVEGADOR,
  });
  if (r.ok && r.dados.trim().length === 0) {
    return { ok: false, tipo: 'falha', motivo: 'resposta vazia', status: r.status };
  }
  return r;
}
