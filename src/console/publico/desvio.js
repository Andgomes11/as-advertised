/**
 * Onde este domínio difere do nome real da marca.
 *
 * É a peça de assinatura da tela de apresentação. A enganação vive em uma letra —
 * `aurelas.shop` suprime um "a", `aurelra.com` troca o "i" por "l" — e mostrar
 * QUAL letra é o argumento inteiro: quem assiste entende sozinho, sem ninguém
 * explicar.
 *
 * Alinha o rótulo do domínio contra a raiz da marca pela maior subsequência comum
 * e devolve pedaços marcados como `igual`, `extra` (letra que sobra no domínio),
 * `falta` (letra que o nome real tem e o domínio não) e `tld`.
 *
 * Roda no navegador e é importado pelo teste — sem dependência de DOM.
 */

/** Só letra e dígito, sem acento e sem caixa: o que dá para comparar. */
const norma = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Normaliza o rótulo E guarda, para cada caractere normalizado, o trecho ORIGINAL
 * que o produziu — incluindo o que a normalização descartou antes dele.
 *
 * Sem isto, os índices divergem no primeiro caractere removido: em
 * `aurelia-shop`, o hífen sai da forma normalizada e todo `rotulo[i]` seguinte
 * aponta uma casa à esquerda. O efeito era marcar a letra errada na tela — mostrar
 * `[-sho]` e comer o "p" — que é pior do que não marcar nada.
 */
function fatiar(rotulo) {
  const chaves = [];
  const pedacos = [];
  let pendente = '';
  for (const ch of rotulo) {
    const n = norma(ch);
    if (n === '') {
      pendente += ch;
      continue;
    }
    // Um caractere pode normalizar para mais de um (ligadura, por exemplo).
    for (let k = 0; k < n.length; k++) {
      chaves.push(n[k]);
      pedacos.push(k === 0 ? pendente + ch : '');
    }
    pendente = '';
  }
  // Sobra descartada no fim do rótulo (hífen final, por exemplo) precisa aparecer.
  return { chaves: chaves.join(''), pedacos, cauda: pendente };
}

export function marcarDesvio(dominio, marca) {
  const ponto = dominio.indexOf('.');
  const rotulo = ponto === -1 ? dominio : dominio.slice(0, ponto);
  const tld = ponto === -1 ? '' : dominio.slice(ponto);
  const fim = tld ? [{ t: 'tld', v: tld }] : [];

  const { chaves: a, pedacos, cauda } = fatiar(rotulo);
  const b = norma(marca);
  // Marca curta demais não marca nada: com duas ou três letras, quase todo
  // domínio teria destaque e o destaque deixaria de significar algo. É a mesma
  // prudência que o classificador usa para nome curto.
  if (b.length < 4 || a.length === 0 || a.length > 60) {
    return [{ t: 'igual', v: rotulo }, ...fim];
  }

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Int16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const partes = [];
  const juntar = (t, v) => {
    const ultimo = partes[partes.length - 1];
    if (ultimo && ultimo.t === t) ultimo.v += v;
    else partes.push({ t, v });
  };

  // O rótulo original é preservado caractere a caractere (caixa e pontuação); a
  // comparação usa a forma normalizada, mas quem vai para a tela é o que está no
  // domínio de verdade.
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      juntar('igual', pedacos[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      juntar('extra', pedacos[i]);
      i++;
    } else {
      juntar('falta', b[j]);
      j++;
    }
  }
  while (i < m) {
    juntar('extra', pedacos[i]);
    i++;
  }
  if (cauda) juntar('extra', cauda);
  while (j < n) {
    juntar('falta', b[j]);
    j++;
  }

  return [...partes, ...fim];
}
