/**
 * A impressão digital da página — o que o operador não troca entre fachadas.
 *
 * Na primeira rodada, o achado mais forte saiu à mão: `marca-shop-exemplo.shop` e
 * `marca-exemplo.shop` tinham o mesmo título e os mesmos cabeçalhos em dois domínios
 * distintos. Um operador, duas fachadas — e foi isso que virou "provavelmente é
 * um caso e não quatro" no e-mail para a marca, que é a frase mais útil de
 * todo o relatório para quem vai tratar.
 *
 * Título e cabeçalhos, não a página inteira: o corpo muda entre requisições
 * (carrossel, contador de estoque, token de sessão, anúncio) e o hash de página
 * inteira nunca casaria duas vezes. O que se repete entre fachadas é a cópia
 * escrita pelo operador.
 *
 * O hash é gravado na saída JSON para que o cruzamento entre marcas — que é onde
 * ele vale mais — seja feito depois, sobre o arquivo, sem rodar a rede de novo.
 */
import { createHash } from 'node:crypto';

export interface ImpressaoDaPagina {
  titulo: string;
  cabecalhos: string[];
  /** sha256 truncado do título + cabeçalhos normalizados. */
  hash: string;
}

const texto = (bruto: string): string =>
  bruto
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function impressaoDaPagina(html: string): ImpressaoDaPagina | undefined {
  const titulo = texto(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');

  const cabecalhos: string[] = [];
  for (const m of html.matchAll(/<h[1-3][^>]*>([\s\S]{0,300}?)<\/h[1-3]>/gi)) {
    const t = texto(m[1] ?? '');
    if (t) cabecalhos.push(t);
  }

  // Ausência não é identidade. Sem isto, toda página quebrada da varredura —
  // SPA de parking, erro sem título, corpo vazio — viraria um único "mesmo
  // operador" que não existe, e seria o conjunto mais numeroso do relatório.
  if (!titulo && cabecalhos.length === 0) return undefined;

  const hash = createHash('sha256')
    .update([titulo, ...cabecalhos].join('\n').toLowerCase())
    .digest('hex')
    .slice(0, 16);

  return { titulo, cabecalhos, hash };
}
