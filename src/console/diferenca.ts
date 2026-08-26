/**
 * O que mudou entre duas rodadas da mesma marca.
 *
 * É o que transforma laudo em assinatura. Uma foto isolada não dá motivo para
 * escrever de novo no mês seguinte; "apareceu um domínio novo no seu nome" dá. E o
 * achado mais forte de 26/08/2026 só existiu porque a mesma marca foi varrida três
 * vezes: a `aurelia.shop` reescreveu a página duas vezes em dezesseis horas.
 *
 * Duas regras que valem mais que o resto do arquivo:
 *
 * **Entrar ou sair de `inacessivel` não é mudança de natureza.** A leitura falha
 * por TLS, timeout e 403 o tempo todo — 24 domínios só na Natura. Anunciar "virou
 * loja" quando a verdade é "hoje deu para abrir" manda ao cliente uma escalada que
 * não aconteceu, e é o tipo de erro que encerra a conversa.
 *
 * **Titular que desaparece não é troca de dono.** É a fonte degradando, que é o
 * defeito documentado do `rdap.registro.br`. Só conta troca quando os dois lados
 * publicam titular e os dois são diferentes.
 *
 * A ordenação é por importância da MUDANÇA, não do estado. Domínio que já era loja
 * e continua sendo não é notícia; domínio que virou loja é.
 */

export interface AchadoParaDiff {
  dominio: string;
  natureza: string;
  ameaca?: boolean;
  titular?: string;
  destino?: string;
  hash?: string;
  idadeDias?: number;
}

export interface RodadaParaDiff {
  marca: string;
  rodadaEm: string;
  respostasRdapDegradadas?: number;
  /**
   * Assinatura do classificador que produziu esta rodada.
   *
   * Existe porque o diff, sem ela, atribui ao mundo o que é do código: na
   * primeira vez que rodei isto de verdade, a `natura-exemplo-store.net` apareceu como
   * "não deu para ler (antes era loja)" e o domínio não havia mudado — a regra de
   * loja não lançada havia acabado de nascer.
   */
  motor?: string;
  /**
   * Quantas variações a leitura testou.
   *
   * Sem isto, comparar uma varredura de 300 contra uma de 800 reporta como
   * "deixou de existir" todo domínio que simplesmente não foi testado. Achado
   * olhando a tela, não o teste.
   */
  variacoes?: number;
  achados: AchadoParaDiff[];
}

export type TipoDeMudanca =
  | 'novo_vendendo'
  | 'virou_loja'
  | 'mudou_de_dono'
  | 'pagina_mudou'
  | 'destino_mudou'
  | 'novo'
  | 'sumiu'
  | 'agora_deu_para_ler'
  | 'nao_deu_para_ler'
  | 'nao_testado'
  | 'testado_agora';

export interface Mudanca {
  tipo: TipoDeMudanca;
  dominio: string;
  antes?: AchadoParaDiff;
  depois?: AchadoParaDiff;
  /** Uma frase, pronta para colar num e-mail. */
  resumo: string;
}

export interface Diferenca {
  marca: string;
  de: string;
  para: string;
  mudancas: Mudanca[];
  /** Domínios presentes nas duas rodadas sem nenhuma mudança. */
  iguais: number;
  /** Ressalva que precisa acompanhar a leitura do resultado. */
  aviso?: string;
}

/** Ordem de importância. É o desenho: a escalada vem antes do inventário. */
const ORDEM: Record<TipoDeMudanca, number> = {
  novo_vendendo: 0,
  virou_loja: 1,
  mudou_de_dono: 2,
  pagina_mudou: 3,
  destino_mudou: 4,
  novo: 5,
  sumiu: 6,
  agora_deu_para_ler: 7,
  nao_deu_para_ler: 8,
  nao_testado: 9,
  testado_agora: 10,
};

const NAO_LEU = 'inacessivel';
const vende = (a: AchadoParaDiff): boolean => a.natureza === 'loja' && a.ameaca === true;

