/*
 * O console, sem framework.
 *
 * A tela de varredura é palco: uma coisa por vez, corpo grande, e o domínio como
 * objeto tipográfico. A peça de assinatura é `marcarDesvio` — mostrar QUAL letra
 * foi trocada ou suprimida em relação ao nome real. É o momento em que quem assiste
 * entende sozinho, sem ninguém explicar.
 *
 * Regras que vêm de defeitos reais deste projeto, não de estética:
 *  · área vazia sempre tem texto — vazio sem explicação lê-se como defeito;
 *  · marca com arquivo defeituoso aparece com o defeito escrito, nunca some;
 *  · falha de stream aparece na tela; stream que morre em silêncio é o pior caso.
 */
import { marcarDesvio } from './desvio.js';

const $ = (s) => document.querySelector(s);
const limpar = (el) => el.replaceChildren();
const criar = (tag, classe, texto) => {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
};
const semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const NATUREZA = {
  loja: { rotulo: 'loja ativa', selo: 'selo-critico', achado: 'achado-critico' },
  estacionado: { rotulo: 'retido', selo: 'selo-latao', achado: 'achado-latao' },
  redireciona: { rotulo: 'redireciona', selo: 'selo-quieto', achado: 'achado-quieto' },
  redireciona_para_oficial: { rotulo: 'defensivo', selo: 'selo-bom', achado: 'achado-bom' },
  conteudo: { rotulo: 'conteúdo', selo: 'selo-quieto', achado: 'achado-quieto' },
  inacessivel: { rotulo: 'não leu', selo: 'selo-quieto', achado: 'achado-quieto' },
};
const natureza = (n) => NATUREZA[n] ?? { rotulo: n, selo: 'selo-quieto', achado: 'achado-quieto' };

