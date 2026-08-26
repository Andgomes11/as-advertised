/**
 * A composição: print (+ link, quando houver) → análise.
 *
 * Mora fora de `engine/` de propósito. O motor não faz I/O e essa restrição é
 * o que permite rodar a avaliação sem rede; aqui é o oposto — é o lugar onde
 * extrator, fontes e motor são amarrados, e é o único lugar do código que fala
 * com o mundo inteiro de uma vez.
 */
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

import { analisar } from '../engine/analisar.ts';
import { enriquecer } from '../engine/enriquecer.ts';
import { adaptadorVazio } from '../sources/adapter.ts';
import { criarLeituraDestino } from '../sources/destino.ts';
import { criarConsultaDominioRdap } from '../sources/rdap.ts';
import { aplicarUrlInformada } from '../eval/lote.ts';
import type { Extrator, MidiaSuportada } from '../extractor/extrair.ts';
import type { Analise, CasoExtraido, Evidencia } from '../domain/types.ts';

export const MIDIA: Record<string, MidiaSuportada> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function midiaDe(caminho: string): MidiaSuportada | undefined {
  return MIDIA[extname(caminho).toLowerCase()];
}

export type ResultadoVerificacao =
  | {
      status: 'ok';
      caso: CasoExtraido;
      analise: Analise;
      limitacoes: string[];
      /**
       * Fato com fonte e data que NÃO move a classificação — idade de domínio,
       * titularidade. Precisa sair no laudo: mover um sinal para contexto e
       * não imprimi-lo não é rebaixar, é apagar.
       */
      contexto: Evidencia[];
    }
  | { status: 'falha'; motivo: string };

export interface OpcoesVerificacao {
  extrator: Extrator;
  id: string;
  /** Link de destino informado junto do print — o que o Ad Library entrega. */
  url?: string;
  /** Sem rede: só extração, sem RDAP e sem ler a página. */
  semRede?: boolean;
}

export async function verificarMaterial(
  caminho: string,
  opcoes: OpcoesVerificacao,
): Promise<ResultadoVerificacao> {
  const midia = midiaDe(caminho);
  if (!midia) {
    return { status: 'falha', motivo: `extensão não suportada: ${extname(caminho) || '(nenhuma)'}` };
  }

  const extraido = await opcoes.extrator.extrair(
    { base64: readFileSync(caminho).toString('base64'), midia },
    { id: opcoes.id },
  );
  if (extraido.status !== 'ok') {
    return { status: 'falha', motivo: `extração ${extraido.status}: ${extraido.motivo}` };
  }

  const caso = opcoes.url ? aplicarUrlInformada(extraido.caso, opcoes.url) : extraido.caso;

  const enriquecido = opcoes.semRede
    ? { caso, limitacoes: ['Execução sem rede: nenhuma fonte foi consultada.'], evidencias: [] }
    : await enriquecer(caso, {
        dominio: criarConsultaDominioRdap({ timeoutMs: 15_000 }),
        destino: criarLeituraDestino({ timeoutMs: 20_000 }),
      });

  const analise = await analisar(enriquecido.caso, { fontes: adaptadorVazio });

  return {
    status: 'ok',
    caso: enriquecido.caso,
    analise,
    limitacoes: [...new Set([...enriquecido.limitacoes, ...analise.limitacoes])],
    contexto: enriquecido.evidencias,
  };
}
