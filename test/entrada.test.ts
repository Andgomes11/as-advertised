/**
 * O console executa processo a partir de campo de texto do navegador. Sem esta
 * validação, "marca" é uma linha de comando com outro nome.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { limiteParaCobertura } from '../src/discovery/candidatos.ts';
import { validarSlug, validarVarredura } from '../src/console/entrada.ts';

const base = { marca: 'Aurelia', oficiais: 'aurelia.com.br,aurelia.com', limite: 800 };

describe('validarVarredura', () => {
  it('aceita marca com acento, espaço e apóstrofo', () => {
    for (const marca of ['Aurelia', 'Pague Menos', "L'Oréal", 'Tok & Stok', 'C&A']) {
      const r = validarVarredura({ ...base, marca });
      assert.equal(r.ok, true, `recusou ${marca}`);
    }
  });

  it('separa a lista de oficiais e normaliza para minúsculas', () => {
    const r = validarVarredura({ ...base, oficiais: ' Aurelia.COM.br , aurelia.com ' });
    assert.equal(r.ok, true);
    assert.deepEqual(r.ok && r.valor.oficiais, ['aurelia.com.br', 'aurelia.com']);
  });

  it('recusa metacaractere de shell na marca', () => {
    for (const marca of ['; rm -rf /', '$(curl x)', '`id`', 'a | b', 'a && b', 'x > y']) {
      const r = validarVarredura({ ...base, marca });
      assert.equal(r.ok, false, `aceitou ${marca}`);
      assert.equal(r.ok === false && r.campo, 'marca');
    }
  });

  it('recusa "&&" mas aceita "&" — C&A e Tok & Stok são marcas reais', () => {
    assert.equal(validarVarredura({ ...base, marca: 'a && b' }).ok, false);
    assert.equal(validarVarredura({ ...base, marca: 'C&A' }).ok, true);
    assert.equal(validarVarredura({ ...base, marca: 'Tok & Stok' }).ok, true);
  });

  it('recusa marca que começa com hífen — viraria flag do próprio vigiar', () => {
    // O `vigiar.ts` acha a marca com `args.find(a => !a.startsWith('--'))`. Uma
    // marca chamada "--limite" não seria interpretada como marca: entraria no
    // lugar de um argumento, e a varredura rodaria com parâmetro trocado sem
    // ninguém perceber. Não é execução de comando, é troca silenciosa de opção —
    // e silêncio é o defeito que este projeto persegue.
    for (const marca of ['--limite', '--oficiais', '-x', '--eventos']) {
      const r = validarVarredura({ ...base, marca });
      assert.equal(r.ok, false, `aceitou ${marca}`);
      assert.equal(r.ok === false && r.campo, 'marca');
    }
  });

  it('recusa marca vazia, curta demais e longa demais', () => {
    assert.equal(validarVarredura({ ...base, marca: '   ' }).ok, false);
    assert.equal(validarVarredura({ ...base, marca: 'a' }).ok, false);
    assert.equal(validarVarredura({ ...base, marca: 'a'.repeat(61) }).ok, false);
  });

  it('exige pelo menos um oficial, e que cada um pareça hostname', () => {
    assert.equal(validarVarredura({ ...base, oficiais: '' }).ok, false);
    assert.equal(validarVarredura({ ...base, oficiais: 'não é host' }).ok, false);
    assert.equal(validarVarredura({ ...base, oficiais: 'semponto' }).ok, false);
    const r = validarVarredura({ ...base, oficiais: 'ok.com,-ruim.com' });
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.campo, 'oficiais');
  });

  it('limite fora da faixa é recusado; ausente é derivado da marca, não um 800 fixo', () => {
    // O 800 fixo foi medido como defeito em 26/08/2026: "havaianas" precisa de
    // 807 candidatos para cobrir todo rótulo nos 4 TLDs de maior rendimento, e
    // "Magazine Luiza" de 927. Com 800, a fila era cortada no meio de `.shop` —
    // o TLD onde estavam as quatro imposturas confirmadas da Havaianas. Numa
    // demonstração ao vivo, na frente do cliente, sem uma linha dizendo isso.
    assert.equal(validarVarredura({ ...base, limite: 10 }).ok, false);
    assert.equal(validarVarredura({ ...base, limite: 5000 }).ok, false);
    assert.equal(validarVarredura({ ...base, limite: 1.5 }).ok, false);

    const hav = validarVarredura({ ...base, marca: 'Havaianas', limite: undefined });
    assert.equal(hav.ok && hav.valor.limite, limiteParaCobertura('Havaianas', 4));

    const mgl = validarVarredura({ ...base, marca: 'Magazine Luiza', limite: undefined });
    assert.equal(mgl.ok && mgl.valor.limite, limiteParaCobertura('Magazine Luiza', 4));
    assert.ok(mgl.ok && mgl.valor.limite > 800, 'nome longo precisa de mais que o antigo fixo');
    const r = validarVarredura({ marca: base.marca, oficiais: base.oficiais });
    assert.equal(r.ok && r.valor.limite, limiteParaCobertura(base.marca, 4));
  });

  it('corpo que não é objeto é recusado sem exceção', () => {
    for (const bruto of [null, undefined, 'texto', 42, []]) {
      assert.equal(validarVarredura(bruto).ok, false);
    }
  });
});

describe('validarSlug', () => {
  it('aceita slug simples e slug com instante', () => {
    assert.equal(validarSlug('aurelia').ok, true);
    assert.equal(validarSlug('pague-menos-20260826-1604').ok, true);
  });

  it('recusa travessia de caminho e separador', () => {
    for (const s of ['../segredo', 'a/b', './x', '..', 'x.json', 'A-MAIUSCULO', '']) {
      assert.equal(validarSlug(s).ok, false, `aceitou ${s}`);
    }
  });
});
