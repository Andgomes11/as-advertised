# Console de demonstração — desenho

**Data:** 26/08/2026
**Estado:** desenho aprovado em conversa, aguardando revisão do documento

## O problema

A vigilância de marca já produz o material que convence — 30 marcas varridas, 8
imposturas apontadas e 2 confirmadas à mão, 83 domínios retidos, 38 conjuntos de
detentor único — e nada disso é apresentável. Está em arquivo de texto de 3 mil
linhas e em JSON.

O que falta é uma tela para **rodar na frente do cliente**: digitar o nome da
marca dele e ver a varredura acontecer, mais o acesso aos relatórios já
existentes.

### Por que não é um Artifact

Artifact é página estática e isolada: sem shell, sem processo, sem rede para host
arbitrário. Um painel publicado só poderia **simular** a varredura reproduzindo
dado gravado, e apresentar isso como ao vivo para um cliente é fraude — ainda que
o dado por baixo seja real. O Artifact continua sendo o instrumento do **depois**
da reunião: o laudo por marca, link privado, como o painel da Aurelia.

O console é local, roda na máquina de quem apresenta, e a varredura é de verdade.

## Não-objetivos

- Não é produto multiusuário: sem autenticação, sem deploy, sem TLS.
- Não substitui o CLI. O console **chama** o mesmo motor; qualquer divergência
  entre os dois é bug do console.
- Não é o laudo compartilhável.
- Não edita nem apaga relatório. Só lê o que a rodada gravou.

## Arquitetura

```
src/console/
  servidor.ts       HTTP + SSE. Escuta só em 127.0.0.1
  entrada.ts        validação de marca, oficiais, limite e slug — PURO
  varredura.ts      spawn do vigiar.ts em modo eventos → stream de progresso
  relatorios.ts     lê resultados/json/*.json, agrega com discovery/resumo.ts
  cruzamento.ts     grupos que atravessam marcas — PURO
  publico/
    index.html      uma página, sem build
    app.js          sem framework
    estilo.css
```

Três decisões de fronteira:

**O console não interpreta prosa.** `vigiar.ts` ganha `--eventos`, que troca o
relatório bonito por NDJSON — uma linha JSON por fase e por domínio julgado. Sem
isso o console teria de fazer parsing de texto formatado para humano, e cada
mudança de layout do relatório quebraria a demonstração silenciosamente.

**Reusa o agrupamento existente.** `discovery/resumo.ts` (`agrupar`, `conjuntos`)
já é puro e testado; o console não reimplementa nada disso. O único agrupamento
novo é entre marcas, e nasce como módulo puro pelo mesmo motivo que o
agrupamento por marca saiu do `vigiar.ts`: dentro do servidor não haveria como
testá-lo.

**Uma varredura por vez.** Não é limitação de implementação, é a lição do
`rdap.registro.br`: a fonte degrada em rajada, e duas varreduras concorrentes
produzem menos achado nas duas. Segunda requisição recebe 409 com a marca que
está rodando.

## Fluxo de dados

### Relatórios (leitura)

| rota | devolve |
|---|---|
| `GET /api/relatorios` | uma linha por marca: contadores de `agrupar`, idade da rodada, respostas RDAP degradadas |
| `GET /api/relatorio/:slug` | o JSON cru mais o agrupado e os conjuntos daquela marca |
| `GET /api/cruzamento` | grupos que atravessam marcas, com o veredito de conferência |

### Varredura (escrita)

| rota | faz |
|---|---|
| `POST /api/varredura` | valida `{marca, oficiais, limite}`, spawna, devolve `{id}` |
| `GET /api/varredura/:id/eventos` | SSE: `fase`, `dominio`, `resumo`, `erro`, `fim` |

Eventos do NDJSON, e cada um existe por uma razão de demonstração:

- `fase` — `candidatos` (quantos gerados), `dns` (quantos resolvidos de quantos
  testados), `julgando` (quantos a julgar). É o que transforma quatro minutos de
  espera em 800 → 33 acontecendo na tela.
- `dominio` — um por domínio julgado, com natureza, idade, titular e motivo. A
  lista cresce na frente do cliente.
- `resumo` — os contadores finais e o caminho do JSON gravado.
- `erro` — falha do processo, com as últimas linhas do stderr.
- `fim` — encerra o stream, com o código de saída.

Uma linha, para o formato não ficar ambíguo na implementação:

```json
{"t":"dominio","i":7,"de":33,"dominio":"marca-shop-exemplo.shop","natureza":"loja","ameaca":true,"usaMarca":true,"idadeDias":13,"titular":null,"motivo":"estrutura de comércio ativa (checkout, add-to-cart) e a página usa o nome \"Aurelia\""}
```

`t` é o tipo do evento e a única chave obrigatória em todos.

### A varredura do console grava JSON, e nunca sobrescreve

Toda varredura feita pelo console passa `--json` — demonstração também é rodada, e
rodada não registrada é a lacuna que custou três reinícios em 26/08. O nome do
arquivo carrega o instante (`<slug>-AAAAMMDD-HHMM.json`) em vez de só o slug,
porque varrer na frente do cliente uma marca já varrida sobrescreveria o
histórico dela.

Consequência para o leitor: `relatorios.ts` **identifica a marca pelo campo
`marca` de dentro do JSON, não pelo nome do arquivo**, e agrupa as rodadas da
mesma marca mostrando a mais recente com a contagem de quantas existem. Isso
mantém legíveis os 30 arquivos que já existem com o nome antigo (`<slug>.json`),
sem migração.

## O cruzamento entre marcas, e a honestidade que ele exige

É a tela que hoje não existe, e a que mais impressiona: um titular ou destino que
aparece em duas marcas diferentes. Medido sobre os 649 achados das 30 marcas,
produziu quatro grupos reais — e um quase-desastre que define a regra.

