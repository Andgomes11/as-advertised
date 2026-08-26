/**
 * Cliente RDAP — idade e titularidade de domínio.
 *
 * RDAP é o sucessor padronizado do WHOIS: responde JSON, é especificado
 * (RFC 7483) e não exige chave. Para .br o servidor é o do Registro.br. Para
 * os demais TLDs, o arquivo de bootstrap da IANA diz qual servidor atende
 * cada TLD, o que evita manter uma tabela à mão.
 *
 * Limite honesto: em boa parte dos TLDs genéricos o titular vem redigido por
 * privacidade ("REDACTED FOR PRIVACY"). Isso não é falha da consulta e não é
 * sinal de fraude — é a regra do registro. O cliente marca `titularRedigido`
 * para o laudo poder dizer "o titular não é público" em vez de "não foi
 * possível consultar", que são coisas diferentes.
 */
import { obterJson, type OpcoesHttp } from './http.ts';
import { diasEntre, type Consulta, type ConsultaDominio, type InfoDominio } from './consultas.ts';

const RDAP_BR = 'https://rdap.registro.br/';
const BOOTSTRAP_IANA = 'https://data.iana.org/rdap/dns.json';

/**
 * Sufixos públicos: não são domínios registráveis, são zonas. Consultar
 * "gov.br" devolve 200 com corpo vazio, e um `ok` sem dado nenhum é pior que
 * uma falha — vira "domínio sem data de registro" no laudo, que se lê como
 * suspeito. Se a extração trouxe um sufixo, o erro está na extração.
 *
 * Lista curta de propósito: só o que aparece em material brasileiro. Não vale
 * carregar a Public Suffix List inteira para isto.
 */
const SUFIXOS_PUBLICOS = new Set([
  'br', 'com.br', 'gov.br', 'org.br', 'net.br', 'edu.br', 'mil.br', 'jus.br',
  'leg.br', 'adv.br', 'eng.br', 'esp.br', 'ind.br', 'inf.br', 'rec.br',
  'srv.br', 'tur.br', 'tv.br', 'art.br', 'blog.br', 'app.br', 'dev.br',
  'com', 'net', 'org', 'gov', 'edu', 'int', 'mil',
  'co.uk', 'org.uk', 'com.ar', 'com.mx', 'com.co', 'com.pt', 'com.py',
]);

const MARCAS_DE_REDACAO = [
  'redacted',
  'privacy',
  'not disclosed',
  'data protected',
  'withheld',
  'gdpr',
  'lgpd',
];

interface RdapEvento {
  eventAction?: string;
  eventDate?: string;
}
interface RdapEntidade {
  roles?: string[];
  handle?: string;
  publicIds?: Array<{ type?: string; identifier?: string }>;
  vcardArray?: unknown[];
}
interface RdapDominio {
  ldhName?: string;
  unicodeName?: string;
  status?: string[];
  events?: RdapEvento[];
  entities?: RdapEntidade[];
  nameservers?: { ldhName?: string }[];
}
interface BootstrapIana {
  services?: [string[], string[]][];
}

/** Extrai o campo `fn` (nome) de um vcardArray do RDAP. */
function nomeDoVcard(entidade: RdapEntidade): string | undefined {
  const vcard = entidade.vcardArray?.[1];
  if (!Array.isArray(vcard)) return undefined;
  for (const campo of vcard) {
    if (Array.isArray(campo) && campo[0] === 'fn' && typeof campo[3] === 'string') {
      const valor = campo[3].trim();
      if (valor) return valor;
    }
  }
  return undefined;
}

function pareceRedigido(valor: string): boolean {
  const v = valor.toLowerCase();
  return MARCAS_DE_REDACAO.some((m) => v.includes(m));
}

function dataDoEvento(eventos: RdapEvento[] | undefined, acao: string): string | undefined {
  return eventos?.find((e) => e.eventAction?.toLowerCase() === acao)?.eventDate;
}

