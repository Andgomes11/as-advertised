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
 *
 * Hash exato, e não similaridade aproximada — medido, não suposto. Em 26/08/2026,
 * sobre as 296 impressões já gravadas, trocar por semelhança de trigramas produz
 * 969 pares novos e quase todos são **template de provedor**, não de operador:
 * "Rebrandly", "HugeDomains", a página de venda do GoDaddy com preços diferentes.
 * Agrupar isso afirma "estes dois domínios estão estacionados no mesmo mercado",
 * que é verdade e não serve para nada. O caso que importa — `havaianas-shop.shop`
 * e `havaians.shop`, a mesma cópia em duas fachadas — o hash exato já pega, porque
 * quem copia um template copia o título junto.
 *
 * O dnstwist faz melhor com ssdeep/TLSH sobre o HTML inteiro e pHash sobre
 * screenshot, e faz melhor justamente por usar o corpo da página, que carrega
 * muito mais sinal que título e cabeçalho. Revisitar exige guardar o HTML, que é
 * outra decisão. Sobre o que se guarda hoje, aproximado perde para exato.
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