const idade = (d) => (d === null || d === undefined ? 'idade desconhecida' : `${d} dias de registro`);
const quando = (iso) => {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}h${p(d.getMinutes())}`;
};

const buscar = async (rota, opcoes) => {
  try {
    const r = await fetch(rota, opcoes);
    const corpo = await r.json().catch(() => ({ erro: 'a resposta não é JSON' }));
    return { ok: r.ok, status: r.status, corpo };
  } catch (e) {
    return { ok: false, status: 0, corpo: { erro: `o console não respondeu: ${e.message}` } };
  }
};

function dominioGrande(dominio, marca) {
  const p = criar('p', 'dom-grande');
  for (const { t, v } of marcarDesvio(dominio, marca)) {
    if (t === 'igual') p.append(document.createTextNode(v));
    else if (t === 'extra') p.append(criar('mark', null, v));
    else if (t === 'falta') p.append(criar('span', 'falta', v));
    else p.append(criar('span', 'tld', v));
  }
  return p;
}

/** Conta até o valor. Curto de propósito: é pontuação, não animação. */
function contarAte(el, valor) {
  if (semMovimento || valor <= 1) {
    el.textContent = String(valor);
    return;
  }
  const inicio = performance.now();
  const passo = (agora) => {
    const t = Math.min(1, (agora - inicio) / 380);
    el.textContent = String(Math.round(valor * (1 - (1 - t) ** 3)));
    if (t < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}

// ── abas ──────────────────────────────────────────────────────────
const telas = { rodar: '#tela-rodar', relatorios: '#tela-relatorios', cruzamento: '#tela-cruzamento' };

/**
 * A aba vive na URL.
 *
 * Recarregar a página no meio de uma apresentação não pode voltar para a primeira
 * tela — e um link para uma tela específica é o que se manda para alguém abrir.
 */
function mostrarTela(nome, atualizarUrl = true) {
  if (!telas[nome]) nome = 'rodar';
  for (const aba of document.querySelectorAll('.aba')) {
    const ativa = aba.dataset.tela === nome;
    aba.classList.toggle('ativa', ativa);
    aba.setAttribute('aria-selected', String(ativa));
  }
  for (const [chave, sel] of Object.entries(telas)) {
    $(sel).classList.toggle('oculta', chave !== nome);
  }
  if (atualizarUrl) {
    const u = new URL(window.location.href);
    u.searchParams.set('tela', nome);
    history.replaceState(null, '', u);
  }
  if (nome === 'relatorios') {
    carregarMarcas();
    if (atualizarUrl) mostrarLista();
  }
  if (nome === 'cruzamento') carregarCruzamento();
}

/**
 * Lista e detalhe se substituem, não se empilham.
 *
 * A primeira versão abria o relatório EMBAIXO da lista de 30 marcas: você clicava
 * no topo e o resultado aparecia trinta linhas abaixo, fora da tela. Uma coisa por
 * vez é a mesma regra da tela de varredura.
 */
function mostrarLista() {
  $('#lista-marcas').classList.remove('oculta');
  $('#cabeca-varreduras').classList.remove('oculta');
  $('#detalhe').classList.add('oculta');
  const u = new URL(window.location.href);
  u.searchParams.delete('marca');
  history.replaceState(null, '', u);
}

function mostrarDetalhe(slug) {
  $('#lista-marcas').classList.add('oculta');
  $('#cabeca-varreduras').classList.add('oculta');
  $('#detalhe').classList.remove('oculta');
  const u = new URL(window.location.href);
  u.searchParams.set('tela', 'relatorios');
  u.searchParams.set('marca', slug);
  history.replaceState(null, '', u);
  window.scrollTo({ top: 0, behavior: semMovimento ? 'auto' : 'smooth' });
}

for (const aba of document.querySelectorAll('.aba')) {
  aba.addEventListener('click', () => mostrarTela(aba.dataset.tela));
}

// ── palco: varredura ao vivo ──────────────────────────────────────
let marcaCorrente = '';
let imposturas = 0;
let naoLidos = 0;
let urgentes;
let resto;
let rotuloResto;

function limparPalco(marca) {
  marcaCorrente = marca;
  imposturas = 0;
  naoLidos = 0;
  $('#palco').classList.remove('oculta');
  $('#convite').classList.add('oculta');
  $('#marca-corrente').classList.remove('oculta');
  $('#nome-corrente').textContent = marca;
  $('#pulso').classList.remove('parado');
  // "?" e não "—": em corpo 132 o travessão lê como barra censurada, e o que
  // esta posição significa é "número que ainda vem".
  $('#v-candidatos').textContent = '?';
  $('#v-dns').textContent = '?';
  $('#v-achado').textContent = '?';
  $('#nota-julgando').textContent = 'lendo o registro e a página de cada uma';
  for (const e of document.querySelectorAll('.etapa')) e.classList.remove('viva');
  limpar($('#erro-varredura'));
  $('#fecho').classList.add('oculta');
  limpar($('#fecho'));

  const alvo = $('#achados');
  limpar(alvo);
  urgentes = criar('div', 'achados');
  rotuloResto = criar('span', 'rotulo', 'o resto do que existe no seu nome');
  rotuloResto.classList.add('oculta');
  resto = criar('div', 'achados');
  alvo.append(urgentes, rotuloResto, resto);
}

function cartaoDeAchado(e) {
  const n = natureza(e.natureza);
  const div = criar('div', `achado ${n.achado}`);
  div.append(dominioGrande(e.dominio, marcaCorrente));
  if (e.natureza === 'loja' && e.ameaca) {
    div.append(criar('p', 'achado-linha', 'Vende com o nome da marca, num domínio que não é da marca.'));
  }
  div.append(criar('p', 'achado-linha', e.motivo));
  const meta = criar('div', 'achado-meta');
  meta.append(criar('span', `selo ${n.selo}`, n.rotulo));
  meta.append(criar('span', null, idade(e.idadeDias)));
  if (e.titular) meta.append(criar('span', null, `titular: ${e.titular}`));
  if (e.usaMarca) meta.append(criar('span', `selo selo-latao`, 'usa o nome'));
  div.append(meta);
  return div;
}

function aoEvento(e) {
  if (e.t === 'fase') {
    if (e.fase === 'candidatos') {
      contarAte($('#v-candidatos'), e.n);
      document.querySelector('.etapa[data-etapa="candidatos"]').classList.add('viva');
    }
    if (e.fase === 'dns') {
      contarAte($('#v-dns'), e.n);
      document.querySelector('.etapa[data-etapa="dns"]').classList.add('viva');
    }
    if (e.fase === 'julgando') {
      document.querySelector('.etapa[data-etapa="achado"]').classList.add('viva');
      $('#v-achado').textContent = '0';
      $('#nota-julgando').textContent = `lendo o registro e a página de ${e.de} domínios`;
    }
    return;
  }

  if (e.t === 'dominio') {
    $('#nota-julgando').textContent = `lidos ${e.i} de ${e.de}`;
    // Sem nome da marca e sem nada acontecendo na página, o domínio entra só na
    // contagem do rodapé: encher o palco de ruído esconde o que importa.
    const anodino = !e.usaMarca && (e.natureza === 'conteudo' || e.natureza === 'inacessivel');
    if (anodino) {
      naoLidos++;
      return;
    }
    if (e.natureza === 'loja' && e.ameaca) {
      imposturas++;
      contarAte($('#v-achado'), imposturas);
      urgentes.prepend(cartaoDeAchado(e));
    } else {
      rotuloResto.classList.remove('oculta');
      resto.prepend(cartaoDeAchado(e));
    }
    return;
  }

  if (e.t === 'resumo') {
    const fecho = $('#fecho');
    fecho.classList.remove('oculta');
    limpar(fecho);
    const c = e.contadores;
    const placar = criar('div', 'placar');
    const item = (valor, rotulo, destaque) => {
      const d = criar('div', `placar-item${destaque ? ' destaque' : ''}`);
      d.append(criar('span', 'placar-valor', String(valor)));
      d.append(criar('span', 'placar-rotulo', rotulo));
      return d;
    };
    placar.append(item(c.imitando ?? 0, 'vendendo com o nome', true));
    placar.append(item(c.retidos ?? 0, 'retidos sem operar'));
    placar.append(item(c.redirecionam ?? 0, 'redirecionam'));
    placar.append(item(c.conjuntos ?? 0, 'conjuntos de um dono'));
    placar.append(item(c.inacessiveis ?? 0, 'não deram para ler'));
    fecho.append(placar);
    if ((c.degradadas ?? 0) > 0) {
      const av = criar('div', 'aviso');
      av.append(criar('strong', null, 'A fonte de registro degradou nesta rodada. '));
      av.append(document.createTextNode('O resultado é otimista por artefato: alguns titulares não vieram.'));
      fecho.append(av);
    }
    if (e.arquivoJson) {
      fecho.append(criar('p', 'bloco-nota', `Gravado em ${e.arquivoJson} — dá para reprocessar sem varrer de novo.`));
    }
    return;
  }

  if (e.t === 'erro') {
    const div = criar('div', 'aviso aviso-erro');
    div.append(criar('strong', null, 'A varredura falhou. '));
    div.append(criar('pre', null, e.motivo));
    $('#erro-varredura').append(div);
    return;
  }

  if (e.t === 'fim') {
    $('#pulso').classList.add('parado');
    const botao = $('#botao-rodar');
    botao.disabled = false;
    botao.textContent = 'Varrer agora';
  }
}

let fonte;
function assinar(id) {
  if (fonte) fonte.close();
  fonte = new EventSource(`/api/varredura/${id}/eventos`);
  fonte.onmessage = (msg) => {
    try {
      aoEvento(JSON.parse(msg.data));
    } catch {
      aoEvento({ t: 'erro', motivo: `evento ilegível: ${String(msg.data).slice(0, 200)}` });
    }
  };
  // Stream que morre em silêncio é pior que erro visível.
  fonte.onerror = () => {
    if (fonte.readyState === EventSource.CLOSED) {
      aoEvento({
        t: 'erro',
        motivo: 'A conexão de eventos caiu. O motor pode seguir rodando — recarregue a página para reassinar.',
      });
      aoEvento({ t: 'fim', codigo: -1 });
    }
  };
}

$('#form-varredura').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  for (const c of ['marca', 'oficiais', 'limite']) {
    $(`#erro-${c}`).textContent = '';
    $(`#${c}`).classList.remove('invalido');
  }
  const botao = $('#botao-rodar');
  botao.disabled = true;
  botao.textContent = 'varrendo…';
  const marca = $('#marca').value.trim();
  // Campo vazio significa automático: o servidor deriva quantos candidatos são
  // precisos para cobrir todo rótulo nos TLDs de maior rendimento desta marca.
  // Mandar um número fixo era o defeito — 800 cortava `.shop` na Havaianas.
  const variacoes = $('#limite').value.trim();
  const corpoPedido = { marca, oficiais: $('#oficiais').value };
  if (variacoes !== '') corpoPedido.limite = Number(variacoes);
  const { ok, status, corpo } = await buscar('/api/varredura', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corpoPedido),
  });
  if (!ok) {
    botao.disabled = false;
    botao.textContent = 'Varrer agora';
    const campo = corpo.campo && $(`#erro-${corpo.campo}`) ? corpo.campo : null;
    if (campo) {
      $(`#erro-${campo}`).textContent = corpo.erro;
      $(`#${campo}`).classList.add('invalido');
    } else {
      limparPalco(marca);
      aoEvento({ t: 'erro', motivo: `${status}: ${corpo.erro}` });
      aoEvento({ t: 'fim', codigo: -1 });
    }
    return;
  }
  limparPalco(corpo.marca);
  assinar(corpo.id);
});

