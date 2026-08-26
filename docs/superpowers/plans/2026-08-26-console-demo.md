# Console de demonstração — plano de implementação

> **Para quem executa:** use `superpowers:subagent-driven-development` (recomendado) ou `superpowers:executing-plans` para implementar tarefa por tarefa. Os passos usam caixa (`- [ ]`) para acompanhamento.

**Objetivo:** um console local que roda a vigilância de marca ao vivo na frente de um cliente e dá acesso aos relatórios já gravados, incluindo o cruzamento entre marcas.

**Arquitetura:** servidor `node:http` escutando só em `127.0.0.1`, sem passo de build, que reusa o motor existente. O `vigiar.ts` ganha um modo de saída NDJSON; o servidor o executa por `spawn` com vetor de argumentos e repassa os eventos ao navegador por SSE. Toda a lógica que dá para testar — validação de entrada, formato do evento, agrupamento entre marcas, leitura de relatório — vive em módulo puro; o servidor fica fino de propósito.

**Stack:** Node ≥ 22.6 com `--experimental-strip-types` (sem bundler, sem framework), `node:test` e `node:assert/strict`, HTML/CSS/JS sem dependência.

**Spec:** `docs/superpowers/specs/2026-08-26-console-demo-design.md` — leia antes da primeira tarefa. O plano argumenta a partir dela.

## Restrições globais

- **Node ≥ 22.6**, `type: module`, sem passo de build. Todo import de arquivo local usa extensão `.ts` explícita (`from '../discovery/resumo.ts'`), como o resto do repositório.
- **Este repositório não está sob git.** Nenhuma tarefa faz commit. O portão de cada tarefa é `npm test` e `npm run typecheck` verdes.
- **Nomes e comentários em português**, seguindo o código existente. Comentário explica *por que*, não *o que*.
- **O servidor escuta em `127.0.0.1` e nunca em `0.0.0.0`.** Numa rede de cliente, o segundo dá execução de processo a quem estiver no mesmo Wi-Fi.
- **`spawn` sempre com vetor de argumentos, nunca com shell** e nunca com template string interpolada.
- **Nenhum estado de falha vira silêncio.** Toda tarefa que lê arquivo, processo ou rede precisa transformar falha em valor visível na tela — a lição registrada no README após cinco defeitos do mesmo tipo em 26/08/2026.
- **Não reimplementar agrupamento.** `agrupar` e `conjuntos` vêm de `src/discovery/resumo.ts` sem alteração.

---

## Estrutura de arquivos

| arquivo | responsabilidade |
|---|---|
| `src/console/entrada.ts` | validar marca, oficiais, limite e slug. Puro. É o que impede o campo de texto do navegador de virar execução de comando |
| `src/console/eventos.ts` | o formato de fio: construtores dos eventos NDJSON e o parser incremental. Um módulo dono das duas pontas |
| `src/console/cruzamento.ts` | grupos que atravessam marcas, com tipo (operador / infraestrutura / mercado) e veredito de conferência. Puro |
| `src/console/relatorios.ts` | interpretar um JSON de rodada e listar marcas a partir de vários. Parte pura separada da leitura de disco |
| `src/console/varredura.ts` | `spawn` do `vigiar.ts` em modo eventos, fila de um por vez |
| `src/console/servidor.ts` | rotas HTTP e SSE. Fino |
| `src/console/publico/index.html` | a página: duas telas |
| `src/console/publico/estilo.css` | estilo |
| `src/console/publico/app.js` | busca as rotas, desenha, escuta o SSE |
| `src/cli/vigiar.ts` (modificar) | ganha `--eventos` |
| `package.json` (modificar) | ganha o script `console` |
| `test/entrada.test.ts`, `test/eventos.test.ts`, `test/cruzamento.test.ts`, `test/relatorios.test.ts` | as suítes das partes puras |

---

## Tarefa 1: validação de entrada

O console executa processo a partir de campo de texto. Esta tarefa vem primeiro porque é a que impede isso de ser uma vulnerabilidade.

**Arquivos:**
- Criar: `src/console/entrada.ts`
- Criar: `test/entrada.test.ts`

**Interfaces:**
- Consome: nada.
- Produz: `type Validacao<T>`, `interface EntradaVarredura { marca: string; oficiais: string[]; limite: number }`, `validarVarredura(bruto: unknown): Validacao<EntradaVarredura>`, `validarSlug(bruto: unknown): Validacao<string>`.

- [ ] **Passo 1: escrever o teste que falha**

```ts
// test/entrada.test.ts
/**
 * O console executa processo a partir de campo de texto do navegador. Sem esta
 * validação, "marca" é uma linha de comando com outro nome.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { validarSlug, validarVarredura } from '../src/console/entrada.ts';

const base = { marca: 'Aurelia', oficiais: 'aurelia.com.br,aurelia.com', limite: 800 };

describe('validarVarredura', () => {
  it('aceita marca com acento, espaço e apóstrofo', () => {
    for (const marca of ['Aurelia', 'Pague Menos', "L'Oréal", 'Tok & Stok', 'C&A']) {
      const r = validarVarredura({ ...base, marca });
      assert.equal(r.ok, true, `recusou ${marca}`);
    }
  });

  it('separa a lista de oficiais e normaliza para minúsculas', () => {
    const r = validarVarredura({ ...base, oficiais: ' Aurelia.COM.br , aurelia.com ' });
    assert.equal(r.ok, true);
    assert.deepEqual(r.ok && r.valor.oficiais, ['aurelia.com.br', 'aurelia.com']);
  });

  it('recusa metacaractere de shell na marca', () => {
    for (const marca of ['; rm -rf /', '$(curl x)', '`id`', 'a | b', 'a && b', 'x > y']) {
      const r = validarVarredura({ ...base, marca });
      assert.equal(r.ok, false, `aceitou ${marca}`);
      assert.equal(r.ok === false && r.campo, 'marca');
    }
  });

  it('recusa marca vazia, curta demais e longa demais', () => {
    assert.equal(validarVarredura({ ...base, marca: '   ' }).ok, false);
    assert.equal(validarVarredura({ ...base, marca: 'a' }).ok, false);
    assert.equal(validarVarredura({ ...base, marca: 'a'.repeat(61) }).ok, false);
  });

  it('exige pelo menos um oficial, e que cada um pareça hostname', () => {
    assert.equal(validarVarredura({ ...base, oficiais: '' }).ok, false);
    assert.equal(validarVarredura({ ...base, oficiais: 'não é host' }).ok, false);
    assert.equal(validarVarredura({ ...base, oficiais: 'semponto' }).ok, false);
    const r = validarVarredura({ ...base, oficiais: 'ok.com,-ruim.com' });
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.campo, 'oficiais');
  });

  it('limite fora da faixa é recusado, ausente vira 800', () => {
    assert.equal(validarVarredura({ ...base, limite: 10 }).ok, false);
    assert.equal(validarVarredura({ ...base, limite: 5000 }).ok, false);
    assert.equal(validarVarredura({ ...base, limite: 1.5 }).ok, false);
    const r = validarVarredura({ marca: base.marca, oficiais: base.oficiais });
    assert.equal(r.ok && r.valor.limite, 800);
  });

  it('corpo que não é objeto é recusado sem exceção', () => {
    for (const bruto of [null, undefined, 'texto', 42, []]) {
      assert.equal(validarVarredura(bruto).ok, false);
    }
  });
});

describe('validarSlug', () => {
  it('aceita slug simples e slug com instante', () => {
    assert.equal(validarSlug('aurelia').ok, true);
    assert.equal(validarSlug('pague-menos-20260826-1604').ok, true);
  });

  it('recusa travessia de caminho e separador', () => {
    for (const s of ['../segredo', 'a/b', './x', '..', 'x.json', 'A-MAIUSCULO', '']) {
      assert.equal(validarSlug(s).ok, false, `aceitou ${s}`);
    }
  });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npm test -- --test-name-pattern="validar"`
Esperado: falha de importação — `does not provide an export named 'validarVarredura'`.

- [ ] **Passo 3: implementar o mínimo**

