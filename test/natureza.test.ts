/**
 * O que aquele domínio parecido REALMENTE é.
 *
 * Sem esta separação, o relatório entrega uma lista onde o cybersquatter parado
 * há nove anos aparece do lado da loja falsa montada semana passada — e são
 * produtos diferentes para o cliente: um vira negociação ou UDRP, o outro vira
 * urgência.
 *
 * O caso que mais custa caro é o terceiro: domínio que redireciona para o site
 * oficial é registro DEFENSIVO, quase sempre da própria marca. Entregá-lo como
 * ameaça é entregar o cliente para ele mesmo.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { classificarPagina } from '../src/discovery/natureza.ts';

const CTX = { marca: 'Magazine Luiza', oficiais: ['magazineluiza.com.br', 'magalu.com.br'] };
const pagina = (corpo: string) => `<html><head><title>x</title></head><body>${corpo}</body></html>`;

describe('classificarPagina', () => {
  it('redirecionar para domínio oficial é registro defensivo, não ameaça', () => {
    const r = classificarPagina(pagina('qualquer coisa'), {
      ...CTX,
      urlFinal: 'https://www.magazineluiza.com.br/',
    });
    assert.equal(r.natureza, 'redireciona_para_oficial');
    assert.equal(r.ameaca, false);
  });

  it('reconhece página de estacionamento por provedor conhecido', () => {
    const r = classificarPagina(pagina('<a href="https://sedoparking.com/x">buy this domain</a>'), {
      ...CTX,
      urlFinal: 'https://mgazineluiza.com.br/',
    });
    assert.equal(r.natureza, 'estacionado');
    assert.equal(r.ameaca, false);
  });

  it('reconhece estacionamento por oferta de venda em português', () => {
    const r = classificarPagina(pagina('<h1>Este domínio está à venda</h1>'), {
      ...CTX,
      urlFinal: 'https://mgazineluiza.com.br/',
    });
    assert.equal(r.natureza, 'estacionado');
  });

  it('reconhece loja ativa por estrutura de comércio', () => {
    const r = classificarPagina(
      pagina('<button>Adicionar ao carrinho</button><span>R$ 1.299,00</span><a href="/checkout">Finalizar compra</a>'),
      { ...CTX, urlFinal: 'https://magaziineluiza.com.br/' },
    );
    assert.equal(r.natureza, 'loja');
    // Sem o nome da marca no título, é loja — não impostura. Ver a suíte
    // "marca curta e palavra comum" no fim deste arquivo.
    assert.equal(r.ameaca, false);
  });

  it('loja que usa o nome da marca é impostura, e isso aparece no sinal', () => {
    const r = classificarPagina(
      '<html><head><title>Magazine Luiza Ofertas</title></head><body>' +
        '<button>Adicionar ao carrinho</button><span>R$ 99,00</span></body></html>',
      { ...CTX, urlFinal: 'https://magaziineluiza.com.br/' },
    );
    assert.equal(r.natureza, 'loja');
    assert.equal(r.usaMarca, true);
  });

  it('estacionamento vence comércio quando os dois aparecem', () => {
    // Página de parking costuma exibir links patrocinados de e-commerce. Sem
    // esta precedência, todo domínio estacionado viraria "loja ativa".
    const r = classificarPagina(
      pagina('<a href="https://dan.com/buy-domain/x">domain for sale</a><span>R$ 10,00</span><a href="/carrinho">carrinho</a>'),
      { ...CTX, urlFinal: 'https://mgazineluiza.com.br/' },
    );
    assert.equal(r.natureza, 'estacionado');
  });

  it('página com conteúdo mas sem comércio não é loja nem ameaça', () => {
    const r = classificarPagina(pagina('<article>Texto sobre varejo brasileiro.</article>'), {
      ...CTX,
      urlFinal: 'https://magazineluizablog.com.br/',
    });
    assert.equal(r.natureza, 'conteudo');
    assert.equal(r.ameaca, false);
  });

  it('página vazia é inacessível, não inocente', () => {
    const r = classificarPagina('   ', { ...CTX, urlFinal: 'https://x.com.br/' });
    assert.equal(r.natureza, 'inacessivel');
    assert.equal(r.ameaca, false);
  });
});

describe('para onde o domínio leva', () => {
  /**
   * O erro que isto conserta, achado em 25/08/2026: magazineluiz.com.br foi
   * classificado como "loja ativa, urgência" quando na verdade redireciona para
   * magazinevoce.com.br — a plataforma de afiliados da PRÓPRIA Magalu. O
   * classificador lia o conteúdo da página final e via comércio de verdade,
   * porque era comércio de verdade: o da marca.
   *
   * Entregar isso a um cliente como "loja falsa" encerra a reunião. O destino
   * do redirecionamento é o fato mais importante da página, e precisa vir antes
   * de qualquer leitura de conteúdo.
   */
  it('redirecionar para terceiro é fato próprio, não loja ativa', () => {
    const r = classificarPagina(
      pagina('<button>Adicionar ao carrinho</button><span>R$ 99,00</span>'),
      { ...CTX, candidato: 'magazineluiz.com.br', urlFinal: 'https://www.magazinevoce.com.br/loja/' },
    );
    assert.equal(r.natureza, 'redireciona');
    assert.equal(r.ameaca, false);
    assert.equal(r.destino, 'magazinevoce.com.br');
  });

  it('nomeia o destino no motivo, para o humano julgar em um segundo', () => {
    const r = classificarPagina(pagina('nada'), {
      ...CTX,
      candidato: 'mgazineluiza.com.br',
      urlFinal: 'https://contatonline.com/?g/YWjX9Lg',
    });
    assert.match(r.motivo, /contatonline\.com/);
  });

  it('www e o próprio domínio não contam como redirecionamento', () => {
    const r = classificarPagina(
      pagina('<button>Adicionar ao carrinho</button><a href="/checkout">x</a>'),
      { ...CTX, candidato: 'magaziineluiza.com.br', urlFinal: 'https://www.magaziineluiza.com.br/inicio' },
    );
    assert.equal(r.natureza, 'loja');
  });

  it('redirecionar para o oficial continua sendo defensivo, não genérico', () => {
    const r = classificarPagina(pagina('x'), {
      ...CTX,
      candidato: 'magazineluizaa.com.br',
      urlFinal: 'https://www.magazineluiza.com.br/',
    });
    assert.equal(r.natureza, 'redireciona_para_oficial');
  });
});