// ── varreduras gravadas ───────────────────────────────────────────
async function carregarMarcas() {
  const alvo = $('#lista-marcas');
  const { ok, corpo } = await buscar('/api/relatorios');
  limpar(alvo);
  limpar($('#aviso-relatorios'));
  if (!ok) {
    alvo.append(criar('p', 'vazio', `Não foi possível ler as varreduras: ${corpo.erro}`));
    return;
  }
  if (corpo.marcas.length === 0) {
    alvo.append(criar('p', 'vazio', 'Nenhuma varredura gravada ainda. Comece em “Varrer”.'));
    return;
  }
  const degradadas = corpo.marcas.filter((m) => m.contadores.degradadas > 0);
  if (degradadas.length) {
    const av = criar('div', 'aviso');
    av.append(criar('strong', null, `${degradadas.length} marca(s) com fonte degradada. `));
    av.append(document.createTextNode(`Nessas o resultado é otimista: ${degradadas.map((m) => m.marca).join(', ')}.`));
    $('#aviso-relatorios').append(av);
  }
  for (const m of corpo.marcas) {
    const linha = criar('button', 'marca-linha');
    linha.type = 'button';
    const esquerda = criar('div');
    esquerda.append(criar('span', 'marca-nome', m.marca));
    const sub = criar('div', 'mini-rotulo');
    // "de N variações" não é enfeite: uma varredura curta de teste parecia
    // completa na lista, e foi assim que a Aurelia apareceu com 2 imposturas
    // onde a leitura de 800 tinha achado 4.
    sub.textContent =
      `${m.contadores.vivos} ativos de ${m.variacoes} variações · ${quando(m.rodadaEm)}` +
      `${m.rodadas > 1 ? ` · ${m.rodadas} rodadas` : ''}` +
      `${m.defeito ? ` · arquivo com defeito: ${m.defeito}` : ''}`;
    esquerda.append(sub);
    linha.append(esquerda);
    const numeros = criar('div', 'marca-numeros');
    const mini = (valor, rotulo, forte) => {
      const d = criar('div', `mini${forte && valor > 0 ? ' forte' : ''}`);
      d.append(criar('span', 'mini-valor', String(valor)));
      d.append(criar('span', 'mini-rotulo', rotulo));
      return d;
    };
    numeros.append(mini(m.contadores.imitando, 'imitando', true));
    numeros.append(mini(m.contadores.descartados, 'descartados'));
    numeros.append(mini(m.contadores.retidos, 'retidos'));
    numeros.append(mini(m.contadores.conjuntos, 'conjuntos'));
    linha.append(numeros);
    linha.addEventListener('click', () => {
      mostrarDetalhe(m.slug);
      abrirMarca(m.slug, m.marca);
    });
    alvo.append(linha);
  }
}

