/**
 * Geração de domínios candidatos a se passar por uma marca.
 *
 * É a peça que faltava para o produto B2B: o motor sabe verificar um domínio
 * suspeito, mas não sabe ACHAR o domínio. Proteção de marca é, antes de tudo,
 * um problema de descoberta.
 *
 * As duas regras que os testes prendem são negativas, e as duas custam caro se
 * quebrarem: nunca gerar o domínio legítimo da própria marca (falso positivo
 * garantido, e logo no cliente que paga), e nunca explodir combinatoriamente.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ehSubdominioHospedado,
  gerarCandidatos,
  normalizarMarca,
} from '../src/discovery/candidatos.ts';

describe('normalizarMarca', () => {
  it('reduz a marca à raiz usável em domínio', () => {
    assert.equal(normalizarMarca('Magazine Luiza'), 'magazineluiza');
    assert.equal(normalizarMarca('O Boticário'), 'oboticario');
  });

  it('aceita a marca já em forma de domínio', () => {
    assert.equal(normalizarMarca('magazineluiza.com.br'), 'magazineluiza');
  });
});

describe('gerarCandidatos', () => {
  const gerar = (marca: string, over = {}) =>
    gerarCandidatos({ marca, oficiais: ['magazineluiza.com.br'], ...over });

  it('gera variações com sufixo comercial', () => {
    const c = gerar('magazineluiza');
    assert.equal(c.includes('magazineluiza-ofertas.com.br'), true);
    assert.equal(c.includes('magazineluizapromocao.com.br'), true);
  });

  it('gera troca de TLD', () => {
    const c = gerar('magazineluiza');
    assert.equal(c.includes('magazineluiza.shop'), true);
    assert.equal(c.includes('magazineluiza.online'), true);
  });

  it('gera omissão e duplicação de letra', () => {
    const c = gerarCandidatos({ marca: 'natura', oficiais: [] });
    assert.equal(c.includes('ntura.com.br'), true);   // omissão
    assert.equal(c.includes('naturaa.com.br'), true); // duplicação
  });

  it('NUNCA devolve o domínio oficial da marca', () => {
    // Se isso quebrar, o primeiro alerta que o cliente recebe é sobre ele mesmo.
    const c = gerar('magazineluiza');
    assert.equal(c.includes('magazineluiza.com.br'), false);
  });

  it('exclui todos os oficiais informados, não só o primeiro', () => {
    const c = gerarCandidatos({
      marca: 'magazineluiza',
      oficiais: ['magazineluiza.com.br', 'magazineluiza.com', 'magalu.com.br'],
    });
    assert.equal(c.includes('magazineluiza.com'), false);
  });

  it('não devolve duplicatas', () => {
    const c = gerar('magazineluiza');
    assert.equal(new Set(c).size, c.length);
  });

  it('respeita um teto para não explodir', () => {
    const c = gerarCandidatos({ marca: 'magazineluiza', oficiais: [], limite: 50 });
    assert.equal(c.length, 50);
  });

  it('todo candidato é um domínio sintaticamente válido', () => {
    for (const d of gerarCandidatos({ marca: 'o-boticario', oficiais: [] })) {
      assert.match(d, /^[a-z0-9][a-z0-9-]*(\.[a-z]{2,})+$/, `inválido: ${d}`);
    }
  });
});

describe('TLDs de alta taxa de abuso', () => {
  /**
   * As três imposturas achadas em 25/08/2026 estavam TODAS em `.shop` — TLD
   * barato e sem conferência de titular. O Spamhaus aponta a mesma família
   * (.cfd, .top, .xyz, .icu, .sbs, .click, .bond, .cam) como a de maior taxa
   * de abuso proporcional.
   *
   * A ordem importa mais que a lista: o teto corta a cauda, e a marca exata num
   * TLD barato foi onde os positivos apareceram — não a permutação obscura.
   */
  it('cobre os TLDs de maior abuso', () => {
    const c = gerarCandidatos({ marca: 'aurelia', oficiais: [] });
    for (const tld of ['shop', 'top', 'xyz', 'icu', 'sbs', 'cfd', 'click', 'bond']) {
      assert.equal(c.includes(`aurelia.${tld}`), true, `faltou .${tld}`);
    }
  });

  it('a marca exata em TLD barato vem antes de qualquer permutação', () => {
    // O teto corta a cauda, então a ordem é o desenho: os três positivos
    // confirmados eram a marca exata ou quase, em TLD barato — não permutação
    // obscura em .com.br.
    const c = gerarCandidatos({ marca: 'aurelia', oficiais: [] });
    const exatoBarato = c.indexOf('aurelia.icu');
    const permutado = c.indexOf('aurelia-ofertas.com.br');
    assert.notEqual(exatoBarato, -1);
    assert.notEqual(permutado, -1);
    assert.equal(exatoBarato < permutado, true);
  });

  it('.com.br continua primeiro entre os exatos — é onde loja brasileira mora', () => {
    const c = gerarCandidatos({ marca: 'aurelia', oficiais: [] });
    assert.equal(c[0], 'aurelia.com.br');
  });
});

