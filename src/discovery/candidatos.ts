/**
 * Descoberta — domínios candidatos a se passar por uma marca.
 *
 * É a peça que separa o verificador do produto vendável. O motor sabe julgar um
 * domínio que alguém já suspeitou; proteção de marca é, antes disso, um
 * problema de **achar** — o cliente quer saber de `magazineluiza-ofertas.com.br`
 * antes do cliente dele cair nele.
 *
 * A alternativa seria Certificate Transparency, que enxerga certificado emitido
 * de verdade em vez de adivinhar nomes. Foi a primeira escolha e caiu, e em
 * 26/08/2026 foi testada de novo — os três caminhos gratuitos continuam fechados:
 *
 *   crt.sh                 502 em três tentativas espaçadas
 *   certspotter (grátis)   devolve `connect.havaianas.com`: subdomínio do domínio
 *                          consultado, nunca `havaianas-shop.shop`
 *   certstream (calidog)   o WebSocket ABRE e não chega mensagem nenhuma em 20s,
 *                          que é o pior modo de falha porque parece conectado
 *
 * O certstream.dev, escrito como substituto, não publica endpoint público: é só
 * auto-hospedado. Então CT hoje custa ou operar um agregador ligado o tempo todo
 * consumindo os logs, ou contrato. O valor continua real — CT acha o que
 * permutação não imagina, que é a limitação desta abordagem inteira — mas é
 * decisão de infraestrutura, não uma linha de código. Registrado aqui para
 * ninguém reabrir o caminho sem saber que ele foi medido duas vezes.
 *
 * Geração é barata e previsível. O caro é resolver DNS e verificar, então este
 * módulo só produz a lista — quem filtra é o passo seguinte.
 */

/**
 * Onde loja falsa brasileira se hospeda.
 *
 * A ordem é por valor esperado, não alfabética. `.com.br` primeiro porque é
 * onde o comércio brasileiro vive e onde a conferência de titular funciona;
 * depois a família barata de alta rotatividade.
 *
 * Fundamentado em duas fontes que concordam: as três imposturas achadas em
 * 25/08/2026 estavam TODAS em `.shop`, e o Spamhaus aponta `.cfd`, `.top`,
 * `.xyz`, `.icu`, `.sbs`, `.click`, `.bond` e `.cam` como os de maior taxa de
 * abuso proporcional. Nenhum deles publica titular, o que é parte do apelo.
 */
const TLDS = [
  'com.br', 'com', 'net',
  // baratos e de alta rotatividade — onde os positivos apareceram
  'shop', 'store', 'online', 'site', 'top', 'xyz', 'icu', 'sbs',
  'cfd', 'click', 'bond', 'vip', 'club', 'live', 'cam', 'ooo',
] as const;

/**
 * Plataformas onde o golpe brasileiro se hospeda sem comprar domínio.
 *
 * Duas propriedades tornam isso atraente para quem monta loja falsa: é grátis
 * ou barato, e não deixa rastro de registro — não há RDAP de subdomínio, então
 * a conferência de titular e de idade simplesmente não existe.
 *
 * Todas têm wildcard DNS (`naoexisteisso.myshopify.com` resolve), então o
 * filtro barato de DNS não funciona aqui: quem separa ativo de inexistente é a
 * página. Subdomínio não reclamado devolve título de erro, e a detecção de
 * página de erro cuida disso.
 *
 * Dois destinos de redirecionamento que já apareceram nas rodadas eram assim:
 * `ganadoassessoria.wixsite.com` e `ellixidil.wpcomstaging.com`.
 */
const HOSPEDEIROS = [
  'myshopify.com', 'wixsite.com', 'lojaintegrada.com.br', 'mercadoshops.com.br',
  'commercesuite.com.br', 'wordpress.com', 'wpcomstaging.com', 'blogspot.com',
  'weebly.com', 'netlify.app', 'vercel.app', 'pages.dev', 'web.app', 'github.io',
] as const;

/** Rótulos usados nas plataformas — conjunto curto: cada um custa um HTTP. */
const AFIXOS_HOSPEDADOS = ['', 'oficial', 'brasil', 'loja', 'store'] as const;

export function ehSubdominioHospedado(dominio: string): boolean {
  const d = dominio.toLowerCase();
  return HOSPEDEIROS.some((h) => d.endsWith(`.${h}`));
}

/**
 * Palavras que o golpe cola na marca para parecer campanha oficial. A lista é
 * curta de propósito: cada entrada multiplica o custo de DNS e de verificação,
 * e o retorno cai rápido depois das mais óbvias.
 */
