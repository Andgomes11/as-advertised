/**
 * O corpo que é só um desvio em JavaScript.
 *
 * `cortez.net` responde 200 com 114 bytes:
 *
 *   <html><body><script>window.onload=function(){window.location.href="/lander"}</script></body></html>
 *
 * Não é página. É instrução para ir a outro lugar, escrita numa linguagem que o
 * leitor de HTML não executa. O classificador recebia isso, achava 114 bytes —
 * acima do piso de 50 — nenhum sinal de comércio e nenhum marcador de provedor,
 * e devolvia `conteudo`, que sai do relatório sem uma linha.
 *
 * Extrair o alvo transforma o stub no que ele é: um redirecionamento. Quem
 * decide o que fazer com o destino é a classificação que já existe — parking
 * vira `estacionado`, site oficial vira `redireciona_para_oficial`, terceiro
 * vira `redireciona`. Esta função não julga nada, só lê o alvo.
 *
 * O risco de errar aqui é ler o alvo de uma página de verdade que também mexe em
 * `location` — analytics, consentimento de cookie, muro de idade. Por isso a
 * exigência não é "tem redirecionamento", é "não tem mais nada além dele".
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { alvoDeStubJs } from '../src/discovery/natureza.ts';

describe('alvoDeStubJs', () => {
  it('lê o alvo quando o corpo não tem nada além do desvio', () => {
    const html =
      '<html><body><script>window.onload=function(){window.location.href="/lander"}</script></body></html>';
    assert.equal(alvoDeStubJs(html), '/lander');
  });

  it('lê alvo absoluto para outro domínio', () => {
    const html =
      '<html><body><script>window.location.replace("https://loja.exemplo.com/br")</script></body></html>';
    assert.equal(alvoDeStubJs(html), 'https://loja.exemplo.com/br');
  });

  it('aceita atribuição direta a location, sem .href', () => {
    const html = "<html><body><script>location='/entrar'</script></body></html>";
    assert.equal(alvoDeStubJs(html), '/entrar');
  });

  it('devolve nada quando a página tem conteúdo visível além do desvio', () => {
    const html =
      '<html><body><h1>Bem-vindo à loja</h1><p>Frete grátis acima de R$ 200</p>' +
      '<script>if (semCookie) location.href="/consentimento"</script></body></html>';
    assert.equal(alvoDeStubJs(html), undefined);
  });

  it('devolve nada quando não há desvio nenhum', () => {
    assert.equal(alvoDeStubJs('<html><body><script>var x = 1</script></body></html>'), undefined);
  });

  it('devolve nada para âncora vazia — não é destino', () => {
    const html = '<html><body><script>window.location.href="#"</script></body></html>';
    assert.equal(alvoDeStubJs(html), undefined);
  });
});
