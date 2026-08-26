/**
 * Executa o `vigiar.ts` e transforma o stdout dele em eventos.
 *
 * Uma varredura por vez, e isso não é limitação de implementação: o
 * `rdap.registro.br` degrada em rajada e para de publicar o titular — duas
 * varreduras concorrentes produzem MENOS achado nas duas, e a degradação se lê
 * como "está tudo limpo".
 *
 * O histórico de eventos fica em memória para que o navegador que assina o SSE
 * depois do início não perca o começo — numa apresentação, recarregar a página
 * não pode zerar a tela.
 */
import { spawn } from 'node:child_process';

import type { EntradaVarredura } from './entrada.ts';
import { criarParser, eventoErro, eventoFim, type Evento } from './eventos.ts';

export interface VarreduraEmCurso {
  id: string;
  marca: string;
  arquivoJson: string;
  viva: boolean;
}

type Ouvinte = (e: Evento) => void;

const eventos = new Map<string, Evento[]>();
const ouvintes = new Map<string, Set<Ouvinte>>();
let atual: VarreduraEmCurso | undefined;
let sequencia = 0;

export const emCurso = (): VarreduraEmCurso | undefined => (atual?.viva ? atual : undefined);
export const historico = (id: string): Evento[] => eventos.get(id) ?? [];

export function assinar(id: string, ouvinte: Ouvinte): () => void {
  const grupo = ouvintes.get(id) ?? new Set<Ouvinte>();
  grupo.add(ouvinte);
  ouvintes.set(id, grupo);
  return () => grupo.delete(ouvinte);
}

const publicar = (id: string, e: Evento): void => {
  const guardados = eventos.get(id);
  if (guardados) guardados.push(e);
  for (const o of ouvintes.get(id) ?? []) o(e);
};

/** `AAAAMMDD-HHMM` local, para o nome do arquivo não sobrescrever rodada anterior. */
const instante = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

export function iniciarVarredura(
  entrada: EntradaVarredura,
  slugDe: (marca: string) => string,
): VarreduraEmCurso {
  const id = `v${++sequencia}`;
  const arquivoJson = `resultados/json/${slugDe(entrada.marca)}-${instante()}.json`;
  atual = { id, marca: entrada.marca, arquivoJson, viva: true };
  eventos.set(id, []);

  // Vetor de argumentos, sem shell. É a segunda camada da defesa que começa na
  // validação: mesmo que um caractere estranho passasse por lá, aqui ele é
  // argumento e não comando.
  const filho = spawn(
    process.execPath,
    [
      '--experimental-strip-types',
      '--no-warnings',
      'src/cli/vigiar.ts',
      entrada.marca,
      '--oficiais',
      entrada.oficiais.join(','),
      '--limite',
      String(entrada.limite),
      '--json',
      arquivoJson,
      '--eventos',
    ],
    { cwd: process.cwd(), shell: false },
  );

  const parser = criarParser();
  filho.stdout.setEncoding('utf8');
  filho.stdout.on('data', (pedaco: string) => {
    for (const e of parser.consumir(pedaco)) publicar(id, e);
  });

  const errosDoProcesso: string[] = [];
  filho.stderr.setEncoding('utf8');
  filho.stderr.on('data', (t: string) => {
    errosDoProcesso.push(t);
    if (errosDoProcesso.length > 40) errosDoProcesso.shift();
  });

  filho.on('error', (e) =>
    publicar(id, eventoErro(`não foi possível executar o motor: ${e.message}`)),
  );

  filho.on('close', (codigo) => {
    if (codigo !== 0) {
      // Falha nunca vira conclusão silenciosa: é o defeito que matou 24 marcas
      // de uma rodada de 30 em 26/08/2026 sem uma linha de aviso.
      publicar(
        id,
        eventoErro(
          `o motor saiu com código ${codigo}. Fim do stderr:\n${errosDoProcesso.join('').slice(-1200)}`,
        ),
      );
    }
    publicar(id, eventoFim(codigo ?? -1));
    if (atual?.id === id) atual = { ...atual, viva: false };
  });

  return atual;
}