const AFIXOS = [
  // campanha
  'ofertas', 'oferta', 'promocao', 'promocoes', 'promo', 'desconto', 'descontos',
  'liquidacao', 'saldao', 'queima', 'feirao', 'black', 'blackfriday', 'sale',
  // autoridade fingida
  'oficial', 'lojaoficial', 'oficialbr', 'original', 'originais', 'autorizada',
  // loja
  'loja', 'lojas', 'shop', 'store', 'outlet', 'atacado', 'vendas', 'compre',
  'comprar', 'catalogo', 'revenda', 'distribuidora', 'importados',
  // brasilidade
  'br', 'brasil', 'brasiloficial',
  // isca
  'fretegratis', 'cadastro', 'premio', 'sorteio', 'aniversario',
] as const;

/**
 * Teclas vizinhas no QWERTY, para o erro que a mão comete.
 *
 * Entrou depois de medir contra o dnstwist sobre "havaianas" em 26/08/2026: ele
 * gerava 99 trocas de letra contra 2 minhas, e os dois geradores tinham só 21
 * rótulos em comum de 144 e 521. Erro de digitação e intenção comercial são
 * espaços quase disjuntos, e eu só cobria o segundo.
 *
 * Só letras. Dígito vizinho existe no teclado e quase nunca em nome de marca.
 */
const VIZINHAS: Record<string, string> = {
  q: 'wa', w: 'qeas', e: 'wrsd', r: 'etdf', t: 'ryfg', y: 'tugh', u: 'yihj',
  i: 'uojk', o: 'ipkl', p: 'ol',
  a: 'qwsz', s: 'awedzx', d: 'serfxc', f: 'drtgcv', g: 'ftyhvb', h: 'gyujbn',
  j: 'huiknm', k: 'jiolm', l: 'kop',
  z: 'asx', x: 'zsdc', c: 'xdfv', v: 'cfgb', b: 'vghn', n: 'bhjm', m: 'njk',
};

/** Trocas que enganam o olho em fonte pequena. */
const HOMOGLIFOS: ReadonlyArray<readonly [string, string]> = [
  ['rn', 'm'], ['m', 'rn'], ['l', 'i'], ['i', 'l'],
  ['o', '0'], ['0', 'o'], ['l', '1'], ['a', 'e'], ['e', 'a'],
];

export interface PedidoCandidatos {
  /** Nome da marca, em qualquer forma: "Magazine Luiza", "magazineluiza.com.br". */
  marca: string;
  /**
   * Domínios legítimos da marca. Excluídos do resultado sem exceção — o
   * primeiro alerta que o cliente recebe não pode ser sobre ele mesmo.
   */
  oficiais: readonly string[];
  /** Teto de candidatos. Sem ele a combinação explode e o DNS vira o gargalo. */
  limite?: number;
  /**
   * Inclui subdomínio de plataforma (`marca.myshopify.com`). Desligado por
   * padrão, e a razão é medida: na Aurelia, 61 subdomínios sondados renderam
   * **zero** imposturas, e como essas plataformas têm wildcard DNS cada um
   * custa uma requisição HTTP — o filtro barato não se aplica. O vetor é real
   * (dois destinos de redirecionamento já vistos eram assim), então a
   * capacidade fica; o padrão é que muda.
   */
  incluirHospedados?: boolean;
}

const LIMITE_PADRAO = 400;

