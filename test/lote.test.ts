/**
 * Testes do modo lote e da URL informada à mão.
 *
 * O que importa aqui é a agregação, não o laço: a taxa de alerta sobre material
 * comum é o número que decide se o produto é usável. Um motor que interrompe a
 * pessoa em 30% dos anúncios legítimos não serve, por melhor que pegue golpe.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  aplicarUrlInformada,
  nomeDeLoja,
  planejarLote,
  resumirLote,
  resumirRegras,
  urlDoArquivo,
  urlValida,
} from '../src/eval/lote.ts';
import { SEM_AGRAVANTES } from '../src/domain/types.ts';
import type { CasoExtraido, Classificacao } from '../src/domain/types.ts';

function caso(over: Partial<CasoExtraido> = {}): CasoExtraido {
  return { id: 'X', categoria: 'Comércio', alegacoes: [], agravantes: { ...SEM_AGRAVANTES }, ...over };
}

function classificacao(nivel: Classificacao['nivel'], emiteAlerta: boolean): Classificacao {
  return { nivel, confianca: 'Alta', emiteAlerta, determinadoPor: [], justificativa: [] };
}

describe('urlValida', () => {
  it('aceita http e https', () => {
    assert.equal(urlValida('https://loja.exemplo/produto'), true);
    assert.equal(urlValida('http://loja.exemplo'), true);
  });

  it('recusa o que não é endereço de página', () => {
    assert.equal(urlValida('loja.exemplo'), false);
    assert.equal(urlValida('file:///etc/passwd'), false);
    assert.equal(urlValida(''), false);
  });
});

describe('aplicarUrlInformada', () => {
  it('usa a URL informada como URL do anúncio', () => {
    const c = aplicarUrlInformada(caso(), 'https://www.loja.exemplo.com.br/produto?utm=fb');
    assert.equal(c.urlInicial, 'https://www.loja.exemplo.com.br/produto?utm=fb');
  });

  it('deriva o domínio quando o extrator não achou, sem www nem caminho', () => {
    const c = aplicarUrlInformada(caso(), 'https://www.loja.exemplo.com.br/produto?utm=fb');
    assert.equal(c.dominio, 'loja.exemplo.com.br');
  });

  it('mantém o domínio que o extrator leu do material', () => {
    const c = aplicarUrlInformada(
      caso({ dominio: 'loja.exemplo.com.br' }),
      'https://outro.exemplo.com/x',
    );
    assert.equal(c.dominio, 'loja.exemplo.com.br');
  });

  it('não muta o caso recebido', () => {
    const original = caso();
    aplicarUrlInformada(original, 'https://loja.exemplo/x');
    assert.equal(original.urlInicial, undefined);
  });
});

describe('urlDoArquivo', () => {
  it('acha o link pelo nome do arquivo no manifesto', () => {
    assert.equal(
      urlDoArquivo({ 'anuncio-01.png': 'https://loja.exemplo/p' }, 'anuncio-01.png'),
      'https://loja.exemplo/p',
    );
  });

  it('devolve undefined quando o manifesto não tem o arquivo', () => {
    assert.equal(urlDoArquivo({}, 'anuncio-01.png'), undefined);
  });

  it('ignora entrada que não é URL de página', () => {
    assert.equal(urlDoArquivo({ 'a.png': 'não é url' }, 'a.png'), undefined);
  });
});

describe('resumirLote', () => {
  const analisados = [
    { arquivo: 'a.png', classificacao: classificacao('Informativa', false) },
    { arquivo: 'b.png', classificacao: classificacao('Atenção', false) },
    { arquivo: 'c.png', classificacao: classificacao('Alta', true) },
    { arquivo: 'd.png', classificacao: classificacao('Informativa', false) },
  ];

  it('conta por nível', () => {
    const r = resumirLote(analisados, []);
    assert.equal(r.porNivel.Informativa, 2);
    assert.equal(r.porNivel['Atenção'], 1);
    assert.equal(r.porNivel.Alta, 1);
    assert.equal(r.porNivel['Crítica'], 0);
  });

  it('calcula a taxa de alerta sobre o que foi analisado', () => {
    const r = resumirLote(analisados, []);
    assert.equal(r.alertas, 1);
    assert.equal(r.taxaAlerta, 0.25);
  });

  it('falha de extração não entra na taxa — não é um "não alertou"', () => {
    // Contar falha como acerto esconderia o problema: um extrator quebrado
    // produziria taxa de alerta zero e pareceria excelente.
    const r = resumirLote(analisados, [{ arquivo: 'e.png', motivo: 'HTTP 429' }]);
    assert.equal(r.analisados, 4);
    assert.equal(r.falhas.length, 1);
    assert.equal(r.taxaAlerta, 0.25);
  });

  it('lote vazio não divide por zero', () => {
    const r = resumirLote([], []);
    assert.equal(r.analisados, 0);
    assert.equal(r.taxaAlerta, 0);
  });
});

describe('nomeDeLoja', () => {
  it('deriva um nome de vendedor a partir do domínio', () => {
    assert.equal(nomeDeLoja('karamellstore.com.br'), 'Karamellstore');
  });

  it('separa hífen em palavras', () => {
    assert.equal(nomeDeLoja('loja-da-rara.com.br'), 'Loja Da Rara');
  });

  it('ignora www e sufixo', () => {
    assert.equal(nomeDeLoja('www.macchi.com.br'), 'Macchi');
    assert.equal(nomeDeLoja('desgosto.com'), 'Desgosto');
  });
});

describe('resumirRegras', () => {
  const achado = (regra: string, resultado: string) =>
    ({ regra, resultado, contextualApenas: regra === 'COM-02' }) as never;

  it('conta contraditas e não verificadas por regra', () => {
    const r = resumirRegras([
      { arquivo: 'a', achados: [achado('COM-01', 'Contradita'), achado('COM-02', 'Contradita')] },
      { arquivo: 'b', achados: [achado('COM-01', 'Contradita')] },
      { arquivo: 'c', achados: [achado('COM-01', 'Não verificada')] },
    ]);
    assert.deepEqual(r['COM-01'], { contradita: 2, naoVerificada: 1 });
    assert.deepEqual(r['COM-02'], { contradita: 1, naoVerificada: 0 });
  });

  it('regra que nunca apareceu não entra no resumo', () => {
    const r = resumirRegras([{ arquivo: 'a', achados: [achado('COM-01', 'Contradita')] }]);
    assert.equal(r['COM-03'], undefined);
  });

  it('lista vazia devolve resumo vazio', () => {
    assert.deepEqual(resumirRegras([]), {});
  });
});

describe('planejarLote', () => {
  it('separa o que tem link do que não tem', () => {
    const p = planejarLote(['a.png', 'b.png', 'c.png'], { 'a.png': 'https://x.test/1' });
    assert.equal(p.total, 3);
    assert.deepEqual(p.comLink, ['a.png']);
    assert.deepEqual(p.semLink, ['b.png', 'c.png']);
  });

  it('denuncia entrada do manifesto que não casa com arquivo nenhum', () => {
    // O erro mais perigoso do lote: um nome digitado errado no urls.json deixa
    // as regras OFR mudas, e o relatório sai limpo. Falha silenciosa para o
    // lado otimista é exatamente o modo de erro que este projeto já pagou caro.
    const p = planejarLote(['anuncio-01.png'], {
      'anuncio-01.png': 'https://x.test/1',
      'anuncio-2.png': 'https://x.test/2',
    });
    assert.deepEqual(p.orfaos, ['anuncio-2.png']);
  });

  it('denuncia URL inválida em vez de ignorar em silêncio', () => {
    const p = planejarLote(['a.png'], { 'a.png': 'loja.exemplo/produto' });
    assert.deepEqual(p.urlsInvalidas, ['a.png']);
    assert.deepEqual(p.comLink, []);
  });

  it('conta uma chamada ao modelo por imagem', () => {
    assert.equal(planejarLote(['a.png', 'b.png'], {}).chamadasModelo, 2);
  });
});