**O quase-desastre.** O grupo mais numeroso era *uma razão social que contém o nome de
uma das marcas* com 6 variações do nome da Petlove e 2 da Petz. Lido sem
conferência, é "seu concorrente agachou no seu nome". Só que
o domínio daquela razão social **redireciona para o site oficial da marca**: aquela razão social é a da própria marca, e aqueles 6 são a carteira defensiva dela própria.

Disso saem duas regras de desenho, e nenhuma é cosmética:

**1. Grupo sem conferência aparece marcado como tal.** `resultados/conferido.json`
mapeia chave do grupo → `{veredito, nota, quem, quando}`, mantido à mão. A tela
mostra `conferido` ou `não conferido — leia como pista, não como achado`. Sem
isso a tela é geradora de acusação.

**2. Impressão digital igual entre marcas é template, não operador.** O hash
`474f94d65b3a6e48` aparece em Cortez, Petlove e Vivara: é a página de parking da
Hostinger. A regra derivada: grupo cujos membros são todos `estacionado`,
`conteudo` ou `inacessivel` é **infraestrutura compartilhada**; grupo com pelo
menos um `loja` é **pista de operador**. A tela rotula os dois de forma diferente,
e `cruzamento.ts` devolve essa classificação em vez de deixá-la para o CSS.

**3. Vitrine de venda de domínio não é detentor.** `forsale.godaddy.com` aparece
em 66 domínios de 19 marcas, e `hugedomains.com` em 14 de 9. São marketplaces, não
operadores. `cruzamento.ts` mantém uma lista dessas hospedagens e as agrupa numa
categoria própria — "concentração de mercado de domínio" — em vez de na de
detentor único, porque 66 domínios da sua marca à venda **é** um achado, só não é
esse achado.

## Estados de falha

Cada um existe porque a alternativa é silêncio que se lê como sucesso — o defeito
que apareceu cinco vezes em 26/08.

| estado | comportamento |
|---|---|
| marca inválida | 400 com o motivo em português, campo destacado |
| varredura já rodando | 409 nomeando a marca em curso |
| processo morre | evento `erro` com fim do stderr, e a tela mostra falha — nunca conclusão |
| zero domínio ativo | resultado legítimo, exibido como tal, não como erro |
| RDAP degradado | aviso em destaque no resumo: resultado otimista por artefato da fonte |
| JSON ausente ou ilegível | a linha da marca aparece com o defeito nomeado, não é omitida da lista |
| JSON sem o campo `marca` | usa o nome do arquivo e marca a linha como origem duvidosa |

## Segurança

O console abre um servidor que executa processo a partir de campo de texto do
navegador. Três coisas obrigatórias:

- **Escuta em `127.0.0.1`**, nunca em `0.0.0.0`. Numa rede de cliente, o segundo
  significa dar execução de processo a quem estiver no mesmo Wi-Fi.
- **`spawn` com vetor de argumentos, sem shell.** Nada de template string com
  interpolação. É a diferença entre um campo de texto e uma linha de comando.
- **Validação de entrada em `entrada.ts`**, puro e testado: marca por lista de
  caracteres permitidos, cada oficial precisa parecer hostname, limite inteiro
  numa faixa, slug de relatório sem `/`, `.` ou `..` e resolvido dentro de
  `resultados/json`.

## Testes

Puro e testável primeiro; o servidor fica o mais fino possível.

**`entrada.ts`** — aceita "Pague Menos" e "L'Oréal"; recusa `; rm -rf /`,
`$(curl x)`, backtick, marca vazia, marca de 300 caracteres, oficial que não é
hostname, limite fora de faixa, slug com `../`.

**`cruzamento.ts`** — grupo de uma marca só não sai; grupo com dois `estacionado`
sai como infraestrutura; grupo com um `loja` sai como pista de operador;
`forsale.godaddy.com` sai como concentração de mercado, não como detentor;
conferência do `conferido.json` chega ao resultado; grupo sem entrada lá vem
marcado como não conferido.

**Parser de eventos** — NDJSON parcial (linha cortada no meio do chunk) não
derruba o stream; linha ilegível vira evento de erro em vez de exceção; evento sem
`t` é descartado com aviso, não tratado como `dominio`.

**`relatorios.ts`** — dois arquivos da mesma marca viram uma linha com a mais
recente e a contagem; arquivo com nome antigo (`<slug>.json`) e arquivo novo
(`<slug>-AAAAMMDD-HHMM.json`) da mesma marca agrupam juntos.

**Verificação manual, obrigatória antes de chamar pronto** — rodar o console,
varrer uma marca já varrida pelo CLI e conferir que os contadores batem número por
número. Console que discorda do CLI é bug do console.

## Ordem de construção

1. `entrada.ts` com testes — é o que impede o campo de texto de virar shell
2. `--eventos` no `vigiar.ts` com teste do formato
3. `cruzamento.ts` com testes — a tela que não existe hoje
4. `relatorios.ts` sobre `resumo.ts`
5. `servidor.ts` + rotas de leitura
6. SSE e `varredura.ts`
7. A página: relatórios primeiro, varredura ao vivo depois
8. Verificação manual contra o CLI

Os passos 1 a 4 são puros e cobrem a maior parte do risco. O 6 é o único com
processo e stream, e o 8 é o que autoriza chamar de pronto.

## Referências

- `README.md` — seções de vigilância de marca, e os cinco defeitos de 26/08
- `src/discovery/resumo.ts` — `agrupar` e `conjuntos`, reusados sem alteração
- `src/cli/vigiar.ts` — o motor que o console chama
- Painel da Aurelia (Artifact) — o formato do laudo por marca
