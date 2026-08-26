import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { analisar } from '../src/engine/analisar.ts';
import { REGRAS_OFERTA } from '../src/rules/oferta.ts';
import { adaptadorVazio } from '../src/sources/adapter.ts';
import { SEM_AGRAVANTES } from '../src/domain/types.ts';
import type { CasoExtraido, SinaisOferta } from '../src/domain/types.ts';

const porCodigo = new Map(REGRAS_OFERTA.map((r) => [r.codigo, r]));

function caso(oferta: SinaisOferta): CasoExtraido {
  return {
    id: 'OFR-TESTE',
    categoria: 'Comércio',
    alegacoes: [],
    agravantes: SEM_AGRAVANTES,
    oferta,
  };
}

const DESTINO = { url: 'https://loja.exemplo/produto', dataAcesso: '2026-08-25' };

describe('OFR-01 preço anunciado é o piso de uma faixa', () => {
  const r = porCodigo.get('OFR-01')!;

  it('dispara quando o criativo mostra o mínimo sem dizer "a partir de"', () => {
    const a = r.avaliar(
      caso({
        precoAnunciado: 17.9,
        destino: { ...DESTINO, precoMinimo: 17.9, precoMaximo: 225.15 },
      }),
    );
    assert.equal(a?.resultado, 'Contradita');
    assert.equal(a?.gravidadeCandidata, 'Alta');
    assert.equal(a?.confianca, 'Alta');
    assert.match(a!.achado, /225,15/);
  });

  it('não dispara quando o criativo diz "a partir de"', () => {
    const a = r.avaliar(
      caso({
        precoAnunciado: 17.9,
        indicaFaixa: true,
        destino: { ...DESTINO, precoMinimo: 17.9, precoMaximo: 225.15 },
      }),
    );
    assert.equal(a, null);
  });

  it('não dispara quando o produto tem preço único', () => {
    const a = r.avaliar(
      caso({ precoAnunciado: 17.9, destino: { ...DESTINO, precoMinimo: 17.9, precoMaximo: 17.9 } }),
    );
    assert.equal(a, null);
  });

  it('não dispara sem destino conferido — ausência de dado não é achado', () => {
    assert.equal(r.avaliar(caso({ precoAnunciado: 17.9 })), null);
  });

  it('carrega URL e data de acesso do destino na evidência', () => {
    const a = r.avaliar(
      caso({
        precoAnunciado: 17.9,
        destino: { ...DESTINO, precoMinimo: 17.9, precoMaximo: 225.15 },
      }),
    );
    assert.equal(a?.evidencias[0]?.url, DESTINO.url);
    assert.equal(a?.evidencias[0]?.dataAcesso, DESTINO.dataAcesso);
  });
});

describe('OFR-02 atributo em destaque não corresponde ao preço', () => {
  const r = porCodigo.get('OFR-02')!;

  it('dispara quando a variação do atributo custa mais que o preço anunciado', () => {
    const a = r.avaliar(
      caso({
        precoAnunciado: 17.9,
        atributoDestaque: '50 itens',
        destino: { ...DESTINO, precoDoAtributo: 177.17 },
      }),
    );
    assert.equal(a?.resultado, 'Contradita');
    assert.equal(a?.gravidadeCandidata, 'Alta');
    assert.match(a!.achado, /50 itens/);
    assert.match(a!.achado, /177,17/);
  });

  it('não dispara quando o atributo custa o preço anunciado', () => {
    const a = r.avaliar(
      caso({
        precoAnunciado: 17.9,
        atributoDestaque: '5 itens',
        destino: { ...DESTINO, precoDoAtributo: 17.9 },
      }),
    );
    assert.equal(a, null);
  });

  it('não dispara sem atributo em destaque no criativo', () => {
    const a = r.avaliar(
      caso({ precoAnunciado: 17.9, destino: { ...DESTINO, precoDoAtributo: 177.17 } }),
    );
    assert.equal(a, null);
  });
});

describe('OFR-03 âncora de desconto sem lastro no destino', () => {
  const r = porCodigo.get('OFR-03')!;

  it('dispara quando a âncora do anúncio é maior que a do destino', () => {
    const a = r.avaliar(
      caso({ precoAnunciado: 17.9, ancoraAnunciada: 32.22, destino: { ...DESTINO, ancora: 25.0 } }),
    );
    assert.equal(a?.resultado, 'Contradita');
    assert.equal(a?.gravidadeCandidata, 'Atenção');
    assert.equal(a?.confianca, 'Média');
  });

  it('não dispara quando a âncora confere', () => {
    const a = r.avaliar(
      caso({ precoAnunciado: 17.9, ancoraAnunciada: 32.22, destino: { ...DESTINO, ancora: 32.22 } }),
    );
    assert.equal(a, null);
  });
});

describe('OFR-04 a oferta anunciada existe no destino', () => {
  const r = porCodigo.get('OFR-04')!;

  it('contradiz quando a oferta não foi localizada — CDC art. 30', () => {
    const a = r.avaliar(caso({ precoAnunciado: 17.9, destino: { ...DESTINO, ofertaLocalizada: false } }));
    assert.equal(a?.resultado, 'Contradita');
    assert.equal(a?.gravidadeCandidata, 'Alta');
  });

  it('devolve não verificada quando não foi possível checar', () => {
    const a = r.avaliar(caso({ precoAnunciado: 17.9, destino: { ...DESTINO, ofertaLocalizada: null } }));
    assert.equal(a?.resultado, 'Não verificada');
    assert.equal(a?.gravidadeCandidata, 'Informativa');
  });

  it('silencia quando a oferta confere', () => {
    assert.equal(
      r.avaliar(caso({ precoAnunciado: 17.9, destino: { ...DESTINO, ofertaLocalizada: true } })),
      null,
    );
  });
});

describe('integração: o motor roda as OFR e emite alerta', () => {
  it('classifica o caso do print como Alta, com evidência rastreável', async () => {
    const a = await analisar(
      caso({
        precoAnunciado: 17.9,
        ancoraAnunciada: 32.22,
        atributoDestaque: '50 itens',
        destino: {
          ...DESTINO,
          precoMinimo: 17.9,
          precoMaximo: 225.15,
          precoDoAtributo: 177.17,
          ancora: 177.17,
        },
      }),
      { fontes: adaptadorVazio },
    );
    assert.equal(a.classificacao.nivel, 'Alta');
    assert.equal(a.classificacao.emiteAlerta, true);
    assert.equal(a.evidenciaRastreavel, true);
    assert.deepEqual([...a.classificacao.determinadoPor].sort(), ['OFR-01', 'OFR-02']);
  });
});
