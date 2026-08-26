/**
 * O que aquele domínio parecido realmente é.
 *
 * A vigilância acha domínios; esta função separa os que importam. Sem ela o
 * relatório entrega, na mesma lista, o cybersquatter parado há nove anos e a
 * loja falsa montada semana passada — e para o cliente são coisas diferentes:
 * um vira negociação ou UDRP, o outro vira urgência.
 *
 * A ordem de decisão é o desenho. Redirecionamento para o domínio oficial vem
 * primeiro porque entregar um registro defensivo da própria marca como ameaça
 * é entregar o cliente para ele mesmo. Estacionamento vem antes de comércio
 * porque página de parking exibe link patrocinado de e-commerce, e sem essa
 * precedência todo domínio estacionado viraria "loja ativa".
 */

export type NaturezaDominio =
  | 'redireciona_para_oficial'
  | 'redireciona'
  | 'estacionado'
  | 'loja'
  | 'conteudo'
  | 'inacessivel';

export interface ContextoPagina {
  marca: string;
  oficiais: readonly string[];
  /** URL depois de seguir redirecionamentos. */
  urlFinal: string;
  /** O domínio candidato, para saber se a página saiu dele. */
  candidato?: string;
  /** Idade do domínio em dias, do RDAP. Separa impostura de distribuidor. */
  idadeDias?: number;
  /**
   * Titular publicado pelo RDAP.
   *
   * Serve à mesma pergunta que a idade: urgência não sai só da página. Titular
   * cujo nome contém a marca é gente com aquele nome, não gente imitando.
   */
  titular?: string;
}

export interface ClassificacaoPagina {
  natureza: NaturezaDominio;
  /**
   * Merece atenção humana com urgência. Só `loja` — as outras naturezas são
   * fato para o inventário da marca, não incidente.
   */
  ameaca: boolean;
  /** A página invoca o nome da marca? Separa impostura de homônimo. */
  usaMarca: boolean;
  /** Para onde o domínio levou, quando levou para outro lugar. */
  destino?: string;
  /** Por que foi classificada assim. Vai para o relatório. */
  motivo: string;
}

/**
 * Provedores de estacionamento e marketplaces de domínio.
 *
 * As duas últimas entradas não são nome de provedor: são a assinatura do parking
 * da GoDaddy, que não escreve nada na página. O lander é um SPA — `<div
 * id="root">` vazio — e os únicos marcadores vivem em atributo de `<script>`.
 * Foi o que deixou os quatro `cortez.*` de 03/09/2020 saírem como `conteudo`,
 * e `conteudo` não aparece no relatório. Parking que monetiza com anúncio não
 * precisa dizer "à venda" em lugar nenhum.
 */
const PARKING = [
  'sedoparking', 'sedo.com', 'bodis.com', 'parkingcrew', 'dan.com',
  'afternic', 'undeveloped.com', 'hugedomains', 'domainmarket',
  'namecheap.com/domains/parking', 'godaddy.com/forsale', 'above.com',
  'voodoo.com', 'skenzo', 'cashparking',
  'wsimg.com/parking-lander', 'ap:"parking"',
];

const FRASES_VENDA = [
  'domínio está à venda', 'dominio esta a venda', 'este domínio está',
  'buy this domain', 'domain for sale', 'domain is for sale',
  'the domain name', 'venda deste domínio', 'comprar este domínio',
  'domínio à venda', 'dominio a venda', 'inquire about this domain',
];

/** Estrutura que só existe onde se vende de verdade. */
/**
 * Acima disto, loja que usa o nome da marca é quase sempre distribuidor,
 * licenciado ou revendedor antigo — não impostura.
 *
 * A economia de loja falsa é curta: denúncia, corte do meio de pagamento, ação
 * da marca. Quem vende sob o nome há anos ou é autorizado, ou já teria sido
 * enfrentado. Foi `aurelia.online` que ensinou — Aurelia South Africa,
 * domínio de 2018, indistinguível de impostura pelo conteúdo.
 *
 * Note que a leitura é OPOSTA à do varejo pequeno, onde domínio novo não é
 * culpa. A prior muda com a população, e é por isso que ela precisa ser escrita
 * em cada lugar em vez de virar regra geral.
 */
const DIAS_ESTABELECIDO = 730;

/** Título de página que falhou. Grande e cheia de HTML, mas não é loja. */
const TITULO_DE_ERRO = /\b(error|erro|404|403|500|not found|nao encontrad|não encontrad|forbidden|unavailable|em (manuten|constru))/i;

