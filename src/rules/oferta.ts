/**
 * Regras OFR — anúncio versus página de destino.
 *
 * Nascem de um caso real: um criativo com "50 itens" e "R$ 17,90" lado a lado,
 * cujo destino vendia 50 itens por R$ 177,17 e R$ 17,90 pela caixa de 5. Nenhuma
 * das afirmações era falsa. O kit de 50 existe, o preço de R$ 17,90 existe, os
 * 44% de desconto existem. A enganação está na composição e na omissão do
 * "a partir de" que o próprio site escreve — CDC art. 37 §1º e §3º.
 *
 * Isso é invisível para o motor regulatório, que pergunta "esta alegação é
 * verdadeira?" a uma fonte oficial. Aqui a pergunta é outra: "o que foi
 * prometido é o que está sendo vendido?". Nenhum órgão responde isso, e as
 * duas pontas da comparação já estão com a pessoa.
 *
 * Como as J-*, são puras: leem campo estruturado que o enriquecimento preencheu
 * e não fazem I/O. Diferente das J-*, a evidência não é o material do usuário e
 * sim a página de destino, então carrega URL e data de acesso.
 */
import type { AchadoRegra, DestinoVerificado, Evidencia } from '../domain/types.ts';
import type { RegraDeJornada } from './tipos.ts';

/** Diferença abaixo disto é arredondamento de centavo, não divergência. */
const TOLERANCIA = 0.01;

