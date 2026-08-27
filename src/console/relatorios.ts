/**
 * Ler o que as rodadas gravaram, sem esconder o que estiver defeituoso.
 *
 * A marca é identificada pelo campo `marca` de DENTRO do JSON, e não pelo nome do
 * arquivo. É o que deixa conviver os 30 arquivos gravados pelo `rodada.sh`
 * (`aurelia.json`) com os que o console grava (`aurelia-20260826-1604.json`),
 * sem migração e sem sobrescrever histórico.
 *
 * Arquivo ilegível entra na lista com o defeito nomeado. Omitir seria a sexta
 * ocorrência do mesmo defeito de 26/08/2026: ausência que se lê como ausência de
 * problema.
 */
import { readFileSync, readdirSync } from 'node:fs';

import { agrupar, conjuntos, type AchadoResumivel } from '../discovery/resumo.ts';

export interface AchadoJson extends AchadoResumivel {
  motivo: string;
  usaMarca: boolean;
  urlFinal?: string;
  impressao?: { titulo: string; cabecalhos: string[]; hash: string };
  regras: string[];
  degradado: boolean;
  nivel: string;
  /**
   * Hosts de e-mail, quando há.
   *
   * `correio` (o estado) vem de `AchadoResumivel`; só os hosts são daqui, porque
   * quem lê o relatório quer ver para onde a caixa aponta. Ausente em toda rodada
   * gravada antes de 26/08/2026 — e ausente significa "não foi consultado", nunca
   * "não tem".
   */
  correioHosts?: string[];
}

export interface RodadaLida {
  arquivo: string;
  marca: string;
  rodadaEm: string;
  candidatosGerados: number;
  ativosEmDns: number;
  respostasRdapDegradadas: number;
  /** Assinatura do classificador da rodada. Ausente nas rodadas anteriores a 26/08. */
  motor?: string;
  achados: AchadoJson[];
  /** Nomeado quando o arquivo não deu para ler direito. Nunca motivo de omissão. */
  defeito?: string;
}

/**
 * Conferência humana de um achado ou de um grupo.
 *
 * `descartar` é campo explícito, e não interpretação da prosa do veredito: o
 * código não pode depender de ler "não é impostura" no texto para tirar um
 * achado da conta.
 */
export interface Conferido {
  veredito: string;
  nota: string;
  quem: string;
  quando: string;
  /** Conferido e derrubado: sai da contagem de urgência. */
  descartar?: boolean;
}

export interface LinhaDeMarca {
  marca: string;
  slug: string;
  arquivo: string;
  rodadaEm: string;
  /** Quantas rodadas existem desta marca. */
  rodadas: number;
  /** Quantas variações a leitura testou. Uma varredura curta não pode parecer completa. */
  variacoes: number;
  contadores: {
    vivos: number;
    imitando: number;
    homonimos: number;
    retidos: number;
    redirecionam: number;
    defensivos: number;
    inacessiveis: number;
    conjuntos: number;
    degradadas: number;
    /** Apontados pelo motor e derrubados na conferência à mão. */
    descartados: number;
  };
  defeito?: string;
}

