/**
 * O que mudou entre duas rodadas da mesma marca.
 *
 * É o que transforma laudo em assinatura: foto isolada não dá motivo para
 * escrever de novo no mês seguinte, e "apareceu um domínio novo no seu nome" dá.
 * O achado mais forte de 26/08/2026 só existiu porque a mesma marca foi varrida
 * três vezes — a `aurelia.shop` mudou de página duas vezes em dezesseis horas.
 *
 * A regra que define o módulo: **entrar ou sair de `inacessivel` não é mudança de
 * natureza.** A leitura falha por TLS, timeout e 403 o tempo todo — 24 domínios
 * só na Natura. Anunciar "virou loja" quando a verdade é "hoje deu para abrir"
 * seria mandar ao cliente uma escalada que não aconteceu.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { comparar, type RodadaParaDiff } from '../src/console/diferenca.ts';

const ach = (
  dominio: string,
  natureza: string,
  extra: Partial<{ ameaca: boolean; titular: string; destino: string; hash: string; idadeDias: number }> = {},
) => ({ dominio, natureza, ameaca: false, ...extra });

const rodada = (rodadaEm: string, achados: ReturnType<typeof ach>[], degradadas = 0): RodadaParaDiff => ({
  marca: 'Aurelia',
  rodadaEm,
  respostasRdapDegradadas: degradadas,
  achados,
});

const antes = (achados: ReturnType<typeof ach>[], d = 0) => rodada('2026-08-25T10:00:00.000Z', achados, d);
const depois = (achados: ReturnType<typeof ach>[], d = 0) => rodada('2026-08-26T10:00:00.000Z', achados, d);

const tipos = (r: { mudancas: { tipo: string; dominio: string }[] }) =>
  r.mudancas.map((m) => `${m.tipo}:${m.dominio}`);

describe('comparar', () => {
  it('domínio que apareceu é novo', () => {
    const r = comparar(antes([]), depois([ach('novo.shop', 'estacionado')]));
    assert.deepEqual(tipos(r), ['novo:novo.shop']);
  });

  it('domínio que apareceu já vendendo é o evento mais forte', () => {
    const r = comparar(antes([]), depois([ach('loja.shop', 'loja', { ameaca: true })]));
    assert.deepEqual(tipos(r), ['novo_vendendo:loja.shop']);
  });

  it('domínio que parou de resolver sumiu', () => {
    const r = comparar(antes([ach('velho.com', 'estacionado')]), depois([]));
    assert.deepEqual(tipos(r), ['sumiu:velho.com']);
  });

  it('estacionado que virou loja é escalada', () => {
    const r = comparar(
      antes([ach('x.shop', 'estacionado')]),
      depois([ach('x.shop', 'loja', { ameaca: true })]),
    );
    assert.deepEqual(tipos(r), ['virou_loja:x.shop']);
  });

  it('inacessível que virou loja NÃO é escalada — é leitura que funcionou', () => {
    const r = comparar(
      antes([ach('x.shop', 'inacessivel')]),
      depois([ach('x.shop', 'loja', { ameaca: true })]),
    );
    assert.deepEqual(tipos(r), ['agora_deu_para_ler:x.shop']);
    // O que precisa estar na frase não é a palavra "ler": é a ressalva de que o
    // domínio pode estar assim desde antes. Sem ela, o texto vira notícia de
    // escalada — que é justamente o erro que este caso existe para evitar.
    assert.match(r.mudancas[0]!.resumo, /desde antes/i);
  });

  it('loja que ficou inacessível NÃO parou de vender — só não deu para ler', () => {
    const r = comparar(
      antes([ach('x.shop', 'loja', { ameaca: true })]),
      depois([ach('x.shop', 'inacessivel')]),
    );
    assert.deepEqual(tipos(r), ['nao_deu_para_ler:x.shop']);
  });

  it('mesma natureza com impressão diferente é página reescrita', () => {
    const r = comparar(
      antes([ach('x.shop', 'loja', { hash: 'aaa' })]),
      depois([ach('x.shop', 'loja', { hash: 'bbb' })]),
    );
    assert.deepEqual(tipos(r), ['pagina_mudou:x.shop']);
  });

  it('titular diferente nos dois lados é troca de dono', () => {
    const r = comparar(
      antes([ach('x.com.br', 'estacionado', { titular: 'Fulano LTDA' })]),
      depois([ach('x.com.br', 'estacionado', { titular: 'Outra Empresa LTDA' })]),
    );
    assert.deepEqual(tipos(r), ['mudou_de_dono:x.com.br']);
    assert.match(r.mudancas[0]!.resumo, /Fulano LTDA/);
  });

  it('titular que desapareceu NÃO é troca de dono — é a fonte degradando', () => {
    const r = comparar(
      antes([ach('x.com.br', 'estacionado', { titular: 'Fulano LTDA' })]),
      depois([ach('x.com.br', 'estacionado')], 3),
    );
    assert.deepEqual(tipos(r), []);
    assert.match(String(r.aviso), /degrad/i);
  });

  it('destino diferente é redirecionamento que mudou de alvo', () => {
    const r = comparar(
      antes([ach('x.com', 'redireciona', { destino: 'a.com' })]),
      depois([ach('x.com', 'redireciona', { destino: 'b.com' })]),
    );
    assert.deepEqual(tipos(r), ['destino_mudou:x.com']);
  });

  it('domínio sem nenhuma mudança não entra na lista, mas é contado', () => {
    const igual = [ach('x.shop', 'loja', { hash: 'aaa', titular: 'Fulano' })];
    const r = comparar(antes(igual), depois(igual));
    assert.deepEqual(r.mudancas, []);
    assert.equal(r.iguais, 1);
  });

  it('um domínio gera um evento só, o mais importante', () => {
    // Virou loja E reescreveu a página: o que se conta é a escalada.
    const r = comparar(
      antes([ach('x.shop', 'conteudo', { hash: 'aaa' })]),
      depois([ach('x.shop', 'loja', { ameaca: true, hash: 'bbb' })]),
    );
    assert.equal(r.mudancas.length, 1);
    assert.equal(r.mudancas[0]!.tipo, 'virou_loja');
  });

  it('ordena por importância da mudança, não pelo estado atual', () => {
    const r = comparar(
      antes([
        ach('sumido.com', 'estacionado'),
        ach('mudou.shop', 'loja', { hash: 'aaa' }),
        ach('escalou.shop', 'estacionado'),
      ]),
      depois([
        ach('mudou.shop', 'loja', { hash: 'bbb' }),
        ach('escalou.shop', 'loja', { ameaca: true }),
        ach('apareceu.com', 'estacionado'),
      ]),
    );
    assert.deepEqual(tipos(r), [
      'virou_loja:escalou.shop',
      'pagina_mudou:mudou.shop',
      'novo:apareceu.com',
      'sumiu:sumido.com',
    ]);
  });

  it('carrega as duas datas e a marca, para o texto poder se datar', () => {
    const r = comparar(antes([]), depois([]));
    assert.equal(r.marca, 'Aurelia');
    assert.equal(r.de, '2026-08-25T10:00:00.000Z');
    assert.equal(r.para, '2026-08-26T10:00:00.000Z');
  });

  it('domínio fora do conjunto testado NÃO deixou de existir', () => {
    // A terceira armadilha, achada olhando a tela: comparei uma varredura de 300
    // variações contra uma de 800, e três domínios apareceram como "deixou de
    // existir". Eles não morreram — não foram testados. Absência em conjunto
    // menor não é ausência no mundo.
    const r = comparar(
      { ...antes([ach('x.shop', 'loja', { ameaca: true }), ach('y.shop', 'estacionado')]), variacoes: 800 },
      { ...depois([ach('y.shop', 'estacionado')]), variacoes: 300 },
    );
    assert.deepEqual(tipos(r), ['nao_testado:x.shop']);
    assert.match(r.mudancas[0]!.resumo, /não significa que morreu|não foi testad/i);
    assert.match(String(r.aviso), /300|variaç/i);
  });

  it('domínio que apareceu porque o conjunto CRESCEU não é novo', () => {
    // O espelho da armadilha anterior: com 800 variações contra 300, tudo que não
    // estava nas 300 aparece como "apareceu". A leitura honesta é "entrou no
    // conjunto testado agora" — pode existir há anos. Dizer "apareceu" num e-mail
    // é anunciar um domínio novo que não é novo.
    const r = comparar(
      { ...antes([ach('x.shop', 'estacionado')]), variacoes: 300 },
      { ...depois([ach('x.shop', 'estacionado'), ach('y.shop', 'loja', { ameaca: true })]), variacoes: 800 },
    );
    assert.deepEqual(tipos(r), ['testado_agora:y.shop']);
    assert.match(r.mudancas[0]!.resumo, /não significa que apareceu|pode existir/i);
    assert.match(String(r.aviso), /800|variaç/i);
  });

  it('conjunto igual ou maior mantém "sumiu" como sumiu', () => {
    const r = comparar(
      { ...antes([ach('x.shop', 'estacionado')]), variacoes: 800 },
      { ...depois([]), variacoes: 800 },
    );
    assert.deepEqual(tipos(r), ['sumiu:x.shop']);
    assert.equal(r.aviso, undefined);
  });

  it('avisa quando as duas rodadas usaram classificadores diferentes', () => {
    // O limite que o uso real expôs: a `belmontestore.net` apareceu como "não deu
    // para ler (antes era loja)" e o domínio não havia mudado — o classificador
    // havia. Sem este aviso, o diff atribui ao mundo uma diferença que é do
    // código, e o texto que vai ao cliente mente sobre a causa.
    const r = comparar(
      { ...antes([ach('x.shop', 'loja', { ameaca: true })]), motor: 'aaa111' },
      { ...depois([ach('x.shop', 'inacessivel')]), motor: 'bbb222' },
    );
    assert.match(String(r.aviso), /classificador|vers[ãa]o do motor/i);
  });

  it('não avisa quando o classificador é o mesmo', () => {
    const r = comparar(
      { ...antes([ach('x.shop', 'estacionado')]), motor: 'aaa111' },
      { ...depois([ach('x.shop', 'estacionado')]), motor: 'aaa111' },
    );
    assert.equal(r.aviso, undefined);
  });

  it('recusa comparar a rodada com ela mesma', () => {
    const r = comparar(antes([]), antes([]));
    assert.match(String(r.aviso), /mesma rodada|mesmo instante/i);
  });
});