describe('marca curta e palavra comum', () => {
  /**
   * Rodada contra "Vivo" em 25/08/2026: três "lojas ativas", três falsos
   * positivos — um buscador de hotéis (vio.com), um atacadista têxtil alemão
   * (vivo-shop.com) e uma loja Shopify espanhola (shop-vivo.com). Nenhum tem
   * relação com a operadora.
   *
   * A causa era a checagem de marca: a página inteira era colada sem separador
   * e procurava-se a substring. Em página latina, "vivo" aparece dentro de
   * arquivo, positivo, exclusivo — casa sempre.
   *
   * Impostura de verdade põe o nome da marca no TÍTULO. É isso que se procura.
   */
  const loja = '<button>Adicionar ao carrinho</button><a href="/checkout">x</a>';
  const comTitulo = (t: string) =>
    `<html><head><title>${t}</title></head><body>${loja}</body></html>`;

  it('nome da marca no título é impostura', () => {
    const r = classificarPagina(comTitulo('Magazine Luiza Ofertas Oficiais'), {
      ...CTX,
      candidato: 'magaziineluiza.com.br',
      urlFinal: 'https://magaziineluiza.com.br/',
    });
    assert.equal(r.usaMarca, true);
    assert.equal(r.ameaca, true);
  });

  it('marca colada dentro de outra palavra não conta', () => {
    // "Shopvivo" não é "Vivo".
    const r = classificarPagina(comTitulo('Shopvivo'), {
      marca: 'Vivo',
      oficiais: ['vivo.com.br'],
      candidato: 'shop-vivo.com',
      urlFinal: 'https://shop-vivo.com/',
    });
    assert.equal(r.usaMarca, false);
  });

  it('marca que aparece só no corpo, dentro de palavra comum, não conta', () => {
    const html =
      '<html><head><title>Textilgroßhandel</title></head><body>' +
      '<p>Nosso arquivo exclusivo e positivo</p>' + loja + '</body></html>';
    const r = classificarPagina(html, {
      marca: 'Vivo',
      oficiais: ['vivo.com.br'],
      candidato: 'vivo-shop.com',
      urlFinal: 'https://vivo-shop.com/',
    });
    assert.equal(r.usaMarca, false);
  });

  it('loja que NÃO usa a marca não é ameaça — é negócio alheio de nome parecido', () => {
    const r = classificarPagina(comTitulo('Vio | Book like an insider'), {
      marca: 'Vivo',
      oficiais: ['vivo.com.br'],
      candidato: 'vio.com',
      urlFinal: 'https://vio.com/',
    });
    assert.equal(r.natureza, 'loja');
    assert.equal(r.ameaca, false);
  });
});

