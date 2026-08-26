/**
 * Carrega o fixture gerado por tools/extract-planilha.py e monta:
 *  - a entrada do motor (CasoExtraido), sem nenhum dado de veredito;
 *  - o gabarito (o que a planilha anotou), usado só para comparação.
 *
 * Regra de ouro: o CasoExtraido NÃO carrega conclusaoManual, gravidade,
 * confiança nem resultado da alegação. Se carregasse, a avaliação mediria
 * vazamento em vez de detecção.
 */
import { readFileSync } from 'node:fs';
import { derivarAgravantes } from './agravantes-da-planilha.ts';
import type {
  AlegacaoExtraida,
  CasoExtraido,
  Categoria,
  Confianca,
  Evidencia,
  ForcaFonte,
  Gravidade,
  RelacaoEvidencia,
  ResultadoAlegacao,
  TipoAlegacao,
} from '../domain/types.ts';

export interface CasoPlanilha {
  id: string;
  categoria: string;
  grupoAlvo: string;
  plataforma: string | null;
  textoPromessa: string | null;
  entidadeMencionada: string | null;
  anunciante: string | null;
  urlInicial: string | null;
  urlFinal: string | null;
  dominio: string | null;
  precoCobranca: string | null;
  dadosSolicitados: string | null;
  formaPagamento: string | null;
  sinaisIniciais: string | null;
  conclusaoManual: string | null;
  gravidade: string | null;
  confianca: string | null;
  evidenciaRastreavel: string | null;
  tempoAnaliseMin: number | null;
  falsoPositivo: string | null;
}

export interface AlegacaoPlanilha {
  id: string;
  casoId: string;
  ordem: number;
  texto: string;
  tipo: string;
  entidade: string | null;
  regraAplicada: string | null;
  resultado: string;
  gravidade: string | null;
  confianca: string | null;
}

export interface EvidenciaPlanilha {
  id: string;
  casoId: string;
  alegacaoId: string;
  tipo: string | null;
  fonte: string | null;
  forcaFonte: string | null;
  relacao: string | null;
  achadoObjetivo: string | null;
  url: string | null;
  dataAcesso: string | null;
}

export interface Gabarito {
  casoId: string;
  grupoAlvo: 'Problemático' | 'Legítimo';
  gravidade: Gravidade;
  confianca: Confianca;
  /** Verdade que importa para o produto: o caso deve gerar alerta? */
  deveAlertar: boolean;
  porAlegacao: Map<string, { resultado: ResultadoAlegacao; gravidade: Gravidade; regra: string | null }>;
  tempoAnaliseMin: number | null;
}

export interface FixtureCarregado {
  origem: string;
  natureza: string;
  entradas: CasoExtraido[];
  gabaritos: Map<string, Gabarito>;
  /** Evidências gravadas, por ID de alegação — consumidas pelo FixtureAdapter. */
  evidenciasPorAlegacao: Map<string, Evidencia[]>;
}

