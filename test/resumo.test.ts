/**
 * Como o relatório agrupa o que a vigilância achou.
 *
 * Isto morava dentro do `vigiar.ts` e por isso nunca foi testado — e foi ali que
 * a lacuna mais cara ficou escondida. O contador de "retidos sem operar" era
 * `[estacionado, conteudo].filter(incompativel)`, e `incompativel` exige titular
 * diferente da marca. Registry *thin* — `.com`, `.net`, `.online`, `.site`,
 * `.club` — **não publica titular nenhum**, então para todo TLD que não é `.br`
 * o contador era estruturalmente zero: quatro domínios de parking da GoDaddy
 * apareceram como zero na primeira rodada de Cortez.
 *
 * A distinção que o conserto preserva: `estacionado` é PROVA de retenção — a
 * página anuncia que o domínio não opera — e entra sem depender de titular.
 * `conteudo` é AUSÊNCIA de prova, e continua exigindo o titular incompatível
 * para entrar. Sem essa segunda metade, toda página que o classificador não
 * soube ler viraria "retido", e a lista de revisão humana viraria lixo.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { EstadoDoCorreio } from '../src/discovery/correio.ts';
import type { NaturezaDominio } from '../src/discovery/natureza.ts';
import { agrupar, conjuntos, type AchadoResumivel } from '../src/discovery/resumo.ts';

const base: AchadoResumivel = {
  dominio: 'exemplo.com',
  natureza: 'conteudo',
  ameaca: false,
  incompativel: false,
};
const achado = (p: Partial<AchadoResumivel>): AchadoResumivel => ({ ...base, ...p });

describe('agrupar', () => {
  it('estacionado entra em retidos mesmo sem titular conhecido', () => {
    const r = agrupar([
      achado({ dominio: 'cortez.net', natureza: 'estacionado', incompativel: false }),
    ]);
    assert.deepEqual(r.parados.map((a) => a.dominio), ['cortez.net']);
  });

  it('conteúdo sem titular incompatível NÃO entra em retidos', () => {
    const r = agrupar([achado({ dominio: 'algo.com', natureza: 'conteudo', incompativel: false })]);
    assert.deepEqual(r.parados, []);
  });

  it('conteúdo com titular diferente da marca entra em retidos', () => {
    const r = agrupar([achado({ dominio: 'algo.com.br', natureza: 'conteudo', incompativel: true })]);
    assert.deepEqual(r.parados.map((a) => a.dominio), ['algo.com.br']);
  });

  it('loja com ameaça é urgência; loja sem ameaça é homônimo', () => {
    const r = agrupar([
      achado({ dominio: 'impostura.shop', natureza: 'loja', ameaca: true }),
      achado({ dominio: 'homonimo.com', natureza: 'loja', ameaca: false }),
    ]);
    assert.deepEqual(r.lojas.map((a) => a.dominio), ['impostura.shop']);
    assert.deepEqual(r.homonimos.map((a) => a.dominio), ['homonimo.com']);
  });

  it('ordena as imposturas da mais nova para a mais velha', () => {
    const r = agrupar([
      achado({ dominio: 'velha.shop', natureza: 'loja', ameaca: true, idadeDias: 400 }),
      achado({ dominio: 'nova.shop', natureza: 'loja', ameaca: true, idadeDias: 13 }),
      achado({ dominio: 'sem-idade.shop', natureza: 'loja', ameaca: true }),
    ]);
    assert.deepEqual(r.lojas.map((a) => a.dominio), ['nova.shop', 'velha.shop', 'sem-idade.shop']);
  });

  it('inacessíveis viram grupo próprio, e não entram em retidos', () => {
    // Sem grupo próprio, `inacessivel` não aparece em bloco nenhum do relatório —
    // e foi para lá que a loja Shopify trancada foi reclassificada. Mover um falso
    // positivo para o ponto cego não é conserto: é o mesmo defeito que zerou
    // "retidos sem operar" por uma rodada inteira.
    const r = agrupar([
      achado({ dominio: 'belmonte-sale-exemplo.com', natureza: 'inacessivel', idadeDias: 39 }),
      achado({ dominio: 'br-cortez.com', natureza: 'inacessivel', incompativel: true }),
    ]);
    assert.deepEqual(r.inacessiveis.map((a) => a.dominio), ['belmonte-sale-exemplo.com', 'br-cortez.com']);
    assert.deepEqual(r.parados, []);
  });

  it('separa redirecionamento para terceiro de registro defensivo da marca', () => {
    const r = agrupar([
      achado({ dominio: 'x.com', natureza: 'redireciona' }),
      achado({ dominio: 'y.com', natureza: 'redireciona_para_oficial' }),
    ]);
    assert.deepEqual(r.redirecionam.map((a) => a.dominio), ['x.com']);
    assert.deepEqual(r.defensivos.map((a) => a.dominio), ['y.com']);
  });
});

/**
 * Conjuntos registrados no mesmo dia.
 *
 * Foi o que tornou o caso Cortez legível em dez segundos: quatro domínios com
 * idade idêntica ao dia (2183), e o RDAP confirmando 03/09/2020 com seis minutos
 * entre o primeiro e o último. Seis minutos é uma sessão de compra — um detentor
 * levou o conjunto de variantes.
 *
 * O sinal é forte e é CEGO quanto à intenção: marca que se defende e squatter
 * que retém para revender registram exatamente igual. Por isso o conjunto é
 * bloco de leitura, não categoria de ação — quem decide é a natureza de cada
 * membro, e é justamente por atravessar categorias que ele merece bloco próprio.
 *
 * A chave inclui o titular quando publicado, para nunca fundir dois titulares
 * conhecidos e diferentes num "detentor único" por coincidência de calendário.
 * Quando não é publicado — registry *thin*, que é a maioria — a data é o único
 * sinal que existe, e agrupar por ela é o melhor disponível.
 */