```ts
// src/console/entrada.ts
/**
 * A fronteira entre o campo de texto do navegador e o `spawn`.
 *
 * O console executa um processo com o que o usuário digitou. Duas defesas em
 * camada: aqui, uma lista de caracteres permitidos; no `varredura.ts`, `spawn`
 * com vetor de argumentos e sem shell. Qualquer uma sozinha seria suficiente na
 * teoria, e é justamente por isso que existem as duas.
 */

export type Validacao<T> =
  | { ok: true; valor: T }
  | { ok: false; motivo: string; campo: string };

export interface EntradaVarredura {
  marca: string;
  oficiais: string[];
  limite: number;
}

/** Letra (com acento), dígito, espaço e a pontuação que aparece em nome de marca. */
const MARCA_PERMITIDA = /^[\p{L}\p{N} .&'-]{2,60}$/u;

/** Rótulos alfanuméricos separados por ponto, com hífen no meio. Pelo menos um ponto. */
const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Minúsculas, dígito e hífen. Sem ponto e sem barra — é o que barra travessia. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

const LIMITE_MIN = 50;
const LIMITE_MAX = 2000;
const LIMITE_PADRAO = 800;

const recusa = (campo: string, motivo: string): Validacao<never> => ({ ok: false, campo, motivo });

export function validarVarredura(bruto: unknown): Validacao<EntradaVarredura> {
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    return recusa('corpo', 'o corpo da requisição precisa ser um objeto JSON');
  }
  const b = bruto as Record<string, unknown>;

  const marca = typeof b.marca === 'string' ? b.marca.trim() : '';
  if (!MARCA_PERMITIDA.test(marca)) {
    return recusa(
      'marca',
      'a marca aceita letras, números, espaço e . & \' - com 2 a 60 caracteres',
    );
  }

  const cru = typeof b.oficiais === 'string' ? b.oficiais.split(',') : b.oficiais;
  if (!Array.isArray(cru)) return recusa('oficiais', 'informe ao menos um domínio oficial');
  const oficiais = cru
    .map((o) => (typeof o === 'string' ? o.trim().toLowerCase() : ''))
    .filter((o) => o.length > 0);
  if (oficiais.length === 0) {
    // Sem oficiais, o primeiro alerta seria sobre o site da própria marca — o
    // `vigiar` já recusa por isso, e o console recusa antes de gastar o processo.
    return recusa('oficiais', 'informe ao menos um domínio oficial');
  }
  const ruim = oficiais.find((o) => o.length < 4 || o.length > 253 || !HOSTNAME.test(o));
  if (ruim !== undefined) return recusa('oficiais', `"${ruim}" não parece um domínio`);

  const limite = b.limite === undefined ? LIMITE_PADRAO : b.limite;
  if (typeof limite !== 'number' || !Number.isInteger(limite) || limite < LIMITE_MIN || limite > LIMITE_MAX) {
    return recusa('limite', `o limite precisa ser inteiro entre ${LIMITE_MIN} e ${LIMITE_MAX}`);
  }

  return { ok: true, valor: { marca, oficiais, limite } };
}

export function validarSlug(bruto: unknown): Validacao<string> {
  const slug = typeof bruto === 'string' ? bruto : '';
  if (!SLUG.test(slug)) {
    return recusa('slug', 'identificador de relatório inválido');
  }
  return { ok: true, valor: slug };
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npm test -- --test-name-pattern="validar"` e depois `npm test`
Esperado: as novas passam e as 281 existentes seguem passando.

- [ ] **Passo 5: portão**

Rode: `npm run typecheck`
Esperado: sem saída de erro. Sem commit — o repositório não está sob git.

---

## Tarefa 2: o formato de fio

**Arquivos:**
- Criar: `src/console/eventos.ts`
- Criar: `test/eventos.test.ts`

**Interfaces:**
- Consome: nada.
- Produz: `type Evento`, `eventoFase(fase, n, de)`, `eventoDominio(i, de, dados)`, `eventoResumo(contadores, arquivoJson)`, `eventoErro(motivo)`, `eventoFim(codigo)`, `criarParser(): { consumir(texto: string): Evento[]; resto(): string }`.

- [ ] **Passo 1: escrever o teste que falha**

```ts
// test/eventos.test.ts
/**
 * Um módulo dono das duas pontas do fio: o `vigiar` constrói, o servidor lê.
 *
 * Existe porque a alternativa era o console fazer parsing do relatório bonito —
 * e aí toda mudança de layout do texto quebraria a demonstração em silêncio, na
 * frente do cliente.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { criarParser, eventoDominio, eventoFase, eventoFim } from '../src/console/eventos.ts';

describe('construtores de evento', () => {
  it('todo evento carrega o tipo em `t`', () => {
    assert.equal(eventoFase('dns', 33, 800).t, 'fase');
    assert.equal(eventoFim(0).t, 'fim');
  });

  it('o evento de domínio leva posição, natureza e motivo', () => {
    const e = eventoDominio(7, 33, {
      dominio: 'marca-shop-exemplo.shop',
      natureza: 'loja',
      ameaca: true,
      usaMarca: true,
      idadeDias: 13,
      titular: undefined,
      motivo: 'estrutura de comércio ativa',
    });
    assert.equal(e.t, 'dominio');
    assert.equal(e.i, 7);
    assert.equal(e.de, 33);
    assert.equal(e.dominio, 'marca-shop-exemplo.shop');
    assert.equal(e.ameaca, true);
    assert.equal(e.titular, null, 'titular ausente vai como null, não como undefined');
  });
});

describe('criarParser', () => {
  it('lê uma linha completa', () => {
    const p = criarParser();
    const r = p.consumir(JSON.stringify(eventoFase('dns', 33, 800)) + '\n');
    assert.equal(r.length, 1);
    assert.equal(r[0]!.t, 'fase');
  });

  it('junta linha cortada entre dois pedaços', () => {
    // O caso que derruba parser ingênuo: o chunk do stdout não respeita linha.
    const p = criarParser();
    const linha = JSON.stringify(eventoFase('dns', 33, 800)) + '\n';
    const corte = Math.floor(linha.length / 2);
    assert.deepEqual(p.consumir(linha.slice(0, corte)), []);
    const r = p.consumir(linha.slice(corte));
    assert.equal(r.length, 1);
    assert.equal(r[0]!.t, 'fase');
  });

  it('lê várias linhas de um pedaço só', () => {
    const p = criarParser();
    const texto = [eventoFase('dns', 1, 2), eventoFim(0)].map((e) => JSON.stringify(e)).join('\n') + '\n';
    assert.deepEqual(p.consumir(texto).map((e) => e.t), ['fase', 'fim']);
  });

  it('linha ilegível vira evento de erro, não exceção', () => {
    const p = criarParser();
    const r = p.consumir('isto não é json\n');
    assert.equal(r.length, 1);
    assert.equal(r[0]!.t, 'erro');
    assert.match(String((r[0] as { motivo: string }).motivo), /ileg[íi]vel/i);
  });

  it('evento sem `t` é descartado, nunca tratado como domínio', () => {
    const p = criarParser();
    const r = p.consumir('{"dominio":"x.com"}\n');
    assert.deepEqual(r, []);
  });

  it('linha vazia é ignorada', () => {
    const p = criarParser();
    assert.deepEqual(p.consumir('\n\n'), []);
  });

  it('resto() expõe o que ficou no meio da linha', () => {
    const p = criarParser();
    p.consumir('{"t":"fa');
    assert.equal(p.resto(), '{"t":"fa');
  });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npm test -- --test-name-pattern="parser|construtores de evento"`
Esperado: falha de importação — o módulo não existe.

- [ ] **Passo 3: implementar o mínimo**

```ts
// src/console/eventos.ts
/**
 * O formato de fio entre o `vigiar` e o console — construído de um lado, lido do
 * outro, definido num lugar só.
 *
 * NDJSON, e não o relatório em texto, porque o console teria de fazer parsing de
 * prosa formatada para humano: qualquer ajuste de layout do relatório quebraria a
 * demonstração sem erro nenhum, na frente do cliente.
 */

export interface DadosDominio {
  dominio: string;
  natureza: string;
  ameaca: boolean;
  usaMarca: boolean;
  idadeDias?: number;
  titular?: string;
  motivo: string;
}

export type Evento =
  | { t: 'fase'; fase: string; n: number; de: number }
  | ({ t: 'dominio'; i: number; de: number } & Omit<DadosDominio, 'idadeDias' | 'titular'> & {
      idadeDias: number | null;
      titular: string | null;
    })
  | { t: 'resumo'; contadores: Record<string, number>; arquivoJson: string | null }
  | { t: 'erro'; motivo: string }
  | { t: 'fim'; codigo: number };

export const eventoFase = (fase: string, n: number, de: number): Evento => ({ t: 'fase', fase, n, de });

export const eventoDominio = (i: number, de: number, d: DadosDominio): Extract<Evento, { t: 'dominio' }> => ({
  t: 'dominio',
  i,
  de,
  dominio: d.dominio,
  natureza: d.natureza,
  ameaca: d.ameaca,
  usaMarca: d.usaMarca,
  // `undefined` desaparece no JSON.stringify e o outro lado não distingue
  // "não sei" de "não veio a chave". `null` atravessa o fio.
  idadeDias: d.idadeDias ?? null,
  titular: d.titular ?? null,
  motivo: d.motivo,
});

export const eventoResumo = (
  contadores: Record<string, number>,
  arquivoJson: string | null,
): Evento => ({ t: 'resumo', contadores, arquivoJson });

export const eventoErro = (motivo: string): Evento => ({ t: 'erro', motivo });

export const eventoFim = (codigo: number): Evento => ({ t: 'fim', codigo });

const TIPOS = new Set(['fase', 'dominio', 'resumo', 'erro', 'fim']);

export function criarParser(): { consumir(texto: string): Evento[]; resto(): string } {
  let buffer = '';
  return {
    consumir(texto: string): Evento[] {
      buffer += texto;
      const partes = buffer.split('\n');
      // A última parte pode ser uma linha incompleta: fica para o próximo pedaço.
      buffer = partes.pop() ?? '';
      const saida: Evento[] = [];
      for (const linha of partes) {
        const limpa = linha.trim();
        if (!limpa) continue;
        let obj: unknown;
        try {
          obj = JSON.parse(limpa);
        } catch {
          saida.push(eventoErro(`linha ilegível do processo: ${limpa.slice(0, 120)}`));
          continue;
        }
        // Sem `t` conhecido, descarta. Adivinhar o tipo seria inventar evento.
        if (typeof obj === 'object' && obj !== null && TIPOS.has(String((obj as { t?: unknown }).t))) {
          saida.push(obj as Evento);
        }
      }
      return saida;
    },
    resto: () => buffer,
  };
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npm test`
Esperado: tudo verde.