/**
 * Loja montada e fechada.
 *
 * `belmonte-sale-exemplo.com` foi apontada como impostura da Petz e não vendia nada: página de
 * trava do Shopify, com `checkout` e `add-to-cart` no bundle e "Opening soon" no
 * cabeçalho. Mesma família da página de erro — motor de comércio presente,
 * comércio ausente.
 *
 * Só título e cabeçalho são consultados: "em breve" no corpo é banner de loja que
 * funciona, e desqualificá-la por isso trocaria um falso positivo por um falso
 * negativo. Por isso também não basta "em breve" solto na lista — a frase tem de
 * ser inequívoca.
 *
 * A lista cresceu com o dado: `natura-exemplo-store.net` (995 dias) dizia "Launching
 * Soon!" e saiu como "distribuidor estabelecido há 3 anos", que é a leitura mais
 * errada possível — afirmação sobre um negócio que ainda não existe.
 */
const NAO_LANCADA =
  /opening soon|coming soon|launching soon|under construction|enter (store )?(using )?password|store is password protected|abrimos em breve|abriremos em breve|entrar usando senha|loja protegida por senha|em constru[çc][ãa]o/i;

/** Preço visível — corrobora um sinal de comércio isolado. */
// Sem âncora de caixa: o texto comparado já vem em minúsculas.
const RE_PRECO = /(r\$|us\$|€|£)\s?\d{1,3}([.,]\d{3})*([.,]\d{2})?/i;

const COMERCIO = [
  'adicionar ao carrinho', 'add to cart', 'finalizar compra', 'checkout',
  'meu carrinho', '/carrinho', 'comprar agora', 'buy now',
  'formas de pagamento', 'calcular frete', 'aggregateoffer',
  '"@type":"product"', '"@type": "product"', 'add-to-cart',
];

function hospedeiro(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function ehOficial(host: string, oficiais: readonly string[]): boolean {
  return oficiais.some((o) => {
    const limpo = o.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0]!;
    return host === limpo || host.endsWith(`.${limpo}`);
  });
}

/** Raiz da marca sem espaço nem acento, para casar com texto de página. */
function raizDaMarca(marca: string): string {
  return marca
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * A página se apresenta COMO a marca?
 *
 * Procura o nome no título e nos cabeçalhos, com fronteira de palavra — não a
 * substring solta no corpo. A versão anterior colava a página inteira sem
 * separador e procurava a substring, e isso quebrou feio com marca curta:
 * "Vivo" casa dentro de arquivo, positivo, exclusivo, e três negócios sem
 * relação nenhuma com a operadora vieram como impostura.
 *
 * O título é o lugar certo de olhar porque loja falsa precisa se apresentar
 * como a marca para enganar — é o que ela faz de propósito, e é o que negócio
 * legítimo de nome parecido não faz.
 */
export function invocaMarca(html: string, marca: string): boolean {
  // Por tokens, não pela raiz colada: a marca vive no domínio sem espaço
  // ("magazineluiza") e na página com espaço ("Magazine Luiza"). Casar só a
  // forma colada perderia justamente a impostura, que escreve o nome bonito.
  const tokens = marca
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
  if (tokens.join('').length < 3) return false;

  const trechos: string[] = [];
  const titulo = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (titulo?.[1]) trechos.push(titulo[1]);
  for (const m of html.matchAll(/<h[1-3][^>]*>([\s\S]{0,200}?)<\/h[1-3]>/gi)) {
    if (m[1]) trechos.push(m[1]);
  }

  // Fronteira de palavra sobre o texto normalizado, com separador livre entre
  // os tokens. "Shopvivo" não é "Vivo", e essa distinção é o ponto.
  const nucleo = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^a-z0-9]*');
  const normalizar = (t: string) =>
    t
      .replace(/<[^>]+>/g, ' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const fronteira = new RegExp(`(^|[^a-z0-9])${nucleo}([^a-z0-9]|$)`);
  if (trechos.some((t) => fronteira.test(normalizar(t)))) return true;

  // Caminho do corpo, para o caso em que o título está vazio.
  //
  // `aurelia.shop` tinha <title> vazio, cabeçalho com placeholder de tema não
  // editado, e 259 menções à marca no corpo — loja falsa montada às pressas. Só
  // olhar o título passava batido justamente nela.
  //
  // Vedado a nome curto de propósito: "vivo" solto aparece em espanhol e
  // italiano o tempo todo, e foi assim que três negócios sem relação com a
  // operadora vieram como impostura. Com quatro letras ou menos, só título e
  // cabeçalho valem.
  if (tokens.join('').length <= 4) return false;
  const global = new RegExp(`(^|[^a-z0-9])${nucleo}([^a-z0-9]|$)`, 'g');
  return (normalizar(html).match(global) ?? []).length >= 5;
}

/**
 * O alvo, quando a página não é página — só um desvio em JavaScript.
 *
 * `cortez.net` responde 200 com 114 bytes cujo corpo inteiro é
 * `window.onload=function(){window.location.href="/lander"}`. Passa do piso de
 * 50 bytes, não tem sinal de comércio e não cita provedor: caía em `conteudo`,
 * que não aparece no relatório. Lido o alvo, o stub volta a ser o que é — um
 * redirecionamento — e quem julga o destino é a classificação que já existe.
 *
 * A exigência não é "tem `location`", é **"não tem mais nada além dele"**. Página
 * de verdade também mexe em `location` — muro de cookie, consentimento,
 * analytics — e seguir o desvio dela seria trocar o conteúdo real por outro.
 */
export function alvoDeStubJs(html: string): string | undefined {
  const visivel = html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  if (visivel.length > 0) return undefined;

  const m =
    /\blocation(?:\.href)?\s*=\s*['"]([^'"]+)['"]|\blocation\.replace\(\s*['"]([^'"]+)['"]\s*\)/i.exec(
      html,
    );
  const alvo = (m?.[1] ?? m?.[2])?.trim();
  // Âncora não é destino: `location.href="#"` recarrega a mesma página, e
  // seguir isso seria buscar duas vezes o mesmo stub.
  if (!alvo || alvo.startsWith('#')) return undefined;
  return alvo;
}

/**
 * O titular tem o próprio nome da marca?
 *
 * "Saraiva" é sobrenome antes de ser livraria, e "pague menos" é frase antes de
 * ser farmácia. Na segunda rodada, `sobrenome-distribuidora.com.br` (titular
 * *Sobrenome Exemplo*) e `frase-comum-oficial.com.br` (titular *LOJAO PAGUE
 * MENOS OFICIAL LTDA*) foram apontados como impostura, e o RDAP já explicava os
 * dois — ninguém tinha olhado.
 *
 * Fronteira de palavra, e separador livre entre os tokens: a marca aparece colada
 * no domínio ("paguemenosoficial") e separada na razão social ("PAGUE MENOS").
 */
function titularContemMarca(titular: string | undefined, marca: string): boolean {
  if (!titular) return false;
  const tokens = marca
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (tokens.join('').length < 3) return false;
  const nucleo = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^a-z0-9]*');
  const alvo = titular.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return new RegExp(`(^|[^a-z0-9])${nucleo}([^a-z0-9]|$)`).test(alvo);
}