describe('conjuntos', () => {
  it('agrupa domínios de idade idêntica quando o titular não é publicado', () => {
    const c = conjuntos([
      achado({ dominio: 'cortez.net', natureza: 'estacionado', idadeDias: 2183 }),
      achado({ dominio: 'cortez.club', natureza: 'estacionado', idadeDias: 2183 }),
    ]);
    assert.equal(c.length, 1);
    assert.deepEqual(c[0]!.dominios.map((a) => a.dominio), ['cortez.net', 'cortez.club']);
    assert.equal(c[0]!.idadeDias, 2183);
    assert.equal(c[0]!.titular, undefined);
  });

  it('não funde titulares publicados diferentes registrados no mesmo dia', () => {
    const c = conjuntos([
      achado({ dominio: 'a.com.br', idadeDias: 500, titular: 'Fulano de Tal' }),
      achado({ dominio: 'b.com.br', idadeDias: 500, titular: 'Outra Pessoa' }),
    ]);
    assert.deepEqual(c, []);
  });

  it('agrupa titular publicado igual, e o nomeia', () => {
    const c = conjuntos([
      achado({ dominio: 'ortez-exemplo.com.br', idadeDias: 2099, titular: 'Registrante Exemplo' }),
      achado({ dominio: 'cortz-exemplo.com.br', idadeDias: 2099, titular: 'Registrante Exemplo' }),
    ]);
    assert.equal(c.length, 1);
    assert.equal(c[0]!.titular, 'Registrante Exemplo');
  });

  it('domínio sozinho no dia não é conjunto', () => {
    const c = conjuntos([
      achado({ dominio: 'unico.com', idadeDias: 300 }),
      achado({ dominio: 'outro.com', idadeDias: 900 }),
    ]);
    assert.deepEqual(c, []);
  });

  it('sem idade não agrupa — "não sei" não é uma data', () => {
    const c = conjuntos([
      achado({ dominio: 'a.shop' }),
      achado({ dominio: 'b.shop' }),
    ]);
    assert.deepEqual(c, []);
  });

  it('mantém no mesmo conjunto membros de categorias diferentes', () => {
    const c = conjuntos([
      achado({ dominio: 'loja.shop', natureza: 'loja', ameaca: true, idadeDias: 40 }),
      achado({ dominio: 'parado.shop', natureza: 'estacionado', idadeDias: 40 }),
    ]);
    assert.equal(c.length, 1);
    assert.deepEqual(c[0]!.dominios.map((a) => a.natureza), ['loja', 'estacionado']);
  });

  it('ordena do maior conjunto para o menor', () => {
    const c = conjuntos([
      achado({ dominio: 'par-1.com', idadeDias: 10 }),
      achado({ dominio: 'par-2.com', idadeDias: 10 }),
      achado({ dominio: 'trio-1.com', idadeDias: 20 }),
      achado({ dominio: 'trio-2.com', idadeDias: 20 }),
      achado({ dominio: 'trio-3.com', idadeDias: 20 }),
    ]);
    assert.deepEqual(c.map((g) => g.dominios.length), [3, 2]);
  });
});