/** "Magazine Luiza" / "magazineluiza.com.br" → "magazineluiza". */
export function normalizarMarca(bruta: string): string {
  return bruta
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^(https?:\/\/)?(www\.)?/, '')
    .split('/')[0]!
    .replace(/\.(com|net|org|shop|store|online|site|xyz)(\.[a-z]{2})?$/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Os rótulos que uma raiz produz, em ordem de valor esperado.
 *
 * `Set` e não array: as classes se sobrepõem — omitir a segunda letra de
 * "havaianas" e trocá-la pela vizinha às vezes dão o mesmo rótulo — e a ordem de
 * inserção do `Set` é a ordem de valor, que é o que o teto usa para cortar.
 */
function construirRotulos(raiz: string): Set<string> {
  const rotulos = new Set<string>();

  // 1. A raiz limpa em outro TLD — o mais comum e o mais eficaz.
  rotulos.add(raiz);

  // 2. Afixo comercial, com e sem hífen.
  for (const a of AFIXOS) {
    rotulos.add(`${raiz}-${a}`);
    rotulos.add(`${raiz}${a}`);
    rotulos.add(`${a}-${raiz}`);
  }

  // 3. Erro de digitação: omitir e duplicar cada letra.
  for (let i = 0; i < raiz.length; i++) {
    rotulos.add(raiz.slice(0, i) + raiz.slice(i + 1));
    rotulos.add(raiz.slice(0, i + 1) + raiz[i] + raiz.slice(i + 1));
  }

  // 4. Homóglifo: uma troca por vez, na primeira ocorrência.
  for (const [de, para] of HOMOGLIFOS) {
    const i = raiz.indexOf(de);
    if (i >= 0) rotulos.add(raiz.slice(0, i) + para + raiz.slice(i + de.length));
  }

  // 5. Tecla vizinha: a mão que escorrega uma tecla para o lado. É a classe que
  // mais faltava — 2 rótulos contra 99 do dnstwist antes disto.
  for (let i = 0; i < raiz.length; i++) {
    for (const v of VIZINHAS[raiz[i]!] ?? '') {
      rotulos.add(raiz.slice(0, i) + v + raiz.slice(i + 1));
    }
  }

  // 6. Transposição: os dedos na ordem errada. Barato e comum.
  for (let i = 0; i < raiz.length - 1; i++) {
    rotulos.add(raiz.slice(0, i) + raiz[i + 1] + raiz[i] + raiz.slice(i + 2));
  }

  // 7. Hífen no meio. Registrador aceita e olho não vê. Fica longe das pontas:
  // hífen na primeira ou na última posição é rótulo inválido, e adjacente a elas
  // não engana ninguém.
  for (let i = 2; i < raiz.length - 1; i++) {
    rotulos.add(`${raiz.slice(0, i)}-${raiz.slice(i)}`);
  }

  return rotulos;
}

/**
 * Quantos candidatos custa cobrir todo rótulo nos `tlds` primeiros TLDs.
 *
 * Existe porque `--limite 800` era um número mágico e mágica caduca. 800 foi
 * escolhido quando "havaianas" gerava 144 rótulos; ao chegar a 198, o mesmo 800
 * passou a cortar 5 rótulos **em `.shop`** — o TLD onde estavam todas as quatro
 * imposturas confirmadas da marca. A perda foi silenciosa: nenhuma linha do
 * relatório dizia que a fila tinha sido truncada no meio do TLD que produz.
 *
 * Derivar o teto de uma frase verificável ("todo rótulo nos 4 TLDs de maior
 * rendimento") troca a mágica por uma afirmação que um teste confere. E como o
 * número acompanha o tamanho da marca, nome curto passa a custar menos em vez de
 * pagar o mesmo orçamento fixo de um nome longo.
 *
 * O `TLDS.length` da parcela fixa é a raiz limpa, que sai em todos os TLDs antes
 * de qualquer permutação — essa parte da fila nunca é o que se corta.
 */
export function limiteParaCobertura(marca: string, tlds: number): number {
  const raiz = normalizarMarca(marca);
  if (raiz.length < 3) return 0;
  const resto = construirRotulos(raiz).size - 1;
  return TLDS.length + resto * Math.max(0, Math.min(tlds, TLDS.length));
}

export function gerarCandidatos(pedido: PedidoCandidatos): string[] {
  const raiz = normalizarMarca(pedido.marca);
  if (raiz.length < 3) return [];

  const proibidos = new Set(
    pedido.oficiais.map((o) => o.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '')),
  );
  const rotulos = construirRotulos(raiz);

  const candidatos: string[] = [];
  const vistos = new Set<string>();
  const limite = pedido.limite ?? LIMITE_PADRAO;

  const tentar = (rotulo: string, tld: string): boolean => {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(rotulo) || rotulo.endsWith('-')) return true;
    const d = `${rotulo}.${tld}`;
    if (proibidos.has(d) || vistos.has(d)) return true;
    vistos.add(d);
    candidatos.push(d);
    return candidatos.length < limite;
  };

  // Ordem por valor esperado, não por conveniência de laço. O teto corta a
  // cauda, então o que vem primeiro precisa ser o que mais provavelmente é
  // impostura: a marca exata em outro TLD (`marca.shop`, `marca.online`) engana
  // muito mais gente que uma permutação obscura em .com.br.
  for (const tld of TLDS) {
    if (!tentar(raiz, tld)) return candidatos;
  }

  // Plataformas de hospedagem, logo depois da marca exata: é onde o golpe se
  // monta sem comprar domínio, e o conjunto de rótulos é curto de propósito —
  // cada um custa uma requisição HTTP, já que o DNS não filtra.
  if (pedido.incluirHospedados) {
    for (const h of HOSPEDEIROS) {
      for (const a of AFIXOS_HOSPEDADOS) {
        const rotulo = a === '' ? raiz : `${raiz}-${a}`;
        if (!tentar(rotulo, h)) return candidatos;
      }
    }
  }

  const resto = [...rotulos].filter((r) => r !== raiz);
  for (const tld of TLDS) {
    for (const r of resto) {
      if (!tentar(r, tld)) return candidatos;
    }
  }

  return candidatos;
}