function bloco(titulo, nota, vazio, itens, montar) {
  const div = criar('div', 'bloco');
  div.append(criar('span', 'rotulo', titulo));
  if (!itens || itens.length === 0) {
    div.append(criar('p', 'vazio', vazio));
    return div;
  }
  div.append(criar('p', 'bloco-nota', nota));
  for (const i of itens) div.append(montar(i));
  return div;
}

function cartaoConferido(a, marca) {
  const div = cartaoDeAchadoDe(a, marca);
  if (a.conferencia) {
    const nota = criar('p', 'nota-conferido');
    nota.append(criar('strong', null, `${a.conferencia.veredito}. `));
    nota.append(document.createTextNode(`${a.conferencia.nota} — ${a.conferencia.quem}, ${a.conferencia.quando}`));
    div.append(nota);
  }
  return div;
}

function cartaoDeAchadoDe(a, marca) {
  const anterior = marcaCorrente;
  marcaCorrente = marca;
  const div = cartaoDeAchado({
    dominio: a.dominio,
    natureza: a.natureza,
    ameaca: a.ameaca,
    usaMarca: a.usaMarca,
    idadeDias: a.idadeDias ?? null,
    titular: a.titular ?? null,
    motivo: a.motivo,
  });
  marcaCorrente = anterior;
  return div;
}