/**
 * Titular e destino: as outras duas metades do mesmo sinal.
 *
 * O agrupamento por data cobre o caso em que a fonte redige o titular — `.com`,
 * `.net`, `.online`, que é a maioria. Mas a saída da Cortez mostrou os outros
 * dois de graça: `ortez-exemplo.com.br` e `cortz-exemplo.com.br` têm o **mesmo titular
 * publicado** (Registrante Exemplo) em datas diferentes, e apontam os
 * dois para o **mesmo destino** (`destino-exemplo.com`).
 *
 * A precedência é por força de evidência, e a ordem não é arbitrária:
 *
 *  · `destino` é o mais forte — é observável direto na página, não passa pelo
 *    RDAP, não degrada em rajada e não desaparece em registry *thin*
 *  · `titular` vem depois — nomeia um detentor, mas depende de a fonte publicar
 *  · `data` é o mais fraco — é o único disponível quando não há titular, e
 *    coincidência de calendário existe
 *
 * Conjunto contido em outro já relatado não se repete: `{a,b}` por destino
 * dentro de `{a,b,c}` por titular são a mesma notícia contada duas vezes. O
 * superconjunto, não.
 */
describe('conjuntos por titular e por destino', () => {
  it('agrupa titular publicado igual mesmo em datas diferentes', () => {
    const c = conjuntos([
      achado({ dominio: 'ortez-exemplo.com.br', idadeDias: 2099, titular: 'Registrante Exemplo' }),
      achado({ dominio: 'cortz-exemplo.com.br', idadeDias: 2143, titular: 'Registrante Exemplo' }),
    ]);
    assert.equal(c.length, 1);
    assert.equal(c[0]!.motivo, 'titular');
    assert.equal(c[0]!.titular, 'Registrante Exemplo');
  });

  it('agrupa destino compartilhado, sem depender de titular nem de data', () => {
    const c = conjuntos([
      achado({ dominio: 'ortez-exemplo.com.br', natureza: 'redireciona', destino: 'destino-exemplo.com', idadeDias: 2099 }),
      achado({ dominio: 'cortz-exemplo.com.br', natureza: 'redireciona', destino: 'destino-exemplo.com', idadeDias: 2143 }),
    ]);
    assert.equal(c.length, 1);
    assert.equal(c[0]!.motivo, 'destino');
    assert.equal(c[0]!.destino, 'destino-exemplo.com');
  });

  it('titular placeholder de privacidade não é titular', () => {
    for (const p of ['REDACTED FOR PRIVACY', 'Privacy service provided by Withheld', 'GDPR Masked', 'Data Protected']) {
      const c = conjuntos([
        achado({ dominio: 'a.com', idadeDias: 10, titular: p }),
        achado({ dominio: 'b.com', idadeDias: 20, titular: p }),
      ]);
      assert.deepEqual(c, [], `agrupou por "${p}"`);
    }
  });

  it('placeholder cai para o agrupamento por data, que ainda vale', () => {
    const c = conjuntos([
      achado({ dominio: 'a.com', idadeDias: 10, titular: 'REDACTED FOR PRIVACY' }),
      achado({ dominio: 'b.com', idadeDias: 10, titular: 'REDACTED FOR PRIVACY' }),
    ]);
    assert.equal(c.length, 1);
    assert.equal(c[0]!.motivo, 'data');
  });

  it('não repete o conjunto contido noutro já relatado', () => {
    const c = conjuntos([
      achado({ dominio: 'a.com', titular: 'Fulano', destino: 'x.com', idadeDias: 10 }),
      achado({ dominio: 'b.com', titular: 'Fulano', destino: 'x.com', idadeDias: 10 }),
    ]);
    assert.equal(c.length, 1);
    assert.equal(c[0]!.motivo, 'destino');
  });

  it('mantém o superconjunto por titular quando o destino agrupa só parte', () => {
    const c = conjuntos([
      achado({ dominio: 'a.com', titular: 'Fulano', destino: 'x.com' }),
      achado({ dominio: 'b.com', titular: 'Fulano', destino: 'x.com' }),
      achado({ dominio: 'c.com', titular: 'Fulano' }),
    ]);
    assert.deepEqual(
      c.map((g) => [g.motivo, g.dominios.length]),
      [['destino', 2], ['titular', 3]],
    );
  });
});

