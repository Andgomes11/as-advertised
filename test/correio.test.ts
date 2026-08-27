/**
 * MX: o domínio parecido que está montado para receber e-mail.
 *
 * É ameaça diferente da vitrine falsa, e mais urgente: quem configura caixa num
 * domínio que imita a marca está montado para conversar com fornecedor, com
 * cliente e com o financeiro da própria marca. Até 26/08/2026 o motor consultava
 * só `resolve4` — nenhum MX, NS ou TXT — e esse vetor era literalmente invisível.
 *
 * A medição que definiu as regras abaixo, nos 34 domínios vivos da Havaianas:
 *
 *   (vazio)                  3   null MX — recusa e-mail explicitamente
 *   parkmail.dynadot.com     2   MX padrão do estacionamento
 *   park-mx.above.com
 *   localhost                1   aponta para nada
 *   mail.havaianas.online    4   caixa de verdade   ← o sinal
 *
 * Dez em trinta e quatro "têm MX". Quatro significam alguma coisa. Contar os dez
 * transformaria o grupo em ruído na primeira rodada — que é como "retidos sem
 * operar" ficou estruturalmente zerado por exigir titular que registry thin não
 * publica. Sinal que grita sempre é sinal que ninguém lê.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { interpretarMx } from '../src/discovery/correio.ts';

const mx = (troca: string, prioridade = 10) => ({ prioridade, exchange: troca });

describe('interpretarMx', () => {
  it('sem registro nenhum é ausência, não recusa', () => {
    // A distinção importa: ausente é "não sabemos / não configurou"; recusa é uma
    // declaração que o dono publicou. Não são a mesma frase.
    assert.equal(interpretarMx([]).estado, 'ausente');
  });

  it('null MX (RFC 7505) é recusa explícita de e-mail, nunca correio configurado', () => {
    // O caso mais comum na medição, e o que mais custaria errar: três dos dez.
    // Um único registro com troca "." e prioridade 0 quer dizer "este domínio não
    // aceita e-mail". Ler isso como "montado para e-mail" inverte o significado.
    assert.equal(interpretarMx([mx('.', 0)]).estado, 'recusa');
    assert.equal(interpretarMx([mx('', 0)]).estado, 'recusa');
  });

  it('MX de estacionamento não é caixa de correio de ninguém', () => {
    for (const host of ['parkmail.dynadot.com', 'park-mx.above.com', 'mx.parkingcrew.net']) {
      assert.equal(interpretarMx([mx(host)]).estado, 'estacionado', host);
    }
  });

  it('troca que não é um host roteável é inválida', () => {
    for (const host of ['localhost', '0.0.0.0', 'example.invalid', 'semponto']) {
      assert.equal(interpretarMx([mx(host)]).estado, 'invalido', host);
    }
  });

  it('caixa de correio de verdade é o único estado que conta', () => {
    const r = interpretarMx([mx('mail.havaianas-shop.com', 10), mx('mail2.havaianas-shop.com', 20)]);
    assert.equal(r.estado, 'configurado');
    assert.deepEqual(r.hosts, ['mail.havaianas-shop.com', 'mail2.havaianas-shop.com']);
  });

  it('um host de verdade ao lado de um de estacionamento conta como configurado', () => {
    // Conservador na direção certa: se existe uma caixa alcançável, existe caixa.
    const r = interpretarMx([mx('parkmail.dynadot.com', 10), mx('mail.exemplo.com', 20)]);
    assert.equal(r.estado, 'configurado');
  });

  it('os hosts saem ordenados por prioridade, que é a ordem de entrega', () => {
    const r = interpretarMx([mx('segundo.exemplo.com', 20), mx('primeiro.exemplo.com', 5)]);
    assert.deepEqual(r.hosts, ['primeiro.exemplo.com', 'segundo.exemplo.com']);
  });

  it('todo estado carrega um motivo legível, porque vai para o relatório', () => {
    for (const registros of [[], [mx('.', 0)], [mx('parkmail.dynadot.com')], [mx('localhost')], [mx('mail.x.com')]]) {
      assert.ok(interpretarMx(registros).motivo.length > 0);
    }
  });
});
