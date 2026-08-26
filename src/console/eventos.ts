/**
 * O formato de fio entre o `vigiar` e o console — construído de um lado, lido do
 * outro, definido num lugar só.
 *
 * NDJSON, e não o relatório em texto, porque o console teria de fazer parsing de
 * prosa formatada para humano: qualquer ajuste de layout do relatório quebraria a
 * demonstração sem erro nenhum, na frente do cliente.
 */

export interface DadosDominio {
  dominio: string;
  natureza: string;
  ameaca: boolean;
  usaMarca: boolean;
  idadeDias?: number;
  titular?: string;
  motivo: string;
}

export type Evento =
  | { t: 'fase'; fase: string; n: number; de: number }
  | {
      t: 'dominio';
      i: number;
      de: number;
      dominio: string;
      natureza: string;
      ameaca: boolean;
      usaMarca: boolean;
      idadeDias: number | null;
      titular: string | null;
      motivo: string;
    }
  | { t: 'resumo'; contadores: Record<string, number>; arquivoJson: string | null }
  | { t: 'erro'; motivo: string }
  | { t: 'fim'; codigo: number };

export const eventoFase = (fase: string, n: number, de: number): Extract<Evento, { t: 'fase' }> => ({
  t: 'fase',
  fase,
  n,
  de,
});

export const eventoDominio = (
  i: number,
  de: number,
  d: DadosDominio,
): Extract<Evento, { t: 'dominio' }> => ({
  t: 'dominio',
  i,
  de,
  dominio: d.dominio,
  natureza: d.natureza,
  ameaca: d.ameaca,
  usaMarca: d.usaMarca,
  // `undefined` desaparece no JSON.stringify e o outro lado não distingue
  // "não sei" de "não veio a chave". `null` atravessa o fio.
  idadeDias: d.idadeDias ?? null,
  titular: d.titular ?? null,
  motivo: d.motivo,
});

export const eventoResumo = (
  contadores: Record<string, number>,
  arquivoJson: string | null,
): Extract<Evento, { t: 'resumo' }> => ({ t: 'resumo', contadores, arquivoJson });

export const eventoErro = (motivo: string): Extract<Evento, { t: 'erro' }> => ({ t: 'erro', motivo });

export const eventoFim = (codigo: number): Extract<Evento, { t: 'fim' }> => ({ t: 'fim', codigo });

const TIPOS = new Set(['fase', 'dominio', 'resumo', 'erro', 'fim']);

export function criarParser(): { consumir(texto: string): Evento[]; resto(): string } {
  let buffer = '';
  return {
    consumir(texto: string): Evento[] {
      buffer += texto;
      const partes = buffer.split('\n');
      // A última parte pode ser uma linha incompleta: fica para o próximo pedaço.
      buffer = partes.pop() ?? '';
      const saida: Evento[] = [];
      for (const linha of partes) {
        const limpa = linha.trim();
        if (!limpa) continue;
        let obj: unknown;
        try {
          obj = JSON.parse(limpa);
        } catch {
          saida.push(eventoErro(`linha ilegível do processo: ${limpa.slice(0, 120)}`));
          continue;
        }
        // Sem `t` conhecido, descarta. Adivinhar o tipo seria inventar evento.
        if (
          typeof obj === 'object' &&
          obj !== null &&
          TIPOS.has(String((obj as { t?: unknown }).t))
        ) {
          saida.push(obj as Evento);
        }
      }
      return saida;
    },
    resto: () => buffer,
  };
}