export function limparDominio(bruto: string): string {
  let d = bruto.trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, ''); // esquema
  d = d.replace(/^www\./, '');
  d = d.split(/[/?#]/)[0] ?? d;
  d = d.split('@').pop() ?? d; // e-mail colado no campo
  d = d.replace(/:\d+$/, ''); // porta
  return d.replace(/\.$/, '');
}

/** Traduz a resposta RDAP para o nosso modelo. */
export function interpretarRdap(bruto: RdapDominio, agora: Date): InfoDominio {
  const registrante =
    bruto.entities?.find((e) => e.roles?.includes('registrant')) ??
    bruto.entities?.find((e) => e.roles?.includes('administrative'));
  const registrador = bruto.entities?.find((e) => e.roles?.includes('registrar'));

  const nomeBruto = registrante ? nomeDoVcard(registrante) : undefined;
  const { documento, tipo } = identificarTitular(registrante);
  const redigido = nomeBruto !== undefined && pareceRedigido(nomeBruto);
  const criadoEm = dataDoEvento(bruto.events, 'registration');
  // Registry "thin" (.com, .net): responde completo, sem entidade de titular.
  const semTitularNaFonte = nomeBruto === undefined;

  return {
    dominio: bruto.ldhName ?? bruto.unicodeName ?? '',
    criadoEm,
    atualizadoEm: dataDoEvento(bruto.events, 'last changed'),
    expiraEm: dataDoEvento(bruto.events, 'expiration'),
    idadeDias: criadoEm ? diasEntre(criadoEm, agora) : undefined,
    titular: redigido ? undefined : nomeBruto,
    titularDocumento: documento,
    tipoTitular: registrante ? tipo : undefined,
    titularDocumentoOmitido: degradadaBr(bruto, registrante, tipo) || undefined,
    registrador: registrador ? nomeDoVcard(registrador) : undefined,
    servidoresNome: (bruto.nameservers ?? [])
      .map((n) => n.ldhName?.toLowerCase())
      .filter((n): n is string => Boolean(n)),
    status: bruto.status ?? [],
    titularRedigido: redigido,
    titularAusenteNaFonte: semTitularNaFonte,
  };
}

/**
 * Documento e natureza do titular.
 *
 * O registro.br publica os dois em `publicIds` — CNPJ inteiro para pessoa
 * jurídica, CPF mascarado (`***.129.128-**`) para pessoa física — e só
 * preenche `handle` no caso de pessoa jurídica. Ler apenas o `handle`
 * funcionava para empresa e apagava a distinção para pessoa física.
 *
 * O CPF mascarado não vira `titularDocumento` de propósito: não dá para
 * consultá-lo em lugar nenhum. Ele serve para dizer *o que* o titular é.
 */
function identificarTitular(entidade: RdapEntidade | undefined): {
  documento?: string;
  tipo: 'pessoa_juridica' | 'pessoa_fisica' | 'indeterminado';
} {
  const ids = entidade?.publicIds ?? [];
  const cnpj = ids.find((i) => i.type?.toLowerCase() === 'cnpj')?.identifier;
  if (cnpj) return { documento: cnpj, tipo: 'pessoa_juridica' };
  if (ids.some((i) => i.type?.toLowerCase() === 'cpf')) return { tipo: 'pessoa_fisica' };
  // Sem publicIds, o handle ainda pode trazer o documento em outros registros.
  return { documento: entidade?.handle, tipo: 'indeterminado' };
}

/**
 * Resposta `.br` com titular nomeado e sem `publicIds`.
 *
 * Só vale para `.br`: em TLD genérico a ausência de documento é o normal do
 * registro, não uma degradação. Ver `titularDocumentoOmitido`.
 */
function degradadaBr(
  bruto: RdapDominio,
  registrante: RdapEntidade | undefined,
  tipo: 'pessoa_juridica' | 'pessoa_fisica' | 'indeterminado',
): boolean {
  const nome = bruto.ldhName ?? bruto.unicodeName ?? '';
  return nome.endsWith('.br') && registrante !== undefined && tipo === 'indeterminado';
}

export interface OpcoesRdap extends OpcoesHttp {
  /** Injetável para teste determinístico. */
  agora?: () => Date;
}

/** Garante o segmento `domain/` exigido pela RFC 7482, sem duplicar. */
export function montarBase(base: string): string {
  const comBarra = base.endsWith('/') ? base : `${base}/`;
  return comBarra.endsWith('domain/') ? comBarra : `${comBarra}domain/`;
}

/** Cache do bootstrap da IANA por processo — o arquivo muda raramente. */
let bootstrapEmCache: Map<string, string> | null = null;

async function servidorParaTld(tld: string, opcoes: OpcoesRdap): Promise<string | undefined> {
  if (!bootstrapEmCache) {
    const r = await obterJson<BootstrapIana>(BOOTSTRAP_IANA, opcoes);
    if (!r.ok) return undefined;
    const mapa = new Map<string, string>();
    for (const [tlds, urls] of r.dados.services ?? []) {
      const url = urls.find((u) => u.startsWith('https://')) ?? urls[0];
      if (!url) continue;
      for (const t of tlds) mapa.set(t.toLowerCase(), url.endsWith('/') ? url : `${url}/`);
    }
    bootstrapEmCache = mapa;
  }
  return bootstrapEmCache.get(tld);
}

export function criarConsultaDominioRdap(opcoes: OpcoesRdap = {}): ConsultaDominio {
  const agora = opcoes.agora ?? (() => new Date());
  const FONTE = 'RDAP (Registro.br / IANA)';

  return {
    nome: 'rdap',
    async consultar(dominioBruto) {
      const dominio = limparDominio(dominioBruto);
      if (!dominio || !dominio.includes('.')) {
        return { status: 'dados_insuficientes', faltando: ['domínio válido'] };
      }

      if (SUFIXOS_PUBLICOS.has(dominio)) {
        return {
          status: 'dados_insuficientes',
          faltando: [
            `"${dominio}" é um sufixo público, não um domínio registrável — ` +
              `era esperado algo como "nome.${dominio}"`,
          ],
        };
      }

      const tld = dominio.split('.').pop()!;
      const base = tld === 'br' ? RDAP_BR : await servidorParaTld(tld, opcoes);
      if (!base) {
        return {
          status: 'indisponivel',
          fonte: FONTE,
          motivo: `nenhum servidor RDAP conhecido para .${tld}`,
        };
      }

      // O caminho RDAP é sempre {base}domain/{nome} (RFC 7482 §3.1.3). A base
      // do bootstrap da IANA vem SEM o segmento "domain/", e concatenar direto
      // gera 400 no servidor do TLD. Só acrescenta quando falta.
      const url = `${montarBase(base)}${encodeURIComponent(dominio)}`;
      const r = await obterJson<RdapDominio>(url, opcoes);
      const dataAcesso = agora().toISOString();

      if (r.ok) {
        const dados = interpretarRdap(r.dados, agora());
        // 200 com corpo que não diz nada. Acontece em zona não registrável e
        // em servidor que responde stub. Não é `ok`: nada foi verificado.
        if (!dados.criadoEm && !dados.titular && !dados.titularRedigido) {
          return {
            status: 'indisponivel',
            fonte: FONTE,
            motivo:
              `o servidor RDAP respondeu para ${dominio} sem data de registro ` +
              `nem titular — nada foi possível verificar`,
          };
        }
        return { status: 'ok', dados, fonte: FONTE, url, dataAcesso };
      }
      if (r.tipo === 'nao_encontrado') {
        return {
          status: 'nada_localizado',
          fonte: FONTE,
          url,
          dataAcesso,
          detalhe: `nenhum registro RDAP para ${dominio}`,
        };
      }
      return { status: 'indisponivel', fonte: FONTE, motivo: r.motivo };
    },
  };
}

/** Reset do cache — só para teste. */
export function limparCacheBootstrap(): void {
  bootstrapEmCache = null;
}
