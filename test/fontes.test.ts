/**
 * Testes dos clientes de fonte. Nenhum acesso à rede: o `fetch` é injetado.
 *
 * O foco não é o caminho felizhttp — é o comportamento em falha. Fonte fora do
 * ar, resposta que não é JSON, titular redigido por privacidade e CNPJ que não
 * fecha o dígito são os casos que decidem se o produto gera falso positivo.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { analisarCnpj, classificarDocumento, cpfValido } from '../src/sources/documento.ts';
import {
  criarConsultaDominioRdap,
  interpretarRdap,
  limparCacheBootstrap,
  limparDominio,
  montarBase,
} from '../src/sources/rdap.ts';
import { criarConsultaCnpj } from '../src/sources/cnpj.ts';
import { obterTexto } from '../src/sources/http.ts';
import { descreverIdade } from '../src/sources/consultas.ts';
import { obterJson } from '../src/sources/http.ts';

const AGORA = new Date('2026-08-20T12:00:00Z');
const agora = () => AGORA;

/** fetch falso roteado por substring da URL. */
function fetchFalso(rotas: { padrao: string; status?: number; corpo?: unknown; texto?: string }[]) {
  const chamadas: string[] = [];
  const impl = (async (entrada: string | URL | Request) => {
    const url = String(entrada);
    chamadas.push(url);
    const rota = rotas.find((r) => url.includes(r.padrao));
    if (!rota) return new Response('sem rota', { status: 599 });
    if (rota.texto !== undefined) {
      return new Response(rota.texto, { status: rota.status ?? 200 });
    }
    return new Response(JSON.stringify(rota.corpo ?? {}), {
      status: rota.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { impl, chamadas };
}

const RDAP_BR_OK = {
  objectClassName: 'domain',
  ldhName: 'ofertaimperdivel.com.br',
  status: ['active'],
  events: [
    { eventAction: 'registration', eventDate: '2026-08-01T00:00:00Z' },
    { eventAction: 'last changed', eventDate: '2026-08-12T00:00:00Z' },
  ],
  entities: [
    {
      handle: '12.345.678/0001-95',
      roles: ['registrant'],
      vcardArray: [
        'vcard',
        [
          ['version', {}, 'text', '4.0'],
          ['fn', {}, 'text', 'Comercio Digital Aurora LTDA'],
        ],
      ],
    },
  ],
  nameservers: [{ ldhName: 'NS1.HOSPEDAGEM.COM.BR' }, { ldhName: 'ns2.hospedagem.com.br' }],
};

describe('documento — validação local', () => {
  it('aceita CNPJ numérico e identifica o formato', () => {
    const r = analisarCnpj('19.131.243/0001-97');
    assert.equal(r.valido, true);
    assert.equal(r.formato, 'numerico');
  });

  it('aceita CNPJ alfanumérico, emitido a partir de julho de 2026', () => {
    const r = analisarCnpj('12.ABC.345/01DE-35');
    assert.equal(r.valido, true);
    assert.equal(r.formato, 'alfanumerico');
  });

  it('rejeita dígito verificador que não fecha, com motivo legível', () => {
    const r = analisarCnpj('11.222.333/0001-80');
    assert.equal(r.valido, false);
    assert.match(r.motivo ?? '', /esperado 81/);
  });

  it('rejeita repetição total e exige DV numérico', () => {
    assert.equal(analisarCnpj('00000000000000').valido, false);
    assert.match(analisarCnpj('12ABC34501DEA5').motivo ?? '', /numéricos/);
  });

  it('CPF usa pesos próprios — não os do CNPJ', () => {
    assert.equal(cpfValido('111.444.777-35'), true);
    assert.equal(cpfValido('111.444.777-36'), false);
  });

  it('distingue CNPJ, CPF e lixo no campo de favorecido', () => {
    assert.equal(classificarDocumento('19131243000197'), 'cnpj');
    assert.equal(classificarDocumento('111.444.777-35'), 'cpf');
    assert.equal(classificarDocumento('conta 4471-2'), 'desconhecido');
  });
});

describe('http — falha nunca vira exceção', () => {
  it('200 que não é JSON volta como falha descrita, não estoura', async () => {
    const { impl } = fetchFalso([{ padrao: 'x', texto: '<html>bloqueado</html>' }]);
    const r = await obterJson('https://x.test/a', { fetchImpl: impl, tentativas: 1 });
    assert.equal(r.ok, false);
    assert.match((r as { motivo: string }).motivo, /não é JSON/);
  });

  it('404 não é retentado — "não existe" é resposta', async () => {
    const { impl, chamadas } = fetchFalso([{ padrao: 'x', status: 404 }]);
    const r = await obterJson('https://x.test/a', { fetchImpl: impl, tentativas: 3 });
    assert.equal(r.ok, false);
    assert.equal((r as { tipo: string }).tipo, 'nao_encontrado');
    assert.equal(chamadas.length, 1);
  });

  it('5xx é retentado até o limite', async () => {
    const { impl, chamadas } = fetchFalso([{ padrao: 'x', status: 503 }]);
    await obterJson('https://x.test/a', { fetchImpl: impl, tentativas: 3 });
    assert.equal(chamadas.length, 3);
  });
});

describe('rdap — leitura de domínio', () => {
  it('limpa esquema, www, porta e caminho', () => {
    assert.equal(limparDominio('https://WWW.Exemplo.com.br:443/promo?x=1'), 'exemplo.com.br');
  });

  it('extrai data de registro, idade, titular e servidores', () => {
    const info = interpretarRdap(RDAP_BR_OK, AGORA);
    assert.equal(info.criadoEm, '2026-08-01T00:00:00Z');
    assert.equal(info.idadeDias, 19);
    assert.equal(info.titular, 'Comercio Digital Aurora LTDA');
    assert.equal(info.titularDocumento, '12.345.678/0001-95');
    assert.equal(info.titularRedigido, false);
    assert.deepEqual(info.servidoresNome, ['ns1.hospedagem.com.br', 'ns2.hospedagem.com.br']);
  });

  it('registry thin sem entidade de titular é distinto de redigido', () => {
    // Foi o que example.com devolveu ao vivo: resposta completa e correta,
    // com data de 1995 e registrador, e nenhuma entidade de titular. A
    // Verisign não guarda titular — quem guarda é o registrador.
    const bruto = {
      ldhName: 'example.com',
      events: [{ eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' }],
      entities: [
        {
          roles: ['registrar'],
          vcardArray: ['vcard', [['fn', {}, 'text', 'RESERVED-Internet Assigned Numbers Authority']]],
        },
      ],
    };
    const info = interpretarRdap(bruto, AGORA);
    assert.equal(info.titular, undefined);
    assert.equal(info.titularRedigido, false);
    assert.equal(info.titularAusenteNaFonte, true);
    assert.equal(info.registrador, 'RESERVED-Internet Assigned Numbers Authority');
    assert.ok(info.criadoEm);
  });

  it('titular redigido por privacidade não vira titular nem sinal', () => {
    const bruto = {
      ...RDAP_BR_OK,
      entities: [
        {
          roles: ['registrant'],
          vcardArray: ['vcard', [['fn', {}, 'text', 'REDACTED FOR PRIVACY']]],
        },
      ],
    };
    const info = interpretarRdap(bruto, AGORA);
    assert.equal(info.titular, undefined);
    assert.equal(info.titularRedigido, true);
  });

  it('domínio .br vai direto ao Registro.br, sem bootstrap da IANA', async () => {
    limparCacheBootstrap();
    const { impl, chamadas } = fetchFalso([{ padrao: 'rdap.registro.br', corpo: RDAP_BR_OK }]);
    const c = criarConsultaDominioRdap({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('ofertaimperdivel.com.br');
    assert.equal(r.status, 'ok');
    assert.equal(chamadas.length, 1);
    assert.match(chamadas[0]!, /^https:\/\/rdap\.registro\.br\/domain\//);
  });

  it('monta o caminho domain/ exigido pela RFC 7482 sem duplicar', () => {
    // Este teste existe porque a versão anterior concatenava o domínio direto
    // na base do bootstrap, gerando 400 no servidor do TLD — e a asserção
    // antiga afirmava a URL errada, então passava verde em cima do bug.
    assert.equal(montarBase('https://rdap.verisign.com/com/v1/'), 'https://rdap.verisign.com/com/v1/domain/');
    assert.equal(montarBase('https://rdap.verisign.com/com/v1'), 'https://rdap.verisign.com/com/v1/domain/');
    assert.equal(montarBase('https://rdap.registro.br/'), 'https://rdap.registro.br/domain/');
    assert.equal(montarBase('https://x.test/domain/'), 'https://x.test/domain/');
  });

  it('TLD genérico resolve pelo bootstrap e inclui domain/ no caminho', async () => {
    limparCacheBootstrap();
    const { impl, chamadas } = fetchFalso([
      {
        padrao: 'data.iana.org',
        corpo: { services: [[['com'], ['https://rdap.verisign.com/com/v1/']]] },
      },
      { padrao: 'rdap.verisign.com', corpo: { ...RDAP_BR_OK, ldhName: 'exemplo.com' } },
    ]);
    const c = criarConsultaDominioRdap({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('exemplo.com');
    assert.equal(r.status, 'ok');
    assert.ok(
      chamadas.some((u) => u === 'https://rdap.verisign.com/com/v1/domain/exemplo.com'),
      `URL sem o segmento domain/: ${chamadas.join(', ')}`,
    );
  });

  it('sufixo público não é consultado — o erro está na extração', async () => {
    limparCacheBootstrap();
    const { impl, chamadas } = fetchFalso([{ padrao: 'rdap', corpo: RDAP_BR_OK }]);
    const c = criarConsultaDominioRdap({ fetchImpl: impl, agora, tentativas: 1 });
    for (const suffix of ['gov.br', 'com.br', 'com']) {
      const r = await c.consultar(suffix);
      assert.equal(r.status, 'dados_insuficientes', `${suffix} deveria ser rejeitado`);
    }
    assert.equal(chamadas.length, 0);
  });

  it('200 sem data nem titular NÃO é ok — nada foi verificado', async () => {
    // Foi o que gov.br devolveu na verificação ao vivo: resposta 200 com
    // corpo vazio, que o parser transformava em "domínio sem data de
    // registro" — e isso se lê como suspeito no laudo.
    limparCacheBootstrap();
    const { impl } = fetchFalso([
      { padrao: 'rdap.registro.br', corpo: { objectClassName: 'domain', ldhName: 'zona.br' } },
    ]);
    const c = criarConsultaDominioRdap({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('alguma-zona.br');
    assert.equal(r.status, 'indisponivel');
    if (r.status === 'indisponivel') assert.match(r.motivo, /nada foi possível verificar/);
  });

  it('mas 200 com titular redigido e sem data continua sendo ok', async () => {
    limparCacheBootstrap();
    const { impl } = fetchFalso([
      {
        padrao: 'rdap.registro.br',
        corpo: {
          ldhName: 'x.com.br',
          entities: [{ roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'REDACTED FOR PRIVACY']]] }],
        },
      },
    ]);
    const c = criarConsultaDominioRdap({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('x.com.br');
    assert.equal(r.status, 'ok');
  });

  it('fonte fora do ar devolve indisponivel, nunca alerta', async () => {
    limparCacheBootstrap();
    const { impl } = fetchFalso([{ padrao: 'rdap.registro.br', status: 500 }]);
    const c = criarConsultaDominioRdap({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('exemplo.com.br');
    assert.equal(r.status, 'indisponivel');
  });

  it('404 no RDAP é nada_localizado, que é diferente de indisponivel', async () => {
    limparCacheBootstrap();
    const { impl } = fetchFalso([{ padrao: 'rdap.registro.br', status: 404 }]);
    const c = criarConsultaDominioRdap({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('naoexiste.com.br');
    assert.equal(r.status, 'nada_localizado');
  });
});

const CNPJ_OK = {
  cnpj: '12345678000195',
  razao_social: 'COMERCIO DIGITAL AURORA LTDA',
  nome_fantasia: 'Loja Aurora',
  descricao_situacao_cadastral: 'ATIVA',
  data_inicio_atividade: '2019-03-15',
  descricao_natureza_juridica: 'Sociedade Empresária Limitada',
  cnae_fiscal: 4781400,
  cnae_fiscal_descricao: 'Comércio varejista de artigos do vestuário',
  municipio: 'SAO PAULO',
  uf: 'SP',
  capital_social: 50000,
  qsa: [{ nome_socio: 'JOAO DA SILVA' }],
};

describe('cnpj — cascata de fontes abertas', () => {
  it('interpreta a resposta e calcula a idade da inscrição', async () => {
    const { impl } = fetchFalso([{ padrao: 'brasilapi', corpo: CNPJ_OK }]);
    const c = criarConsultaCnpj({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('12.345.678/0001-95');
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    assert.equal(r.dados.razaoSocial, 'COMERCIO DIGITAL AURORA LTDA');
    assert.equal(r.dados.nomeFantasia, 'Loja Aurora');
    assert.equal(r.dados.ativa, true);
    assert.equal(r.dados.idadeDias, 2715);
    assert.deepEqual(r.dados.socios, ['JOAO DA SILVA']);
  });

  it('cai para a segunda fonte quando a primeira falha', async () => {
    const { impl, chamadas } = fetchFalso([
      { padrao: 'brasilapi', status: 500 },
      { padrao: 'minhareceita', corpo: CNPJ_OK },
    ]);
    const c = criarConsultaCnpj({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('12.345.678/0001-95');
    assert.equal(r.status, 'ok');
    assert.ok(chamadas.some((u) => u.includes('minhareceita')));
  });

  it('as duas fontes fora do ar devolvem indisponivel', async () => {
    const { impl } = fetchFalso([
      { padrao: 'brasilapi', status: 500 },
      { padrao: 'minhareceita', status: 500 },
    ]);
    const c = criarConsultaCnpj({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('12.345.678/0001-95');
    assert.equal(r.status, 'indisponivel');
  });

  it('CNPJ inválido não gasta rede — o achado é local', async () => {
    const { impl, chamadas } = fetchFalso([{ padrao: 'brasilapi', corpo: CNPJ_OK }]);
    const c = criarConsultaCnpj({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('11.222.333/0001-80');
    assert.equal(r.status, 'nada_localizado');
    assert.equal(chamadas.length, 0);
    if (r.status === 'nada_localizado') assert.match(r.detalhe, /inválido/);
  });

  it('CNPJ alfanumérico avisa que a fonte aberta não confirmou suporte', async () => {
    const { impl, chamadas } = fetchFalso([{ padrao: 'brasilapi', corpo: CNPJ_OK }]);
    const c = criarConsultaCnpj({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('12.ABC.345/01DE-35');
    assert.equal(r.status, 'indisponivel');
    assert.equal(chamadas.length, 0);
    if (r.status === 'indisponivel') assert.match(r.motivo, /alfanumérico/);
  });

  it('inscrição baixada é reportada com ativa=false, não como ausência', async () => {
    const { impl } = fetchFalso([
      { padrao: 'brasilapi', corpo: { ...CNPJ_OK, descricao_situacao_cadastral: 'BAIXADA' } },
    ]);
    const c = criarConsultaCnpj({ fetchImpl: impl, agora, tentativas: 1 });
    const r = await c.consultar('12.345.678/0001-95');
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') assert.equal(r.dados.ativa, false);
  });
});

describe('descreverIdade', () => {
  it('escolhe a unidade legível para o laudo', () => {
    assert.equal(descreverIdade(1), '1 dia');
    assert.equal(descreverIdade(19), '19 dias');
    assert.equal(descreverIdade(200), '6 meses');
    assert.equal(descreverIdade(2715), '7 anos');
  });
});

describe('rdap — natureza do titular (.br)', () => {
  // Fixtures copiados da resposta real do registro.br em 25/08/2026. O registro
  // publica CNPJ inteiro para pessoa jurídica e CPF mascarado para pessoa
  // física — e, no caso de pessoa física, `handle` vem nulo. Ler só o handle
  // fazia "titular é pessoa física" virar indistinguível de "sem documento".
  const AGORA_BR = new Date('2026-08-25T00:00:00Z');

  const PESSOA_FISICA = {
    ldhName: 'karamellstore.com.br',
    events: [{ eventAction: 'registration', eventDate: '2016-01-06T23:46:27Z' }],
    entities: [
      {
        roles: ['registrant'],
        publicIds: [{ type: 'cpf', identifier: '***.129.128-**' }],
        vcardArray: ['vcard', [['fn', {}, 'text', 'Ana Carolina Nunes de Queiroz']]],
      },
    ],
  };

  const PESSOA_JURIDICA = {
    ldhName: 'magazineluiza.com.br',
    events: [{ eventAction: 'registration', eventDate: '1998-05-12T00:00:00Z' }],
    entities: [
      {
        handle: '47960950000121',
        roles: ['registrant'],
        publicIds: [{ type: 'cnpj', identifier: '47.960.950/0001-21' }],
        vcardArray: ['vcard', [['fn', {}, 'text', 'MAGAZINE LUIZA S/A']]],
      },
    ],
  };

  it('reconhece titular pessoa jurídica e prefere o documento formatado', () => {
    const info = interpretarRdap(PESSOA_JURIDICA as never, AGORA_BR);
    assert.equal(info.tipoTitular, 'pessoa_juridica');
    assert.equal(info.titularDocumento, '47.960.950/0001-21');
  });

  it('reconhece titular pessoa física mesmo com handle nulo e CPF mascarado', () => {
    const info = interpretarRdap(PESSOA_FISICA as never, AGORA_BR);
    assert.equal(info.tipoTitular, 'pessoa_fisica');
    assert.equal(info.titular, 'Ana Carolina Nunes de Queiroz');
  });

  it('não inventa documento a partir de CPF mascarado', () => {
    const info = interpretarRdap(PESSOA_FISICA as never, AGORA_BR);
    assert.equal(info.titularDocumento, undefined);
  });

  it('titular sem publicIds fica indeterminado, não vira pessoa física', () => {
    const bruto = {
      ldhName: 'exemplo.com.br',
      events: [{ eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' }],
      entities: [{ roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'Alguem']]] }],
    };
    assert.equal(interpretarRdap(bruto as never, AGORA_BR).tipoTitular, 'indeterminado');
  });
});

describe('http — obterTexto para página de destino', () => {
  function fetchHtml(resposta: {
    status?: number;
    corpo?: string;
    url?: string;
  }): { impl: typeof fetch; headers: Array<Record<string, string>> } {
    const headers: Array<Record<string, string>> = [];
    const impl = (async (_url: string, init?: RequestInit) => {
      headers.push((init?.headers ?? {}) as Record<string, string>);
      return {
        ok: (resposta.status ?? 200) < 400,
        status: resposta.status ?? 200,
        url: resposta.url ?? 'https://loja.exemplo/produto',
        text: async () => resposta.corpo ?? '<html></html>',
      };
    }) as unknown as typeof fetch;
    return { impl, headers };
  }

  it('devolve o HTML como texto, sem tentar interpretar como JSON', async () => {
    const { impl } = fetchHtml({ corpo: '<html><body>oi</body></html>' });
    const r = await obterTexto('https://loja.exemplo/produto', { fetchImpl: impl });
    assert.equal(r.ok, true);
    assert.equal(r.ok && r.dados, '<html><body>oi</body></html>');
  });

  it('se identifica como navegador', async () => {
    // Descoberta ao vivo: a loja devolveu 403 para o user-agent honesto e 200
    // com header de Chrome. Como `indisponivel` nunca vira alerta, todo site
    // atrás de WAF degradaria para "não verificado" em silêncio.
    const { impl, headers } = fetchHtml({});
    await obterTexto('https://loja.exemplo/produto', { fetchImpl: impl });
    assert.match(String(headers[0]?.['user-agent']), /Mozilla|Chrome/);
    assert.match(String(headers[0]?.['accept']), /text\/html/);
  });

  it('devolve a URL final, para a evidência apontar para a página certa', async () => {
    const { impl } = fetchHtml({ url: 'https://www.loja.exemplo/produto?utm=fb' });
    const r = await obterTexto('https://loja.exemplo/produto', { fetchImpl: impl });
    assert.equal(r.ok && r.url, 'https://www.loja.exemplo/produto?utm=fb');
  });

  it('403 de WAF volta como falha legível, não como exceção', async () => {
    const { impl } = fetchHtml({ status: 403 });
    const r = await obterTexto('https://loja.exemplo/produto', { fetchImpl: impl, tentativas: 1 });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.tipo, 'falha');
    assert.match(String(!r.ok && 'motivo' in r ? r.motivo : ''), /403/);
  });

  it('200 com corpo vazio é falha, não página em branco', async () => {
    const { impl } = fetchHtml({ corpo: '   ' });
    const r = await obterTexto('https://loja.exemplo/produto', { fetchImpl: impl, tentativas: 1 });
    assert.equal(r.ok, false);
  });
});

describe('rdap — resposta degradada de .br', () => {
  const AGORA_D = new Date('2026-08-25T00:00:00Z');

  it('titular .br com nome e sem publicIds é resposta degradada, não indeterminada', () => {
    // Medido em 25/08/2026: o rdap.registro.br devolve publicIds nas primeiras
    // chamadas e para de devolver depois de duas ou três seguidas do mesmo IP.
    // Sem esta distinção, "a fonte parou de publicar o documento" se lê como
    // "o titular não tem documento" — e some do laudo em silêncio, que é
    // exatamente o modo de falha que este projeto existe para não ter.
    const bruto = {
      ldhName: 'macchi.com.br',
      events: [{ eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' }],
      entities: [
        { roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'Andre Machiaverni']]] },
      ],
    };
    const info = interpretarRdap(bruto as never, AGORA_D);
    assert.equal(info.titularDocumentoOmitido, true);
    assert.equal(info.tipoTitular, 'indeterminado');
  });

  it('resposta .br completa não é marcada como degradada', () => {
    const bruto = {
      ldhName: 'macchi.com.br',
      events: [{ eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' }],
      entities: [
        {
          roles: ['registrant'],
          publicIds: [{ type: 'cpf', identifier: '***.129.128-**' }],
          vcardArray: ['vcard', [['fn', {}, 'text', 'Andre Machiaverni']]],
        },
      ],
    };
    assert.equal(interpretarRdap(bruto as never, AGORA_D).titularDocumentoOmitido, undefined);
  });

  it('TLD estrangeiro sem publicIds não é degradação — é o normal de lá', () => {
    const bruto = {
      ldhName: 'exemplo.com',
      events: [{ eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' }],
      entities: [{ roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'Alguem']]] }],
    };
    assert.equal(interpretarRdap(bruto as never, AGORA_D).titularDocumentoOmitido, undefined);
  });
});
