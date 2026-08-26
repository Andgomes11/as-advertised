/**
 * Validação local de CNPJ e CPF.
 *
 * Roda antes de qualquer consulta de rede por dois motivos: economiza a
 * chamada, e um dígito verificador inválido já é um achado por si só — um
 * "CNPJ" impresso num anúncio que não fecha o módulo 11 não existe, e isso
 * não depende de fonte externa nenhuma.
 *
 * O CNPJ alfanumérico passou a ser emitido em julho de 2026. As doze
 * primeiras posições aceitam letras; os dois dígitos verificadores seguem
 * numéricos. Os CNPJ numéricos antigos continuam válidos e conviverão com o
 * novo formato sem prazo de troca — então o validador precisa aceitar os dois.
 * Fonte: Receita Federal, "CNPJ alfanumérico — perguntas e respostas".
 */

/** Mantém 0-9 e A-Z. Descarta pontuação e espaço. */
export function normalizarCnpj(bruto: string): string {
  return bruto.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

export function normalizarCpf(bruto: string): string {
  return bruto.replace(/\D/g, '');
}

/**
 * Converte um caractere para o valor usado no módulo 11: código ASCII menos
 * 48. Dígitos caem em 0-9 e letras em 17-42, exatamente como especifica a
 * Receita ("A" = 65 − 48 = 17).
 */
function valorDoCaractere(c: string): number {
  return c.charCodeAt(0) - 48;
}

function digitoModulo11(base: string): number {
  // Pesos correm de 2 a 9 ciclicamente, da direita para a esquerda.
  let soma = 0;
  let peso = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += valorDoCaractere(base[i]!) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export type FormatoCnpj = 'numerico' | 'alfanumerico';

export interface CnpjAnalisado {
  valido: boolean;
  normalizado: string;
  formato?: FormatoCnpj;
  /** Por que falhou, em linguagem que pode ir para o laudo. */
  motivo?: string;
}

export function analisarCnpj(bruto: string): CnpjAnalisado {
  const n = normalizarCnpj(bruto);

  if (n.length !== 14) {
    return { valido: false, normalizado: n, motivo: `tem ${n.length} caracteres, não 14` };
  }
  if (!/^[0-9A-Z]{12}\d{2}$/.test(n)) {
    return {
      valido: false,
      normalizado: n,
      motivo: 'os dois dígitos verificadores precisam ser numéricos',
    };
  }
  // Repetição total é sintaticamente válida no módulo 11 mas nunca foi
  // emitida. Rejeitar explicitamente evita que 00000000000000 passe.
  if (/^(.)\1{13}$/.test(n)) {
    return { valido: false, normalizado: n, motivo: 'todos os caracteres são iguais' };
  }

  const base = n.slice(0, 12);
  const dv1 = digitoModulo11(base);
  const dv2 = digitoModulo11(base + String(dv1));
  const esperado = `${dv1}${dv2}`;

  if (n.slice(12) !== esperado) {
    return {
      valido: false,
      normalizado: n,
      motivo: `dígito verificador não fecha (esperado ${esperado}, veio ${n.slice(12)})`,
    };
  }

  return {
    valido: true,
    normalizado: n,
    formato: /^\d{14}$/.test(n) ? 'numerico' : 'alfanumerico',
  };
}

export function cnpjValido(bruto: string): boolean {
  return analisarCnpj(bruto).valido;
}

export function formatarCnpj(bruto: string): string {
  const n = normalizarCnpj(bruto);
  if (n.length !== 14) return bruto;
  return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`;
}

/**
 * CPF usa outro esquema de pesos: eles vão de 2 até 11 e NÃO reciclam em 9
 * como no CNPJ. Reaproveitar digitoModulo11 aqui daria dígito errado no
 * primeiro caractere — por isso as duas funções são separadas.
 */
function digitoCpf(base: string): number {
  let soma = 0;
  for (let i = 0; i < base.length; i++) {
    soma += Number(base[i]) * (base.length + 1 - i);
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export function cpfValido(bruto: string): boolean {
  const n = normalizarCpf(bruto);
  if (n.length !== 11 || /^(\d)\1{10}$/.test(n)) return false;
  const dv1 = digitoCpf(n.slice(0, 9));
  const dv2 = digitoCpf(n.slice(0, 9) + String(dv1));
  return n.slice(9) === `${dv1}${dv2}`;
}

/**
 * Descobre o que é o identificador colado num campo de pagamento.
 *
 * Serve para a J-02: se o favorecido do Pix é CPF e o vendedor declarado é
 * uma empresa, isso é sinal — mas exige a distinção entre "é um CPF" e
 * "é um número que não é documento nenhum".
 */
export type TipoDocumento = 'cnpj' | 'cpf' | 'desconhecido';

export function classificarDocumento(bruto: string): TipoDocumento {
  const alfa = normalizarCnpj(bruto);
  if (alfa.length === 14 && cnpjValido(alfa)) return 'cnpj';
  const num = normalizarCpf(bruto);
  if (num.length === 11 && cpfValido(num)) return 'cpf';
  return 'desconhecido';
}