async function abrirMarca(slug, marca) {
  const alvo = $('#detalhe');
  limpar(alvo);
  const { ok, corpo: d } = await buscar(`/api/relatorio/${encodeURIComponent(slug)}`);
  if (!ok) {
    alvo.append(criar('p', 'vazio', `Não foi possível abrir: ${d.erro}`));
    return;
  }
  const voltar = criar('button', 'voltar', '← todas as varreduras');
  voltar.type = 'button';
  voltar.addEventListener('click', mostrarLista);
  alvo.append(voltar);

  const cab = criar('div', 'cabeca');
  cab.append(criar('h2', null, marca));
  cab.append(
    criar(
      'p',
      'lede',
      `${d.rodada.candidatosGerados} variações testadas, ${d.rodada.ativosEmDns} ativas em DNS, lidas em ${quando(d.rodada.rodadaEm)}.`,
    ),
  );
  if (d.rodada.defeito) {
    const av = criar('div', 'aviso');
    av.append(criar('strong', null, 'Defeito no arquivo. '));
    av.append(document.createTextNode(d.rodada.defeito));
    cab.append(av);
  }
  if (d.rodada.respostasRdapDegradadas > 0) {
    const av = criar('div', 'aviso');
    av.append(criar('strong', null, `${d.rodada.respostasRdapDegradadas} respostas sem titular. `));
    av.append(document.createTextNode('Resultado otimista por degradação da fonte.'));
    cab.append(av);
  }
  if (d.rodada.ativosEmDns === 0) {
    cab.append(criar('p', 'bloco-nota', 'Nenhum candidato ativo. Isso é um resultado, não uma falha.'));
  }
  alvo.append(cab);

  // Antes das categorias: numa segunda leitura, o que MUDOU é a notícia; o estado
  // atual é o pano de fundo.
  alvo.append(blocoDeMudancas(d.diferenca, marca));

  const g = d.agrupado;
  alvo.append(
    bloco(
      'vendendo com o nome',
      'Vende num domínio que não é da marca e se apresenta como ela. É o caso com prazo.',
      'Nenhuma loja ativa se apresentando como a marca.',
      g.lojas,
      (a) => cartaoDeAchadoDe(a, marca),
    ),
  );
  alvo.append(
    bloco(
      'montados para receber e-mail',
      'Caixa de correio configurada num domínio parecido. Ameaça independente da página: ' +
        'conversa com fornecedor, cliente e o financeiro da marca. Capacidade instalada, não prova de envio.',
      'Nenhum domínio parecido tem caixa de correio.',
      g.correio ?? [],
      (a) => cartaoDeAchadoDe(a, marca),
    ),
  );
  alvo.append(
    bloco(
      'descartados na conferência',
      'O motor apontou e a conferência à mão derrubou. Sai da contagem, não do relatório.',
      'Nada foi descartado nesta rodada.',
      d.descartados,
      (a) => cartaoConferido(a, marca),
    ),
  );
  alvo.append(
    bloco(
      'provável detentor único',
      'Mesmo destino, titular ou data de registro. Nenhum dos três diz intenção.',
      'Nenhum conjunto de detentor único nesta marca.',
      d.conjuntos,
      (c) => {
        const div = criar('div', 'achado achado-quieto');
        const porque =
          c.motivo === 'destino'
            ? `apontam todos para ${c.destino}`
            : c.motivo === 'titular'
              ? `mesmo titular: ${c.titular}`
              : `registrados no mesmo dia, há ${c.idadeDias} dias${c.titular ? ` · titular ${c.titular}` : ' · titular não publicado'}`;
        div.append(criar('p', 'achado-linha', `${c.dominios.length} domínios — ${porque}`));
        const ul = criar('ul', 'grupo-membros');
        for (const m of c.dominios) {
          const li = criar('li');
          li.append(document.createTextNode(`${m.dominio} `));
          li.append(criar('span', 'marca-de', natureza(m.natureza).rotulo));
          ul.append(li);
        }
        div.append(ul);
        return div;
      },
    ),
  );
  alvo.append(
    bloco(
      'retidos sem operar',
      'Domínio parado em nome de terceiro. Vira inventário e negociação, não incidente.',
      'Nenhum domínio retido.',
      g.parados,
      (a) => cartaoDeAchadoDe(a, marca),
    ),
  );
  alvo.append(
    bloco(
      'redirecionam para outro domínio',
      'O conteúdo é do destino, não deste domínio. Pode ser afiliado da própria marca.',
      'Nenhum redirecionamento.',
      g.redirecionam,
      (a) => cartaoDeAchadoDe(a, marca),
    ),
  );
  alvo.append(
    bloco(
      'não deram para ler',
      'Fora do ar, erro, ou loja montada e trancada. Não é ausência de problema — é ausência de leitura.',
      'Todos os domínios ativos foram lidos.',
      g.inacessiveis,
      (a) => cartaoDeAchadoDe(a, marca),
    ),
  );
}

