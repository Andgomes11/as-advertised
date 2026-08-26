/**
 * A fronteira entre o campo de texto do navegador e o `spawn`.
 *
 * O console executa um processo com o que o usuário digitou. Duas defesas em
 * camada: aqui, uma lista de caracteres permitidos; no `varredura.ts`, `spawn`
 * com vetor de argumentos e sem shell. Qualquer uma sozinha seria suficiente na
 * teoria, e é justamente por isso que existem as duas.
 */

export type Validacao<T> =
  | { ok: true; valor: T }
  | { ok: false; motivo: string; campo: string };

export interface EntradaVarredura {
  marca: string;
  oficiais: string[];
  limite: number;
}

/** Letra (com acento), dígito, espaço e a pontuação que aparece em nome de marca. */
const MARCA_PERMITIDA = /^[\p{L}\p{N} .&'-]{2,60}$/u;

/** Rótulos alfanuméricos separados por ponto, com hífen no meio. Pelo menos um ponto. */
const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Minúsculas, dígito e hífen. Sem ponto e sem barra — é o que barra travessia. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

const LIMITE_MIN = 50;
const LIMITE_MAX = 2000;
const LIMITE_PADRAO = 800;

const recusa = (campo: string, motivo: string): Validacao<never> => ({ ok: false, campo, motivo });

export function validarVarredura(bruto: unknown): Validacao<EntradaVarredura> {
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    return recusa('corpo', 'o corpo da requisição precisa ser um objeto JSON');
  }
  const b = bruto as Record<string, unknown>;

  const marca = typeof b.marca === 'string' ? b.marca.trim() : '';
  if (!MARCA_PERMITIDA.test(marca)) {
    return recusa(
      'marca',
      "a marca aceita letras, números, espaço e . & ' - com 2 a 60 caracteres",
    );
  }
  // `&` fica permitido porque C&A e Tok & Stok são marcas reais; `&&` não é nome
  // de marca nenhuma, e não custa nada recusar.
  if (/&&|\|\||;/.test(marca)) {
    return recusa('marca', 'a marca não pode conter && || ou ;');
  }
  // Marca começando com hífen é o caso que quase passou batido, e ele não é
  // execução de comando: é troca silenciosa de opção. O `vigiar.ts` encontra a
  // marca com `args.find(a => !a.startsWith('--'))`, então uma marca chamada
  // "--limite" entraria no lugar de um parâmetro e a varredura rodaria com
  // configuração trocada sem erro nenhum.
  if (marca.startsWith('-')) {
    return recusa('marca', 'a marca não pode começar com hífen');
  }

  const cru = typeof b.oficiais === 'string' ? b.oficiais.split(',') : b.oficiais;
  if (!Array.isArray(cru)) return recusa('oficiais', 'informe ao menos um domínio oficial');
  const oficiais = cru
    .map((o) => (typeof o === 'string' ? o.trim().toLowerCase() : ''))
    .filter((o) => o.length > 0);
  if (oficiais.length === 0) {
    // Sem oficiais, o primeiro alerta seria sobre o site da própria marca — o
    // `vigiar` já recusa por isso, e o console recusa antes de gastar o processo.
    return recusa('oficiais', 'informe ao menos um domínio oficial');
  }
  const ruim = oficiais.find((o) => o.length < 4 || o.length > 253 || !HOSTNAME.test(o));
  if (ruim !== undefined) return recusa('oficiais', `"${ruim}" não parece um domínio`);

  const limite = b.limite === undefined ? LIMITE_PADRAO : b.limite;
  if (
    typeof limite !== 'number' ||
    !Number.isInteger(limite) ||
    limite < LIMITE_MIN ||
    limite > LIMITE_MAX
  ) {
    return recusa('limite', `o limite precisa ser inteiro entre ${LIMITE_MIN} e ${LIMITE_MAX}`);
  }

  return { ok: true, valor: { marca, oficiais, limite } };
}

export function validarSlug(bruto: unknown): Validacao<string> {
  const slug = typeof bruto === 'string' ? bruto : '';
  if (!SLUG.test(slug)) {
    return recusa('slug', 'identificador de relatório inválido');
  }
  return { ok: true, valor: slug };
}