- [ ] **Passo 5: portão**

Rode: `npm run typecheck`

---

## Tarefa 3: `--eventos` no `vigiar.ts`

**Arquivos:**
- Modificar: `src/cli/vigiar.ts`
- Modificar: `package.json` (script `console` entra na Tarefa 6; aqui não muda)

**Interfaces:**
- Consome: `src/console/eventos.ts` da Tarefa 2.
- Produz: comportamento de CLI — `npm run vigiar -- "Marca" --oficiais x.com --eventos` escreve NDJSON em stdout e nada de relatório.

- [ ] **Passo 1: ler o arquivo e localizar os pontos**

Abra `src/cli/vigiar.ts`. Os quatro pontos que emitem evento:
1. depois de `gerarCandidatos` — fase `candidatos`
2. depois do laço de DNS — fase `dns`
3. dentro do laço de julgamento, depois de `achados.push(...)` — um `dominio` por volta
4. no fim, junto do `gravarJson` — `resumo` e `fim`

- [ ] **Passo 2: silenciar o relatório em modo eventos**

O relatório usa `console.log` em cerca de quarenta lugares. Troque **todas** as chamadas `console.log(` de `src/cli/vigiar.ts` por `fala(`, e defina no topo, logo depois da leitura das opções:

```ts
/**
 * Modo de saída para máquina.
 *
 * Com `--eventos`, o stdout carrega NDJSON e nada mais: o console lê evento, não
 * prosa. O relatório bonito continua sendo o padrão, porque é ele que uma pessoa
 * lê no terminal.
 */
const modoEventos = args.includes('--eventos');
const fala = (...partes: unknown[]): void => {
  if (!modoEventos) console.log(...partes);
};
const emitir = (e: Evento): void => {
  if (modoEventos) process.stdout.write(JSON.stringify(e) + '\n');
};
```

Com o import: `import { eventoDominio, eventoFase, eventoFim, eventoResumo, type Evento } from '../console/eventos.ts';`

Cuidado com dois detalhes: `console.error` das validações de uso **não** muda (erro de uso vai para stderr nos dois modos), e a função interna `linha()` também usa `console.log` — ela passa a usar `fala`.

- [ ] **Passo 3: emitir os eventos**

Depois de `gerarCandidatos`:

```ts
emitir(eventoFase('candidatos', candidatos.length, candidatos.length));
```

Depois do laço de DNS, junto do `console.log` que reporta os vivos:

```ts
emitir(eventoFase('dns', vivos.length, candidatos.length));
```

Antes do laço de julgamento:

```ts
emitir(eventoFase('julgando', 0, vivos.length));
```

Dentro do laço, imediatamente depois de `const u = achados.at(-1)!;`:

```ts
emitir(
  eventoDominio(i + 1, vivos.length, {
    dominio: u.dominio,
    natureza: u.natureza,
    ameaca: u.ameaca,
    usaMarca: u.usaMarca,
    idadeDias: u.idadeDias,
    titular: u.titular,
    motivo: u.motivo,
  }),
);
```

No caminho de zero domínios ativos, antes do `process.exit(0)` e depois do `gravarJson([], 0)`:

```ts
emitir(eventoResumo({ candidatos: candidatos.length, vivos: 0 }, caminhoJson ?? null));
emitir(eventoFim(0));
```

No fim do arquivo, depois de `gravarJson(achados, degradados)`:

```ts
emitir(
  eventoResumo(
    {
      candidatos: candidatos.length,
      vivos: vivos.length,
      imitando: lojas.length,
      homonimos: homonimos.length,
      retidos: parados.length,
      redirecionam: redirecionam.length,
      defensivos: defensivos.length,
      conjuntos: conjuntos.length,
      inacessiveis: inacessiveis.length,
      degradadas: degradados,
    },
    caminhoJson ?? null,
  ),
);
emitir(eventoFim(0));
```

- [ ] **Passo 4: verificar à mão**

Rode: `npm run vigiar -- "Camicado" --oficiais camicado.com.br --limite 120 --eventos`

Esperado: só linhas JSON, uma por linha, começando por `{"t":"fase","fase":"candidatos"...}` e terminando em `{"t":"fim","codigo":0}`. Nenhuma linha de relatório. Confira que é NDJSON válido:

```bash
npm run vigiar -- "Camicado" --oficiais camicado.com.br --limite 120 --eventos \
  | while read -r l; do echo "$l" | python3 -c 'import json,sys; json.loads(sys.stdin.read())' || echo "INVÁLIDA: $l"; done
```

Esperado: nenhuma linha `INVÁLIDA`.

Depois rode **sem** `--eventos` e confirme que o relatório voltou igual ao de antes.

- [ ] **Passo 5: portão**

Rode: `npm test` e `npm run typecheck`
Esperado: as 281 seguem passando — nenhum teste existente toca o `vigiar.ts`, e é isso que se está confirmando.

---

## Tarefa 4: cruzamento entre marcas

**Arquivos:**
- Criar: `src/console/cruzamento.ts`
- Criar: `test/cruzamento.test.ts`

**Interfaces:**
- Consome: nada dos módulos novos; só tipos próprios.
- Produz: `interface MembroCruzado`, `interface Conferencia`, `type TipoDeGrupo = 'operador' | 'infraestrutura' | 'mercado'`, `interface GrupoEntreMarcas`, `interface RodadaParaCruzar { marca: string; achados: AchadoParaCruzar[] }`, `cruzar(rodadas, conferido): GrupoEntreMarcas[]`.

- [ ] **Passo 1: escrever o teste que falha**

