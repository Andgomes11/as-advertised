import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { analisar } from '../src/engine/analisar.ts';
import { REGRAS_FORNECEDOR } from '../src/rules/fornecedor.ts';
import { adaptadorVazio } from '../src/sources/adapter.ts';
import { SEM_AGRAVANTES } from '../src/domain/types.ts';
import type { CasoExtraido, SinaisFornecedor } from '../src/domain/types.ts';

const porCodigo = new Map(REGRAS_FORNECEDOR.map((r) => [r.codigo, r]));

function caso(fornecedor: SinaisFornecedor): CasoExtraido {
  return {
    id: 'COM-TESTE',
    categoria: 'Comércio',
    alegacoes: [],
    agravantes: SEM_AGRAVANTES,
    fornecedor,
  };
}

const PAGINA = { url: 'https://loja.exemplo/quem-somos', dataAcesso: '2026-08-25' };
const RDAP = { dominio: 'loja.exemplo', url: 'https://rdap.exemplo/domain/loja.exemplo', dataAcesso: '2026-08-25' };

describe('COM-01 documento do fornecedor publicado no site', () => {
  const r = porCodigo.get('COM-01')!;

  it('contradiz quando a página abriu e não traz CNPJ nem CPF', () => {
    const a = r.avaliar(caso({ documentoPublicadoEncontrado: false, paginaConferida: PAGINA }));
    assert.equal(a?.resultado, 'Contradita');
    assert.equal(a?.gravidadeCandidata, 'Atenção');
    assert.equal(a?.confianca, 'Alta');
    assert.match(a!.achado, /7\.962/);
  });

  it('não interrompe ninguém sozinho — Atenção não emite alerta', async () => {
    const a = await analisar(
      caso({ documentoPublicadoEncontrado: false, paginaConferida: PAGINA }),
      { fontes: adaptadorVazio },
    );
    assert.equal(a.classificacao.nivel, 'Atenção');
    assert.equal(a.classificacao.emiteAlerta, false);
  });

  it('devolve não verificada quando a página não abriu', () => {
    const a = r.avaliar(caso({ documentoPublicadoEncontrado: null }));
    assert.equal(a?.resultado, 'Não verificada');
    assert.equal(a?.gravidadeCandidata, 'Informativa');
  });

  it('silencia quando o documento está publicado', () => {
    assert.equal(
      r.avaliar(caso({ documentoPublicado: '47.960.950/0001-21', documentoPublicadoEncontrado: true })),
      null,
    );
  });
});

describe('COM-03 canal de contato do anúncio versus o do site', () => {
  const r = porCodigo.get('COM-03')!;

  it('sinaliza como contexto quando os números divergem', () => {
    const a = r.avaliar(caso({ contatoNoAnuncio: '(11) 91051-8513', contatoNoSite: '11982489934' }));
    assert.equal(a?.contextualApenas, true);
    assert.equal(a?.gravidadeCandidata, 'Atenção');
  });

  it('silencia quando é o mesmo número com formatação diferente', () => {
    const a = r.avaliar(caso({ contatoNoAnuncio: '(11) 98248-9934', contatoNoSite: '11982489934' }));
    assert.equal(a, null);
  });
});

