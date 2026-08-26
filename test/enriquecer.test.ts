/**
 * Testes do passo de enriquecimento.
 *
 * A regra central sob teste é negativa: enriquecimento NÃO eleva gravidade.
 * Domínio de 19 dias, CNPJ recente, titular oculto — nada disso pode virar
 * alerta sozinho. O que ele pode fazer é ligar um agravante quando existe
 * prova positiva de incompatibilidade, e resolver o favorecido do pagamento.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { enriquecer, faixaDeIdade } from '../src/engine/enriquecer.ts';
import { analisar } from '../src/engine/analisar.ts';
import { adaptadorVazio } from '../src/sources/adapter.ts';
import { SEM_AGRAVANTES } from '../src/domain/types.ts';
import type { CasoExtraido } from '../src/domain/types.ts';
import type {
  Consulta,
  ConsultaCnpj,
  ConsultaDominio,
  InfoCnpj,
  InfoDominio,
} from '../src/sources/consultas.ts';
import type { ConsultaDestino, RespostaDestino } from '../src/sources/destino.ts';

const DATA = '2026-08-20T12:00:00.000Z';

function casoBase(over: Partial<CasoExtraido> = {}): CasoExtraido {
  return {
    id: 'PIL-001',
    categoria: 'Jornada',
    alegacoes: [],
    agravantes: { ...SEM_AGRAVANTES },
    ...over,
  };
}

function fonteDominio(r: Consulta<InfoDominio>): ConsultaDominio {
  return { nome: 'rdap-falso', consultar: async () => r };
}
function fonteCnpj(r: Consulta<InfoCnpj>): ConsultaCnpj {
  return { nome: 'cnpj-falso', consultar: async () => r };
}

const DOMINIO_BASE: InfoDominio = {
  dominio: 'ofertaimperdivel.com.br',
  criadoEm: '2026-08-01T00:00:00Z',
  idadeDias: 19,
  titular: 'Comercio Digital Aurora LTDA',
  servidoresNome: [],
  status: [],
  titularRedigido: false,
  titularAusenteNaFonte: false,
};

const okDominio = (d: Partial<InfoDominio> = {}): Consulta<InfoDominio> => ({
  status: 'ok',
  dados: { ...DOMINIO_BASE, ...d },
  fonte: 'RDAP',
  url: 'https://rdap.registro.br/domain/ofertaimperdivel.com.br',
  dataAcesso: DATA,
});

describe('enriquecimento de domínio', () => {
  it('idade vira evidência contextual com fonte e data, sem ligar agravante', async () => {
    const e = await enriquecer(casoBase({ dominio: 'ofertaimperdivel.com.br' }), {
      dominio: fonteDominio(okDominio()),
    });
    const idade = e.evidencias.find((v) => /registrado há/.test(v.achadoObjetivo));
    assert.ok(idade, 'esperava evidência de idade');
    assert.equal(idade.relacao, 'Contextualiza');
    assert.equal(idade.url, 'https://rdap.registro.br/domain/ofertaimperdivel.com.br');
    assert.equal(idade.dataAcesso, DATA);
    assert.match(idade.achadoObjetivo, /19 dias/);
    // o ponto do teste:
    assert.equal(e.caso.agravantes.dominioIncompativel, false);
  });

  it('titular que não é a entidade citada liga dominioIncompativel', async () => {
    const e = await enriquecer(
      casoBase({ dominio: 'gov-beneficio.com.br', entidadeMencionada: 'Ministério da Fazenda' }),
      { dominio: fonteDominio(okDominio({ titular: 'Marcos A P Silva' })) },
    );
    assert.equal(e.caso.agravantes.dominioIncompativel, true);
    const contra = e.evidencias.find((v) => v.relacao === 'Contradiz');
    assert.ok(contra);
    assert.match(contra.achadoObjetivo, /Marcos A P Silva/);
    assert.match(contra.achadoObjetivo, /Ministério da Fazenda/);
  });

  it('titular compatível gera evidência que SUSTENTA, e não liga agravante', async () => {
    const e = await enriquecer(
      casoBase({ dominio: 'aurora.com.br', entidadeMencionada: 'Comercio Digital Aurora' }),
      { dominio: fonteDominio(okDominio()) },
    );
    assert.equal(e.caso.agravantes.dominioIncompativel, false);
    assert.ok(e.evidencias.some((v) => v.relacao === 'Sustenta'));
  });

  it('titular redigido por privacidade vira limitação, não agravante', async () => {
    const e = await enriquecer(
      casoBase({ dominio: 'x.com', entidadeMencionada: 'Ministério da Fazenda' }),
      { dominio: fonteDominio(okDominio({ titular: undefined, titularRedigido: true })) },
    );
    assert.equal(e.caso.agravantes.dominioIncompativel, false);
    assert.match(e.limitacoes.join(' '), /não é público/);
    assert.match(e.limitacoes.join(' '), /não um sinal por si só/);
  });

  it('registry thin de .com escreve que a conferência não se aplica', async () => {
    const e = await enriquecer(
      casoBase({ dominio: 'loja-oficial.com', entidadeMencionada: 'Banco do Brasil' }),
      {
        dominio: fonteDominio(
          okDominio({
            dominio: 'loja-oficial.com',
            titular: undefined,
            titularRedigido: false,
            titularAusenteNaFonte: true,
          }),
        ),
      },
    );
    assert.equal(e.caso.agravantes.dominioIncompativel, false);
    const texto = e.limitacoes.join(' ');
    assert.match(texto, /não publica o titular/);
    // A frase que impede a leitura errada:
    assert.match(texto, /Ausência dessa conferência não é ausência de problema/);
  });

  it('fonte indisponível não liga nada e escreve a limitação', async () => {
    const e = await enriquecer(
      casoBase({ dominio: 'x.com.br', entidadeMencionada: 'Ministério da Fazenda' }),
      { dominio: fonteDominio({ status: 'indisponivel', fonte: 'RDAP', motivo: 'timeout' }) },
    );
    assert.equal(e.caso.agravantes.dominioIncompativel, false);
    assert.equal(e.evidencias.length, 0);
    assert.match(e.limitacoes.join(' '), /timeout/);
  });

  it('agravante marcado à mão é preservado — enriquecer não apaga o que já havia', async () => {
    const caso = casoBase({
      dominio: 'aurora.com.br',
      entidadeMencionada: 'Comercio Digital Aurora',
      agravantes: { ...SEM_AGRAVANTES, dominioIncompativel: true },
    });
    const e = await enriquecer(caso, { dominio: fonteDominio(okDominio()) });
    assert.equal(e.caso.agravantes.dominioIncompativel, true);
  });

  it('não muta o caso de entrada', async () => {
    const caso = casoBase({ dominio: 'x.com.br', entidadeMencionada: 'Órgão' });
    await enriquecer(caso, { dominio: fonteDominio(okDominio({ titular: 'Outro Alguém' })) });
    assert.equal(caso.agravantes.dominioIncompativel, false);
  });
});

const CNPJ_INFO: InfoCnpj = {
  cnpj: '12345678000195',
  razaoSocial: 'PAGAMENTOS RAPIDOS DO BRASIL LTDA',
  nomeFantasia: 'PagRapido',
  situacaoCadastral: 'ATIVA',
  ativa: true,
  socios: [],
};

describe('enriquecimento do favorecido do pagamento', () => {
  const comPagamento = (favorecidoDocumento: string) =>
    casoBase({
      jornada: {
        pagamento: { vendedorDeclarado: 'Loja Aurora LTDA', favorecidoDocumento },
      },
    });

  it('resolve o CNPJ e preenche favorecidoVerificado para a J-02 usar', async () => {
    const e = await enriquecer(comPagamento('12.345.678/0001-95'), {
      cnpj: fonteCnpj({
        status: 'ok',
        dados: CNPJ_INFO,
        fonte: 'BrasilAPI',
        url: 'https://brasilapi.com.br/api/cnpj/v1/12345678000195',
        dataAcesso: DATA,
      }),
    });
    const v = e.caso.jornada?.pagamento?.favorecidoVerificado;
    assert.ok(v);
    assert.equal(v.tipo, 'cnpj');
    assert.equal(v.razaoSocial, 'PAGAMENTOS RAPIDOS DO BRASIL LTDA');
    assert.equal(v.nomeFantasia, 'PagRapido');
  });

  it('inscrição não ativa gera evidência que contradiz', async () => {
    const e = await enriquecer(comPagamento('12.345.678/0001-95'), {
      cnpj: fonteCnpj({
        status: 'ok',
        dados: { ...CNPJ_INFO, ativa: false, situacaoCadastral: 'BAIXADA' },
        fonte: 'BrasilAPI',
        url: 'u',
        dataAcesso: DATA,
      }),
    });
    assert.ok(e.evidencias.some((v) => v.relacao === 'Contradiz' && /não está ativa/.test(v.achadoObjetivo)));
  });

  it('CNPJ que não existe é evidência forte que contradiz', async () => {
    const e = await enriquecer(comPagamento('12.345.678/0001-95'), {
      cnpj: fonteCnpj({
        status: 'nada_localizado',
        fonte: 'BrasilAPI',
        url: 'u',
        dataAcesso: DATA,
        detalhe: 'nenhuma inscrição encontrada para 12.345.678/0001-95',
      }),
    });
    assert.ok(e.evidencias.some((v) => v.relacao === 'Contradiz' && /não existe/.test(v.achadoObjetivo)));
  });

  it('CPF no favorecido: registra a limitação em vez de fingir que conferiu', async () => {
    const e = await enriquecer(comPagamento('111.444.777-35'), {});
    const v = e.caso.jornada?.pagamento?.favorecidoVerificado;
    assert.equal(v?.tipo, 'cpf');
    assert.match(e.limitacoes.join(' '), /não há consulta pública de CPF/i);
  });

  it('identificador que não é documento nenhum é achado local, sem rede', async () => {
    const e = await enriquecer(comPagamento('conta 4471-2'), {});
    const v = e.caso.jornada?.pagamento?.favorecidoVerificado;
    assert.equal(v?.tipo, 'desconhecido');
    assert.ok(e.evidencias.some((x) => /não é um CNPJ nem um CPF válido/.test(x.achadoObjetivo)));
  });

  it('fonte de CNPJ fora do ar preserva o documento e escreve a limitação', async () => {
    const e = await enriquecer(comPagamento('12.345.678/0001-95'), {
      cnpj: fonteCnpj({ status: 'indisponivel', fonte: 'BrasilAPI', motivo: 'HTTP 503' }),
    });
    const v = e.caso.jornada?.pagamento?.favorecidoVerificado;
    assert.equal(v?.razaoSocial, undefined);
    assert.match(v?.naoResolvido ?? '', /503/);
    assert.match(e.limitacoes.join(' '), /não foi possível conferir o CNPJ/i);
  });
});

describe('faixaDeIdade', () => {
  it('classifica sem atribuir culpa', () => {
    assert.equal(faixaDeIdade(5), 'muito recente');
    assert.equal(faixaDeIdade(90), 'recente');
    assert.equal(faixaDeIdade(900), 'estabelecido');
    assert.equal(faixaDeIdade(undefined), undefined);
  });
});

describe('enriquecimento — leitura da página de destino', () => {
  const LEITURA = {
    destino: {
      url: 'https://loja.exemplo/produto',
      dataAcesso: '2026-08-25',
      precoMinimo: 17.9,
      precoMaximo: 177.17,
      ofertaLocalizada: true as const,
    },
    fornecedor: {
      documentoPublicado: undefined,
      documentoPublicadoEncontrado: false as const,
      paginaConferida: { url: 'https://loja.exemplo/produto', dataAcesso: '2026-08-25' },
      contatoNoSite: '11982489934',
    },
  };

  function fonteDestino(r: RespostaDestino): ConsultaDestino {
    return { ler: async () => r, lerRaizDoDominio: async () => r };
  }

  const casoComAnuncio = () =>
    casoBase({
      urlInicial: 'https://loja.exemplo/produto',
      oferta: { precoAnunciado: 17.9, atributoDestaque: '50 itens' },
      fornecedor: { vendedorDeclarado: 'Loja Exemplo' },
    });

  it('preenche a faixa de preço que a OFR-01 precisa', async () => {
    const r = await enriquecer(casoComAnuncio(), {
      destino: fonteDestino({ status: 'ok', leitura: LEITURA }),
    });
    assert.equal(r.caso.oferta?.destino?.precoMinimo, 17.9);
    assert.equal(r.caso.oferta?.destino?.precoMaximo, 177.17);
  });

  it('preenche os sinais de fornecedor sem apagar o que a extração trouxe', async () => {
    const r = await enriquecer(casoComAnuncio(), {
      destino: fonteDestino({ status: 'ok', leitura: LEITURA }),
    });
    assert.equal(r.caso.fornecedor?.vendedorDeclarado, 'Loja Exemplo');
    assert.equal(r.caso.fornecedor?.contatoNoSite, '11982489934');
    assert.equal(r.caso.fornecedor?.documentoPublicadoEncontrado, false);
  });

  it('não sobrescreve campo que a extração já preencheu', async () => {
    const caso = casoComAnuncio();
    caso.oferta!.destino = {
      url: 'https://loja.exemplo/produto',
      dataAcesso: '2026-08-25',
      precoDoAtributo: 177.17,
    };
    const r = await enriquecer(caso, { destino: fonteDestino({ status: 'ok', leitura: LEITURA }) });
    assert.equal(r.caso.oferta?.destino?.precoDoAtributo, 177.17);
    assert.equal(r.caso.oferta?.destino?.precoMinimo, 17.9);
  });

  it('página bloqueada vira limitação escrita e null, nunca alerta', async () => {
    const r = await enriquecer(casoComAnuncio(), {
      destino: fonteDestino({ status: 'indisponivel', motivo: 'HTTP 403' }),
    });
    assert.equal(r.caso.fornecedor?.documentoPublicadoEncontrado, null);
    assert.equal(r.caso.oferta?.destino?.ofertaLocalizada, null);
    assert.equal(r.limitacoes.some((l) => l.includes('403')), true);
  });

  it('sem URL no material, não tenta ler nada', async () => {
    const r = await enriquecer(casoBase({ oferta: { precoAnunciado: 17.9 } }), {
      destino: {
        ler: async () => {
          throw new Error('não deveria ter sido chamada');
        },
        lerRaizDoDominio: async () => {
          throw new Error('não deveria ter sido chamada');
        },
      },
    });
    assert.equal(r.caso.oferta?.destino, undefined);
  });
})

describe('enriquecimento — print sem URL de destino', () => {
  /**
   * O caso real: o navegador in-app do Facebook mostra só o domínio, não a URL
   * da página. Sem URL não dá para ler preço — OFR-01 precisa da página do
   * produto. Mas CNPJ publicado e canal de contato são fatos do SITE, não do
   * produto, e esses a raiz do domínio responde.
   */
  function espiao() {
    const lidas: string[] = [];
    const e: { lidas: string[]; fonte: ConsultaDestino } = {
      lidas,
      fonte: {
        lerRaizDoDominio: (d: string) => e.fonte.ler(`https://${d}`),
        ler: async (url: string) => {
          lidas.push(url);
          return {
            status: 'ok' as const,
            leitura: {
              destino: {
                url,
                dataAcesso: '2026-08-25',
                precoMinimo: 17.9,
                precoMaximo: 177.17,
                ofertaLocalizada: true as const,
              },
              fornecedor: {
                documentoPublicadoEncontrado: false as const,
                paginaConferida: { url, dataAcesso: '2026-08-25' },
                contatoNoSite: '11982489934',
              },
            },
          };
        },
      },
    };
    return e;
  }

  it('lê a raiz do domínio quando o material não traz URL', async () => {
    const e = espiao();
    await enriquecer(
      casoBase({ dominio: 'loja.exemplo.com.br', fornecedor: { vendedorDeclarado: 'Loja' } }),
      { destino: e.fonte },
    );
    assert.deepEqual(e.lidas, ['https://loja.exemplo.com.br']);
  });

  it('daí aproveita só os sinais de fornecedor — preço da home não é preço do anúncio', async () => {
    const e = espiao();
    const r = await enriquecer(
      casoBase({
        dominio: 'loja.exemplo.com.br',
        oferta: { precoAnunciado: 17.9 },
        fornecedor: { vendedorDeclarado: 'Loja' },
      }),
      { destino: e.fonte },
    );
    assert.equal(r.caso.fornecedor?.documentoPublicadoEncontrado, false);
    assert.equal(r.caso.fornecedor?.contatoNoSite, '11982489934');
    assert.equal(r.caso.oferta?.destino, undefined);
  });

  it('com URL do anúncio, prefere a URL e usa tudo', async () => {
    const e = espiao();
    const r = await enriquecer(
      casoBase({
        dominio: 'loja.exemplo.com.br',
        urlInicial: 'https://loja.exemplo.com.br/produto',
        oferta: { precoAnunciado: 17.9 },
      }),
      { destino: e.fonte },
    );
    assert.deepEqual(e.lidas, ['https://loja.exemplo.com.br/produto']);
    assert.equal(r.caso.oferta?.destino?.precoMaximo, 177.17);
  });
})