```ts
// test/cruzamento.test.ts
/**
 * O mesmo detentor aparecendo em duas marcas diferentes.
 *
 * É a tela mais impressionante do console e a mais perigosa. Medida sobre os 649
 * achados das 30 marcas, ela produziu quatro grupos reais — e um quase-desastre:
 * o grupo maior era *Razão Social Exemplo LTDA* com 6
 * variações do nome da Petlove, e `razao-social-exemplo.com.br` redireciona para
 * `petlove.com.br`. Petsupermarket É a razão social da Petlove: aqueles 6 são a
 * carteira defensiva dela própria, não concorrente agachado no nome.
 *
 * Daí as três regras testadas aqui: grupo sem conferência sai marcado como
 * pista; grupo só de páginas paradas é infraestrutura compartilhada e não
 * operador; e vitrine de venda de domínio é mercado, não detentor.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cruzar, type RodadaParaCruzar } from '../src/console/cruzamento.ts';

const achado = (p: Partial<{ dominio: string; natureza: string; titular: string; destino: string; hash: string; idadeDias: number }>) => ({
  dominio: 'x.com',
  natureza: 'conteudo',
  ...p,
});

describe('cruzar', () => {
  it('titular em duas marcas vira grupo; em uma só, não', () => {
    const rodadas: RodadaParaCruzar[] = [
      { marca: 'Cobasi', achados: [achado({ dominio: 'cobasi-exemplo.com.br', titular: 'Registrante Exemplo' })] },
      { marca: 'Cortez', achados: [achado({ dominio: 'ortez-exemplo.com.br', titular: 'Registrante Exemplo' })] },
      { marca: 'Petz', achados: [achado({ dominio: 'petz.link', titular: 'Sozinho LTDA' })] },
    ];
    const g = cruzar(rodadas, {});
    assert.equal(g.length, 1);
    assert.equal(g[0]!.sinal, 'titular');
    assert.deepEqual(g[0]!.marcas, ['Cobasi', 'Cortez']);
  });

  it('grupo só de páginas paradas é infraestrutura, não operador', () => {
    const g = cruzar(
      [
        { marca: 'Cortez', achados: [achado({ dominio: 'a.online', natureza: 'estacionado', hash: 'h1' })] },
        { marca: 'Vivara', achados: [achado({ dominio: 'b.shop', natureza: 'estacionado', hash: 'h1' })] },
      ],
      {},
    );
    assert.equal(g.length, 1);
    assert.equal(g[0]!.tipo, 'infraestrutura');
  });

  it('um membro que é loja faz o grupo virar pista de operador', () => {
    const g = cruzar(
      [
        { marca: 'Cortez', achados: [achado({ dominio: 'a.shop', natureza: 'loja', hash: 'h9' })] },
        { marca: 'Vivara', achados: [achado({ dominio: 'b.shop', natureza: 'estacionado', hash: 'h9' })] },
      ],
      {},
    );
    assert.equal(g[0]!.tipo, 'operador');
  });

  it('vitrine de venda de domínio é mercado, não detentor', () => {
    const g = cruzar(
      [
        { marca: 'Amaro', achados: [achado({ dominio: 'belmonte.xyz', natureza: 'redireciona', destino: 'forsale.godaddy.com' })] },
        { marca: 'Avon', achados: [achado({ dominio: 'avonsale.com', natureza: 'redireciona', destino: 'forsale.godaddy.com' })] },
      ],
      {},
    );
    assert.equal(g.length, 1);
    assert.equal(g[0]!.tipo, 'mercado');
    assert.equal(g[0]!.sinal, 'destino');
  });

  it('sem entrada de conferência, o grupo sai marcado como não conferido', () => {
    const g = cruzar(
      [
        { marca: 'A', achados: [achado({ titular: 'Alguém LTDA' })] },
        { marca: 'B', achados: [achado({ titular: 'Alguém LTDA' })] },
      ],
      {},
    );
    assert.equal(g[0]!.conferencia, undefined);
  });

  it('a conferência gravada chega ao grupo', () => {
    const conferido = {
      'titular:Razão Social Exemplo LTDA': {
        veredito: 'carteira própria',
        nota: 'razao-social-exemplo.com.br redireciona para petlove.com.br — é a razão social da Petlove',
        quem: 'Anderson',
        quando: '2026-08-26',
      },
    };
    const g = cruzar(
      [
        { marca: 'Petlove', achados: [achado({ titular: 'Razão Social Exemplo LTDA' })] },
        { marca: 'Petz', achados: [achado({ titular: 'Razão Social Exemplo LTDA' })] },
      ],
      conferido,
    );
    assert.equal(g[0]!.conferencia?.veredito, 'carteira própria');
  });

  it('titular placeholder de privacidade não agrupa', () => {
    const g = cruzar(
      [
        { marca: 'A', achados: [achado({ titular: 'REDACTED FOR PRIVACY' })] },
        { marca: 'B', achados: [achado({ titular: 'REDACTED FOR PRIVACY' })] },
      ],
      {},
    );
    assert.deepEqual(g, []);
  });

  it('ordena por número de marcas e depois por número de domínios', () => {
    const g = cruzar(
      [
        { marca: 'A', achados: [achado({ titular: 'Dois LTDA' }), achado({ dominio: 'y.com', titular: 'Dois LTDA' })] },
        { marca: 'B', achados: [achado({ titular: 'Dois LTDA' }), achado({ dominio: 'z.com', titular: 'Tres LTDA' })] },
        { marca: 'C', achados: [achado({ titular: 'Tres LTDA' })] },
        { marca: 'D', achados: [achado({ titular: 'Tres LTDA' })] },
      ],
      {},
    );
    assert.deepEqual(g.map((x) => x.chave), ['Tres LTDA', 'Dois LTDA']);
  });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npm test -- --test-name-pattern="cruzar"`
Esperado: falha de importação.

- [ ] **Passo 3: implementar o mínimo**

```ts
// src/console/cruzamento.ts
/**
 * O mesmo detentor em duas marcas diferentes.
 *
 * A tela mais impressionante do console, e a mais perigosa. O grupo maior da
 * medição inicial era *Razão Social Exemplo LTDA*, com 6
 * variações do nome da Petlove — e `razao-social-exemplo.com.br` redireciona para
 * `petlove.com.br`, porque aquela razão social é a da própria marca. Lido sem
 * conferência, o grupo dizia "seu concorrente agachou no seu nome" sobre a
 * carteira defensiva da própria cliente.
 *
 * Por isso este módulo devolve, junto de cada grupo, o que ele NÃO é: o tipo
 * (operador, infraestrutura ou mercado) e a conferência humana, quando existe.
 * Classificação fica aqui, testada, e não no CSS.
 */

export interface AchadoParaCruzar {
  dominio: string;
  natureza: string;
  titular?: string;
  destino?: string;
  hash?: string;
  idadeDias?: number;
}

export interface RodadaParaCruzar {
  marca: string;
  achados: AchadoParaCruzar[];
}

export interface MembroCruzado {
  marca: string;
  dominio: string;
  natureza: string;
  idadeDias?: number;
}

export interface Conferencia {
  veredito: string;
  nota: string;
  quem: string;
  quando: string;
}

/**
 * `operador` — pelo menos um membro vende; é pista de gente, não de hospedagem.
 * `infraestrutura` — todos parados; o que se repete é o template do provedor.
 * `mercado` — o destino é uma vitrine de venda de domínio, que não é detentor.
 */
export type TipoDeGrupo = 'operador' | 'infraestrutura' | 'mercado';

export interface GrupoEntreMarcas {
  sinal: 'titular' | 'destino' | 'impressao';
  chave: string;
  tipo: TipoDeGrupo;
  marcas: string[];
  membros: MembroCruzado[];
  conferencia?: Conferencia;
}

/**
 * Vitrines de venda e estacionamento de domínio.
 *
 * `forsale.godaddy.com` apareceu em 66 domínios de 19 marcas na primeira medição,
 * e `hugedomains.com` em 14 de 9. Não são operadores: são o mercado. Contá-los
 * como detentor único afogaria os grupos que importam — e 66 domínios da sua
 * marca à venda continua sendo um achado, só não é esse achado.
 */
const MERCADOS = new Set([
  'forsale.godaddy.com', 'hugedomains.com', 'dan.com', 'afternic.com', 'sedo.com',
  'above.com', 'domainmarket.com', 'undeveloped.com', 'bodis.com', 'parkingcrew.net',
  'sedoparking.com', 'cashparking.com',
]);

/** Mesma guarda do `resumo.ts`: placeholder de privacidade não é titular. */
const PLACEHOLDER_TITULAR =
  /redacted|privacy|privac|gdpr|masked|withheld|not disclosed|data protected|whois ?guard|domains? by proxy|proxy service/i;

const PARADAS = new Set(['estacionado', 'conteudo', 'inacessivel', 'redireciona', 'redireciona_para_oficial']);

export function cruzar(
  rodadas: readonly RodadaParaCruzar[],
  conferido: Record<string, Conferencia>,
): GrupoEntreMarcas[] {
  type Bruto = { membros: MembroCruzado[]; naturezas: Set<string> };
  const mapas: Record<GrupoEntreMarcas['sinal'], Map<string, Bruto>> = {
    titular: new Map(),
    destino: new Map(),
    impressao: new Map(),
  };

  const chaveDe = (a: AchadoParaCruzar): Partial<Record<GrupoEntreMarcas['sinal'], string>> => {
    const titular = a.titular?.trim();
    return {
      titular: titular && !PLACEHOLDER_TITULAR.test(titular) ? titular : undefined,
      destino: a.destino?.trim() || undefined,
      impressao: a.hash?.trim() || undefined,
    };
  };

  for (const rodada of rodadas) {
    for (const a of rodada.achados) {
      const chaves = chaveDe(a);
      for (const sinal of ['titular', 'destino', 'impressao'] as const) {
        const chave = chaves[sinal];
        if (!chave) continue;
        const mapa = mapas[sinal];
        const atual = mapa.get(chave) ?? { membros: [], naturezas: new Set<string>() };
        atual.membros.push({
          marca: rodada.marca,
          dominio: a.dominio,
          natureza: a.natureza,
          idadeDias: a.idadeDias,
        });
        atual.naturezas.add(a.natureza);
        mapa.set(chave, atual);
      }
    }
  }

  const grupos: GrupoEntreMarcas[] = [];
  for (const sinal of ['titular', 'destino', 'impressao'] as const) {
    for (const [chave, bruto] of mapas[sinal]) {
      const marcas = [...new Set(bruto.membros.map((m) => m.marca))];
      // Um sinal dentro de uma marca só já é tratado por `conjuntos()` no
      // relatório daquela marca. Aqui só interessa o que atravessa.
      if (marcas.length < 2) continue;

      const tipo: TipoDeGrupo =
        sinal === 'destino' && MERCADOS.has(chave.toLowerCase())
          ? 'mercado'
          : [...bruto.naturezas].some((n) => !PARADAS.has(n))
            ? 'operador'
            : 'infraestrutura';

      grupos.push({
        sinal,
        chave,
        tipo,
        marcas,
        membros: bruto.membros,
        conferencia: conferido[`${sinal}:${chave}`],
      });
    }
  }

  return grupos.sort(
    (a, b) => b.marcas.length - a.marcas.length || b.membros.length - a.membros.length,
  );
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npm test`
Esperado: tudo verde.

