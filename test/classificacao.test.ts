import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { classificar, gravidadeCandidata, temAgravante } from '../src/domain/classificacao.ts';
import { SEM_AGRAVANTES } from '../src/domain/types.ts';
import type { AchadoRegra, Agravantes, Confianca, ResultadoAlegacao, TipoAlegacao } from '../src/domain/types.ts';

function achado(
  parcial: Partial<AchadoRegra> & { resultado: ResultadoAlegacao; confianca: Confianca },
): AchadoRegra {
  return {
    regra: 'GOV-01',
    tipoAlegacao: 'Existência de programa',
    gravidadeCandidata: 'Alta',
    achado: 'achado de teste',
    evidencias: [],
    cuidado: 'cuidado de teste',
    ...parcial,
  };
}

const comAgravante: Agravantes = { ...SEM_AGRAVANTES, cobrancaConcreta: true };

describe('gravidadeCandidata', () => {
  it('tipo de núcleo com agravante sustenta Crítica', () => {
    assert.equal(gravidadeCandidata('Procedimento/cobrança', comAgravante), 'Crítica');
  });

  it('tipo de núcleo sem agravante para em Alta', () => {
    assert.equal(gravidadeCandidata('Procedimento/cobrança', SEM_AGRAVANTES), 'Alta');
  });

  it('tipo interpretativo nunca chega a Crítica, mesmo com agravante', () => {
    assert.equal(gravidadeCandidata('Compatibilidade de finalidade', comAgravante), 'Alta');
  });

  it('tipo de jornada isolado vale Atenção', () => {
    assert.equal(gravidadeCandidata('Jornada' as TipoAlegacao, comAgravante), 'Atenção');
  });

  it('temAgravante distingue ausência total', () => {
    assert.equal(temAgravante(SEM_AGRAVANTES), false);
    assert.equal(temAgravante(comAgravante), true);
  });
});

describe('classificar — regra 3: sem contradita, no máximo Atenção', () => {
  it('só confirmadas resulta em Informativa e não emite alerta', () => {
    const c = classificar([
      achado({ resultado: 'Confirmada', confianca: 'Alta', gravidadeCandidata: 'Informativa' }),
      achado({ resultado: 'Confirmada', confianca: 'Alta', gravidadeCandidata: 'Informativa' }),
    ]);
    assert.equal(c.nivel, 'Informativa');
    assert.equal(c.emiteAlerta, false);
  });

  it('sinal apenas contextual chega a Atenção e não emite alerta', () => {
    const c = classificar([
      achado({
        resultado: 'Não verificada',
        confianca: 'Baixa',
        gravidadeCandidata: 'Atenção',
        contextualApenas: true,
      }),
    ]);
    assert.equal(c.nivel, 'Atenção');
    assert.equal(c.emiteAlerta, false);
  });

  it('contradita marcada como contextual não conta como contradição', () => {
    const c = classificar([
      achado({
        resultado: 'Contradita',
        confianca: 'Alta',
        gravidadeCandidata: 'Crítica',
        contextualApenas: true,
      }),
    ]);
    assert.equal(c.nivel, 'Atenção');
    assert.equal(c.emiteAlerta, false);
  });
});

describe('classificar — regra 2: não verificada nunca soma', () => {
  it('três não verificadas não produzem alerta', () => {
    const c = classificar([
      achado({ resultado: 'Não verificada', confianca: 'Baixa' }),
      achado({ resultado: 'Não verificada', confianca: 'Baixa' }),
      achado({ resultado: 'Dados insuficientes', confianca: 'Baixa' }),
    ]);
    assert.equal(c.nivel, 'Informativa');
    assert.equal(c.emiteAlerta, false);
    assert.match(c.justificativa.join(' '), /não somam para o nível/);
  });

  it('uma contradita convive com não verificadas sem inflar o nível', () => {
    const c = classificar([
      achado({ resultado: 'Contradita', confianca: 'Alta', gravidadeCandidata: 'Alta' }),
      achado({ resultado: 'Não verificada', confianca: 'Baixa' }),
    ]);
    assert.equal(c.nivel, 'Alta');
    assert.equal(c.confianca, 'Alta');
  });
});

describe('classificar — regra 5: Crítica exige confiança Alta', () => {
  it('candidata Crítica com confiança Média cai para Alta', () => {
    const c = classificar([
      achado({ resultado: 'Contradita', confianca: 'Média', gravidadeCandidata: 'Crítica' }),
    ]);
    assert.equal(c.nivel, 'Alta');
    assert.match(c.justificativa.join(' '), /Crítica exige confiança Alta/);
  });

  it('candidata Crítica com confiança Alta permanece Crítica', () => {
    const c = classificar([
      achado({ resultado: 'Contradita', confianca: 'Alta', gravidadeCandidata: 'Crítica' }),
    ]);
    assert.equal(c.nivel, 'Crítica');
    assert.equal(c.emiteAlerta, true);
  });
});

describe('classificar — regra 6: confiança Baixa não passa de Atenção', () => {
  it('contradita de confiança Baixa não emite alerta', () => {
    const c = classificar([
      achado({ resultado: 'Contradita', confianca: 'Baixa', gravidadeCandidata: 'Crítica' }),
    ]);
    assert.equal(c.nivel, 'Atenção');
    assert.equal(c.emiteAlerta, false);
    assert.match(c.justificativa.join(' '), /Confiança Baixa não passa de Atenção/);
  });
});

describe('classificar — regra 1: maior candidata vence', () => {
  it('mistura de Alta e Crítica resulta em Crítica', () => {
    const c = classificar([
      achado({ resultado: 'Contradita', confianca: 'Alta', gravidadeCandidata: 'Alta' }),
      achado({ resultado: 'Contradita', confianca: 'Alta', gravidadeCandidata: 'Crítica', regra: 'GOV-03' }),
    ]);
    assert.equal(c.nivel, 'Crítica');
    assert.ok(c.determinadoPor.includes('GOV-03'));
  });

  it('a lista vazia não quebra e não alerta', () => {
    const c = classificar([]);
    assert.equal(c.nivel, 'Informativa');
    assert.equal(c.emiteAlerta, false);
  });
});

describe('classificar — trilha auditável', () => {
  it('toda classificação explica ao menos um passo', () => {
    const c = classificar([achado({ resultado: 'Contradita', confianca: 'Alta' })]);
    assert.ok(c.justificativa.length >= 1);
    assert.match(c.justificativa[0]!, /regra 1/);
  });
});

describe('categoria fora de escopo', () => {
  it('não encaixa alegação em regra alheia — devolve SEM-REGRA', async () => {
    const { analisar } = await import('../src/engine/analisar.ts');
    const { adaptadorVazio } = await import('../src/sources/adapter.ts');
    const { SEM_AGRAVANTES } = await import('../src/domain/types.ts');
    const a = await analisar(
      {
        id: 'FE-01',
        categoria: 'Fora de escopo',
        alegacoes: [
          { id: 'FE-01-A1', ordem: 1, texto: 'Selo MEC', tipo: 'Registro/regularização' },
          { id: 'FE-01-A2', ordem: 2, texto: 'Green Card', tipo: 'Existência de programa' },
        ],
        agravantes: { ...SEM_AGRAVANTES, identidadePublicaUsada: true },
      },
      { fontes: adaptadorVazio },
    );
    assert.deepEqual(a.achados.map((x) => x.regra), ['SEM-REGRA', 'SEM-REGRA']);
    assert.equal(a.classificacao.emiteAlerta, false);
    assert.equal(a.classificacao.nivel, 'Informativa');
  });
});