describe('titularidade do domínio virou contexto, não regra', () => {
  /**
   * Medido em 25/08/2026 sobre 50 lojas pequenas legítimas, com RDAP não
   * degradado: a COM-02 disparava em 41 delas — 82%. Não era um sinal, era uma
   * descrição da população. Registrar o domínio no próprio nome é como pequeno
   * negócio funciona no Brasil.
   *
   * Mesmo rebaixada a contextual, ela levava 41 de 50 lojas honestas a sair do
   * motor com "Atenção", o que treina a pessoa a ignorar o produto. Foi para
   * onde a idade de domínio já morava: evidência do enriquecimento, que por
   * decisão de projeto nunca eleva gravidade.
   */
  const ondeRdap = { url: 'https://rdap.exemplo/x', dataAcesso: '2026-08-25' };

  function comTitular(dados: Partial<InfoDominio>) {
    return fonteDominio({
      status: 'ok',
      dados: { ...DOMINIO_BASE, ...dados },
      fonte: 'RDAP',
      ...ondeRdap,
    });
  }

  it('titular pessoa física vira evidência contextual com fonte e data', async () => {
    const r = await enriquecer(
      casoBase({ dominio: 'loja.exemplo.com.br', anunciante: 'Loja Exemplo' }),
      { dominio: comTitular({ titular: 'Ana Souza', tipoTitular: 'pessoa_fisica' }) },
    );
    const e = r.evidencias.find((x) => x.achadoObjetivo.includes('pessoa física'));
    assert.equal(e?.relacao, 'Contextualiza');
    assert.equal(e?.url, ondeRdap.url);
    assert.equal(e?.dataAcesso, ondeRdap.dataAcesso);
  });

  it('não vira achado, então não move a classificação', async () => {
    const r = await enriquecer(
      casoBase({ dominio: 'loja.exemplo.com.br', anunciante: 'Loja Exemplo' }),
      { dominio: comTitular({ titular: 'Ana Souza', tipoTitular: 'pessoa_fisica' }) },
    );
    const a = await analisar(r.caso, { fontes: adaptadorVazio });
    assert.deepEqual(a.achados, []);
    assert.equal(a.classificacao.nivel, 'Informativa');
    assert.equal(a.classificacao.emiteAlerta, false);
  });

  it('não diz nada quando o material não nomeia quem vende', async () => {
    const r = await enriquecer(casoBase({ dominio: 'loja.exemplo.com.br' }), {
      dominio: comTitular({ titular: 'Ana Souza', tipoTitular: 'pessoa_fisica' }),
    });
    assert.equal(r.evidencias.some((x) => x.achadoObjetivo.includes('pessoa física')), false);
  });
})

describe('COM-02 não existe mais como regra', () => {
  it('saiu do registro de regras', async () => {
    const { REGRAS_FORNECEDOR } = await import('../src/rules/fornecedor.ts');
    assert.deepEqual(REGRAS_FORNECEDOR.map((r) => r.codigo), ['COM-01', 'COM-03']);
  });
})