- [ ] **Passo 5: verificar contra o dado real**

Rode:

```bash
node --experimental-strip-types --no-warnings -e '
import { readFileSync, readdirSync } from "node:fs";
import { cruzar } from "./src/console/cruzamento.ts";
const dir = "resultados/json";
const rodadas = readdirSync(dir).map((f) => {
  const d = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
  return { marca: d.marca, achados: d.achados.map((a) => ({ dominio: a.dominio, natureza: a.natureza, titular: a.titular, destino: a.destino, hash: a.impressao?.hash, idadeDias: a.idadeDias })) };
});
for (const g of cruzar(rodadas, {}).slice(0, 8)) {
  console.log(`${g.tipo.padEnd(15)} ${g.sinal.padEnd(10)} ${g.marcas.length} marcas ${g.membros.length} domínios  ${g.chave.slice(0, 50)}`);
}'
```

Esperado: `forsale.godaddy.com` sai como `mercado`; *Registrante Exemplo* e *Petsupermarket…* saem como grupos de `titular`; o hash `474f94d65b3a6e48` sai como `infraestrutura`. Se algum grupo de `impressao` sair como `operador`, abra os domínios dele à mão antes de seguir — é achado novo ou é bug, e as duas coisas precisam de olho.

- [ ] **Passo 6: portão**

Rode: `npm run typecheck`

---

## Tarefa 5: leitura de relatórios

**Arquivos:**
- Criar: `src/console/relatorios.ts`
- Criar: `test/relatorios.test.ts`

**Interfaces:**
- Consome: `agrupar` e `conjuntos` de `src/discovery/resumo.ts`; `cruzar` da Tarefa 4.
- Produz: `interface RodadaLida`, `interpretarRodada(arquivo: string, texto: string): RodadaLida`, `listar(rodadas: readonly RodadaLida[]): LinhaDeMarca[]`, `lerRodadas(dir: string): RodadaLida[]`, `slugDe(marca: string): string`.

- [ ] **Passo 1: escrever o teste que falha**

```ts
// test/relatorios.test.ts
/**
 * A leitura precisa sobreviver a arquivo defeituoso sem esconder a marca.
 *
 * Duas coisas se decidem aqui. A primeira: a marca é identificada pelo campo
 * `marca` de DENTRO do JSON, não pelo nome do arquivo — é o que deixa conviverem
 * os 30 arquivos antigos (`aurelia.json`) com os que o console vai gravar
 * (`aurelia-20260826-1604.json`), sem migração. A segunda: arquivo ilegível
 * aparece na lista com o defeito nomeado, nunca omitido — omissão silenciosa foi
 * o defeito que apareceu cinco vezes em 26/08/2026.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { interpretarRodada, listar, slugDe } from '../src/console/relatorios.ts';

const rodada = (marca: string, rodadaEm: string, achados: unknown[] = []) =>
  JSON.stringify({
    marca,
    oficiais: ['x.com'],
    rodadaEm,
    candidatosGerados: 800,
    ativosEmDns: achados.length,
    respostasRdapDegradadas: 0,
    achados,
  });

describe('interpretarRodada', () => {
  it('lê os campos e não inventa defeito', () => {
    const r = interpretarRodada('aurelia.json', rodada('Aurelia', '2026-08-26T16:03:58.739Z'));
    assert.equal(r.marca, 'Aurelia');
    assert.equal(r.candidatosGerados, 800);
    assert.equal(r.defeito, undefined);
  });

  it('JSON quebrado vira rodada com defeito nomeado, não exceção', () => {
    const r = interpretarRodada('quebrado.json', '{ isto não é json');
    assert.match(String(r.defeito), /ileg[íi]vel|inválid/i);
    assert.equal(r.marca, 'quebrado', 'sem campo marca, cai no nome do arquivo');
  });

  it('JSON sem o campo marca usa o nome do arquivo e marca origem duvidosa', () => {
    const r = interpretarRodada('petz-20260826-1604.json', JSON.stringify({ achados: [] }));
    assert.equal(r.marca, 'petz-20260826-1604');
    assert.match(String(r.defeito), /marca/i);
  });
});

describe('listar', () => {
  it('agrupa rodadas da mesma marca e mostra a mais recente', () => {
    const rodadas = [
      interpretarRodada('petz.json', rodada('Petz', '2026-08-20T10:00:00.000Z')),
      interpretarRodada('petz-20260826-1604.json', rodada('Petz', '2026-08-26T16:04:00.000Z')),
      interpretarRodada('cobasi.json', rodada('Cobasi', '2026-08-26T11:00:00.000Z')),
    ];
    const l = listar(rodadas);
    assert.equal(l.length, 2);
    const petz = l.find((x) => x.marca === 'Petz')!;
    assert.equal(petz.rodadas, 2);
    assert.equal(petz.rodadaEm, '2026-08-26T16:04:00.000Z');
    assert.equal(petz.arquivo, 'petz-20260826-1604.json');
  });

  it('ordena por marca, e a marca com defeito continua na lista', () => {
    const l = listar([
      interpretarRodada('zz.json', rodada('Zurique', '2026-08-26T10:00:00.000Z')),
      interpretarRodada('quebrado.json', '{{{'),
      interpretarRodada('aa.json', rodada('Amaro', '2026-08-26T10:00:00.000Z')),
    ]);
    assert.deepEqual(l.map((x) => x.marca), ['Amaro', 'quebrado', 'Zurique']);
    assert.match(String(l.find((x) => x.marca === 'quebrado')!.defeito), /ileg[íi]vel|inválid/i);
  });

  it('conta os achados por categoria usando o agrupamento existente', () => {
    const achados = [
      { dominio: 'a.shop', natureza: 'loja', ameaca: true, incompativel: false, usaMarca: true, motivo: 'x', regras: [], degradado: false, nivel: 'Crítico' },
      { dominio: 'b.com', natureza: 'estacionado', ameaca: false, incompativel: false, usaMarca: false, motivo: 'y', regras: [], degradado: false, nivel: 'Atenção' },
    ];
    const l = listar([interpretarRodada('m.json', rodada('Marca', '2026-08-26T10:00:00.000Z', achados))]);
    assert.equal(l[0]!.contadores.imitando, 1);
    assert.equal(l[0]!.contadores.retidos, 1);
  });
});

describe('slugDe', () => {
  it('gera o mesmo slug que o rodada.sh', () => {
    assert.equal(slugDe('Pague Menos'), 'pague-menos');
    assert.equal(slugDe('Quem Disse Berenice'), 'quem-disse-berenice');
    assert.equal(slugDe('Tok & Stok'), 'tok-stok');
  });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npm test -- --test-name-pattern="interpretarRodada|listar|slugDe"`
Esperado: falha de importação.

- [ ] **Passo 3: implementar o mínimo**

