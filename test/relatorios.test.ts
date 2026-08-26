/**
 * A leitura precisa sobreviver a arquivo defeituoso sem esconder a marca.
 *
 * Duas coisas se decidem aqui. A primeira: a marca é identificada pelo campo
 * `marca` de DENTRO do JSON, não pelo nome do arquivo — é o que deixa conviverem
 * os 30 arquivos antigos (`aurelia.json`) com os que o console vai gravar
 * (`aurelia-20260826-1604.json`), sem migração. A segunda: arquivo ilegível
 * aparece na lista com o defeito nomeado, nunca omitido — omissão silenciosa foi
 * o defeito que apareceu cinco vezes em 26/08/2026.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { interpretarRodada, listar, slugDe } from '../src/console/relatorios.ts';

const rodada = (marca: string, rodadaEm: string, achados: unknown[] = []) =>
  JSON.stringify({
    marca,
    oficiais: ['x.com'],
    rodadaEm,
    candidatosGerados: 800,
    ativosEmDns: achados.length,
    respostasRdapDegradadas: 0,
    achados,
  });

describe('interpretarRodada', () => {
  it('lê os campos e não inventa defeito', () => {
    const r = interpretarRodada('aurelia.json', rodada('Aurelia', '2026-08-26T16:03:58.739Z'));
    assert.equal(r.marca, 'Aurelia');
    assert.equal(r.candidatosGerados, 800);
    assert.equal(r.defeito, undefined);
  });

  it('JSON quebrado vira rodada com defeito nomeado, não exceção', () => {
    const r = interpretarRodada('quebrado.json', '{ isto não é json');
    assert.match(String(r.defeito), /ileg[íi]vel|inválid/i);
    assert.equal(r.marca, 'quebrado', 'sem campo marca, cai no nome do arquivo');
  });

  it('JSON sem o campo marca usa o nome do arquivo e marca origem duvidosa', () => {
    const r = interpretarRodada('petz-20260826-1604.json', JSON.stringify({ achados: [] }));
    assert.equal(r.marca, 'petz-20260826-1604');
    assert.match(String(r.defeito), /marca/i);
  });
});

describe('listar', () => {
  it('agrupa rodadas da mesma marca e mostra a mais recente', () => {
    const rodadas = [
      interpretarRodada('petz.json', rodada('Petz', '2026-08-20T10:00:00.000Z')),
      interpretarRodada('petz-20260826-1604.json', rodada('Petz', '2026-08-26T16:04:00.000Z')),
      interpretarRodada('cobasi.json', rodada('Cobasi', '2026-08-26T11:00:00.000Z')),
    ];
    const l = listar(rodadas);
    assert.equal(l.length, 2);
    const petz = l.find((x) => x.marca === 'Petz')!;
    assert.equal(petz.rodadas, 2);
    assert.equal(petz.rodadaEm, '2026-08-26T16:04:00.000Z');
    assert.equal(petz.arquivo, 'petz-20260826-1604.json');
  });

  it('ordena por marca, e a marca com defeito continua na lista', () => {
    const l = listar([
      interpretarRodada('zz.json', rodada('Zurique', '2026-08-26T10:00:00.000Z')),
      interpretarRodada('quebrado.json', '{{{'),
      interpretarRodada('aa.json', rodada('Amaro', '2026-08-26T10:00:00.000Z')),
    ]);
    assert.deepEqual(l.map((x) => x.marca), ['Amaro', 'quebrado', 'Zurique']);
    assert.match(String(l.find((x) => x.marca === 'quebrado')!.defeito), /ileg[íi]vel|inválid/i);
  });

  it('conta os achados por categoria usando o agrupamento existente', () => {
    const achados = [
      {
        dominio: 'a.shop',
        natureza: 'loja',
        ameaca: true,
        incompativel: false,
        usaMarca: true,
        motivo: 'x',
        regras: [],
        degradado: false,
        nivel: 'Crítico',
      },
      {
        dominio: 'b.com',
        natureza: 'estacionado',
        ameaca: false,
        incompativel: false,
        usaMarca: false,
        motivo: 'y',
        regras: [],
        degradado: false,
        nivel: 'Atenção',
      },
    ];
    const l = listar([interpretarRodada('m.json', rodada('Marca', '2026-08-26T10:00:00.000Z', achados))]);
    assert.equal(l[0]!.contadores.imitando, 1);
    assert.equal(l[0]!.contadores.retidos, 1);
  });
});

/**
 * A conferência à mão precisa mudar a CONTAGEM, não só acrescentar uma tarja.
 *
 * A segunda rodada apontou 8 imposturas e a conferência à mão derrubou 6. Se a
 * tela continua dizendo "Amaro: 2 imitando" sobre `marca-shop-exemplo.com` (loja alemã) e
 * `marca-store-exemplo.com` (revendedor de contas de streaming), a conferência não serviu
 * para nada — e o número que a pessoa lê é o errado. É o mesmo movimento do painel
 * da Aurelia com a `aurelia.online`: o que foi descartado sai da conta e vai
 * para um bloco próprio, com o motivo escrito.
 */
describe('conferência por domínio', () => {
  const comLoja = (dominio: string) =>
    interpretarRodada(
      `${dominio}.json`,
      rodada('Amaro', '2026-08-26T10:00:00.000Z', [
        {
          dominio,
          natureza: 'loja',
          ameaca: true,
          incompativel: false,
          usaMarca: true,
          motivo: 'x',
          regras: [],
          degradado: false,
          nivel: 'Crítico',
        },
      ]),
    );

  const conferido = {
    'dominio:marca-shop-exemplo.com': {
      veredito: 'loja alemã sem relação com a marca',
      nota: 'cabeçalhos em alemão e bloqueio por país',
      quem: 'Anderson',
      quando: '2026-08-26',
      descartar: true,
    },
    'dominio:marca-exemplo.store': {
      veredito: 'inconclusivo',
      nota: 'espanhol, euro com Pix e PayPal, sem CNPJ',
      quem: 'Anderson',
      quando: '2026-08-26',
    },
  };

  it('achado descartado na conferência sai da contagem de urgência', () => {
    const l = listar([comLoja('marca-shop-exemplo.com')], conferido);
    assert.equal(l[0]!.contadores.imitando, 0);
    assert.equal(l[0]!.contadores.descartados, 1);
  });

  it('conferência sem descartar mantém o achado contado, com a nota', () => {
    const l = listar([comLoja('marca-exemplo.store')], conferido);
    assert.equal(l[0]!.contadores.imitando, 1, 'inconclusivo continua valendo como achado');
  });

  it('domínio sem conferência nenhuma não muda', () => {
    const l = listar([comLoja('marca-com-dois-s-exemplo.com')], conferido);
    assert.equal(l[0]!.contadores.imitando, 1);
    assert.equal(l[0]!.contadores.descartados, 0);
  });

  it('sem arquivo de conferência, tudo segue como antes', () => {
    const l = listar([comLoja('marca-shop-exemplo.com')]);
    assert.equal(l[0]!.contadores.imitando, 1);
  });
});

describe('slugDe', () => {
  it('gera o mesmo slug que o rodada.sh', () => {
    assert.equal(slugDe('Pague Menos'), 'pague-menos');
    assert.equal(slugDe('Quem Disse Berenice'), 'quem-disse-berenice');
    assert.equal(slugDe('Tok & Stok'), 'tok-stok');
  });
});
