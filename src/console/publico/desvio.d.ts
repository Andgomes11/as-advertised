/**
 * Tipos de `desvio.js`.
 *
 * O módulo é JavaScript porque roda no navegador sem passo de build; a declaração
 * existe para o teste em TypeScript e para o contrato ficar escrito.
 */
export type PedacoDeDesvio = {
  /** `igual` está no nome real · `extra` sobra no domínio · `falta` o domínio não tem · `tld` sufixo */
  t: 'igual' | 'extra' | 'falta' | 'tld';
  v: string;
};

export function marcarDesvio(dominio: string, marca: string): PedacoDeDesvio[];