describe('idade separa impostura de distribuidor', () => {
  /**
   * aurelia.online, achado em 25/08/2026: loja WooCommerce vendendo Aurelia,
   * com o nome da marca no título — e legítima. É a Aurelia South Africa,
   * idioma en-ZA, preços em Rand, garantia de 6 meses, domínio de 2018.
   *
   * Distribuidor regional é indistinguível de impostura pelo conteúdo: vende os
   * produtos da marca, usa o nome da marca, num domínio que a marca não
   * registrou. O que separa é o tempo. A economia de loja falsa é curta —
   * denúncia, corte do meio de pagamento, ação da marca. Oito anos vendendo sob
   * o nome é um negócio, não um golpe.
   */
  const loja = '<button>Add to cart</button><a href="/checkout">x</a>';
  const pag = (t: string) => `<html><head><title>${t}</title></head><body>${loja}</body></html>`;
  const ctx = (idadeDias?: number) => ({
    marca: 'Aurelia',
    oficiais: ['aurelia.com.br'],
    candidato: 'aurelia.online',
    urlFinal: 'https://aurelia.online/',
    idadeDias,
  });

  it('loja jovem com o nome da marca é ameaça', () => {
    const r = classificarPagina(pag('Aurelia Ofertas'), ctx(45));
    assert.equal(r.ameaca, true);
  });

  it('loja antiga com o nome da marca é distribuidor provável, não ameaça', () => {
    const r = classificarPagina(pag('Aurelia South Africa'), ctx(2899));
    assert.equal(r.ameaca, false);
    assert.match(r.motivo, /anos|distribuidor|licenciad/i);
  });

  it('sem idade conhecida, mantém a ameaça — ausência de dado não absolve', () => {
    const r = classificarPagina(pag('Aurelia Ofertas'), ctx(undefined));
    assert.equal(r.ameaca, true);
  });
});

describe('marca no corpo quando o título está vazio', () => {
  /**
   * aurelia.shop, 25/08/2026, 49 dias de idade: <title> vazio, cabeçalhos com
   * placeholder de tema não editado ("HUGE SALE", "This is an awesome video
   * banner", "Add anything here or just remove it..."), e 259 ocorrências de
   * "aurelia" no corpo. Loja falsa montada às pressas.
   *
   * A versão que só olhava título e cabeçalho — escrita para conter os falsos
   * positivos de "Vivo" — passou batido justamente no caso que importa. Conter
   * falso positivo criou falso negativo, e este teste prende os dois lados.
   */
  const corpo = (n: number) =>
    '<html><head><title></title></head><body><h1>HUGE SALE</h1>' +
    '<button>Add to cart</button><a href="/checkout">x</a>' +
    Array.from({ length: n }, (_, i) => `<p>Aurelia modelo ${i}</p>`).join('') +
    '</body></html>';

  it('marca repetida no corpo conta, mesmo com título vazio', () => {
    const r = classificarPagina(corpo(60), {
      marca: 'Aurelia',
      oficiais: ['aurelia.com.br'],
      candidato: 'aurelia.shop',
      urlFinal: 'https://aurelia.shop/',
      idadeDias: 49,
    });
    assert.equal(r.usaMarca, true);
    assert.equal(r.ameaca, true);
  });

  it('uma menção solta no corpo não é invocação de marca', () => {
    const r = classificarPagina(corpo(1), {
      marca: 'Aurelia',
      oficiais: ['aurelia.com.br'],
      candidato: 'loja-qualquer.com.br',
      urlFinal: 'https://loja-qualquer.com.br/',
      idadeDias: 49,
    });
    assert.equal(r.usaMarca, false);
  });

  it('marca curta NÃO ganha o caminho do corpo — é onde "Vivo" quebrou', () => {
    // "vivo" solto aparece em espanhol ("en vivo") e italiano o tempo todo.
    // Para nome de até quatro letras, só título e cabeçalho valem.
    const html =
      '<html><head><title>Shopvivo</title></head><body>' +
      '<button>Add to cart</button>' +
      Array.from({ length: 60 }, () => '<p>transmisión en vivo hoy</p>').join('') +
      '</body></html>';
    const r = classificarPagina(html, {
      marca: 'Vivo',
      oficiais: ['vivo.com.br'],
      candidato: 'shop-vivo.com',
      urlFinal: 'https://shop-vivo.com/',
      idadeDias: 199,
    });
    assert.equal(r.usaMarca, false);
  });
});