const MUDANCA = {
  novo_vendendo: { rotulo: 'apareceu já vendendo', selo: 'selo-critico', achado: 'achado-critico' },
  virou_loja: { rotulo: 'escalou — passou a vender', selo: 'selo-critico', achado: 'achado-critico' },
  mudou_de_dono: { rotulo: 'trocou de titular', selo: 'selo-latao', achado: 'achado-latao' },
  pagina_mudou: { rotulo: 'reescreveu a página', selo: 'selo-latao', achado: 'achado-latao' },
  destino_mudou: { rotulo: 'mudou de destino', selo: 'selo-latao', achado: 'achado-latao' },
  novo: { rotulo: 'apareceu', selo: 'selo-latao', achado: 'achado-latao' },
  sumiu: { rotulo: 'deixou de existir', selo: 'selo-quieto', achado: 'achado-quieto' },
  agora_deu_para_ler: { rotulo: 'agora deu para ler', selo: 'selo-quieto', achado: 'achado-quieto' },
  nao_deu_para_ler: { rotulo: 'não deu para ler hoje', selo: 'selo-quieto', achado: 'achado-quieto' },
  nao_testado: { rotulo: 'fora do conjunto testado', selo: 'selo-quieto', achado: 'achado-quieto' },
  testado_agora: { rotulo: 'entrou no conjunto testado', selo: 'selo-quieto', achado: 'achado-quieto' },
};

/**
 * O que mudou desde a rodada anterior.
 *
 * Só aparece quando existem duas leituras — e é isso que transforma laudo em
 * assinatura. Os dois avisos (fonte degradada, classificador diferente) vêm em
 * destaque porque sem eles o bloco atribui ao mundo o que pode ser da fonte ou
 * do código.
 */
function blocoDeMudancas(dif, marca) {
  const div = criar('div', 'bloco');
  div.append(criar('span', 'rotulo', 'o que mudou desde a leitura anterior'));
  if (!dif) {
    div.append(
      criar(
        'p',
        'vazio',
        'Esta marca tem uma leitura só. Varra de novo para comparar — é a segunda que produz notícia.',
      ),
    );
    return div;
  }
  div.append(
    criar('p', 'bloco-nota', `De ${quando(dif.de)} para ${quando(dif.para)} · ${dif.iguais} domínios sem alteração.`),
  );
  if (dif.aviso) {
    const av = criar('div', 'aviso');
    av.append(criar('strong', null, 'Leia com ressalva. '));
    av.append(document.createTextNode(dif.aviso));
    div.append(av);
  }
  if (dif.mudancas.length === 0) {
    div.append(criar('p', 'vazio', 'Nada mudou entre as duas leituras. Isso é um resultado, não uma falha.'));
    return div;
  }
  for (const m of dif.mudancas) {
    const t = MUDANCA[m.tipo] ?? { rotulo: m.tipo, selo: 'selo-quieto', achado: 'achado-quieto' };
    const card = criar('div', `achado ${t.achado}`);
    card.append(dominioGrande(m.dominio, marca));
    card.append(criar('p', 'achado-linha', m.resumo));
    const meta = criar('div', 'achado-meta');
    meta.append(criar('span', `selo ${t.selo}`, t.rotulo));
    if (m.antes) meta.append(criar('span', null, `antes: ${m.antes.natureza}`));
    if (m.depois) meta.append(criar('span', null, `agora: ${m.depois.natureza}`));
    card.append(meta);
    div.append(card);
  }
  return div;
}

