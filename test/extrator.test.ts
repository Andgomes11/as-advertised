/**
 * Testes do extrator.
 *
 * A chamada ao modelo não é testada aqui — o que é testado é tudo que acontece
 * depois dela. A fronteira é deliberada: o modelo devolve um objeto, e a partir
 * daí o comportamento tem que ser determinístico e auditável.
 *
 * O teste mais importante deste arquivo é o negativo: o extrator NÃO pode ligar
 * `dominioIncompativel`. Esse agravante deixou de ser palpite de quem lê o
 * anúncio e virou comparação com o RDAP; deixar o modelo marcá-lo traria a
 * regressão de volta por uma porta que ninguém olharia.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { interpretarExtracao, precoParaNumero } from '../src/extractor/extrair.ts';
import type { ExtracaoBruta } from '../src/extractor/esquema.ts';

/**
 * O esquema exige todos os campos — é o contrato com o modelo. Nos testes só
 * interessa o que cada caso exercita, então o resto vem preenchido com o que o
 * modelo devolve quando não vê nada: null.
 */
function bruta(over: Partial<ExtracaoBruta> = {}): ExtracaoBruta {
  return {
    categoria: 'Comércio',
    plataforma: null,
    textoPromessa: null,
    entidadeMencionada: null,
    anunciante: null,
    dominio: null,
    urlInicial: null,
    alegacoes: [],
    agravantes: {
      cobrancaConcreta: false,
      coletaDadosSensiveis: false,
      identidadePublicaUsada: false,
      atoOficialRestritivo: false,
      riscoSanitario: false,
    },
    oferta: null,
    fornecedor: null,
    ...over,
  } as ExtracaoBruta;
}

const OPCOES = { id: 'PRINT-TESTE' };

describe('precoParaNumero', () => {
  it('lê o formato brasileiro com símbolo', () => {
    assert.equal(precoParaNumero('R$ 17,90'), 17.9);
  });

  it('lê milhar com ponto e decimal com vírgula', () => {
    assert.equal(precoParaNumero('R$ 1.234,56'), 1234.56);
  });

  it('aceita o formato com ponto decimal', () => {
    assert.equal(precoParaNumero('17.90'), 17.9);
  });

  it('devolve undefined para texto que não é preço', () => {
    assert.equal(precoParaNumero('grátis'), undefined);
    assert.equal(precoParaNumero(''), undefined);
    assert.equal(precoParaNumero(null), undefined);
  });
});

describe('interpretarExtracao — mapeamento', () => {
  it('numera as alegações na ordem em que vieram', () => {
    const caso = interpretarExtracao(
      bruta({
        alegacoes: [
          { texto: 'Selo MEC', tipo: 'Registro/regularização', entidade: null },
          { texto: '50% OFF', tipo: 'Procedimento/cobrança', entidade: null },
        ],
      }),
      OPCOES,
    );
    assert.deepEqual(
      caso.alegacoes.map((a) => [a.ordem, a.id]),
      [[1, 'PRINT-TESTE-A1'], [2, 'PRINT-TESTE-A2']],
    );
  });

  it('descarta alegação sem texto — ausência não vira alegação vazia', () => {
    const caso = interpretarExtracao(
      bruta({ alegacoes: [{ texto: '   ', tipo: 'Procedimento/cobrança', entidade: null }, { texto: 'ok', tipo: 'Procedimento/cobrança', entidade: null }] }),
      OPCOES,
    );
    assert.equal(caso.alegacoes.length, 1);
    assert.equal(caso.alegacoes[0]?.ordem, 1);
  });

  it('converte os preços do criativo de texto para número', () => {
    const caso = interpretarExtracao(
      bruta({ oferta: { precoAnunciado: 'R$ 17,90', ancoraAnunciada: 'R$ 32,22', indicaFaixa: false, atributoDestaque: '50 itens' } }),
      OPCOES,
    );
    assert.equal(caso.oferta?.precoAnunciado, 17.9);
    assert.equal(caso.oferta?.ancoraAnunciada, 32.22);
    assert.equal(caso.oferta?.atributoDestaque, '50 itens');
  });

  it('não cria bloco de oferta quando o criativo não tem preço nem atributo', () => {
    const caso = interpretarExtracao(bruta({ oferta: { precoAnunciado: null, ancoraAnunciada: null, indicaFaixa: false, atributoDestaque: null } }), OPCOES);
    assert.equal(caso.oferta, undefined);
  });

  it('campo em branco vira undefined, nunca string vazia', () => {
    const caso = interpretarExtracao(bruta({ anunciante: '  ', dominio: null }), OPCOES);
    assert.equal(caso.anunciante, undefined);
    assert.equal(caso.dominio, undefined);
  });

  it('aceita "Fora de escopo" como categoria de primeira classe', () => {
    const caso = interpretarExtracao(
      bruta({ categoria: 'Fora de escopo', alegacoes: [{ texto: 'x', tipo: 'Procedimento/cobrança', entidade: null }] }),
      OPCOES,
    );
    assert.equal(caso.categoria, 'Fora de escopo');
  });
});

describe('interpretarExtracao — o que o extrator não tem permissão de fazer', () => {
  it('nunca liga dominioIncompativel, mesmo se o modelo mandar true', () => {
    const caso = interpretarExtracao(
      bruta({ agravantes: { dominioIncompativel: true, cobrancaConcreta: true } as never }),
      OPCOES,
    );
    assert.equal(caso.agravantes.dominioIncompativel, false);
    assert.equal(caso.agravantes.cobrancaConcreta, true);
  });

  it('agravante omitido é false, nunca undefined', () => {
    const caso = interpretarExtracao(bruta(), OPCOES);
    assert.equal(caso.agravantes.riscoSanitario, false);
    assert.equal(caso.agravantes.identidadePublicaUsada, false);
  });

  it('não preenche o destino: quem lê a página é o enriquecimento', () => {
    const caso = interpretarExtracao(
      bruta({ oferta: { precoAnunciado: 'R$ 17,90', ancoraAnunciada: null, indicaFaixa: false, atributoDestaque: null } }),
      OPCOES,
    );
    assert.equal(caso.oferta?.destino, undefined);
  });
});
