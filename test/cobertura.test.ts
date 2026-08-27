/**
 * O teto que evicta em silêncio o TLD que produz.
 *
 * Medido em 26/08/2026, depois de adicionar tecla-vizinha, transposição e hífen
 * ao gerador. A rodada usava `--limite 800`, um número escolhido meses antes,
 * quando "havaianas" gerava 144 rótulos. Com 198, a ordem do laço — TLD por
 * fora, rótulo por dentro — faz o orçamento acabar no meio de `.shop`:
 *
 *   19 (a raiz em todos os TLDs) + 197 × 3 (.com.br, .com, .net) = 610
 *   .shop precisaria de 197 e recebe 190
 *
 * Cinco rótulos caem. Todas as quatro imposturas confirmadas da Havaianas
 * estavam em `.shop` ou `.com`, e a última entrava na posição 746 — 54
 * candidatos de margem, 6,8% do orçamento. Adicionar uma classe de rótulo
 * consumiu 79% dessa margem sem uma linha de aviso.
 *
 * A medição offline que motivou isto: com o espaço completo (3.760 candidatos,
 * 39 vivos, 4 imposturas) dá para simular qualquer ordenação sem tocar a rede.
 * A ordem atual acha 4/4 imposturas em 800; rótulo-por-fora acha 2/4; diagonal
 * acha 2/4. A ordem estava certa — o teto é que era um número mágico.
 *
 * A correção não é reordenar nem chutar um teto maior: é derivar o teto de uma
 * afirmação de cobertura. "Todo rótulo nos 4 TLDs de maior rendimento" é uma
 * frase que se verifica; "800" não é.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { gerarCandidatos, limiteParaCobertura } from '../src/discovery/candidatos.ts';

const HAVAIANAS = { marca: 'Havaianas', oficiais: ['havaianas.com', 'havaianas.com.br'] };

describe('limiteParaCobertura', () => {
  it('deriva o teto de uma afirmação de cobertura, não de um chute', () => {
    // 198 rótulos, dos quais a raiz sai no primeiro laço (todos os 19 TLDs);
    // os 197 restantes × 4 TLDs = 788, mais os 19 da raiz = 807.
    assert.equal(limiteParaCobertura('Havaianas', 4), 807);
  });

  it('acompanha o tamanho da marca — nome curto gera menos rótulo e custa menos', () => {
    const curta = limiteParaCobertura('Vivo', 4);
    const longa = limiteParaCobertura('Magazine Luiza', 4);
    assert.ok(curta < longa, `esperava ${curta} < ${longa}`);
  });

  it('marca que não gera rótulo nenhum não pede orçamento', () => {
    assert.equal(limiteParaCobertura('ab', 4), 0);
  });
});

describe('cobertura efetiva do teto derivado', () => {
  it('no teto derivado, TODO rótulo aparece em .shop', () => {
    const c = gerarCandidatos({ ...HAVAIANAS, limite: limiteParaCobertura('Havaianas', 4) });
    const emShop = c.filter((d) => d.endsWith('.shop'));
    assert.equal(emShop.length, 198, 'os 198 rótulos, cada um em .shop');
  });

  it('o teto de 800 que a rodada usava cortava 5 rótulos em .shop', () => {
    // O teste que não existia. Documenta o defeito para que a correção não
    // possa ser desfeita por acidente.
    const c = gerarCandidatos({ ...HAVAIANAS, limite: 800 });
    assert.equal(c.filter((d) => d.endsWith('.shop')).length, 193);
  });

  it('as quatro imposturas confirmadas entram dentro do teto derivado', () => {
    // Verdade de campo da varredura completa de 26/08/2026.
    const confirmadas = ['havaianas.shop', 'havaianassale.com', 'havaianas-shop.shop', 'havaians.shop'];
    const dentro = new Set(gerarCandidatos({ ...HAVAIANAS, limite: limiteParaCobertura('Havaianas', 4) }));
    for (const d of confirmadas) assert.ok(dentro.has(d), `${d} ficou fora do teto`);
  });
});
