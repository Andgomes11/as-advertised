/**
 * Leitura da página de destino do anúncio.
 *
 * O parser é puro: recebe HTML e devolve campo estruturado. O foco dos testes
 * não é o caminho feliz — é o que o parser faz quando o dado NÃO está lá.
 * Chutar preço a partir de "R$" visível na página seria a forma mais rápida de
 * encher a OFR-01 de falso positivo.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { criarLeituraDestino, interpretarDestino } from '../src/sources/destino.ts';

const ONDE = { url: 'https://loja.exemplo/produto', dataAcesso: '2026-08-25' };

function comJsonLd(objeto: unknown, resto = ''): string {
  return `<html><head><script type="application/ld+json">${JSON.stringify(objeto)}</script></head><body>${resto}</body></html>`;
}

const AGREGADA = {
  '@context': 'http://schema.org',
  '@type': 'Product',
  name: 'Kit Box Surpresa',
  offers: {
    '@type': 'AggregateOffer',
    priceCurrency: 'BRL',
    price: 98.43,
    lowPrice: 17.9,
    highPrice: 177.17,
    offerCount: 21,
  },
};

describe('interpretarDestino — faixa de preço', () => {
  it('lê lowPrice e highPrice de um AggregateOffer', () => {
    const r = interpretarDestino(comJsonLd(AGREGADA), ONDE);
    assert.equal(r.destino.precoMinimo, 17.9);
    assert.equal(r.destino.precoMaximo, 177.17);
    assert.equal(r.destino.ofertaLocalizada, true);
  });

  it('carrega url e data de acesso para a evidência ser rastreável', () => {
    const r = interpretarDestino(comJsonLd(AGREGADA), ONDE);
    assert.equal(r.destino.url, ONDE.url);
    assert.equal(r.destino.dataAcesso, ONDE.dataAcesso);
  });

  it('trata Offer simples como faixa de um valor só', () => {
    const html = comJsonLd({
      '@type': 'Product',
      offers: { '@type': 'Offer', price: '49.90', priceCurrency: 'BRL' },
    });
    const r = interpretarDestino(html, ONDE);
    assert.equal(r.destino.precoMinimo, 49.9);
    assert.equal(r.destino.precoMaximo, 49.9);
  });

  it('encontra o Product dentro de um @graph', () => {
    const html = comJsonLd({
      '@context': 'http://schema.org',
      '@graph': [{ '@type': 'WebSite' }, AGREGADA],
    });
    assert.equal(interpretarDestino(html, ONDE).destino.precoMinimo, 17.9);
  });

  it('não chuta preço a partir de "R$" visível quando não há dado estruturado', () => {
    const html = '<html><body><span>R$ 17,90</span><span>R$ 225,15</span></body></html>';
    const r = interpretarDestino(html, ONDE);
    assert.equal(r.destino.precoMinimo, undefined);
    assert.equal(r.destino.precoMaximo, undefined);
    assert.equal(r.destino.ofertaLocalizada, null);
  });

  it('não inventa âncora: schema.org não tem campo de preço riscado', () => {
    assert.equal(interpretarDestino(comJsonLd(AGREGADA), ONDE).destino.ancora, undefined);
  });

  it('ignora JSON-LD malformado sem derrubar a leitura', () => {
    const html = '<script type="application/ld+json">{ isto não é json }</script>' + comJsonLd(AGREGADA);
    assert.equal(interpretarDestino(html, ONDE).destino.precoMinimo, 17.9);
  });
});

describe('interpretarDestino — identificação do fornecedor', () => {
  it('acha CNPJ válido no corpo da página', () => {
    const r = interpretarDestino(comJsonLd(AGREGADA, 'CNPJ: 47.960.950/0001-21'), ONDE);
    assert.equal(r.fornecedor.documentoPublicado, '47.960.950/0001-21');
    assert.equal(r.fornecedor.documentoPublicadoEncontrado, true);
  });

  it('descarta número de 14 dígitos com dígito verificador errado', () => {
    const r = interpretarDestino(comJsonLd(AGREGADA, 'pedido 47.960.950/0001-99'), ONDE);
    assert.equal(r.fornecedor.documentoPublicadoEncontrado, false);
    assert.equal(r.fornecedor.documentoPublicado, undefined);
  });

  it('página que abriu e não traz documento é false, não null', () => {
    const r = interpretarDestino(comJsonLd(AGREGADA), ONDE);
    assert.equal(r.fornecedor.documentoPublicadoEncontrado, false);
    assert.equal(r.fornecedor.paginaConferida?.url, ONDE.url);
  });

  it('lê o telefone declarado no Organization', () => {
    const html = comJsonLd({
      '@graph': [AGREGADA, { '@type': 'Organization', telephone: '11982489934' }],
    });
    assert.equal(interpretarDestino(html, ONDE).fornecedor.contatoNoSite, '11982489934');
  });

  it('não confunde texto de validação de formulário com CNPJ publicado', () => {
    // A página real trazia "Informe um CNPJ válido" em mensagens de formulário.
    // Rótulo não é documento.
    const r = interpretarDestino(comJsonLd(AGREGADA, 'Informe um CPF/CNPJ válido'), ONDE);
    assert.equal(r.fornecedor.documentoPublicadoEncontrado, false);
  });
});

describe('lerRaizDoDominio — apex que não serve HTTPS', () => {
  /**
   * Caso real: karamellstore.com.br recusa conexão na 443 e só atende em
   * www. É comum em site brasileiro, e sem esta tentativa o laudo escreve
   * "não consegui abrir a página" para uma loja que está no ar.
   */
  function fetchQue(ok: (url: string) => boolean) {
    const tentadas: string[] = [];
    const impl = (async (url: string) => {
      tentadas.push(url);
      if (!ok(url)) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      return { ok: true, status: 200, url, text: async () => '<html><body>oi</body></html>' };
    }) as unknown as typeof fetch;
    return { impl, tentadas };
  }

  it('cai para www quando o apex recusa conexão', async () => {
    const f = fetchQue((u) => u.includes('www.'));
    const r = await criarLeituraDestino({ fetchImpl: f.impl, tentativas: 1 }).lerRaizDoDominio(
      'loja.exemplo.com.br',
    );
    assert.equal(r.status, 'ok');
    assert.deepEqual(f.tentadas, ['https://loja.exemplo.com.br', 'https://www.loja.exemplo.com.br']);
  });

  it('não tenta www quando o apex responde', async () => {
    const f = fetchQue(() => true);
    await criarLeituraDestino({ fetchImpl: f.impl, tentativas: 1 }).lerRaizDoDominio('loja.exemplo.com.br');
    assert.deepEqual(f.tentadas, ['https://loja.exemplo.com.br']);
  });

  it('não duplica o www quando o domínio já vem com ele', async () => {
    const f = fetchQue(() => false);
    await criarLeituraDestino({ fetchImpl: f.impl, tentativas: 1 }).lerRaizDoDominio('www.loja.exemplo.com.br');
    assert.deepEqual(f.tentadas, ['https://www.loja.exemplo.com.br']);
  });

  it('as duas falhando, devolve indisponivel com o motivo do apex', async () => {
    const f = fetchQue(() => false);
    const r = await criarLeituraDestino({ fetchImpl: f.impl, tentativas: 1 }).lerRaizDoDominio(
      'loja.exemplo.com.br',
    );
    assert.equal(r.status, 'indisponivel');
    assert.match(String('motivo' in r ? r.motivo : ''), /ECONNREFUSED|fetch failed/);
  });
});

