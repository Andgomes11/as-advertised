/**
 * Cliente de CNPJ.
 *
 * Duas fontes abertas e sem chave, em cascata: BrasilAPI e, se ela falhar,
 * Minha Receita. As duas servem os mesmos dados públicos do cadastro da
 * Receita Federal, com formatos de resposta parecidos mas não iguais.
 *
 * A cascata existe porque nenhuma das duas tem SLA — são serviços mantidos
 * pela comunidade. Se as duas caírem, a consulta devolve `indisponivel` e o
 * laudo escreve a limitação. Nunca um alerta.
 *
 * Sobre CNPJ alfanumérico: o formato passou a ser emitido em julho de 2026 e
 * o suporte nessas duas fontes é incerto. Em vez de deixar o usuário com um
 * 404 confuso, a consulta detecta o formato e devolve `indisponivel` com o
 * motivo explícito. O validador local (documento.ts) já aceita os dois.
 */
import { obterJson, type OpcoesHttp } from './http.ts';
import { analisarCnpj, formatarCnpj } from './documento.ts';
import { diasEntre, type Consulta, type ConsultaCnpj, type InfoCnpj } from './consultas.ts';

/** Resposta da BrasilAPI (subconjunto que usamos). */
interface RespostaBrasilApi {
  cnpj?: string;
  razao_social?: string;
  nome_fantasia?: string;
  descricao_situacao_cadastral?: string;
  data_situacao_cadastral?: string;
  data_inicio_atividade?: string;
  // O nome deste campo divergiu entre as fontes na verificação ao vivo: a
  // BrasilAPI devolveu vazio em `descricao_natureza_juridica` para CNPJ que
  // claramente tem natureza. Tenta as variações conhecidas.
  descricao_natureza_juridica?: string;
  natureza_juridica?: string;
  codigo_natureza_juridica?: number | string;
  cnae_fiscal?: number | string;
  cnae_fiscal_descricao?: string;
  municipio?: string;
  uf?: string;
  capital_social?: number | string;
  qsa?: { nome_socio?: string; nome?: string }[];
}

function texto(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

function numero(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

export function interpretarBrasilApi(bruto: RespostaBrasilApi, agora: Date): InfoCnpj {
  const situacao = texto(bruto.descricao_situacao_cadastral);
  const abertura = texto(bruto.data_inicio_atividade);
  const cnae = texto(String(bruto.cnae_fiscal ?? ''));

  return {
    cnpj: texto(bruto.cnpj) ?? '',
    razaoSocial: texto(bruto.razao_social) ?? '',
    nomeFantasia: texto(bruto.nome_fantasia),
    situacaoCadastral: situacao,
    // Só afirma ativa quando a fonte disse. undefined ≠ false.
    ativa: situacao ? situacao.toUpperCase() === 'ATIVA' : undefined,
    dataSituacao: texto(bruto.data_situacao_cadastral),
    aberturaEm: abertura,
    idadeDias: abertura ? diasEntre(abertura, agora) : undefined,
    naturezaJuridica:
      texto(bruto.descricao_natureza_juridica) ??
      texto(bruto.natureza_juridica) ??
      texto(String(bruto.codigo_natureza_juridica ?? '')),
    cnaePrincipal:
      cnae && texto(bruto.cnae_fiscal_descricao)
        ? { codigo: cnae, descricao: texto(bruto.cnae_fiscal_descricao)! }
        : undefined,
    municipio: texto(bruto.municipio),
    uf: texto(bruto.uf),
    capitalSocial: numero(bruto.capital_social),
    socios: (bruto.qsa ?? [])
      .map((s) => texto(s.nome_socio) ?? texto(s.nome))
      .filter((n): n is string => Boolean(n)),
  };
}

export interface OpcoesCnpj extends OpcoesHttp {
  agora?: () => Date;
  /** Ordem das fontes. Padrão: BrasilAPI e depois Minha Receita. */
  fontes?: readonly ('brasilapi' | 'minhareceita')[];
}

const ENDERECOS = {
  brasilapi: (c: string) => `https://brasilapi.com.br/api/cnpj/v1/${c}`,
  minhareceita: (c: string) => `https://minhareceita.org/${c}`,
} as const;

const NOMES = {
  brasilapi: 'BrasilAPI (cadastro CNPJ da Receita Federal)',
  minhareceita: 'Minha Receita (cadastro CNPJ da Receita Federal)',
} as const;

export function criarConsultaCnpj(opcoes: OpcoesCnpj = {}): ConsultaCnpj {
  const agora = opcoes.agora ?? (() => new Date());
  const fontes = opcoes.fontes ?? (['brasilapi', 'minhareceita'] as const);

  return {
    nome: 'cnpj',
    async consultar(bruto) {
      const analise = analisarCnpj(bruto);

      if (!analise.valido) {
        // Isto não é falha de consulta: é um achado. Um CNPJ que não fecha o
        // dígito verificador não existe, e quem o descobre é código local.
        return {
          status: 'nada_localizado',
          fonte: 'Validação local de dígito verificador (módulo 11)',
          url: '',
          dataAcesso: agora().toISOString(),
          detalhe: `o CNPJ informado é inválido: ${analise.motivo}`,
        };
      }

      if (analise.formato === 'alfanumerico') {
        return {
          status: 'indisponivel',
          fonte: NOMES.brasilapi,
          motivo:
            'CNPJ alfanumérico (formato emitido a partir de julho de 2026); ' +
            'as fontes abertas usadas aqui ainda não confirmaram suporte',
        };
      }

      let ultimoMotivo = 'nenhuma fonte configurada';
      for (const chave of fontes) {
        const url = ENDERECOS[chave](analise.normalizado);
        const r = await obterJson<RespostaBrasilApi>(url, opcoes);
        const dataAcesso = agora().toISOString();

        if (r.ok) {
          const dados = interpretarBrasilApi(r.dados, agora());
          if (!dados.razaoSocial) {
            ultimoMotivo = 'resposta sem razão social';
            continue;
          }
          return {
            status: 'ok',
            dados: { ...dados, cnpj: dados.cnpj || analise.normalizado },
            fonte: NOMES[chave],
            url,
            dataAcesso,
          };
        }
        if (r.tipo === 'nao_encontrado') {
          return {
            status: 'nada_localizado',
            fonte: NOMES[chave],
            url,
            dataAcesso,
            detalhe: `nenhuma inscrição encontrada para ${formatarCnpj(analise.normalizado)}`,
          };
        }
        ultimoMotivo = r.motivo;
      }

      return { status: 'indisponivel', fonte: 'consulta de CNPJ', motivo: ultimoMotivo };
    },
  };
}