describe('subdomínio de plataforma e afixos em português', () => {
  /**
   * O golpe brasileiro frequentemente não compra domínio: hospeda em plataforma
   * de terceiro — `marca.myshopify.com`, `marca-oficial.wixsite.com`. Dois dos
   * destinos de redirecionamento que já apareceram nas rodadas eram assim
   * (`ganadoassessoria.wixsite.com`, `ellixidil.wpcomstaging.com`).
   *
   * Essas plataformas têm wildcard DNS: `naoexisteisso.myshopify.com` resolve.
   * Então o filtro barato de DNS não funciona nelas, e a idade do domínio pai
   * não diz nada sobre o subdomínio. Quem filtra é a página.
   */
  it('não gera subdomínio de plataforma por padrão', () => {
    // Medido: 61 sondados na Aurelia, zero imposturas, e cada um custa um
    // HTTP porque o wildcard DNS não filtra. A capacidade fica, o padrão muda.
    const c = gerarCandidatos({ marca: 'aurelia', oficiais: [] });
    assert.equal(c.some((d) => d.endsWith('.myshopify.com')), false);
  });

  it('gera subdomínio nas plataformas quando pedido', () => {
    const c = gerarCandidatos({ marca: 'aurelia', oficiais: [], incluirHospedados: true });
    for (const h of ['myshopify.com', 'wixsite.com', 'lojaintegrada.com.br']) {
      assert.equal(c.includes(`aurelia.${h}`), true, `faltou ${h}`);
    }
  });

  it('marca subdomínio hospedado, para o DNS e o RDAP não serem usados neles', () => {
    assert.equal(ehSubdominioHospedado('aurelia.myshopify.com'), true);
    assert.equal(ehSubdominioHospedado('aurelia.shop'), false);
    // A plataforma em si não é candidato
    assert.equal(ehSubdominioHospedado('myshopify.com'), false);
  });

  it('gera afixo em português que anúncio de golpe usa', () => {
    const c = gerarCandidatos({ marca: 'aurelia', oficiais: [] });
    for (const a of ['aurelia-brasil.com.br', 'aurelia-oficial.com.br', 'aurelia-originais.com.br']) {
      assert.equal(c.includes(a), true, `faltou ${a}`);
    }
  });

  it('não duplica nem gera subdomínio de plataforma oficial da marca', () => {
    const c = gerarCandidatos({
      marca: 'aurelia',
      oficiais: ['aurelia.myshopify.com'],
      incluirHospedados: true,
    });
    assert.equal(c.includes('aurelia.myshopify.com'), false);
    assert.equal(new Set(c).size, c.length);
  });
});

/**
 * As três classes de erro de digitação que faltavam, medidas contra o dnstwist.
 *
 * Comparando os dois geradores sobre "havaianas" em 26/08/2026, só 21 rótulos de
 * 144 meus e 521 dele coincidiam — eles cobrem espaços quase disjuntos. Ele ganha
 * de longe no erro de digitação (104 inserções e 99 trocas contra 7 e 2 minhas) e
 * este bloco traz essas classes para cá:
 *
 *  · troca por tecla adjacente — `hsvaianas`, a mão que escorrega uma tecla
 *  · transposição — `ahvaianas`, os dedos na ordem errada
 *  · hífen no meio — `ha-vaianas`, que registrador aceita e olho não vê
 *
 * O que NÃO entrou, e a razão está medida: inserção de tecla vizinha era a maior
 * classe dele (104 rótulos), e é a menos plausível — `hbavaianas` não é erro que
 * alguém comete de verdade, e a duplicação de letra que já existe aqui cobre o
 * caso plausível de inserção. Cada rótulo custa DNS multiplicado por 19 TLDs.
 */
describe('erro de digitação por teclado', () => {
  const rotulos = (marca: string, limite = 4000) =>
    new Set(
      gerarCandidatos({ marca, oficiais: [`${marca.toLowerCase()}.com.br`], limite }).map(
        (d) => d.split('.')[0]!,
      ),
    );

  it('troca cada letra por uma tecla vizinha', () => {
    const r = rotulos('Havaianas');
    // h→g e a→s são vizinhas de teclado; as duas precisam aparecer.
    assert.ok(r.has('gavaianas'), 'h trocado por g');
    assert.ok(r.has('hsvaianas'), 'primeiro a trocado por s');
  });

  it('transpõe letras adjacentes', () => {
    const r = rotulos('Havaianas');
    assert.ok(r.has('ahvaianas'), 'as duas primeiras trocadas de lugar');
    assert.ok(r.has('havaiaans'), 'as duas últimas antes do s');
  });

  it('insere hífen no meio, que registrador aceita', () => {
    const r = rotulos('Havaianas');
    assert.ok(r.has('ha-vaianas'));
    assert.ok(r.has('havaiana-s') === false, 'hífen antes do último caractere não vale a pena');
  });

  it('não gera rótulo inválido: hífen no começo ou no fim', () => {
    for (const d of gerarCandidatos({ marca: 'Havaianas', oficiais: [], limite: 4000 })) {
      const rotulo = d.split('.')[0]!;
      assert.ok(!rotulo.startsWith('-'), `${d} começa com hífen`);
      assert.ok(!rotulo.endsWith('-'), `${d} termina com hífen`);
    }
  });

  it('marca de três letras não explode nem gera lixo', () => {
    const d = gerarCandidatos({ marca: 'Oyo', oficiais: [], limite: 4000 });
    assert.ok(d.length > 0);
    for (const x of d) assert.match(x.split('.')[0]!, /^[a-z0-9][a-z0-9-]*$/);
  });

  it('as classes novas rendem exatamente os 54 rótulos que a aritmética prevê', () => {
    // Antes das três classes, "havaianas" rendia 144 rótulos — número medido na
    // comparação com o dnstwist. As novas somam, para uma raiz de 9 letras:
    //
    //   troca por tecla vizinha  h(6) a(4) v(4) a(4) i(4) a(4) n(4) a(4) s(6) = 40
    //   transposição             8 pares adjacentes, nenhum de letras iguais   =  8
    //   hífen no meio            posições 2 a 7                                =  6
    //                                                                     total  54
    //
    // Afirmar o total em vez de "aumentou" é o que faz este teste pegar uma
    // classe que pare de gerar: 144 + 54 = 198, e qualquer desvio é regressão.
    assert.equal(rotulos('Havaianas').size, 198);
  });
});
