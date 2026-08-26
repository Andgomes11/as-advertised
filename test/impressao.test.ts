/**
 * A impressão digital da página.
 *
 * Na primeira rodada, foi à mão que se descobriu o achado mais forte de todos:
 * `aurelia-shop.shop` e `aurelas.shop` tinham **o mesmo título e os mesmos
 * cabeçalhos** — "Aurelia | Flip Flops & Sandals Original From Brazil Since
 * 1962" — em dois domínios distintos. Um operador, duas fachadas. Foi isso que
 * transformou "quatro domínios" em "provavelmente um caso e não quatro" no
 * e-mail para a marca.
 *
 * Título e cabeçalhos, e não a página inteira, porque o corpo muda entre
 * requisições — carrossel, contador de estoque, token de sessão, anúncio. O que
 * o operador não troca entre uma fachada e outra é a cópia que ele escreveu.
 *
 * Página sem título E sem cabeçalho não tem impressão: `undefined`, nunca hash
 * de string vazia. Agrupar por ausência juntaria toda página quebrada da
 * varredura num "mesmo operador" que não existe.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { impressaoDaPagina } from '../src/discovery/impressao.ts';

describe('impressaoDaPagina', () => {
  it('extrai título e cabeçalhos sem as tags', () => {
    const html =
      '<html><head><title>  Aurelia | Flip Flops  </title></head><body>' +
      '<h1>Original <em>From Brazil</em></h1><h2>Since 1962</h2>' +
      '<h4>ignorado</h4><p>corpo</p></body></html>';
    const i = impressaoDaPagina(html);
    assert.equal(i!.titulo, 'Aurelia | Flip Flops');
    assert.deepEqual(i!.cabecalhos, ['Original From Brazil', 'Since 1962']);
  });

  it('mesmo título e cabeçalhos dão o mesmo hash, com corpos diferentes', () => {
    const fachada = (corpo: string) =>
      `<html><head><title>Aurelia | Flip Flops</title></head><body><h1>Original</h1>${corpo}</body></html>`;
    const a = impressaoDaPagina(fachada('<p>Restam 3 unidades</p>'));
    const b = impressaoDaPagina(fachada('<p>Restam 7 unidades</p><span>sess=91af</span>'));
    assert.equal(a!.hash, b!.hash);
  });

  it('título diferente dá hash diferente', () => {
    const a = impressaoDaPagina('<html><head><title>Aurelia</title></head><body><h1>x</h1></body></html>');
    const b = impressaoDaPagina('<html><head><title>Natura</title></head><body><h1>x</h1></body></html>');
    assert.notEqual(a!.hash, b!.hash);
  });

  it('só cabeçalhos, sem título, ainda tem impressão', () => {
    const i = impressaoDaPagina('<html><body><h1>HUGE SALE</h1><h2>This is an awesome video banner</h2></body></html>');
    assert.equal(i!.titulo, '');
    assert.equal(i!.hash.length, 16);
  });

  it('sem título e sem cabeçalho não há impressão', () => {
    assert.equal(impressaoDaPagina('<html><body><div id="root"></div></body></html>'), undefined);
  });

  it('espaço em branco não conta como conteúdo', () => {
    assert.equal(impressaoDaPagina('<html><head><title>   </title></head><body><h1> </h1></body></html>'), undefined);
  });
});
