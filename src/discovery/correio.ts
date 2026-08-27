/**
 * O domínio parecido que está montado para receber e-mail.
 *
 * É ameaça diferente da vitrine falsa, e mais urgente. Loja falsa engana quem
 * chega nela; caixa de correio num domínio que imita a marca conversa com
 * fornecedor, com cliente e com o financeiro da marca de verdade — e o vetor
 * inteiro era invisível aqui, porque até 26/08/2026 o motor consultava só
 * `resolve4`.
 *
 * O sinal é independente da página. Na medição da Havaianas, `havaianassale.com`
 * é impostura confirmada e tem MX de estacionamento; `havaianas-shop.com` e
 * `havaianasbrasiloficial.com` estavam em "não classificáveis" — sem página para
 * julgar — e têm caixa de correio no domínio que imita a marca. Ter MX não
 * acompanha ter loja, e é por isso que vira grupo próprio em vez de agravante.
 *
 * A parte difícil não é consultar, é separar. Dez dos 34 domínios vivos "têm MX"
 * e só quatro querem dizer alguma coisa; contar os dez faria o grupo gritar toda
 * rodada, e sinal que grita sempre é sinal que ninguém lê.
 */

/** O que `dns.resolveMx` devolve. Declarado aqui para o módulo não depender de `node:dns`. */
export interface RegistroMx {
  prioridade: number;
  exchange: string;
}

export type EstadoDoCorreio =
  /** Nenhum registro. Não sabemos nada — não é o mesmo que recusar. */
  | 'ausente'
  /** Null MX (RFC 7505): o dono publicou "este domínio não aceita e-mail". */
  | 'recusa'
  /** MX que veio junto com o estacionamento. Não é caixa de ninguém. */
  | 'estacionado'
  /** A troca não é um host roteável. Configuração quebrada ou entulho. */
  | 'invalido'
  /** Caixa de correio alcançável. O único estado que conta. */
  | 'configurado';

export interface Correio {
  estado: EstadoDoCorreio;
  /** Hosts em ordem de entrega, isto é, por prioridade crescente. */
  hosts: string[];
  /** Frase pronta para o relatório. Todo estado tem uma. */
  motivo: string;
}

/**
 * Provedores que põem MX no domínio sozinhos, como parte do estacionamento.
 *
 * Curta e por sufixo, porque a lista completa não existe e fingir que existe é
 * pior: o que não estiver aqui cai em `configurado`, que é o lado seguro do erro
 * — um falso positivo aparece no relatório e é conferido à mão, um falso negativo
 * não aparece em lugar nenhum.
 */
const ESTACIONAMENTO = [
  'parkmail.dynadot.com',
  'park-mx.above.com',
  'parkingcrew.net',
  'mx.sedoparking.com',
  'parklogic.com',
  'bodis.com',
];

/** Host que serve para entregar e-mail: tem ponto e não aponta para a própria máquina. */
function roteavel(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (h === '' || h === 'localhost' || h === '0.0.0.0') return false;
  if (h.endsWith('.invalid') || h.endsWith('.localhost') || h.endsWith('.local')) return false;
  return h.includes('.');
}

const ehEstacionamento = (host: string): boolean => {
  const h = host.toLowerCase().replace(/\.$/, '');
  return ESTACIONAMENTO.some((p) => h === p || h.endsWith(`.${p}`));
};

export function interpretarMx(registros: readonly RegistroMx[]): Correio {
  if (registros.length === 0) {
    return { estado: 'ausente', hosts: [], motivo: 'nenhum registro MX' };
  }

  const ordenados = [...registros].sort((a, b) => a.prioridade - b.prioridade);
  const hosts = ordenados.map((r) => r.exchange);

  // RFC 7505 antes de tudo: um único registro com troca vazia ou "." é uma
  // declaração de que o domínio não recebe e-mail. Lido como host quebrado,
  // viraria `invalido`; lido como presença de MX, viraria ameaça. É o oposto das
  // duas coisas — e foram três dos dez na medição.
  const soUm = ordenados.length === 1;
  const troca = (ordenados[0]?.exchange ?? '').trim().replace(/\.$/, '');
  if (soUm && troca === '') {
    return { estado: 'recusa', hosts: [], motivo: 'null MX: o domínio recusa e-mail (RFC 7505)' };
  }

  const uteis = hosts.filter((h) => roteavel(h) && !ehEstacionamento(h));
  if (uteis.length > 0) {
    return {
      estado: 'configurado',
      hosts,
      motivo: `caixa de correio configurada em ${uteis[0]}`,
    };
  }

  if (hosts.some(ehEstacionamento)) {
    return { estado: 'estacionado', hosts, motivo: 'MX do provedor de estacionamento' };
  }

  return { estado: 'invalido', hosts, motivo: `MX não roteável (${hosts.join(', ')})` };
}
