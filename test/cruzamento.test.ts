/**
 * O mesmo detentor aparecendo em duas marcas diferentes.
 *
 * É a tela mais impressionante do console e a mais perigosa. Medida sobre os 649
 * achados das 30 marcas, ela produziu quatro grupos reais — e um quase-desastre:
 * o grupo maior era *Razão Social Exemplo LTDA* com 6
 * variações do nome da Petlove, e `petsupermarket.com.br` redireciona para
 * `petlove.com.br`. Petsupermarket É a razão social da Petlove: aqueles 6 são a
 * carteira defensiva dela própria, não concorrente agachado no nome.
 *
 * Daí as três regras testadas aqui: grupo sem conferência sai marcado como
 * pista; grupo só de páginas paradas é infraestrutura compartilhada e não
 * operador; e vitrine de venda de domínio é mercado, não detentor.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cruzar, type RodadaParaCruzar } from '../src/console/cruzamento.ts';

const achado = (
  p: Partial<{
    dominio: string;
    natureza: string;
    titular: string;
    destino: string;
    hash: string;
    idadeDias: number;
  }>,
) => ({ dominio: 'x.com', natureza: 'conteudo', ...p });

describe('cruzar', () => {
  it('titular em duas marcas vira grupo; em uma só, não', () => {
    const rodadas: RodadaParaCruzar[] = [
      { marca: 'Cobasi', achados: [achado({ dominio: 'cobasi-exemplo.com.br', titular: 'Registrante Exemplo' })] },
      { marca: 'Cortez', achados: [achado({ dominio: 'ortez-exemplo.com.br', titular: 'Registrante Exemplo' })] },
      { marca: 'Petz', achados: [achado({ dominio: 'petz.link', titular: 'Sozinho LTDA' })] },
    ];
    const g = cruzar(rodadas, {});
    assert.equal(g.length, 1);
    assert.equal(g[0]!.sinal, 'titular');
    assert.deepEqual(g[0]!.marcas, ['Cobasi', 'Cortez']);
  });

  it('grupo de titular é sempre DETENTOR, mesmo com todas as páginas paradas', () => {
    // O erro que o dado real expôs: a regra de tipo era a mesma para os três
    // sinais, e os grupos de titular saíam como "infraestrutura compartilhada".
    // Isso diz "é só a mesma hospedagem" sobre uma pessoa NOMEADA no registro
    // detendo domínios de duas marcas — que é o oposto do que o dado mostra.
    // Titular publicado é o sinal mais forte de detentor único que existe aqui,
    // e não depende de a página estar vendendo.
    const g = cruzar(
      [
        { marca: 'Petlove', achados: [achado({ dominio: 'petlove-exemplo-2.com.br', natureza: 'inacessivel', titular: 'Alguém LTDA' })] },
        { marca: 'Petz', achados: [achado({ dominio: 'petz-exemplo-2.com.br', natureza: 'inacessivel', titular: 'Alguém LTDA' })] },
      ],
      {},
    );
    assert.equal(g[0]!.tipo, 'detentor');
  });

  it('destino que não é vitrine, com uma loja, é operador', () => {
    const g = cruzar(
      [
        { marca: 'A', achados: [achado({ dominio: 'a.com', natureza: 'loja', destino: 'destino-exemplo.com' })] },
        { marca: 'B', achados: [achado({ dominio: 'b.com', natureza: 'redireciona', destino: 'destino-exemplo.com' })] },
      ],
      {},
    );
    assert.equal(g[0]!.tipo, 'operador');
  });

  it('grupo de impressão só de páginas paradas é infraestrutura, não operador', () => {
    const g = cruzar(
      [
        { marca: 'Cortez', achados: [achado({ dominio: 'a.online', natureza: 'estacionado', hash: 'h1' })] },
        { marca: 'Vivara', achados: [achado({ dominio: 'b.shop', natureza: 'estacionado', hash: 'h1' })] },
      ],
      {},
    );
    assert.equal(g.length, 1);
    assert.equal(g[0]!.tipo, 'infraestrutura');
  });

  it('um membro que é loja faz o grupo virar pista de operador', () => {
    const g = cruzar(
      [
        { marca: 'Cortez', achados: [achado({ dominio: 'a.shop', natureza: 'loja', hash: 'h9' })] },
        { marca: 'Vivara', achados: [achado({ dominio: 'b.shop', natureza: 'estacionado', hash: 'h9' })] },
      ],
      {},
    );
    assert.equal(g[0]!.tipo, 'operador');
  });

  it('vitrine de venda de domínio é mercado, não detentor', () => {
    const g = cruzar(
      [
        {
          marca: 'Amaro',
          achados: [achado({ dominio: 'belmonte.xyz', natureza: 'redireciona', destino: 'forsale.godaddy.com' })],
        },
        {
          marca: 'Avon',
          achados: [achado({ dominio: 'avonsale.com', natureza: 'redireciona', destino: 'forsale.godaddy.com' })],
        },
      ],
      {},
    );
    assert.equal(g.length, 1);
    assert.equal(g[0]!.tipo, 'mercado');
    assert.equal(g[0]!.sinal, 'destino');
  });

  it('sem entrada de conferência, o grupo sai marcado como não conferido', () => {
    const g = cruzar(
      [
        { marca: 'A', achados: [achado({ titular: 'Alguém LTDA' })] },
        { marca: 'B', achados: [achado({ titular: 'Alguém LTDA' })] },
      ],
      {},
    );
    assert.equal(g[0]!.conferencia, undefined);
  });

  it('a conferência gravada chega ao grupo', () => {
    const conferido = {
      'titular:Razão Social Exemplo LTDA': {
        veredito: 'carteira própria',
        nota: 'petsupermarket.com.br redireciona para petlove.com.br — é a razão social da Petlove',
        quem: 'Anderson',
        quando: '2026-08-26',
      },
    };
    const g = cruzar(
      [
        {
          marca: 'Petlove',
          achados: [achado({ titular: 'Razão Social Exemplo LTDA' })],
        },
        {
          marca: 'Petz',
          achados: [achado({ titular: 'Razão Social Exemplo LTDA' })],
        },
      ],
      conferido,
    );
    assert.equal(g[0]!.conferencia?.veredito, 'carteira própria');
  });

  it('titular placeholder de privacidade não agrupa', () => {
    const g = cruzar(
      [
        { marca: 'A', achados: [achado({ titular: 'REDACTED FOR PRIVACY' })] },
        { marca: 'B', achados: [achado({ titular: 'REDACTED FOR PRIVACY' })] },
      ],
      {},
    );
    assert.deepEqual(g, []);
  });

  it('detentor nomeado vem antes de mercado, mesmo com menos marcas', () => {
    // A ordem por tamanho enterrava o que importa: o grupo do `forsale.godaddy.com`
    // tem 19 marcas e 66 domínios e é apenas o mercado; os três detentores
    // nomeados no registro têm 2 marcas cada e são o achado. Tipo primeiro.
    const g = cruzar(
      [
        {
          marca: 'Amaro',
          achados: [achado({ dominio: 'a.xyz', natureza: 'redireciona', destino: 'forsale.godaddy.com', titular: 'Fulano' })],
        },
        {
          marca: 'Avon',
          achados: [achado({ dominio: 'b.com', natureza: 'redireciona', destino: 'forsale.godaddy.com' })],
        },
        {
          marca: 'Cobasi',
          achados: [achado({ dominio: 'c.com.br', natureza: 'redireciona', destino: 'forsale.godaddy.com', titular: 'Fulano' })],
        },
      ],
      {},
    );
    assert.deepEqual(g.map((x) => x.tipo), ['detentor', 'mercado']);
  });

  it('ordena por número de marcas e depois por número de domínios', () => {
    const g = cruzar(
      [
        {
          marca: 'A',
          achados: [achado({ titular: 'Dois LTDA' }), achado({ dominio: 'y.com', titular: 'Dois LTDA' })],
        },
        {
          marca: 'B',
          achados: [achado({ titular: 'Dois LTDA' }), achado({ dominio: 'z.com', titular: 'Tres LTDA' })],
        },
        { marca: 'C', achados: [achado({ titular: 'Tres LTDA' })] },
        { marca: 'D', achados: [achado({ titular: 'Tres LTDA' })] },
      ],
      {},
    );
    assert.deepEqual(g.map((x) => x.chave), ['Tres LTDA', 'Dois LTDA']);
  });
});