export function carregarFixture(caminho: string): FixtureCarregado {
  const bruto = JSON.parse(readFileSync(caminho, 'utf8')) as {
    origem: string;
    natureza: string;
    casos: CasoPlanilha[];
    alegacoes: AlegacaoPlanilha[];
    evidencias: EvidenciaPlanilha[];
  };

  const alegacoesPorCaso = agrupar(bruto.alegacoes, (a) => a.casoId);
  const evidenciasPorAlegacao = new Map<string, Evidencia[]>();
  for (const e of bruto.evidencias) {
    const lista = evidenciasPorAlegacao.get(e.alegacaoId) ?? [];
    lista.push({
      fonte: e.fonte ?? 'não informada',
      forca: comoForca(e.forcaFonte),
      relacao: comoRelacao(e.relacao),
      achadoObjetivo: e.achadoObjetivo ?? '',
      url: e.url ?? undefined,
      dataAcesso: e.dataAcesso ?? undefined,
    });
    evidenciasPorAlegacao.set(e.alegacaoId, lista);
  }

  const entradas: CasoExtraido[] = [];
  const gabaritos = new Map<string, Gabarito>();

  for (const caso of bruto.casos) {
    const alegacoes = (alegacoesPorCaso.get(caso.id) ?? [])
      .slice()
      .sort((a, b) => a.ordem - b.ordem);

    const extraidas: AlegacaoExtraida[] = alegacoes.map((a) => ({
      id: a.id,
      ordem: a.ordem,
      texto: a.texto,
      tipo: comoTipoAlegacao(a.tipo),
      entidade: a.entidade ?? undefined,
    }));

    entradas.push({
      id: caso.id,
      categoria: comoCategoria(caso.categoria),
      plataforma: caso.plataforma ?? undefined,
      textoPromessa: caso.textoPromessa ?? undefined,
      entidadeMencionada: caso.entidadeMencionada ?? undefined,
      anunciante: caso.anunciante ?? undefined,
      dominio: caso.dominio ?? undefined,
      urlInicial: caso.urlInicial ?? undefined,
      urlFinal: caso.urlFinal ?? undefined,
      alegacoes: extraidas,
      agravantes: derivarAgravantes(caso),
      // A planilha não registra sinais de jornada. As regras J não disparam
      // nesta amostra — e é por isso que o relatório diz isso em voz alta.
      jornada: undefined,
    });

    const gravidade = comoGravidade(caso.gravidade);
    gabaritos.set(caso.id, {
      casoId: caso.id,
      grupoAlvo: caso.grupoAlvo === 'Legítimo' ? 'Legítimo' : 'Problemático',
      gravidade,
      confianca: comoConfianca(caso.confianca),
      deveAlertar: gravidade === 'Alta' || gravidade === 'Crítica',
      porAlegacao: new Map(
        alegacoes.map((a) => [
          a.id,
          {
            resultado: comoResultado(a.resultado),
            gravidade: comoGravidade(a.gravidade),
            regra: a.regraAplicada,
          },
        ]),
      ),
      tempoAnaliseMin: caso.tempoAnaliseMin,
    });
  }

  return {
    origem: bruto.origem,
    natureza: bruto.natureza,
    entradas,
    gabaritos,
    evidenciasPorAlegacao,
  };
}

// ─────────────────────────────────────────────── normalização

function agrupar<T>(itens: T[], chave: (t: T) => string): Map<string, T[]> {
  const mapa = new Map<string, T[]>();
  for (const item of itens) {
    const k = chave(item);
    const lista = mapa.get(k) ?? [];
    lista.push(item);
    mapa.set(k, lista);
  }
  return mapa;
}

function exigir<T extends string>(valor: string | null, validos: readonly T[], campo: string): T {
  const t = (valor ?? '').trim();
  const achado = validos.find((v) => v.toLowerCase() === t.toLowerCase());
  if (!achado) {
    throw new Error(`valor inesperado em ${campo}: "${valor}". Esperado um de: ${validos.join(', ')}`);
  }
  return achado;
}

const comoCategoria = (v: string | null): Categoria =>
  exigir(v, ['Programas públicos', 'Saúde', 'Investimentos', 'Jornada'] as const, 'categoria');

const comoGravidade = (v: string | null): Gravidade =>
  exigir(v, ['Informativa', 'Atenção', 'Alta', 'Crítica'] as const, 'gravidade');

const comoConfianca = (v: string | null): Confianca =>
  exigir(v, ['Baixa', 'Média', 'Alta'] as const, 'confiança');

const comoResultado = (v: string | null): ResultadoAlegacao =>
  exigir(
    v,
    ['Confirmada', 'Contradita', 'Não verificada', 'Dados insuficientes'] as const,
    'resultado',
  );

const comoRelacao = (v: string | null): RelacaoEvidencia =>
  exigir(v, ['Sustenta', 'Contradiz', 'Contextualiza'] as const, 'relação');

const comoForca = (v: string | null): ForcaFonte =>
  exigir(v, ['Insuficiente', 'Baixa', 'Média', 'Alta'] as const, 'força da fonte');

const comoTipoAlegacao = (v: string | null): TipoAlegacao =>
  exigir(
    v,
    [
      'Existência de programa',
      'Identidade/autoridade',
      'Procedimento/cobrança',
      'Registro/regularização',
      'Compatibilidade de finalidade',
      'Autorização/registro',
      'Alerta/suspensão',
      'Jornada',
    ] as const,
    'tipo de alegação',
  );
