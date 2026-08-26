/**
 * Onde o domínio difere do nome real.
 *
 * É a peça de assinatura da tela de apresentação: o cliente entende sozinho, sem
 * ninguém explicar, quando vê que `aurelas.shop` é o nome dele com um "a"
 * suprimido e que `aurelra.com` troca o "i" por "l". A enganação vive em uma
 * letra, e mostrar QUAL letra é o argumento inteiro.
 *
 * Tem teste porque é lógica pura no meio de uma página, e porque errar aqui é
 * errar na frente do cliente — marcar a letra errada seria pior que não marcar.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { marcarDesvio } from '../src/console/publico/desvio.js';

/** Render compacto para o teste ler fácil: [sobra] e {falta}. */
const render = (partes: { t: string; v: string }[]) =>
  partes
    .map((p) => (p.t === 'extra' ? `[${p.v}]` : p.t === 'falta' ? `{${p.v}}` : p.v))
    .join('');

describe('marcarDesvio', () => {
  it('marca a letra suprimida', () => {
    assert.equal(render(marcarDesvio('aurelas.shop', 'Aurelia')), 'aurel{i}a[s].shop');
  });

  it('marca troca de letra como sobra mais falta', () => {
    assert.equal(render(marcarDesvio('aurelra.com', 'Aurelia')), 'aurel[r]{i}a.com');
  });

  it('marca palavra acrescentada ao nome', () => {
    assert.equal(render(marcarDesvio('aurelia-shop.shop', 'Aurelia')), 'aurelia[-shop].shop');
  });

  it('nome exato não marca nada', () => {
    assert.equal(render(marcarDesvio('aurelia.online', 'Aurelia')), 'aurelia.online');
  });

  it('marca de duas palavras casa com o domínio colado', () => {
    assert.equal(render(marcarDesvio('paguemenosoficial.com.br', 'Pague Menos')), 'paguemenos[oficial].com.br');
  });

  it('ignora acento do nome da marca', () => {
    assert.equal(render(marcarDesvio('lorealparis.com', "L'Oréal")), 'loreal[paris].com');
  });

  it('vio.com contra Vivo é falta de letra, não sobra', () => {
    // Expectativa minha que estava errada: eu esperava uma sobra, e o alinhamento
    // certo é "vivo sem o segundo v". A marcação está certa; o teste estava.
    assert.equal(render(marcarDesvio('vio.com', 'Vivo')), 'vi{v}o.com');
  });

  it('marca curta demais não marca nada — evitaria falso destaque', () => {
    assert.equal(render(marcarDesvio('exemplo.com', 'C&A')), 'exemplo.com');
  });

  it('domínio sem ponto não quebra', () => {
    assert.equal(render(marcarDesvio('aurelas', 'Aurelia')), 'aurel{i}a[s]');
  });

  it('preserva a caixa original do domínio no trecho igual', () => {
    assert.equal(render(marcarDesvio('Aurelia.SHOP', 'aurelia')), 'Aurelia.SHOP');
  });
});
