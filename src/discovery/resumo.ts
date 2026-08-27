/**
 * Como o relatório de vigilância agrupa o que foi achado.
 *
 * Isto morava dentro do `vigiar.ts`, onde não dava para testar — e foi ali que a
 * lacuna mais cara ficou escondida por uma rodada inteira. Ver `parados`.
 *
 * O agrupamento é o produto: o cliente não quer uma lista de domínios, quer
 * saber quais têm prazo, quais viram negociação e quais não são nada.
 */
import type { NaturezaDominio } from './natureza.ts';
import type { EstadoDoCorreio } from './correio.ts';

export interface AchadoResumivel {
  dominio: string;
  natureza: NaturezaDominio;
  /** Merece atenção humana com urgência. Só loja que se apresenta como a marca. */
  ameaca: boolean;
  /** Titular do domínio é diferente da marca, conferido no RDAP. */
  incompativel: boolean;
  idadeDias?: number;
  /** Titular publicado pelo RDAP. Ausente em registry *thin*, que é a maioria. */
  titular?: string;
  /** Para onde o domínio levou, quando levou para outro lugar. */
  destino?: string;
  /** Estado da caixa de correio. Ausente quando o MX não foi consultado. */
  correio?: EstadoDoCorreio;
}

export interface Resumo<T> {
  /** Vende num domínio que não é da marca E se apresenta como ela. Tem prazo. */
  lojas: T[];
  /** Vende de verdade, mas não invoca a marca. Provável homônimo. */
  homonimos: T[];
  /** Domínio parado em nome de terceiro. Inventário e negociação, não incidente. */
  parados: T[];
  redirecionam: T[];
  /** Aponta para o site oficial — registro defensivo da própria marca. */
  defensivos: T[];
  /**
   * Não deu para classificar: fora do ar, erro, ou loja montada e trancada.
   *
   * Tem grupo próprio porque precisa APARECER. Enquanto não tinha, era o ponto
   * cego do relatório — e foi para cá que a loja Shopify trancada veio quando
   * deixou de ser contada como impostura. Mover achado para um grupo invisível é
   * o mesmo defeito que zerou "retidos sem operar" por uma rodada inteira.
   */
  inacessiveis: T[];
  /**
   * Montados para receber e-mail — e só os que têm caixa de verdade.
   *
   * Grupo próprio, e não agravante de `ameaca`, porque o sinal é ortogonal à
   * página. Medido na Havaianas: a impostura confirmada tem MX de estacionamento,
   * e os dois domínios com caixa configurada no nome da marca estavam em
   * `inacessiveis` — sem página para julgar, invisíveis no relatório inteiro.
   * Como agravante, o sinal desapareceria exatamente onde é o único que existe.
   *
   * Um domínio entra aqui E continua no grupo da sua natureza. Somar, nunca
   * mover: tirar a loja falsa da lista de urgência por ela ter MX seria o oposto
   * do que o sinal quer dizer.
   */
  correio: T[];
}

export function agrupar<T extends AchadoResumivel>(achados: readonly T[]): Resumo<T> {
  const porNatureza = (n: NaturezaDominio) => achados.filter((a) => a.natureza === n);

  return {
    // Mais novo primeiro: golpe ativo é recente por natureza — a economia dele é
    // curta, e o de 13 dias ainda está vendendo enquanto o de 6 meses talvez já
    // tenha sido cortado pelo meio de pagamento. Sem idade vai para o fim, onde
    // "não sei" pertence.
    lojas: achados
      .filter((a) => a.natureza === 'loja' && a.ameaca)
      .sort((x, y) => (x.idadeDias ?? Infinity) - (y.idadeDias ?? Infinity)),
    homonimos: achados.filter((a) => a.natureza === 'loja' && !a.ameaca),

    /**
     * Retidos sem operar — e a assimetria entre as duas metades é o conserto.
     *
     * `estacionado` é PROVA de retenção: a página diz que o domínio não opera.
     * Entra sem depender de titular, e tem de ser assim porque registry *thin*
     * (`.com`, `.net`, `.online`, `.site`, `.club`) não publica titular nenhum —
     * exigir `incompativel` zerava esta categoria em todo TLD que não é `.br`.
     * Foi o que fez quatro domínios de parking da GoDaddy contarem zero.
     *
     * `conteudo` é AUSÊNCIA de prova — página que o classificador não soube ler —
     * e continua exigindo titular incompatível. Sem essa metade, todo domínio
     * ilegível viraria "retido" e a lista de revisão humana viraria lixo.
     */
    parados: [
      ...porNatureza('estacionado'),
      ...porNatureza('conteudo').filter((a) => a.incompativel),
    ],

    redirecionam: porNatureza('redireciona'),
    defensivos: porNatureza('redireciona_para_oficial'),
    inacessiveis: porNatureza('inacessivel'),
    // `configurado` e nada mais. Dos dez domínios da Havaianas com MX, três
    // recusam e-mail por null MX, dois têm MX do estacionamento e um aponta para
    // `localhost`. Contar os dez faria o grupo gritar toda rodada.
    correio: achados.filter((a) => a.correio === 'configurado'),
  };
}