// ── entre marcas ──────────────────────────────────────────────────
const TIPO = {
  detentor: { rotulo: 'detentor nomeado no registro', selo: 'selo-critico', achado: 'achado-critico' },
  operador: { rotulo: 'pista de operador', selo: 'selo-latao', achado: 'achado-latao' },
  infraestrutura: { rotulo: 'infraestrutura compartilhada', selo: 'selo-quieto', achado: 'achado-quieto' },
  mercado: { rotulo: 'mercado de domínio', selo: 'selo-quieto', achado: 'achado-quieto' },
};
const SINAL = { titular: 'mesmo titular', destino: 'mesmo destino', impressao: 'mesma impressão de página' };

async function carregarCruzamento() {
  const alvo = $('#lista-grupos');
  const { ok, corpo } = await buscar('/api/cruzamento');
  limpar(alvo);
  if (!ok) {
    alvo.append(criar('p', 'vazio', `Não foi possível ler: ${corpo.erro}`));
    return;
  }
  if (corpo.grupos.length === 0) {
    alvo.append(criar('p', 'vazio', 'Nenhum grupo atravessa duas marcas. Isso é um resultado, não uma falha.'));
    return;
  }
  for (const g of corpo.grupos) {
    const t = TIPO[g.tipo] ?? { rotulo: g.tipo, selo: 'selo-quieto', achado: 'achado-quieto' };
    const div = criar('div', `achado ${t.achado}`);
    div.append(criar('p', 'dom-grande chave-grande', g.chave));
    const meta = criar('div', 'achado-meta');
    meta.append(criar('span', `selo ${t.selo}`, t.rotulo));
    meta.append(criar('span', null, SINAL[g.sinal] ?? g.sinal));
    meta.append(
      criar(
        'span',
        `selo ${g.conferencia ? 'selo-bom' : 'selo-latao'}`,
        g.conferencia ? 'conferido à mão' : 'não conferido · leia como pista',
      ),
    );
    div.append(meta);
    div.append(criar('p', 'achado-linha', `${g.marcas.length} marcas · ${g.membros.length} domínios`));
    const ul = criar('ul', 'grupo-membros');
    // Corta a lista longa e DIZ quanto cortou. Truncar em silêncio é a versão
    // pequena do defeito que este projeto persegue: o grupo de mercado tem 66
    // domínios e listá-los todos enterra os grupos que importam.
    const TETO = 12;
    for (const m of g.membros.slice(0, TETO)) {
      const li = criar('li');
      li.append(criar('span', 'marca-de', `${m.marca} `));
      li.append(document.createTextNode(`${m.dominio} `));
      li.append(criar('span', 'marca-de', natureza(m.natureza).rotulo));
      ul.append(li);
    }
    if (g.membros.length > TETO) {
      ul.append(criar('li', 'marca-de', `… e outros ${g.membros.length - TETO} domínios, no relatório de cada marca`));
    }
    div.append(ul);
    if (g.conferencia) {
      const nota = criar('p', 'nota-conferido');
      nota.append(criar('strong', null, `${g.conferencia.veredito}. `));
      nota.append(document.createTextNode(`${g.conferencia.nota} — ${g.conferencia.quem}, ${g.conferencia.quando}`));
      div.append(nota);
    }
    alvo.append(div);
  }
}

// ── início ────────────────────────────────────────────────────────
(async () => {
  const url = new URL(window.location.href);
  mostrarTela(url.searchParams.get('tela') || 'rodar', false);
  const marcaNaUrl = url.searchParams.get('marca');
  if (marcaNaUrl) {
    // Link para o relatório de uma marca precisa abrir nele, e não na lista.
    const { ok, corpo } = await buscar('/api/relatorios');
    const achada = ok && corpo.marcas.find((m) => m.slug === marcaNaUrl);
    if (achada) {
      mostrarDetalhe(achada.slug);
      abrirMarca(achada.slug, achada.marca);
    }
  }
  const { ok, corpo } = await buscar('/api/varredura');
  if (ok && corpo.emCurso) {
    // Recarregar a página no meio de uma apresentação não pode zerar a tela: o
    // servidor manda o histórico antes de continuar o stream.
    $('#marca').value = corpo.emCurso.marca;
    limparPalco(corpo.emCurso.marca);
    $('#botao-rodar').disabled = true;
    $('#botao-rodar').textContent = 'varrendo…';
    assinar(corpo.emCurso.id);
  }
})();