describe('um sinal isolado não é loja', () => {
  /**
   * aureliastore.top, 25/08/2026: título "Error - Aurelia", 79 KB, zero
   * cabeçalhos, zero preços, nenhuma plataforma reconhecível — e classificado
   * como loja ativa porque a string "checkout" aparecia no bundle.
   *
   * As três imposturas de verdade tinham dois ou três sinais independentes. Um
   * só, sem preço, é ruído de JavaScript.
   */
  const ctx = {
    marca: 'Aurelia',
    oficiais: ['aurelia.com.br'],
    candidato: 'aureliastore.top',
    urlFinal: 'https://aureliastore.top/',
    idadeDias: 56,
  };

  it('página de erro é inacessível, mesmo grande e com o nome da marca', () => {
    const html = `<html><head><title>Error - Aurelia</title></head><body>${'x'.repeat(2000)}<div class="checkout"></div></body></html>`;
    const r = classificarPagina(html, ctx);
    assert.equal(r.natureza, 'inacessivel');
    assert.equal(r.ameaca, false);
  });

  it('um sinal de comércio sem preço não sustenta "loja"', () => {
    const html = `<html><head><title>Aurelia Store</title></head><body>${'x'.repeat(2000)}<div class="checkout"></div></body></html>`;
    assert.notEqual(classificarPagina(html, ctx).natureza, 'loja');
  });

  it('dois sinais independentes sustentam', () => {
    const html =
      '<html><head><title>Aurelia Store</title></head><body>' +
      '<a href="/checkout">x</a><button>add to cart</button></body></html>';
    const r = classificarPagina(html, ctx);
    assert.equal(r.natureza, 'loja');
    assert.equal(r.ameaca, true);
  });

  it('um sinal COM preço visível sustenta', () => {
    const html =
      '<html><head><title>Aurelia Store</title></head><body>' +
      '<a href="/checkout">x</a><span>R$ 129,90</span></body></html>';
    assert.equal(classificarPagina(html, ctx).natureza, 'loja');
  });
});

/**
 * Estacionamento que não se anuncia.
 *
 * Os quatro domínios `cortez.*` de 03/09/2020 vieram como `conteudo` na
 * primeira rodada de Cortez, e `conteudo` sai do relatório sem uma linha. Eram
 * parking da GoDaddy, e a razão de escaparem é que a página não diz "à venda"
 * nem cita provedor da lista: o corpo é um stub de 114 bytes com um
 * redirecionamento em JavaScript, e o destino é um SPA cujos únicos marcadores
 * vivem em atributo de <script>.
 *
 * Vale mais que o caso: parking moderno é assim. Quem monetiza domínio retido
 * não escreve "domain for sale" na página — serve anúncio.
 */
describe('estacionamento sem frase de venda', () => {
  const ctx = { marca: 'Cortez', oficiais: ['dortez-exemplo.com.br'], urlFinal: 'https://cortez.net/', candidato: 'cortez.net' };

  it('reconhece o lander de parking da GoDaddy pelo CDN', () => {
    const html =
      '<!doctype html><html lang="en"><head><meta charset="UTF-8"/>' +
      '<script>window.LANDER_SYSTEM="PW"</script>' +
      '<script defer src="https://img1.wsimg.com/parking-lander/static/js/main.c9171c8d.js"></script>' +
      '</head><body><div id="root"></div></body></html>';
    const r = classificarPagina(html, { ...ctx, urlFinal: 'https://cortez.net/lander' });
    assert.equal(r.natureza, 'estacionado');
    assert.equal(r.ameaca, false);
  });

  it('reconhece parking declarado na camada de dados, sem texto visível', () => {
    const html =
      '<html><head><script>window._trfd=window._trfd||[],window._trfd.push({ap:"parking"})</script>' +
      '</head><body><div id="root"></div></body></html>';
    const r = classificarPagina(html, ctx);
    assert.equal(r.natureza, 'estacionado');
  });
});

/**
 * Parking que se anuncia como parking, e não como venda.
 *
 * `cortez-exemplo-ofertas.online` (203 dias) veio como `conteudo` mesmo depois do
 * conserto do stub: a página da Hostinger tem 32 KB de texto visível, não cita
 * provedor da lista e não diz "à venda" — diz "Parked Domain name on Hostinger
 * DNS system" no título e oferta hospedagem no corpo.
 *
 * Foi a conferência à mão que achou, não a suíte. É a terceira variante do mesmo
 * defeito: parking é uma indústria, cada provedor escreve a página do seu jeito,
 * e enumerar nome de provedor não escala. O título dizendo "parked" é o sinal
 * que atravessa provedores.
 */