```ts
// src/console/relatorios.ts
/**
 * Ler o que as rodadas gravaram, sem esconder o que estiver defeituoso.
 *
 * A marca é identificada pelo campo `marca` de DENTRO do JSON, e não pelo nome do
 * arquivo. É o que deixa conviver os 30 arquivos gravados pelo `rodada.sh`
 * (`aurelia.json`) com os que o console grava (`aurelia-20260826-1604.json`),
 * sem migração e sem sobrescrever histórico.
 *
 * Arquivo ilegível entra na lista com o defeito nomeado. Omitir seria a sexta
 * ocorrência do mesmo defeito de 26/08/2026: ausência que se lê como ausência de
 * problema.
 */
import { readFileSync, readdirSync } from 'node:fs';

import { agrupar, conjuntos } from '../discovery/resumo.ts';

export interface AchadoJson {
  dominio: string;
  natureza: string;
  ameaca: boolean;
  usaMarca: boolean;
  incompativel: boolean;
  motivo: string;
  idadeDias?: number;
  titular?: string;
  destino?: string;
  urlFinal?: string;
  impressao?: { titulo: string; cabecalhos: string[]; hash: string };
  regras: string[];
  degradado: boolean;
  nivel: string;
}

export interface RodadaLida {
  arquivo: string;
  marca: string;
  rodadaEm: string;
  candidatosGerados: number;
  ativosEmDns: number;
  respostasRdapDegradadas: number;
  achados: AchadoJson[];
  /** Nomeado quando o arquivo não deu para ler direito. Nunca motivo de omissão. */
  defeito?: string;
}

export interface LinhaDeMarca {
  marca: string;
  slug: string;
  arquivo: string;
  rodadaEm: string;
  /** Quantas rodadas existem desta marca. */
  rodadas: number;
  contadores: {
    vivos: number;
    imitando: number;
    homonimos: number;
    retidos: number;
    redirecionam: number;
    defensivos: number;
    inacessiveis: number;
    conjuntos: number;
    degradadas: number;
  };
  defeito?: string;
}

/** O mesmo slug que o `tools/rodada.sh` produz, para os nomes não divergirem. */
export function slugDe(marca: string): string {
  return marca
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const semExtensao = (arquivo: string): string => arquivo.replace(/\.json$/i, '');

export function interpretarRodada(arquivo: string, texto: string): RodadaLida {
  const vazia: RodadaLida = {
    arquivo,
    marca: semExtensao(arquivo),
    rodadaEm: '',
    candidatosGerados: 0,
    ativosEmDns: 0,
    respostasRdapDegradadas: 0,
    achados: [],
  };

  let bruto: Record<string, unknown>;
  try {
    const lido = JSON.parse(texto);
    if (typeof lido !== 'object' || lido === null || Array.isArray(lido)) throw new Error('não é objeto');
    bruto = lido as Record<string, unknown>;
  } catch {
    return { ...vazia, defeito: 'arquivo ilegível: não é JSON de objeto' };
  }

  const marca = typeof bruto.marca === 'string' && bruto.marca.trim() ? bruto.marca.trim() : undefined;
  const numero = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  return {
    arquivo,
    marca: marca ?? semExtensao(arquivo),
    rodadaEm: typeof bruto.rodadaEm === 'string' ? bruto.rodadaEm : '',
    candidatosGerados: numero(bruto.candidatosGerados),
    ativosEmDns: numero(bruto.ativosEmDns),
    respostasRdapDegradadas: numero(bruto.respostasRdapDegradadas),
    achados: Array.isArray(bruto.achados) ? (bruto.achados as AchadoJson[]) : [],
    defeito: marca ? undefined : 'sem o campo "marca" — a marca veio do nome do arquivo',
  };
}

export function lerRodadas(dir: string): RodadaLida[] {
  let nomes: string[];
  try {
    nomes = readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.json'));
  } catch {
    return [];
  }
  return nomes.map((n) => {
    try {
      return interpretarRodada(n, readFileSync(`${dir}/${n}`, 'utf8'));
    } catch (e) {
      return interpretarRodada(n, 'ilegível-em-disco:' + String(e));
    }
  });
}

export function listar(rodadas: readonly RodadaLida[]): LinhaDeMarca[] {
  const porMarca = new Map<string, RodadaLida[]>();
  for (const r of rodadas) {
    const grupo = porMarca.get(r.marca) ?? [];
    grupo.push(r);
    porMarca.set(r.marca, grupo);
  }

  const linhas: LinhaDeMarca[] = [];
  for (const [marca, grupo] of porMarca) {
    const maisRecente = [...grupo].sort((a, b) => b.rodadaEm.localeCompare(a.rodadaEm))[0]!;
    const g = agrupar(maisRecente.achados as never[]);
    linhas.push({
      marca,
      slug: slugDe(marca),
      arquivo: maisRecente.arquivo,
      rodadaEm: maisRecente.rodadaEm,
      rodadas: grupo.length,
      contadores: {
        vivos: maisRecente.ativosEmDns,
        imitando: g.lojas.length,
        homonimos: g.homonimos.length,
        retidos: g.parados.length,
        redirecionam: g.redirecionam.length,
        defensivos: g.defensivos.length,
        inacessiveis: g.inacessiveis.length,
        conjuntos: conjuntos(maisRecente.achados as never[]).length,
        degradadas: maisRecente.respostasRdapDegradadas,
      },
      defeito: maisRecente.defeito,
    });
  }

  return linhas.sort((a, b) => a.marca.localeCompare(b.marca, 'pt-BR'));
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npm test`
Esperado: tudo verde.

- [ ] **Passo 5: conferir contra os 30 arquivos reais**

Rode:

```bash
node --experimental-strip-types --no-warnings -e '
import { lerRodadas, listar } from "./src/console/relatorios.ts";
const l = listar(lerRodadas("resultados/json"));
console.log(`${l.length} marcas`);
for (const x of l) console.log(`${x.marca.padEnd(20)} vivos=${String(x.contadores.vivos).padStart(3)} imit=${x.contadores.imitando} retid=${String(x.contadores.retidos).padStart(2)} inacess=${String(x.contadores.inacessiveis).padStart(2)} ${x.defeito ?? ""}`);'
```

Esperado: 30 marcas (as 28 com achados mais as 2 que deram zero em DNS), nenhuma com defeito, e os números da Cortez batendo com o relatório em texto: `vivos=10 imit=0 retid=5`.

- [ ] **Passo 6: portão**

Rode: `npm run typecheck`

---

## Tarefa 6: servidor e rotas de leitura

**Arquivos:**
- Criar: `src/console/servidor.ts`
- Modificar: `package.json` (script `console`)

**Interfaces:**
- Consome: `validarSlug` (Tarefa 1), `cruzar` (Tarefa 4), `lerRodadas`/`listar`/`interpretarRodada`/`slugDe` (Tarefa 5), `agrupar`/`conjuntos` de `discovery/resumo.ts`.
- Produz: servidor HTTP em `127.0.0.1:7017` com `GET /api/relatorios`, `GET /api/relatorio/:slug`, `GET /api/cruzamento`, e os estáticos de `publico/`.

- [ ] **Passo 1: implementar o servidor**

