import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { analisar } from '../src/engine/analisar.ts';
import { mesmaEntidade, normalizarNome, REGRAS_JORNADA } from '../src/rules/jornada.ts';
import { adaptadorVazio } from '../src/sources/adapter.ts';
import { SEM_AGRAVANTES } from '../src/domain/types.ts';
import type { CasoExtraido, SinaisJornada } from '../src/domain/types.ts';

const porCodigo = new Map(REGRAS_JORNADA.map((r) => [r.codigo, r]));

function caso(jornada: SinaisJornada): CasoExtraido {
  return {
    id: 'PIL-TESTE',
    categoria: 'Jornada',
    alegacoes: [],
    agravantes: SEM_AGRAVANTES,
    jornada,
  };
}

describe('normalizarNome', () => {
  it('remove acento, pontuação e sufixo societário', () => {
    assert.equal(normalizarNome('Comércio São João LTDA.'), 'sao joao');
  });

  it('devolve string vazia para entrada só de sufixos', () => {
    assert.equal(normalizarNome('LTDA ME'), '');
  });
});

describe('mesmaEntidade', () => {
  it('reconhece a mesma empresa com e sem sufixo', () => {
    assert.equal(mesmaEntidade('Loja Aurora LTDA', 'Loja Aurora'), true);
  });

  it('reconhece variação de acentuação e caixa', () => {
    assert.equal(mesmaEntidade('COMÉRCIO SÃO JOÃO', 'comercio sao joao'), true);
  });

  it('separa nomes claramente diferentes', () => {
    assert.equal(mesmaEntidade('Loja Aurora LTDA', 'Marcos A P Silva'), false);
  });

  it('em dúvida por falta de dado, responde que é a mesma — conservador', () => {
    assert.equal(mesmaEntidade('LTDA', 'Loja Aurora'), true);
  });
});

describe('J-02 favorecido divergente', () => {
  const j02 = porCodigo.get('J-02')!;

  it('só com nomes: dispara, mas com confiança Média e limitação escrita', () => {
    // Mudança deliberada em relação à v1. Comparação de string sem documento
    // não sustenta confiança Alta, e como Crítica exige Alta (§8.4 regra 5),
    // este caminho é rebaixado para Alta na classificação. É o comportamento
    // correto: intermediador de pagamento legítimo aparece com nome próprio
    // no comprovante, e antes disso ele virava alerta crítico.
    const a = j02.avaliar(
      caso({ pagamento: { favorecido: 'Marcos A P Silva', vendedorDeclarado: 'Loja Aurora LTDA' } }),
    );
    assert.ok(a);
    assert.equal(a.resultado, 'Contradita');
    assert.equal(a.gravidadeCandidata, 'Crítica');
    assert.equal(a.confianca, 'Média');
    assert.match(a.achado, /Marcos A P Silva/);
    assert.match(a.limitacao ?? '', /apenas entre os nomes/);
  });

  it('com CNPJ resolvido: confiança Alta e o achado cita a razão social', () => {
    const a = j02.avaliar(
      caso({
        pagamento: {
          vendedorDeclarado: 'Loja Aurora LTDA',
          favorecidoVerificado: {
            documento: '12.345.678/0001-95',
            tipo: 'cnpj',
            razaoSocial: 'PAGAMENTOS RAPIDOS DO BRASIL LTDA',
          },
        },
      }),
    );
    assert.ok(a);
    assert.equal(a.confianca, 'Alta');
    assert.equal(a.gravidadeCandidata, 'Crítica');
    assert.match(a.achado, /PAGAMENTOS RAPIDOS DO BRASIL/);
    assert.match(a.achado, /12\.345\.678\/0001-95/);
  });

  it('nome fantasia bate com o vendedor: não dispara — o falso positivo clássico', () => {
    // A razão social nunca bateria com "Loja do João" por comparação de
    // string. O nome fantasia é o que salva o vendedor honesto aqui.
    const a = j02.avaliar(
      caso({
        pagamento: {
          vendedorDeclarado: 'Loja do João',
          favorecidoVerificado: {
            documento: '12.345.678/0001-95',
            tipo: 'cnpj',
            razaoSocial: 'JOAO SILVA COMERCIO DE ROUPAS LTDA',
            nomeFantasia: 'LOJA DO JOAO',
          },
        },
      }),
    );
    assert.equal(a, null);
  });

  it('favorecido é CPF e o vendedor é empresa: sinal próprio, Alta e não Crítica', () => {
    const a = j02.avaliar(
      caso({
        pagamento: {
          vendedorDeclarado: 'Loja Aurora LTDA',
          favorecidoVerificado: { documento: '111.444.777-35', tipo: 'cpf' },
        },
      }),
    );
    assert.ok(a);
    assert.equal(a.gravidadeCandidata, 'Alta');
    assert.equal(a.confianca, 'Média');
    assert.match(a.limitacao ?? '', /MEI|utônomo/);
  });

  it('não dispara quando os nomes designam a mesma entidade', () => {
    const a = j02.avaliar(
      caso({ pagamento: { favorecido: 'Loja Aurora', vendedorDeclarado: 'Loja Aurora LTDA' } }),
    );
    assert.equal(a, null);
  });

  it('não dispara quando falta o vendedor declarado — ausência não é achado', () => {
    const a = j02.avaliar(caso({ pagamento: { favorecido: 'Marcos A P Silva' } }));
    assert.equal(a, null);
  });
});