describe('parking declarado no título', () => {
  const ctx = { marca: 'Cortez', oficiais: ['dortez-exemplo.com.br'], candidato: 'cortez-exemplo-ofertas.online', urlFinal: 'https://cortez-exemplo-ofertas.online/' };

  it('título "Parked Domain name" é estacionamento, não conteúdo', () => {
    const html =
      '<html><head><title>Parked Domain name on Hostinger DNS system</title></head>' +
      '<body><h1>Start your online journey</h1><p>Build your website today</p></body></html>';
    const r = classificarPagina(html, ctx);
    assert.equal(r.natureza, 'estacionado');
    assert.equal(r.ameaca, false);
  });

  it('não confunde loja de verdade que tem a palavra no corpo', () => {
    const html =
      '<html><head><title>Cortez Ofertas</title></head><body>' +
      '<p>estacionamento gratuito para clientes</p>' +
      '<a href="/checkout">Finalizar compra</a><button>Adicionar ao carrinho</button></body></html>';
    assert.equal(classificarPagina(html, ctx).natureza, 'loja');
  });
});

/**
 * Loja que ainda não abriu.
 *
 * `belmonte-sale-exemplo.com` (39 dias) foi apontada como impostura da Petz na segunda rodada,
 * e não era loja nenhuma: a URL final era `/password`, o título `– PETZ` e os
 * cabeçalhos "Opening soon" e "Enter password". É a página de trava do Shopify —
 * a loja existe, o motor de comércio está lá com `checkout` e `add-to-cart` no
 * bundle, e **nada está sendo vendido**.
 *
 * Mesma família do `aureliastore.top`, que era página de erro com checkout no
 * bundle. A diferença é que aqui alguém está construindo algo: pode virar loja
 * falsa na semana que vem. Mas o que dá para afirmar hoje é só que não está
 * operando — e afirmar mais que isso, num relatório que se sustenta em não dar
 * veredito, é o erro caro.
 *
 * Só título e cabeçalho contam. "Em breve" no corpo é banner de loja que funciona.
 */
describe('loja não lançada', () => {
  const ctx = { marca: 'Petz', oficiais: ['petz.com.br'], candidato: 'belmonte-sale-exemplo.com', urlFinal: 'https://belmonte-sale-exemplo.com/password' };

  it('página de trava do Shopify não é loja ativa', () => {
    const html =
      '<html><head><title>&ndash; PETZ</title></head><body>' +
      '<h1>Opening soon</h1><h2>Enter password</h2>' +
      '<script src="/checkout.js"></script><div class="add-to-cart"></div></body></html>';
    const r = classificarPagina(html, ctx);
    assert.notEqual(r.natureza, 'loja');
    assert.equal(r.ameaca, false);
  });

  it('reconhece a trava em português', () => {
    const html =
      '<html><head><title>Loja Petz</title></head><body><h1>Abrimos em breve</h1>' +
      '<h2>Entrar usando senha</h2><a href="/checkout">x</a><button>add to cart</button></body></html>';
    assert.notEqual(classificarPagina(html, ctx).natureza, 'loja');
  });

  it('"em breve" no corpo de loja que funciona não a desqualifica', () => {
    const html =
      '<html><head><title>Petz Ofertas</title></head><body>' +
      '<h1>Ração e acessórios</h1><p>Nova coleção em breve</p>' +
      '<a href="/checkout">Finalizar compra</a><button>Adicionar ao carrinho</button></body></html>';
    const r = classificarPagina(html, ctx);
    assert.equal(r.natureza, 'loja');
    assert.equal(r.ameaca, true);
  });
});

/**
 * Titular que explica o domínio.
 *
 * Na segunda rodada, 4 dos 6 falsos positivos vinham de nome de marca que é
 * palavra comum ou sobrenome. Dois deles o RDAP já explicava, e ninguém olhou:
 *
 *  · uma loja cujo titular tem o SOBRENOME igual ao nome da marca
 *  · outra cujo titular é empresa com o nome da marca como frase comum
 *
 * Nos dois, o nome do titular **contém a marca**. É gente com aquele nome, não
 * gente imitando aquele nome — e "Saraiva" é sobrenome antes de ser livraria.
 *
 * A idade já era consultada aqui pelo mesmo motivo (distribuidor antigo não é
 * impostura), então urgência já dependia do registro e não só da página. O
 * titular é a segunda pergunta da mesma família.
 *
 * O custo assumido: empresa registrada COM o nome da marca de propósito também
 * é dispensada da urgência. Isso é aceitável porque ela não desaparece — sai com
 * o titular nomeado no relatório, e caso com titular identificado é briga
 * jurídica com parte conhecida, não varredura técnica.
 */