```ts
// src/console/servidor.ts
/**
 * O console: servidor local para apresentar a vigilância de marca.
 *
 *   npm run console          # abre em http://127.0.0.1:7017
 *
 * Escuta em 127.0.0.1 de propósito e nunca em 0.0.0.0. Este processo executa
 * outro processo a partir de um campo de texto do navegador; numa rede de
 * cliente, escutar em todas as interfaces daria isso a quem estiver no mesmo
 * Wi-Fi. A validação de entrada é a outra camada, em `entrada.ts`.
 *
 * A regra de ouro deste arquivo é ser fino: toda decisão testável vive nos
 * módulos puros. Se algo aqui precisar de teste, é sinal de que está no lugar
 * errado.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

import { agrupar, conjuntos } from '../discovery/resumo.ts';
import { validarSlug } from './entrada.ts';
import { cruzar, type Conferencia } from './cruzamento.ts';
import { lerRodadas, listar, slugDe, type RodadaLida } from './relatorios.ts';

const PORTA = Number(process.env.PORTA_CONSOLE) || 7017;
const RAIZ = new URL('.', import.meta.url).pathname;
const DIR_JSON = 'resultados/json';
const ARQUIVO_CONFERIDO = 'resultados/conferido.json';

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

const json = (res: import('node:http').ServerResponse, codigo: number, corpo: unknown): void => {
  const texto = JSON.stringify(corpo);
  res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8' });
  res.end(texto);
};

/** Conferências humanas dos grupos entre marcas. Ausente é estado normal. */
const lerConferido = (): Record<string, Conferencia> => {
  try {
    return JSON.parse(readFileSync(ARQUIVO_CONFERIDO, 'utf8')) as Record<string, Conferencia>;
  } catch {
    return {};
  }
};

const paraCruzar = (rodadas: readonly RodadaLida[]) =>
  rodadas.map((r) => ({
    marca: r.marca,
    achados: r.achados.map((a) => ({
      dominio: a.dominio,
      natureza: a.natureza,
      titular: a.titular,
      destino: a.destino,
      hash: a.impressao?.hash,
      idadeDias: a.idadeDias,
    })),
  }));

const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORTA}`);
  const caminho = url.pathname;

  try {
    if (caminho === '/api/relatorios') {
      return json(res, 200, { marcas: listar(lerRodadas(DIR_JSON)) });
    }

    if (caminho === '/api/cruzamento') {
      const grupos = cruzar(paraCruzar(lerRodadas(DIR_JSON)), lerConferido());
      return json(res, 200, { grupos });
    }

    if (caminho.startsWith('/api/relatorio/')) {
      const v = validarSlug(decodeURIComponent(caminho.slice('/api/relatorio/'.length)));
      if (!v.ok) return json(res, 400, { erro: v.motivo, campo: v.campo });
      // Casa pelo slug derivado da marca de dentro do arquivo, e não pelo nome do
      // arquivo: é o que faz o slug funcionar para as duas convenções de nome.
      const rodadas = lerRodadas(DIR_JSON).filter((r) => slugDe(r.marca) === v.valor);
      if (rodadas.length === 0) return json(res, 404, { erro: 'relatório não encontrado' });
      const r = [...rodadas].sort((a, b) => b.rodadaEm.localeCompare(a.rodadaEm))[0]!;
      return json(res, 200, {
        rodada: r,
        agrupado: agrupar(r.achados as never[]),
        conjuntos: conjuntos(r.achados as never[]),
        rodadasDaMarca: rodadas.length,
      });
    }

    // Estáticos. Sem caminho vindo da URL para dentro do disco: só uma lista fixa.
    const estaticos: Record<string, string> = {
      '/': 'index.html',
      '/index.html': 'index.html',
      '/estilo.css': 'estilo.css',
      '/app.js': 'app.js',
    };
    const arquivo = estaticos[caminho];
    if (arquivo) {
      const corpo = readFileSync(join(RAIZ, 'publico', arquivo));
      res.writeHead(200, { 'content-type': TIPOS[extname(arquivo)] ?? 'application/octet-stream' });
      return void res.end(corpo);
    }

    return json(res, 404, { erro: 'rota não encontrada' });
  } catch (e) {
    // Falha inesperada vira 500 com o motivo. Silêncio aqui viraria tela em
    // branco no meio de uma apresentação.
    return json(res, 500, { erro: String(e instanceof Error ? e.message : e) });
  }
});

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`\n  console em http://127.0.0.1:${PORTA}\n`);
});
```

- [ ] **Passo 2: registrar o script**

Em `package.json`, dentro de `scripts`:

```json
"console": "node --env-file-if-exists=.env --experimental-strip-types --no-warnings src/console/servidor.ts"
```

- [ ] **Passo 3: verificar à mão**

Rode `npm run console` num terminal e, noutro:

```bash
curl -s http://127.0.0.1:7017/api/relatorios | python3 -m json.tool | head -30
curl -s http://127.0.0.1:7017/api/relatorio/cortez | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["rodada"]["marca"], len(d["rodada"]["achados"]), len(d["agrupado"]["parados"]), len(d["conjuntos"]))'
curl -s 'http://127.0.0.1:7017/api/relatorio/../../etc/passwd' -o /dev/null -w '%{http_code}\n'
curl -s http://127.0.0.1:7017/api/cruzamento | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["grupos"]), "grupos")'
```

Esperado, em ordem: a lista com 30 marcas; `Cortez 10 5 2`; **400** na travessia de caminho; e a contagem de grupos. Confirme também que `curl -s http://<ip-da-sua-máquina>:7017/` **não** conecta.

- [ ] **Passo 4: portão**

Rode: `npm test` e `npm run typecheck`

---

## Tarefa 7: varredura ao vivo e SSE

**Arquivos:**
- Criar: `src/console/varredura.ts`
- Modificar: `src/console/servidor.ts` (duas rotas)

**Interfaces:**
- Consome: `validarVarredura`/`EntradaVarredura` (Tarefa 1), `criarParser`/`Evento`/`eventoErro`/`eventoFim` (Tarefa 2).
- Produz: `interface VarreduraEmCurso { id: string; marca: string; arquivoJson: string }`, `iniciarVarredura(entrada): VarreduraEmCurso`, `assinar(id, ouvinte): () => void`, `emCurso(): VarreduraEmCurso | undefined`, `historico(id): Evento[]`.

- [ ] **Passo 1: implementar o módulo de varredura**

```ts
// src/console/varredura.ts
/**
 * Executa o `vigiar.ts` e transforma o stdout dele em eventos.
 *
 * Uma varredura por vez, e isso não é limitação de implementação: o
 * `rdap.registro.br` degrada em rajada e para de publicar o titular — duas
 * varreduras concorrentes produzem MENOS achado nas duas, e a degradação se lê
 * como "está tudo limpo".
 *
 * O histórico de eventos fica em memória para que o navegador que assina o SSE
 * depois do início não perca o começo — numa apresentação, recarregar a página
 * não pode zerar a tela.
 */
import { spawn } from 'node:child_process';

import type { EntradaVarredura } from './entrada.ts';
import { criarParser, eventoErro, eventoFim, type Evento } from './eventos.ts';

export interface VarreduraEmCurso {
  id: string;
  marca: string;
  arquivoJson: string;
  viva: boolean;
}

type Ouvinte = (e: Evento) => void;

const eventos = new Map<string, Evento[]>();
const ouvintes = new Map<string, Set<Ouvinte>>();
let atual: VarreduraEmCurso | undefined;
let sequencia = 0;

export const emCurso = (): VarreduraEmCurso | undefined => (atual?.viva ? atual : undefined);
export const historico = (id: string): Evento[] => eventos.get(id) ?? [];

export function assinar(id: string, ouvinte: Ouvinte): () => void {
  const grupo = ouvintes.get(id) ?? new Set<Ouvinte>();
  grupo.add(ouvinte);
  ouvintes.set(id, grupo);
  return () => grupo.delete(ouvinte);
}

const publicar = (id: string, e: Evento): void => {
  (eventos.get(id) ?? []).push(e);
  for (const o of ouvintes.get(id) ?? []) o(e);
};

const instante = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

export function iniciarVarredura(
  entrada: EntradaVarredura,
  slugDe: (marca: string) => string,
): VarreduraEmCurso {
  const id = `v${++sequencia}`;
  const arquivoJson = `resultados/json/${slugDe(entrada.marca)}-${instante()}.json`;
  atual = { id, marca: entrada.marca, arquivoJson, viva: true };
  eventos.set(id, []);

  // Vetor de argumentos, sem shell. É a segunda camada da defesa que começa na
  // validação: mesmo que um caractere estranho passasse por lá, aqui ele é
  // argumento e não comando.
  const filho = spawn(
    process.execPath,
    [
      '--experimental-strip-types',
      '--no-warnings',
      'src/cli/vigiar.ts',
      entrada.marca,
      '--oficiais',
      entrada.oficiais.join(','),
      '--limite',
      String(entrada.limite),
      '--json',
      arquivoJson,
      '--eventos',
    ],
    { cwd: process.cwd(), shell: false },
  );

  const parser = criarParser();
  filho.stdout.setEncoding('utf8');
  filho.stdout.on('data', (pedaco: string) => {
    for (const e of parser.consumir(pedaco)) publicar(id, e);
  });

  const errosDoProcesso: string[] = [];
  filho.stderr.setEncoding('utf8');
  filho.stderr.on('data', (t: string) => {
    errosDoProcesso.push(t);
    if (errosDoProcesso.length > 40) errosDoProcesso.shift();
  });

  filho.on('error', (e) => publicar(id, eventoErro(`não foi possível executar o motor: ${e.message}`)));

  filho.on('close', (codigo) => {
    if (codigo !== 0) {
      // Falha nunca vira conclusão silenciosa: é o defeito que matou 24 marcas
      // de uma rodada de 30 em 26/08/2026 sem uma linha de aviso.
      publicar(id, eventoErro(`o motor saiu com código ${codigo}. Fim do stderr:\n${errosDoProcesso.join('').slice(-1200)}`));
    }
    publicar(id, eventoFim(codigo ?? -1));
    if (atual?.id === id) atual = { ...atual, viva: false };
  });

  return atual;
}
```

- [ ] **Passo 2: acrescentar as rotas no servidor**

Em `src/console/servidor.ts`, acrescente os imports:

```ts
import { validarVarredura } from './entrada.ts';
import { assinar, emCurso, historico, iniciarVarredura } from './varredura.ts';
```

E, antes do bloco de estáticos:

