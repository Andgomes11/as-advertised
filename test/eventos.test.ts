/**
 * Um módulo dono das duas pontas do fio: o `vigiar` constrói, o servidor lê.
 *
 * Existe porque a alternativa era o console fazer parsing do relatório bonito —
 * e aí toda mudança de layout do texto quebraria a demonstração em silêncio, na
 * frente do cliente.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { criarParser, eventoDominio, eventoFase, eventoFim } from '../src/console/eventos.ts';

describe('construtores de evento', () => {
  it('todo evento carrega o tipo em `t`', () => {
    assert.equal(eventoFase('dns', 33, 800).t, 'fase');
    assert.equal(eventoFim(0).t, 'fim');
  });

  it('o evento de domínio leva posição, natureza e motivo', () => {
    const e = eventoDominio(7, 33, {
      dominio: 'aurelia-shop.shop',
      natureza: 'loja',
      ameaca: true,
      usaMarca: true,
      idadeDias: 13,
      titular: undefined,
      motivo: 'estrutura de comércio ativa',
    });
    assert.equal(e.t, 'dominio');
    assert.equal(e.i, 7);
    assert.equal(e.de, 33);
    assert.equal(e.dominio, 'aurelia-shop.shop');
    assert.equal(e.ameaca, true);
    assert.equal(e.titular, null, 'titular ausente vai como null, não como undefined');
  });
});

describe('criarParser', () => {
  it('lê uma linha completa', () => {
    const p = criarParser();
    const r = p.consumir(JSON.stringify(eventoFase('dns', 33, 800)) + '\n');
    assert.equal(r.length, 1);
    assert.equal(r[0]!.t, 'fase');
  });

  it('junta linha cortada entre dois pedaços', () => {
    // O caso que derruba parser ingênuo: o chunk do stdout não respeita linha.
    const p = criarParser();
    const linha = JSON.stringify(eventoFase('dns', 33, 800)) + '\n';
    const corte = Math.floor(linha.length / 2);
    assert.deepEqual(p.consumir(linha.slice(0, corte)), []);
    const r = p.consumir(linha.slice(corte));
    assert.equal(r.length, 1);
    assert.equal(r[0]!.t, 'fase');
  });

  it('lê várias linhas de um pedaço só', () => {
    const p = criarParser();
    const texto =
      [eventoFase('dns', 1, 2), eventoFim(0)].map((e) => JSON.stringify(e)).join('\n') + '\n';
    assert.deepEqual(p.consumir(texto).map((e) => e.t), ['fase', 'fim']);
  });

  it('linha ilegível vira evento de erro, não exceção', () => {
    const p = criarParser();
    const r = p.consumir('isto não é json\n');
    assert.equal(r.length, 1);
    assert.equal(r[0]!.t, 'erro');
    assert.match(String((r[0] as { motivo: string }).motivo), /ileg[íi]vel/i);
  });

  it('evento sem `t` é descartado, nunca tratado como domínio', () => {
    const p = criarParser();
    const r = p.consumir('{"dominio":"x.com"}\n');
    assert.deepEqual(r, []);
  });

  it('linha vazia é ignorada', () => {
    const p = criarParser();
    assert.deepEqual(p.consumir('\n\n'), []);
  });

  it('resto() expõe o que ficou no meio da linha', () => {
    const p = criarParser();
    p.consumir('{"t":"fa');
    assert.equal(p.resto(), '{"t":"fa');
  });
});