/** Um detentor só, e o sinal que autoriza dizer isso. */
export type MotivoDeConjunto = 'destino' | 'titular' | 'data';

export interface Conjunto<T> {
  motivo: MotivoDeConjunto;
  /** Presente quando o motivo é `titular`, ou quando a data agrupou com titular. */
  titular?: string;
  destino?: string;
  idadeDias?: number;
  dominios: T[];
}

/**
 * Titular que não é titular.
 *
 * Vários registries publicam um *placeholder* no campo em vez de omiti-lo.
 * Agrupar por essa string afirmaria "mesmo detentor" sobre domínios que só
 * compartilham o mesmo serviço de privacidade — e num relatório que se sustenta
 * em "nada aqui é veredito", essa é a afirmação mais cara que dá para errar.
 */
const PLACEHOLDER_TITULAR =
  /redacted|privacy|privac|gdpr|masked|withheld|not disclosed|data protected|whois ?guard|domains? by proxy|proxy service/i;

function titularPublicado(titular?: string): string | undefined {
  const limpo = titular?.trim();
  if (!limpo || PLACEHOLDER_TITULAR.test(limpo)) return undefined;
  return limpo;
}

/** Força de evidência. É a ordem em que os conjuntos são relatados. */
const FORCA: Record<MotivoDeConjunto, number> = { destino: 0, titular: 1, data: 2 };

/**
 * Domínios que são um detentor só, pelos três sinais que a vigilância enxerga.
 *
 * A saída da Cortez deu os três de graça: quatro domínios com idade idêntica
 * (2183 dias, `.net`/`.online`/`.site`/`.club`, titular redigido), e outros dois
 * com o mesmo titular publicado em datas diferentes apontando para o mesmo
 * destino (`stvkr.com`).
 *
 * A precedência é por força de evidência, e a ordem não é arbitrária:
 *
 *  · `destino` é o mais forte — observável direto na página, não passa pelo RDAP,
 *    não degrada em rajada e não desaparece em registry *thin*
 *  · `titular` nomeia um detentor, mas depende de a fonte publicar
 *  · `data` é o mais fraco — é o único que resta quando não há titular, e
 *    coincidência de calendário existe
 *
 * Nenhum dos três diz **intenção**: marca que se defende e quem retém para
 * revender registram igual. Por isso conjunto é bloco de leitura, não categoria
 * de ação — quem decide é a natureza de cada membro. E é por atravessar as
 * categorias que ele merece bloco próprio: o mesmo detentor pode ter um domínio
 * estacionado e outro vendendo, e esse cruzamento é a informação.
 *
 * Conjunto contido em outro já relatado não se repete — `{a,b}` por destino
 * dentro de `{a,b,c}` por titular é a mesma notícia duas vezes. O superconjunto
 * fica, porque acrescenta membro.
 */
export function conjuntos<T extends AchadoResumivel>(achados: readonly T[]): Conjunto<T>[] {
  const agrupadosPor = (chave: (a: T) => string | undefined): T[][] => {
    const mapa = new Map<string, T[]>();
    for (const a of achados) {
      const k = chave(a);
      if (k === undefined) continue;
      const grupo = mapa.get(k);
      if (grupo) grupo.push(a);
      else mapa.set(k, [a]);
    }
    return [...mapa.values()].filter((g) => g.length >= 2);
  };

  const candidatos: Conjunto<T>[] = [
    ...agrupadosPor((a) => a.destino?.trim() || undefined).map((g) => ({
      motivo: 'destino' as const,
      destino: g[0]!.destino!.trim(),
      dominios: g,
    })),
    ...agrupadosPor((a) => titularPublicado(a.titular)).map((g) => ({
      motivo: 'titular' as const,
      titular: titularPublicado(g[0]!.titular)!,
      dominios: g,
    })),
    // O titular entra na chave da data para nunca fundir dois titulares
    // conhecidos e diferentes num "detentor único" por coincidência de
    // calendário. Quem tem titular publicado também não se mistura com quem não
    // tem: agrupar seria afirmar mais do que a fonte disse.
    ...agrupadosPor((a) =>
      a.idadeDias === undefined ? undefined : `${a.idadeDias}|${titularPublicado(a.titular) ?? ''}`,
    ).map((g) => ({
      motivo: 'data' as const,
      idadeDias: g[0]!.idadeDias!,
      titular: titularPublicado(g[0]!.titular),
      dominios: g,
    })),
  ].sort((x, y) => FORCA[x.motivo] - FORCA[y.motivo] || y.dominios.length - x.dominios.length);

  const mantidos: Conjunto<T>[] = [];
  for (const c of candidatos) {
    const jaRelatado = mantidos.some((m) => {
      const membros = new Set(m.dominios.map((d) => d.dominio));
      return c.dominios.every((d) => membros.has(d.dominio));
    });
    if (!jaRelatado) mantidos.push(c);
  }
  return mantidos;
}