describe('agrupar — correio', () => {
  /**
   * O grupo é ortogonal à natureza da página, e é por isso que existe separado.
   *
   * Medido na Havaianas em 26/08/2026: `havaianassale.com` é impostura confirmada
   * e tem MX de estacionamento; `havaianas-shop.com` não tinha página para
   * classificar — estava em "não classificáveis", o ponto cego do relatório — e
   * tem caixa de correio no domínio que imita a marca. Correio não acompanha
   * loja. Como agravante de `ameaca` ele sumiria justamente onde é o único sinal.
   */
  const com = (dominio: string, natureza: NaturezaDominio, correio?: EstadoDoCorreio) => ({
    dominio,
    natureza,
    ameaca: false,
    incompativel: false,
    ...(correio === undefined ? {} : { correio }),
  });

  it('só `configurado` entra — os outros quatro estados não são caixa de ninguém', () => {
    const r = agrupar([
      com('caixa.com', 'inacessivel', 'configurado'),
      com('recusa.com', 'conteudo', 'recusa'),
      com('parque.com', 'estacionado', 'estacionado'),
      com('quebrado.com', 'conteudo', 'invalido'),
      com('nada.com', 'conteudo', 'ausente'),
      com('nao-consultado.com', 'conteudo'),
    ]);
    assert.deepEqual(r.correio.map((a) => a.dominio), ['caixa.com']);
  });

  it('um domínio com correio continua no grupo da sua natureza', () => {
    // O grupo soma, não move. Mover faria a loja falsa sair da lista de urgência
    // por ter MX, que é o oposto do que o sinal quer dizer.
    const r = agrupar([{ ...com('loja.com', 'loja', 'configurado'), ameaca: true }]);
    assert.equal(r.lojas.length, 1);
    assert.equal(r.correio.length, 1);
  });

  it('domínio inacessível com correio aparece, e era invisível antes', () => {
    const r = agrupar([com('havaianas-shop.com', 'inacessivel', 'configurado')]);
    assert.equal(r.inacessiveis.length, 1);
    assert.equal(r.correio.length, 1, 'sem este grupo, o único sinal do domínio não sairia no relatório');
  });
});