describe('J-03 taxa de liberação', () => {
  const j03 = porCodigo.get('J-03')!;

  it('dispara Crítica e descreve a finalidade alegada', () => {
    const a = j03.avaliar(
      caso({ taxaDeLiberacao: { ocorreu: true, finalidadeAlegada: 'a entrega', valor: 'R$ 47,90' } }),
    );
    assert.ok(a);
    assert.equal(a.gravidadeCandidata, 'Crítica');
    assert.match(a.achado, /liberar a entrega/);
    assert.match(a.achado, /R\$ 47,90/);
  });

  it('não dispara quando não houve taxa', () => {
    assert.equal(j03.avaliar(caso({ taxaDeLiberacao: { ocorreu: false } })), null);
  });
});

describe('J-04 pedido de credencial', () => {
  const j04 = porCodigo.get('J-04')!;

  it('lista todos os pedidos observados', () => {
    const a = j04.avaliar(caso({ credencial: { pediuCodigo: true, pediuAcessoRemoto: true } }));
    assert.ok(a);
    assert.equal(a.gravidadeCandidata, 'Crítica');
    assert.match(a.achado, /código de autenticação/);
    assert.match(a.achado, /acesso remoto/);
  });

  it('objeto presente mas sem nenhum pedido não gera achado', () => {
    assert.equal(j04.avaliar(caso({ credencial: { pediuCodigo: false } })), null);
  });
});

describe('J-05 documento conferível', () => {
  const j05 = porCodigo.get('J-05')!;

  it('documento ausente na origem sustenta Alta, não Crítica', () => {
    const a = j05.avaliar(caso({ documento: { tipo: 'comprovante', conferivelNaOrigem: false } }));
    assert.ok(a);
    assert.equal(a.gravidadeCandidata, 'Alta');
  });

  it('impossibilidade de conferir vira Não verificada com limitação escrita', () => {
    const a = j05.avaliar(caso({ documento: { tipo: 'rastreio', conferivelNaOrigem: null } }));
    assert.ok(a);
    assert.equal(a.resultado, 'Não verificada');
    assert.match(a.limitacao ?? '', /não significa que seja falso/);
  });

  it('documento que confere vira Confirmada', () => {
    const a = j05.avaliar(caso({ documento: { conferivelNaOrigem: true } }));
    assert.ok(a);
    assert.equal(a.resultado, 'Confirmada');
  });
});

describe('J-01 saída da plataforma', () => {
  it('sozinha não emite alerta — sair da plataforma não é fraude', async () => {
    const analise = await analisar(
      caso({ pedidoDeSaida: { ocorreu: true, canalDestino: 'WhatsApp' } }),
      { fontes: adaptadorVazio },
    );
    assert.equal(analise.classificacao.nivel, 'Atenção');
    assert.equal(analise.classificacao.emiteAlerta, false);
  });
});

describe('motor com apenas regras de jornada', () => {
  it('caso de marketplace sem nenhuma consulta externa já emite alerta crítico', async () => {
    const analise = await analisar(
      caso({
        pedidoDeSaida: { ocorreu: true, canalDestino: 'WhatsApp' },
        pagamento: { favorecido: 'Marcos A P Silva', vendedorDeclarado: 'Loja Aurora LTDA' },
        taxaDeLiberacao: { ocorreu: true, finalidadeAlegada: 'a entrega' },
      }),
      { fontes: adaptadorVazio },
    );
    assert.equal(analise.classificacao.nivel, 'Crítica');
    assert.equal(analise.classificacao.emiteAlerta, true);
    assert.equal(analise.evidenciaRastreavel, true, 'material do usuário conta como rastreável');
  });

  it('ignorarJornada desliga as regras J', async () => {
    const analise = await analisar(
      caso({ taxaDeLiberacao: { ocorreu: true } }),
      { fontes: adaptadorVazio, ignorarJornada: true },
    );
    assert.equal(analise.achados.length, 0);
    assert.equal(analise.classificacao.emiteAlerta, false);
  });
});
