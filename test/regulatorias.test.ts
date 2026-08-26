import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { analisar } from '../src/engine/analisar.ts';
import { SEM_AGRAVANTES } from '../src/domain/types.ts';
import type { CasoExtraido, Evidencia } from '../src/domain/types.ts';
import type { RespostaConsulta, SourceAdapter } from '../src/sources/adapter.ts';

function adaptador(resposta: RespostaConsulta): SourceAdapter {
  return { nome: 'teste', async consultar() { return resposta; } };
}

function casoGov(overrides: Partial<CasoExtraido> = {}): CasoExtraido {
  return {
    id: 'PIL-GOV',
    categoria: 'Programas públicos',
    textoPromessa: 'Novo programa federal libera benefício com vagas limitadas.',
    entidadeMencionada: 'Governo Federal',
    dominio: 'beneficio-federal.shop',
    alegacoes: [
      {
        id: 'CLM-T1',
        ordem: 1,
        texto: 'Existe um programa federal que libera este benefício.',
        tipo: 'Existência de programa',
      },
    ],
    agravantes: { ...SEM_AGRAVANTES, cobrancaConcreta: true, dominioIncompativel: true },
    ...overrides,
  };
}

const evidencia = (parcial: Partial<Evidencia> = {}): Evidencia => ({
  fonte: 'Ministério de teste',
  forca: 'Alta',
  relacao: 'Contradiz',
  achadoObjetivo: 'A fonte oficial informa que o programa não existe.',
  url: 'https://www.gov.br/exemplo',
  dataAcesso: '2026-08-20',
  ...parcial,
});

describe('fonte que contradiz', () => {
  it('produz Contradita, alerta e nível Crítica quando há agravante', async () => {
    const a = await analisar(casoGov(), { fontes: adaptador({ status: 'ok', evidencias: [evidencia()] }) });
    assert.equal(a.achados[0]!.resultado, 'Contradita');
    assert.equal(a.classificacao.nivel, 'Crítica');
    assert.equal(a.classificacao.emiteAlerta, true);
    assert.equal(a.evidenciaRastreavel, true);
  });

  it('força de fonte Média limita a confiança e derruba Crítica para Alta', async () => {
    const a = await analisar(casoGov(), {
      fontes: adaptador({ status: 'ok', evidencias: [evidencia({ forca: 'Média' })] }),
    });
    assert.equal(a.achados[0]!.confianca, 'Média');
    assert.equal(a.classificacao.nivel, 'Alta');
  });

  it('sem agravante, a mesma contradição para em Alta', async () => {
    const a = await analisar(casoGov({ agravantes: SEM_AGRAVANTES }), {
      fontes: adaptador({ status: 'ok', evidencias: [evidencia()] }),
    });
    assert.equal(a.classificacao.nivel, 'Alta');
  });
});

describe('fonte que sustenta', () => {
  it('produz Confirmada e não emite alerta', async () => {
    const a = await analisar(casoGov(), {
      fontes: adaptador({
        status: 'ok',
        evidencias: [evidencia({ relacao: 'Sustenta', achadoObjetivo: 'O programa existe e é federal.' })],
      }),
    });
    assert.equal(a.achados[0]!.resultado, 'Confirmada');
    assert.equal(a.classificacao.nivel, 'Informativa');
    assert.equal(a.classificacao.emiteAlerta, false);
  });
});

describe('fonte que apenas contextualiza', () => {
  it('vira Não verificada, marcada como contextual, sem alerta', async () => {
    const a = await analisar(casoGov(), {
      fontes: adaptador({
        status: 'ok',
        evidencias: [evidencia({ relacao: 'Contextualiza', achadoObjetivo: 'Domínio criado há 9 dias.' })],
      }),
    });
    assert.equal(a.achados[0]!.resultado, 'Não verificada');
    assert.equal(a.achados[0]!.contextualApenas, true);
    assert.equal(a.classificacao.nivel, 'Atenção');
    assert.equal(a.classificacao.emiteAlerta, false);
  });
});

describe('degradação de fonte — o controle de falso positivo mais importante', () => {
  it('fonte indisponível NUNCA vira alerta', async () => {
    const a = await analisar(casoGov(), {
      fontes: adaptador({ status: 'indisponivel', motivo: 'API fora do ar' }),
    });
    assert.equal(a.achados[0]!.resultado, 'Não verificada');
    assert.equal(a.classificacao.emiteAlerta, false);
    assert.match(a.limitacoes.join(' '), /Fonte indisponível/);
  });

  it('nada localizado NUNCA vira alerta e escreve a ressalva', async () => {
    const a = await analisar(casoGov(), { fontes: adaptador({ status: 'nada_localizado' }) });
    assert.equal(a.achados[0]!.resultado, 'Não verificada');
    assert.equal(a.classificacao.emiteAlerta, false);
    assert.match(a.limitacoes.join(' '), /não significa que seja falso/);
  });

  it('dados insuficientes reportados pela fonte pedem o item que falta', async () => {
    const a = await analisar(casoGov(), {
      fontes: adaptador({ status: 'dados_insuficientes', faltando: ['nome do programa'] }),
    });
    assert.equal(a.achados[0]!.resultado, 'Dados insuficientes');
    assert.match(a.achados[0]!.achado, /nome do programa/);
    assert.equal(a.classificacao.emiteAlerta, false);
  });

  it('campo obrigatório ausente no material nem consulta a fonte', async () => {
    let consultou = false;
    const fontes: SourceAdapter = {
      nome: 'espião',
      async consultar() {
        consultou = true;
        return { status: 'ok', evidencias: [evidencia()] };
      },
    };
    const a = await analisar(casoGov({ textoPromessa: undefined }), { fontes });
    assert.equal(consultou, false, 'não deve gastar consulta sem os campos mínimos');
    assert.equal(a.achados[0]!.resultado, 'Dados insuficientes');
  });
});

describe('rastreabilidade', () => {
  it('evidência sem URL ou sem data não é rastreável', async () => {
    const a = await analisar(casoGov(), {
      fontes: adaptador({ status: 'ok', evidencias: [evidencia({ url: undefined })] }),
    });
    assert.equal(a.evidenciaRastreavel, false);
  });

  it('caso sem nenhuma evidência não é rastreável', async () => {
    const a = await analisar(casoGov(), { fontes: adaptador({ status: 'nada_localizado' }) });
    assert.equal(a.evidenciaRastreavel, false);
  });
});

describe('cuidados de interpretação', () => {
  it('o cuidado da regra acompanha todo achado conclusivo', async () => {
    const a = await analisar(casoGov(), { fontes: adaptador({ status: 'ok', evidencias: [evidencia()] }) });
    assert.equal(a.cuidados.length, 1);
    assert.match(a.cuidados[0]!, /Ausência na busca não prova inexistência/);
  });
});

describe('alegação sem regra aplicável', () => {
  it('não inventa veredito — devolve Dados insuficientes', async () => {
    const a = await analisar(
      casoGov({
        alegacoes: [
          { id: 'CLM-X', ordem: 1, texto: 'Promessa de retorno garantido.', tipo: 'Alerta/suspensão' },
        ],
      }),
      { fontes: adaptador({ status: 'ok', evidencias: [evidencia()] }) },
    );
    assert.equal(a.achados[0]!.resultado, 'Dados insuficientes');
    assert.equal(a.classificacao.emiteAlerta, false);
    assert.match(a.limitacoes.join(' '), /Sem regra para tipo/);
  });
});