export function classificarPagina(
  html: string,
  ctx: ContextoPagina,
): ClassificacaoPagina {
  const host = hospedeiro(ctx.urlFinal);
  const texto = html.toLowerCase();
  const semTags = texto.replace(/<[^>]+>/g, ' ');
  const usaMarca = invocaMarca(html, ctx.marca);

  // 1. Defensivo. Antes de tudo — é o falso positivo mais caro do produto, e
  // não depende de a página ter conteúdo: o que importa é para onde ela levou.
  if (ehOficial(host, ctx.oficiais)) {
    return {
      natureza: 'redireciona_para_oficial',
      ameaca: false,
      usaMarca: true,
      motivo: `redireciona para ${host}, que é domínio oficial da marca — registro defensivo`,
    };
  }

  // 2. Nada que dê para classificar. O `obterTexto` já recusa corpo vazio, então
  // isto é retaguarda — e o limite é baixo de propósito: página de erro curta é
  // diferente de página curta, e chamar a segunda de inacessível esconderia
  // domínio ativo com uma linha de HTML.
  if (html.trim().length < 50) {
    return {
      natureza: 'inacessivel',
      ameaca: false,
      usaMarca: false,
      motivo: 'a página não devolveu conteúdo suficiente para classificar',
    };
  }

  // 3. Para onde levou. Antes de ler conteúdo, porque o conteúdo lido é o do
  // DESTINO, não o do domínio suspeito. Foi assim que magazineluiz.com.br
  // apareceu como "loja ativa": ele redireciona para a plataforma de afiliados
  // da própria Magalu, e o classificador leu comércio de verdade — o da marca.
  const origem = (ctx.candidato ?? '').toLowerCase().replace(/^www\./, '');
  if (origem && host && host !== origem && !host.endsWith(`.${origem}`)) {
    return {
      natureza: 'redireciona',
      ameaca: false,
      usaMarca,
      destino: host,
      motivo:
        `redireciona para ${host} — o conteúdo é de lá, não deste domínio. ` +
        `Confira se ${host} é parceiro, afiliado ou serviço de redirecionamento.`,
    };
  }

  const titulo = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/<[^>]+>/g, ' ');

  // 4. Estacionamento, antes de comércio: parking exibe link patrocinado de loja.
  //
  // O título vem primeiro porque parking é uma indústria: cada provedor escreve
  // a página do seu jeito, e enumerar nome de provedor não escala. Foi assim que
  // `cortez-exemplo-ofertas.online` escapou mesmo depois do conserto do stub — página
  // da Hostinger, 32 KB de texto visível, nenhum provedor da lista citado,
  // nenhuma oferta de venda, e "Parked Domain name" no título.
  if (/\bparked\b|dom[íi]nio estacionado/i.test(titulo)) {
    return {
      natureza: 'estacionado',
      ameaca: false,
      usaMarca,
      motivo: `o título declara domínio estacionado ("${titulo.trim().slice(0, 60)}")`,
    };
  }

  const provedor = PARKING.find((p) => texto.includes(p));
  if (provedor) {
    return {
      natureza: 'estacionado',
      ameaca: false,
      usaMarca,
      motivo: `página de estacionamento (${provedor}) — domínio retido, não operado`,
    };
  }
  const frase = FRASES_VENDA.find((f) => semTags.includes(f));
  if (frase) {
    return {
      natureza: 'estacionado',
      ameaca: false,
      usaMarca,
      motivo: `a página anuncia o próprio domínio à venda ("${frase}")`,
    };
  }

  // 5. Página que falhou. Vem antes de comércio: uma página de erro pode ser
  // grande, trazer o nome da marca no título e ter "checkout" no bundle —
  // `aureliastore.top` tinha os três e virou "loja ativa" indevidamente.
  if (TITULO_DE_ERRO.test(titulo)) {
    return {
      natureza: 'inacessivel',
      ameaca: false,
      usaMarca,
      motivo: `a página devolveu erro ("${titulo.trim().slice(0, 60)}") — nada a classificar`,
    };
  }

  // 5b. Loja montada e fechada. Antes de comércio, pelo mesmo motivo da página de
  // erro: o bundle do Shopify traz `checkout` e `add-to-cart` mesmo com a loja
  // trancada, e sem esta precedência toda loja em construção vira "loja ativa".
  const cabecalhos: string[] = [];
  for (const m of html.matchAll(/<h[1-3][^>]*>([\s\S]{0,200}?)<\/h[1-3]>/gi)) {
    cabecalhos.push((m[1] ?? '').replace(/<[^>]+>/g, ' '));
  }
  if (NAO_LANCADA.test([titulo, ...cabecalhos].join(' | '))) {
    return {
      natureza: 'inacessivel',
      ameaca: false,
      usaMarca,
      motivo:
        'loja montada mas não aberta — a página pede senha ou anuncia abertura ' +
        'futura. Nada está sendo vendido hoje; pode mudar amanhã',
    };
  }

  // 6. Comércio de verdade.
  //
  // Dois sinais independentes, ou um com preço visível. Um sozinho é ruído: a
  // string "checkout" aparece em bundle de JavaScript e em nome de classe CSS.
  // As três imposturas confirmadas tinham dois ou três.
  const sinais = COMERCIO.filter((c) => texto.includes(c));
  const temPreco = RE_PRECO.test(semTags);
  if (sinais.length >= 2 || (sinais.length === 1 && temPreco)) {
    const estabelecida = ctx.idadeDias !== undefined && ctx.idadeDias > DIAS_ESTABELECIDO;
    const anos = ctx.idadeDias !== undefined ? (ctx.idadeDias / 365).toFixed(0) : '?';
    // Terceira condição, e a mais recente: o titular tem o próprio nome da marca.
    // Custo assumido — empresa registrada COM o nome da marca de propósito também
    // é dispensada da urgência. Aceitável porque ela não desaparece: sai no
    // relatório com o titular nomeado, e caso com parte identificada é briga
    // jurídica, não varredura técnica.
    const titularHomonimo = titularContemMarca(ctx.titular, ctx.marca);
    return {
      natureza: 'loja',
      // Cada condição foi paga com um falso positivo real. Loja que NÃO se
      // apresenta como a marca é negócio alheio de nome parecido ("Vivo" trouxe
      // buscador de hotéis e atacadista têxtil alemão). Loja antiga que se
      // apresenta como a marca é distribuidor (`aurelia.online`). Loja cujo
      // titular tem o nome da marca é homônimo (`sobrenome-distribuidora.com.br`).
      ameaca: usaMarca && !estabelecida && !titularHomonimo,
      usaMarca,
      motivo: titularHomonimo
        ? `o titular do domínio (${ctx.titular}) tem o próprio nome da marca — ` +
          `negócio homônimo é o mais provável; confirmar com a marca`
        : estabelecida
          ? `vende sob o nome "${ctx.marca}" há ${anos} anos — distribuidor, ` +
            `licenciado ou revendedor estabelecido é o mais provável; confirmar com a marca`
          : `estrutura de comércio ativa (${sinais.slice(0, 3).join(', ')})` +
            `${usaMarca ? ` e a página usa o nome "${ctx.marca}"` : ''}`,
    };
  }

  return {
    natureza: 'conteudo',
    ameaca: false,
    usaMarca,
    motivo: 'página com conteúdo, sem estrutura de venda',
  };
}