export function comparar(anterior: RodadaParaDiff, atual: RodadaParaDiff): Diferenca {
  const mudancas: Mudanca[] = [];
  let iguais = 0;
  const avisos: string[] = [];

  if (anterior.rodadaEm === atual.rodadaEm) {
    avisos.push('as duas leituras são da mesma rodada — não há o que comparar');
  }
  if (anterior.motor && atual.motor && anterior.motor !== atual.motor) {
    avisos.push(
      'as duas leituras usaram versões diferentes do classificador: parte das ' +
        'diferenças pode ser do código e não dos domínios',
    );
  }
  const degradou = (atual.respostasRdapDegradadas ?? 0) > 0 || (anterior.respostasRdapDegradadas ?? 0) > 0;
  if (degradou) {
    avisos.push(
      'uma das rodadas teve resposta de registro degradada: troca de titular não é confiável nesta comparação',
    );
  }

  /**
   * Conjunto testado mudou de tamanho?
   *
   * As duas direções produzem frase falsa, e as duas apareceram no uso real:
   * conjunto que ENCOLHEU faz domínio não testado virar "morreu"; conjunto que
   * CRESCEU faz domínio nunca testado virar "apareceu". Nenhuma das duas é
   * observação — é mudança do que se olhou.
   */
  const conjuntoMenor =
    anterior.variacoes !== undefined &&
    atual.variacoes !== undefined &&
    atual.variacoes < anterior.variacoes;
  const conjuntoMaior =
    anterior.variacoes !== undefined &&
    atual.variacoes !== undefined &&
    atual.variacoes > anterior.variacoes;
  if (conjuntoMenor) {
    avisos.push(
      `a leitura nova testou ${atual.variacoes} variações contra ${anterior.variacoes} da anterior: ` +
        'domínio ausente pode não ter sido testado',
    );
  }
  if (conjuntoMaior) {
    avisos.push(
      `a leitura nova testou ${atual.variacoes} variações contra ${anterior.variacoes} da anterior: ` +
        'domínio que aparece agora pode só ter entrado no conjunto testado',
    );
  }

  const antesPor = new Map(anterior.achados.map((a) => [a.dominio, a]));
  const depoisPor = new Map(atual.achados.map((a) => [a.dominio, a]));

  const add = (tipo: TipoDeMudanca, dominio: string, resumo: string, a?: AchadoParaDiff, d?: AchadoParaDiff) => {
    mudancas.push({ tipo, dominio, resumo, antes: a, depois: d });
  };

  for (const [dominio, d] of depoisPor) {
    const a = antesPor.get(dominio);

    if (!a) {
      if (conjuntoMaior) {
        add(
          'testado_agora',
          dominio,
          `${dominio} entrou no conjunto testado nesta leitura — é ${d.natureza}` +
            `${vende(d) ? ' e vende com o nome da marca' : ''}. Não significa que apareceu agora; ` +
            'pode existir há anos.',
          undefined,
          d,
        );
      } else if (vende(d)) {
        add('novo_vendendo', dominio, `${dominio} apareceu e já está vendendo com o nome da marca.`, undefined, d);
      } else {
        add('novo', dominio, `${dominio} apareceu — ${d.natureza}.`, undefined, d);
      }
      continue;
    }

    // Primeiro a leitura, depois o conteúdo. Sem esta precedência, "não abriu
    // ontem e abriu hoje" viraria "mudou de natureza" — e é a diferença entre um
    // fato e um alarme falso.
    if (a.natureza === NAO_LEU && d.natureza !== NAO_LEU) {
      add(
        'agora_deu_para_ler',
        dominio,
        `${dominio} não abria na leitura anterior e agora abriu: é ${d.natureza}` +
          `${vende(d) ? ' e está vendendo com o nome da marca' : ''}. Pode estar assim desde antes.`,
        a,
        d,
      );
      continue;
    }
    if (a.natureza !== NAO_LEU && d.natureza === NAO_LEU) {
      add(
        'nao_deu_para_ler',
        dominio,
        `${dominio} não deu para ler nesta rodada (antes era ${a.natureza}). Não significa que mudou.`,
        a,
        d,
      );
      continue;
    }

    if (!vende(a) && vende(d)) {
      add('virou_loja', dominio, `${dominio} era ${a.natureza} e agora vende com o nome da marca.`, a, d);
      continue;
    }

    const titularAntes = a.titular?.trim();
    const titularDepois = d.titular?.trim();
    if (titularAntes && titularDepois && titularAntes !== titularDepois) {
      add('mudou_de_dono', dominio, `${dominio} mudou de titular: era ${titularAntes}, agora é ${titularDepois}.`, a, d);
      continue;
    }

    if (a.hash && d.hash && a.hash !== d.hash) {
      add('pagina_mudou', dominio, `${dominio} reescreveu a página — título ou cabeçalhos mudaram.`, a, d);
      continue;
    }

    const destinoAntes = a.destino?.trim();
    const destinoDepois = d.destino?.trim();
    if (destinoAntes && destinoDepois && destinoAntes !== destinoDepois) {
      add('destino_mudou', dominio, `${dominio} passou a redirecionar para ${destinoDepois} (era ${destinoAntes}).`, a, d);
      continue;
    }

    iguais++;
  }

  for (const [dominio, a] of antesPor) {
    if (depoisPor.has(dominio)) continue;
    if (conjuntoMenor) {
      add(
        'nao_testado',
        dominio,
        `${dominio} não estava entre as ${atual.variacoes} variações desta leitura — ` +
          'não significa que morreu.',
        a,
        undefined,
      );
    } else {
      add('sumiu', dominio, `${dominio} deixou de resolver em DNS (era ${a.natureza}).`, a, undefined);
    }
  }

  mudancas.sort((x, y) => ORDEM[x.tipo] - ORDEM[y.tipo] || x.dominio.localeCompare(y.dominio));

  return {
    marca: atual.marca,
    de: anterior.rodadaEm,
    para: atual.rodadaEm,
    mudancas,
    iguais,
    aviso: avisos.length ? avisos.join(' · ') : undefined,
  };
}