/** O mesmo slug que o `tools/rodada.sh` produz, para os nomes não divergirem. */
export function slugDe(marca: string): string {
  return marca
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const semExtensao = (arquivo: string): string => arquivo.replace(/\.json$/i, '');

export function interpretarRodada(arquivo: string, texto: string): RodadaLida {
  const vazia: RodadaLida = {
    arquivo,
    marca: semExtensao(arquivo),
    rodadaEm: '',
    candidatosGerados: 0,
    ativosEmDns: 0,
    respostasRdapDegradadas: 0,
    achados: [],
  };

  let bruto: Record<string, unknown>;
  try {
    const lido: unknown = JSON.parse(texto);
    if (typeof lido !== 'object' || lido === null || Array.isArray(lido)) {
      throw new Error('não é objeto');
    }
    bruto = lido as Record<string, unknown>;
  } catch {
    return { ...vazia, defeito: 'arquivo ilegível: não é JSON de objeto' };
  }

  const marca =
    typeof bruto.marca === 'string' && bruto.marca.trim() ? bruto.marca.trim() : undefined;
  const numero = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  return {
    arquivo,
    marca: marca ?? semExtensao(arquivo),
    rodadaEm: typeof bruto.rodadaEm === 'string' ? bruto.rodadaEm : '',
    candidatosGerados: numero(bruto.candidatosGerados),
    ativosEmDns: numero(bruto.ativosEmDns),
    respostasRdapDegradadas: numero(bruto.respostasRdapDegradadas),
    motor: typeof bruto.motor === 'string' ? bruto.motor : undefined,
    achados: Array.isArray(bruto.achados) ? (bruto.achados as AchadoJson[]) : [],
    defeito: marca ? undefined : 'sem o campo "marca" — a marca veio do nome do arquivo',
  };
}

export function lerRodadas(dir: string): RodadaLida[] {
  let nomes: string[];
  try {
    nomes = readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.json'));
  } catch {
    return [];
  }
  // `conferido.json` mora no mesmo lugar e não é rodada. Sem esta exclusão, ele
  // apareceria na lista de marcas como uma rodada defeituosa.
  return nomes
    .filter((n) => n !== 'conferido.json')
    .map((n) => {
      try {
        return interpretarRodada(n, readFileSync(`${dir}/${n}`, 'utf8'));
      } catch (e) {
        return interpretarRodada(n, `ilegível em disco: ${String(e)}`);
      }
    });
}

/**
 * Aplica a conferência à mão sobre as imposturas de uma rodada.
 *
 * A segunda rodada apontou 8 imposturas e a conferência derrubou 6. Se a
 * contagem não refletir isso, a conferência não serve para nada — e o número que
 * a pessoa lê na tela é o errado. Mesmo movimento do painel da Aurelia com a
 * `aurelia.online`: o descartado sai da conta e vai para um bloco próprio, com
 * o motivo escrito. Sai da conta, nunca do relatório.
 */
export function separarDescartados(
  lojas: readonly AchadoJson[],
  conferido: Record<string, Conferido>,
): { sobraram: AchadoJson[]; descartados: (AchadoJson & { conferencia: Conferido })[] } {
  const sobraram: AchadoJson[] = [];
  const descartados: (AchadoJson & { conferencia: Conferido })[] = [];
  for (const l of lojas) {
    const c = conferido[`dominio:${l.dominio}`];
    if (c?.descartar) descartados.push({ ...l, conferencia: c });
    else sobraram.push(l);
  }
  return { sobraram, descartados };
}

export function listar(
  rodadas: readonly RodadaLida[],
  conferido: Record<string, Conferido> = {},
): LinhaDeMarca[] {
  const porMarca = new Map<string, RodadaLida[]>();
  for (const r of rodadas) {
    const grupo = porMarca.get(r.marca) ?? [];
    grupo.push(r);
    porMarca.set(r.marca, grupo);
  }

  const linhas: LinhaDeMarca[] = [];
  for (const [marca, grupo] of porMarca) {
    const maisRecente = [...grupo].sort((a, b) => b.rodadaEm.localeCompare(a.rodadaEm))[0]!;
    const g = agrupar(maisRecente.achados);
    const { sobraram, descartados } = separarDescartados(g.lojas, conferido);
    linhas.push({
      marca,
      slug: slugDe(marca),
      arquivo: maisRecente.arquivo,
      rodadaEm: maisRecente.rodadaEm,
      rodadas: grupo.length,
      variacoes: maisRecente.candidatosGerados,
      contadores: {
        vivos: maisRecente.ativosEmDns,
        imitando: sobraram.length,
        homonimos: g.homonimos.length,
        retidos: g.parados.length,
        redirecionam: g.redirecionam.length,
        defensivos: g.defensivos.length,
        inacessiveis: g.inacessiveis.length,
        conjuntos: conjuntos(maisRecente.achados).length,
        degradadas: maisRecente.respostasRdapDegradadas,
        descartados: descartados.length,
      },
      defeito: maisRecente.defeito,
    });
  }

  return linhas.sort((a, b) => a.marca.localeCompare(b.marca, 'pt-BR'));
}