export function reais(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',')}`;
}

function evidenciaDoDestino(destino: DestinoVerificado, achadoObjetivo: string): Evidencia {
  return {
    fonte: 'Página de destino do anúncio',
    forca: 'Alta',
    relacao: 'Contradiz',
    achadoObjetivo,
    url: destino.url,
    dataAcesso: destino.dataAcesso,
  };
}

const OFR01: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'OFR-01',
  categoria: 'Comércio',
  pergunta: 'O preço em destaque no anúncio é o preço do produto ou o piso de uma faixa?',
  cuidado:
    'Anunciar o menor preço de uma faixa é legítimo quando o anúncio diz "a partir de". O sinal é a omissão dessa qualificação, não a faixa em si.',
  avaliar(caso) {
    const o = caso.oferta;
    const d = o?.destino;
    if (o?.precoAnunciado === undefined || !d) return null;
    if (o.indicaFaixa === true) return null;
    if (d.precoMinimo === undefined || d.precoMaximo === undefined) return null;
    if (d.precoMaximo - d.precoMinimo <= TOLERANCIA) return null;
    // Só dispara quando o anúncio exibe justamente o piso. Preço intermediário
    // anunciado é outra conversa — e provavelmente é o preço de uma variação real.
    if (Math.abs(o.precoAnunciado - d.precoMinimo) > TOLERANCIA) return null;

    return {
      regra: 'OFR-01',
      tipoAlegacao: 'Oferta',
      resultado: 'Contradita',
      confianca: 'Alta',
      gravidadeCandidata: 'Alta',
      achado:
        `O anúncio mostra ${reais(o.precoAnunciado)} como se fosse o preço, mas na página ` +
        `esse é o menor valor de uma faixa que vai até ${reais(d.precoMaximo)}.`,
      evidencias: [
        evidenciaDoDestino(
          d,
          `Faixa de preço no destino: ${reais(d.precoMinimo)} a ${reais(d.precoMaximo)}. Anúncio exibe ${reais(o.precoAnunciado)} sem qualificar como piso.`,
        ),
      ],
      cuidado: this.cuidado,
    };
  },
};

const OFR02: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'OFR-02',
  categoria: 'Comércio',
  pergunta: 'O que o anúncio destaca custa o preço que o anúncio mostra?',
  cuidado:
    'Produto com variações mostra preços diferentes legitimamente. O sinal é o atributo em destaque no criativo não pertencer à variação daquele preço.',
  avaliar(caso) {
    const o = caso.oferta;
    const d = o?.destino;
    if (o?.precoAnunciado === undefined || !o.atributoDestaque || !d) return null;
    if (d.precoDoAtributo === undefined) return null;
    if (d.precoDoAtributo - o.precoAnunciado <= TOLERANCIA) return null;

    const vezes = o.precoAnunciado > 0 ? d.precoDoAtributo / o.precoAnunciado : 0;
    const quanto = vezes >= 2 ? ` — ${vezes.toFixed(1).replace('.', ',')} vezes mais` : '';
    return {
      regra: 'OFR-02',
      tipoAlegacao: 'Oferta',
      resultado: 'Contradita',
      confianca: 'Alta',
      gravidadeCandidata: 'Alta',
      achado:
        `O anúncio destaca "${o.atributoDestaque}" junto de ${reais(o.precoAnunciado)}, mas ` +
        `"${o.atributoDestaque}" custa ${reais(d.precoDoAtributo)} na página${quanto}.`,
      evidencias: [
        evidenciaDoDestino(
          d,
          `"${o.atributoDestaque}" no destino: ${reais(d.precoDoAtributo)}. Preço exibido no anúncio: ${reais(o.precoAnunciado)}.`,
        ),
      ],
      cuidado: this.cuidado,
    };
  },
};

const OFR03: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'OFR-03',
  categoria: 'Comércio',
  pergunta: 'O preço riscado do anúncio corresponde ao preço de referência do destino?',
  cuidado:
    'Preço de referência muda com o tempo e a leitura do destino é de hoje, não da data do anúncio. Divergência pede explicação, não conclusão.',
  avaliar(caso) {
    const o = caso.oferta;
    const d = o?.destino;
    if (o?.ancoraAnunciada === undefined || !d || d.ancora === undefined) return null;
    if (o.ancoraAnunciada - d.ancora <= TOLERANCIA) return null;

    return {
      regra: 'OFR-03',
      tipoAlegacao: 'Oferta',
      // Confiança Média por causa da defasagem temporal, e como Alta exige mais
      // que isso, este achado sozinho não interrompe ninguém — informa.
      resultado: 'Contradita',
      confianca: 'Média',
      gravidadeCandidata: 'Atenção',
      achado:
        `O anúncio risca ${reais(o.ancoraAnunciada)} como preço anterior, mas a página ` +
        `mostra ${reais(d.ancora)} — o desconto é menor do que o anunciado.`,
      evidencias: [
        evidenciaDoDestino(
          d,
          `Preço de referência no destino: ${reais(d.ancora)}. Âncora no anúncio: ${reais(o.ancoraAnunciada)}.`,
        ),
      ],
      cuidado: this.cuidado,
      limitacao:
        'A página foi lida hoje; o anúncio pode ser anterior a uma mudança de preço legítima.',
    };
  },
};

const OFR04: RegraDeJornada = {
  forma: 'jornada',
  codigo: 'OFR-04',
  categoria: 'Comércio',
  pergunta: 'A oferta anunciada existe na página de destino?',
  cuidado:
    'Produto esgotado não é oferta inexistente. CDC art. 30: o que foi anunciado vincula quem anunciou, mas conferir se a página não mudou depois é parte da leitura.',
  avaliar(caso) {
    const d = caso.oferta?.destino;
    if (!d || d.ofertaLocalizada === undefined || d.ofertaLocalizada === true) return null;

    if (d.ofertaLocalizada === null) {
      return {
        regra: 'OFR-04',
        tipoAlegacao: 'Oferta',
        resultado: 'Não verificada',
        confianca: 'Baixa',
        gravidadeCandidata: 'Informativa',
        achado: 'Não consegui abrir a página de destino para conferir a oferta.',
        evidencias: [],
        cuidado: this.cuidado,
        limitacao:
          'A página de destino não pôde ser lida. Isso não significa que a oferta não exista.',
      };
    }

    return {
      regra: 'OFR-04',
      tipoAlegacao: 'Oferta',
      resultado: 'Contradita',
      confianca: 'Alta',
      gravidadeCandidata: 'Alta',
      achado: 'A oferta anunciada não foi localizada na página de destino.',
      evidencias: [
        evidenciaDoDestino(d, 'Oferta do anúncio não localizada na página de destino.'),
      ],
      cuidado: this.cuidado,
    };
  },
};

export const REGRAS_OFERTA: readonly RegraDeJornada[] = [OFR01, OFR02, OFR03, OFR04];
