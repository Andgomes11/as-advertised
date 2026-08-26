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
 * (detentor, operador, infraestrutura ou mercado) e a conferência humana, quando
 * existe. Classificação fica aqui, testada, e não no CSS.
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
 * O que o grupo é, e a regra depende do SINAL — não é a mesma para os três.
 *
 * Foi o dado real que ensinou: com uma regra só, os grupos de titular saíam como
 * `infraestrutura`, porque as páginas deles estavam todas paradas. Isso dizia "é
 * só a mesma hospedagem" sobre uma pessoa nomeada no registro detendo domínios de
 * duas marcas — o oposto do que o registro afirma.
 *
 * `detentor` — mesmo titular publicado no registro. O mais forte, porque não é
 *   inferência: é o que a fonte diz. Independe de a página estar vendendo.
 * `operador` — mesma página ou mesmo destino, com pelo menos um membro vendendo.
 *   Alguém está operando fachada; quem, não se sabe daqui.
 * `infraestrutura` — mesma página, todos parados. O que se repete é o template do
 *   provedor, e ler isso como operador é acusar por coincidência de hospedagem.
 * `mercado` — o destino é vitrine de venda de domínio. Não é detentor nenhum.
 */
export type TipoDeGrupo = 'detentor' | 'operador' | 'infraestrutura' | 'mercado';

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
  'forsale.godaddy.com',
  'hugedomains.com',
  'dan.com',
  'afternic.com',
  'sedo.com',
  'above.com',
  'domainmarket.com',
  'undeveloped.com',
  'bodis.com',
  'parkingcrew.net',
  'sedoparking.com',
  'cashparking.com',
]);

/** Mesma guarda do `resumo.ts`: placeholder de privacidade não é titular. */
const PLACEHOLDER_TITULAR =
  /redacted|privacy|privac|gdpr|masked|withheld|not disclosed|data protected|whois ?guard|domains? by proxy|proxy service/i;

/** Naturezas em que nada está sendo vendido. Grupo só delas é hospedagem, não gente. */
const PARADAS = new Set([
  'estacionado',
  'conteudo',
  'inacessivel',
  'redireciona',
  'redireciona_para_oficial',
]);

export function cruzar(
  rodadas: readonly RodadaParaCruzar[],
  conferido: Record<string, Conferencia>,
): GrupoEntreMarcas[] {
  interface Bruto {
    membros: MembroCruzado[];
    naturezas: Set<string>;
  }
  const mapas: Record<GrupoEntreMarcas['sinal'], Map<string, Bruto>> = {
    titular: new Map(),
    destino: new Map(),
    impressao: new Map(),
  };

  const chavesDe = (a: AchadoParaCruzar): Partial<Record<GrupoEntreMarcas['sinal'], string>> => {
    const titular = a.titular?.trim();
    return {
      titular: titular && !PLACEHOLDER_TITULAR.test(titular) ? titular : undefined,
      destino: a.destino?.trim() || undefined,
      impressao: a.hash?.trim() || undefined,
    };
  };

  for (const rodada of rodadas) {
    for (const a of rodada.achados) {
      const chaves = chavesDe(a);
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

      // A ordem das perguntas é o desenho. Vitrine primeiro, porque marketplace
      // não é detentor de nada. Titular depois, porque é o único sinal que a
      // fonte afirma em vez de o motor inferir. Só então a página.
      const tipo: TipoDeGrupo = MERCADOS.has(chave.toLowerCase())
        ? 'mercado'
        : sinal === 'titular'
          ? 'detentor'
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

  /**
   * Tipo primeiro, tamanho depois.
   *
   * Ordenar só por tamanho enterrava o achado: o grupo do `forsale.godaddy.com`
   * tem 19 marcas e 66 domínios e é apenas o mercado, enquanto os detentores
   * nomeados no registro têm duas marcas cada e são a notícia. Tamanho mede
   * volume; tipo mede o que a fonte afirma.
   */
  const FORCA_DO_TIPO: Record<TipoDeGrupo, number> = {
    detentor: 0,
    operador: 1,
    infraestrutura: 2,
    mercado: 3,
  };
  return grupos.sort(
    (a, b) =>
      FORCA_DO_TIPO[a.tipo] - FORCA_DO_TIPO[b.tipo] ||
      b.marcas.length - a.marcas.length ||
      b.membros.length - a.membros.length,
  );
}
