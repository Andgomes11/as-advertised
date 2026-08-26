import {
  CONFIANCAS,
  FORCAS_FONTE,
  GRAVIDADES,
  type Confianca,
  type ForcaFonte,
  type Gravidade,
} from './types.ts';

function ordenador<T extends readonly string[]>(escala: T) {
  const posicao = new Map(escala.map((v, i) => [v, i]));
  return {
    indice(valor: T[number]): number {
      const i = posicao.get(valor);
      if (i === undefined) throw new Error(`valor fora da escala: ${valor}`);
      return i;
    },
    maior(a: T[number], b: T[number]): T[number] {
      return this.indice(a) >= this.indice(b) ? a : b;
    },
    menor(a: T[number], b: T[number]): T[number] {
      return this.indice(a) <= this.indice(b) ? a : b;
    },
    maiorDe(valores: readonly T[number][], padrao: T[number]): T[number] {
      return valores.reduce<T[number]>((acc, v) => this.maior(acc, v), padrao);
    },
    aoMenos(valor: T[number], piso: T[number]): boolean {
      return this.indice(valor) >= this.indice(piso);
    },
  };
}

export const gravidade = ordenador(GRAVIDADES);
export const confianca = ordenador(CONFIANCAS);
export const forcaFonte = ordenador(FORCAS_FONTE);

/** Manual §8.3: a confiança de um achado deriva da força da fonte. */
export function confiancaDeForca(forca: ForcaFonte): Confianca {
  switch (forca) {
    case 'Alta':
      return 'Alta';
    case 'Média':
      return 'Média';
    default:
      return 'Baixa';
  }
}

export function tetoDeGravidade(nivel: Gravidade, teto: Gravidade): Gravidade {
  return gravidade.menor(nivel, teto) as Gravidade;
}