describe('titular homônimo rebaixa a urgência', () => {
  const loja =
    '<html><head><title>Saraiva Distribuidora</title></head><body>' +
    '<h1>Confira as últimas novidades</h1>' +
    '<a href="/checkout">Finalizar compra</a><button>Adicionar ao carrinho</button></body></html>';

  it('titular com o sobrenome da marca não é impostura', () => {
    const r = classificarPagina(loja, {
      marca: 'Saraiva',
      oficiais: ['saraiva.com.br'],
      candidato: 'sobrenome-distribuidora.com.br',
      urlFinal: 'https://sobrenome-distribuidora.com.br/',
      idadeDias: 420,
      titular: 'A. Saraiva Exemplo Distribuidora',
    });
    assert.equal(r.natureza, 'loja');
    assert.equal(r.ameaca, false);
    assert.match(r.motivo, /titular/i);
  });

  it('titular sem relação com o nome mantém a urgência', () => {
    const r = classificarPagina(loja, {
      marca: 'Saraiva',
      oficiais: ['saraiva.com.br'],
      candidato: 'aurelialivros.com.br',
      urlFinal: 'https://aurelialivros.com.br/',
      idadeDias: 20,
      titular: 'Comercio Digital Alfa LTDA',
    });
    assert.equal(r.ameaca, true);
  });

  it('casa marca de duas palavras dentro da razão social', () => {
    const html =
      '<html><head><title>Loja online de LOJAO PAGUE MENOS</title></head><body>' +
      '<h1>LOJAO PAGUE MENOS</h1><a href="/checkout">x</a><button>add to cart</button></body></html>';
    const r = classificarPagina(html, {
      marca: 'Pague Menos',
      oficiais: ['paguemenos.com.br'],
      candidato: 'frase-comum-oficial.com.br',
      urlFinal: 'https://frase-comum-oficial.com.br/',
      idadeDias: 26,
      titular: 'LOJA EXEMPLO PAGUE MENOS LTDA',
    });
    assert.equal(r.ameaca, false);
  });

  it('sem titular publicado, nada muda — a maioria dos TLDs não publica', () => {
    const r = classificarPagina(loja, {
      marca: 'Saraiva',
      oficiais: ['saraiva.com.br'],
      candidato: 'aureliashop.com',
      urlFinal: 'https://aureliashop.com/',
      idadeDias: 20,
    });
    assert.equal(r.ameaca, true);
  });
});

/**
 * "Launching soon" é a terceira forma de dizer a mesma coisa.
 *
 * `natura-exemplo-store.net` (995 dias) saiu como "vende sob o nome Natura há 3 anos —
 * distribuidor estabelecido é o mais provável". A página diz **"Launching
 * Soon!"** e o título é "NATUR.A": não vende nada. A regra cobria "opening soon"
 * e "coming soon" e deixou essa passar — e a leitura errada era a pior possível,
 * porque "distribuidor estabelecido" é uma afirmação sobre um negócio que não
 * existe ainda.
 */
describe('loja não lançada — outras formas de dizer', () => {
  const ctx = { marca: 'Natura', oficiais: ['natura.com.br'], candidato: 'natura-exemplo-store.net', urlFinal: 'https://natura-exemplo-store.net/' };

  it('"Launching Soon" no cabeçalho não é loja', () => {
    const html =
      '<html><head><title>NATUR.A</title></head><body><h1>Launching Soon!</h1>' +
      '<h2>Subscribe to our emails</h2><a href="/checkout">x</a><div class="add-to-cart"></div></body></html>';
    const r = classificarPagina(html, { ...ctx, idadeDias: 995 });
    assert.notEqual(r.natureza, 'loja');
    assert.equal(r.ameaca, false);
  });

  it('"em construção" também não é loja', () => {
    const html =
      '<html><head><title>Loja</title></head><body><h1>Site em construção</h1>' +
      '<a href="/checkout">x</a><button>add to cart</button></body></html>';
    assert.notEqual(classificarPagina(html, ctx).natureza, 'loja');
  });
});