```ts
    if (caminho === '/api/varredura' && req.method === 'POST') {
      const emAndamento = emCurso();
      if (emAndamento) {
        // 409 nomeando a marca: numa apresentação, "já tem uma rodando" precisa
        // dizer QUAL, senão parece defeito.
        return json(res, 409, { erro: `já há uma varredura em curso: ${emAndamento.marca}`, id: emAndamento.id });
      }
      let corpo = '';
      req.setEncoding('utf8');
      req.on('data', (p: string) => {
        corpo += p;
        if (corpo.length > 4096) req.destroy();
      });
      req.on('end', () => {
        let bruto: unknown;
        try {
          bruto = JSON.parse(corpo);
        } catch {
          return json(res, 400, { erro: 'corpo não é JSON válido', campo: 'corpo' });
        }
        const v = validarVarredura(bruto);
        if (!v.ok) return json(res, 400, { erro: v.motivo, campo: v.campo });
        const iniciada = iniciarVarredura(v.valor, slugDe);
        return json(res, 202, { id: iniciada.id, marca: iniciada.marca, arquivoJson: iniciada.arquivoJson });
      });
      return;
    }

    if (caminho.startsWith('/api/varredura/') && caminho.endsWith('/eventos')) {
      const id = caminho.slice('/api/varredura/'.length, -'/eventos'.length);
      if (!/^v\d{1,6}$/.test(id)) return json(res, 400, { erro: 'identificador inválido' });
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      const escrever = (e: unknown) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      // O histórico vai primeiro: recarregar a página no meio da varredura não
      // pode zerar a tela na frente do cliente.
      for (const e of historico(id)) escrever(e);
      const cancelar = assinar(id, escrever);
      req.on('close', cancelar);
      return;
    }
```

- [ ] **Passo 3: verificar à mão**

Com `npm run console` rodando:

```bash
# marca inválida → 400 nomeando o campo
curl -s -X POST http://127.0.0.1:7017/api/varredura -H 'content-type: application/json' \
  -d '{"marca":"; rm -rf /","oficiais":"x.com"}' | python3 -m json.tool

# varredura curta de verdade
ID=$(curl -s -X POST http://127.0.0.1:7017/api/varredura -H 'content-type: application/json' \
  -d '{"marca":"Camicado","oficiais":"camicado.com.br","limite":150}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
curl -N -s "http://127.0.0.1:7017/api/varredura/$ID/eventos" | head -20

# segunda tentativa durante a primeira → 409 nomeando a marca
curl -s -X POST http://127.0.0.1:7017/api/varredura -H 'content-type: application/json' \
  -d '{"marca":"Petz","oficiais":"petz.com.br"}' | python3 -m json.tool
```

Esperado: 400 com `"campo": "marca"`; eventos chegando em tempo real, começando por `fase`; 409 dizendo `já há uma varredura em curso: Camicado`. Ao fim, confirme que `resultados/json/camicado-*.json` foi gravado e que o arquivo antigo `camicado.json` **não** foi tocado.

- [ ] **Passo 4: portão**

Rode: `npm test` e `npm run typecheck`

---

## Tarefa 8: a página

**Arquivos:**
- Criar: `src/console/publico/index.html`
- Criar: `src/console/publico/estilo.css`
- Criar: `src/console/publico/app.js`

**Interfaces:**
- Consome: as quatro rotas das Tarefas 6 e 7.
- Produz: nada para outras tarefas.

Duas telas numa página, alternadas por aba: **Relatórios** (lista de marcas → relatório de uma marca → cruzamento entre marcas) e **Rodar agora** (formulário → progresso ao vivo).

O visual segue o painel da Aurelia, para os dois artefatos parecerem o mesmo produto: papel frio `#eef0f3`, tinta `#12151a`, acento verde-petróleo `#16656e`, severidade só da paleta de status (`#b8302f` crítico, `#8a6206` atenção) e sempre com rótulo — cor não carrega sentido sozinha. `Archivo` para título e rótulo, `Newsreader` para prosa, `IBM Plex Mono` para domínio, hash e data. Tema claro e escuro por tokens em `:root`, com `@media (prefers-color-scheme: dark)`.

- [ ] **Passo 1: index.html com as duas telas e os estados vazios**

Marcação com: cabeçalho e as duas abas; na tela de relatórios, uma tabela de marcas, um painel de detalhe e a lista de grupos entre marcas; na tela de varredura, o formulário (marca, oficiais, limite), uma faixa de fase, uma lista de domínios que cresce e um resumo final. Cada área precisa de um estado vazio escrito — "nenhuma rodada gravada ainda", "nenhum grupo atravessa duas marcas" — porque área vazia sem texto, numa apresentação, lê-se como defeito.

- [ ] **Passo 2: app.js — tela de relatórios**

`GET /api/relatorios`, desenha a tabela ordenada por marca com os contadores. Clique na linha chama `GET /api/relatorio/<slug>` e desenha o detalhe na ordem do painel da Aurelia: imitando, conjuntos, retidos, redirecionam, não classificáveis. Regras que não são estética:

- marca com `defeito` aparece na tabela com o defeito escrito, nunca escondida;
- `degradadas > 0` mostra aviso em destaque: resultado otimista por artefato da fonte;
- `vivos === 0` mostra "nenhum candidato ativo — isso é um resultado, não uma falha".

- [ ] **Passo 3: app.js — cruzamento entre marcas**

`GET /api/cruzamento`. Cada grupo mostra o sinal (titular / destino / impressão), as marcas, os domínios, e **o tipo com rótulo em texto**: `pista de operador`, `infraestrutura compartilhada`, `mercado de domínio`. Grupo sem `conferencia` recebe a tarja `não conferido — leia como pista, não como achado`; com conferência, mostra veredito, nota, quem e quando. Essa tarja é o que impede a tela de repetir o quase-desastre da Petlove.

- [ ] **Passo 4: app.js — varredura ao vivo**

`POST /api/varredura` e, com o `id`, abre `EventSource` em `/api/varredura/<id>/eventos`. Comportamento por evento: `fase` atualiza a faixa (800 candidatos → 33 em DNS → julgando 7 de 33); `dominio` acrescenta uma linha no topo da lista, com faixa de severidade e o motivo; `resumo` desenha os contadores finais e o caminho do JSON; `erro` desenha bloco de falha em vermelho com o texto do stderr; `fim` reabilita o formulário. Erro de rede do `EventSource` também precisa aparecer na tela — stream que morre em silêncio é pior que erro visível.

- [ ] **Passo 5: verificar à mão, e é este passo que autoriza chamar de pronto**

1. `npm run console`, abrir `http://127.0.0.1:7017`.
2. Na tela de relatórios, abrir a Cortez e conferir **número por número** contra o relatório em texto de `resultados/rodada2-2026-08-26.txt`: 10 vivos, 0 imitando, 5 retidos, 3 redirecionam, 2 conjuntos. Console que discorda do CLI é bug do console.
3. Abrir o cruzamento e confirmar que `forsale.godaddy.com` está rotulado como mercado e que os grupos sem conferência estão tarjados.
4. Rodar `Camicado` com limite 150 e ver a faixa de fase e a lista crescerem em tempo real.
5. Recarregar a página no meio da varredura e confirmar que a lista se reconstrói do histórico em vez de zerar.
6. Testar em janela estreita (largura de telefone) — apresentação em tela compartilhada corta largura.
7. Alternar o tema do sistema entre claro e escuro com a página aberta e conferir que nada fica ilegível.

- [ ] **Passo 6: portão final**

Rode: `npm test` e `npm run typecheck`
Esperado: verde. E acrescente ao `README.md` uma seção curta sobre o console: o que é, `npm run console`, e a razão de escutar só em `127.0.0.1`.

---

## Auto-revisão deste plano

**Cobertura da spec:** todas as seções têm tarefa — arquitetura (2 a 8), fluxo de dados de leitura (5, 6), de varredura (3, 7), o cruzamento e suas três regras de honestidade (4, e o passo 3 da 8), estados de falha (espalhados, cada um com verificação), segurança (1 e 7, com verificação de travessia e de interface na 6), testes (as suítes das tarefas 1, 2, 4, 5) e a verificação manual contra o CLI (8).

**Sem lacuna conhecida.** Um ponto merece atenção de quem executar: a spec diz que a varredura do console grava JSON com instante no nome, e a Tarefa 5 é quem faz os dois formatos de nome conviverem. Se a Tarefa 7 for feita antes da 5, a lista de relatórios vai mostrar a marca duplicada. A ordem das tarefas não é decorativa.

**Consistência de tipos:** `Evento` é definido na Tarefa 2 e consumido nas 3 e 7 com os mesmos nomes de campo; `EntradaVarredura` na 1 e consumido na 7; `RodadaLida` e `slugDe` na 5 e consumidos na 6 e 7; `AchadoParaCruzar` na 4 é montado no `paraCruzar` da 6. `agrupar` e `conjuntos` são usados sem alteração, com o `as never[]` sinalizando a fronteira entre o JSON lido e o tipo do módulo.