describe('documentoPublicado — o que não é CNPJ', () => {
  it('ignora número dentro de CSS inline', () => {
    // skyhill.com.br: CSS minificado com centenas de percentuais como
    // "91.45299145299145". Basta um passar no dígito verificador por acaso
    // para a COM-01 dizer que a loja publica um CNPJ que ela não publica.
    const css = '<style>.a{width:91.45299145299145%}.b{margin-left:82.90598290598291%}</style>';
    const r = interpretarDestino(`<html><head>${css}</head><body>Loja</body></html>`, ONDE);
    assert.equal(r.fornecedor.documentoPublicadoEncontrado, false);
  });

  it('prefere o CNPJ rotulado quando a página tem mais de um número válido', () => {
    const html =
      '<html><body>' +
      '<p>Parceiro logístico 18.946.993/0001-54</p>' +
      '<footer>CNPJ: 23.649.108/0001-05 — Nerd Loot Produtos Geek LTDA</footer>' +
      '</body></html>';
    assert.equal(interpretarDestino(html, ONDE).fornecedor.documentoPublicado, '23.649.108/0001-05');
  });

  it('ainda acha o CNPJ sem rótulo, quando é o único', () => {
    const html = '<html><body><footer>SKYHILL - 49750665000101 - 2026</footer></body></html>';
    assert.equal(interpretarDestino(html, ONDE).fornecedor.documentoPublicado, '49750665000101');
  });
});
