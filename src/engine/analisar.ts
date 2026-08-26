/**
 * O motor. Manual §3, passos 5 a 7.
 *
 * Recebe um caso já extraído, aplica as regras aplicáveis, classifica e
 * devolve a análise estruturada. Não escreve o laudo — isso é outro passo,
 * porque a mesma análise alimenta WhatsApp, página, extensão e API com
 * formatos diferentes.
 */
import { classificar } from '../domain/classificacao.ts';
import {
  regrasDeFornecedor,
  regrasDeJornada,
  regrasDeOferta,
  selecionarRegra,
} from '../rules/registry.ts';
import { FONTE_MATERIAL } from '../rules/jornada.ts';
import type { SourceAdapter } from '../sources/adapter.ts';
import type { AchadoRegra, Analise, CasoExtraido } from '../domain/types.ts';

export interface OpcoesAnalise {
  fontes: SourceAdapter;
  /** Desliga as regras J, para medir o motor regulatório isolado. */
  ignorarJornada?: boolean;
}

export async function analisar(
  caso: CasoExtraido,
  opcoes: OpcoesAnalise,
): Promise<Analise> {
  const achados: AchadoRegra[] = [];

  // Regras de alegação: uma consulta por alegação, em paralelo.
  const pendentes = caso.alegacoes.map(async (alegacao) => {
    const regra = selecionarRegra(caso.categoria, alegacao.tipo);
    if (!regra) {
      const semRegra: AchadoRegra = {
        // Não carimba uma regra real: o veredito não veio de nenhuma delas.
        regra: 'SEM-REGRA',
        alegacaoId: alegacao.id,
        tipoAlegacao: alegacao.tipo,
        resultado: 'Dados insuficientes',
        confianca: 'Baixa',
        gravidadeCandidata: 'Informativa',
        achado: 'Não existe regra aplicável a esta alegação nesta versão.',
        evidencias: [],
        cuidado: 'Caso fora do escopo automatizado. Manual §10.4.',
        limitacao: `Sem regra para tipo "${alegacao.tipo}" na categoria "${caso.categoria}".`,
      };
      return semRegra;
    }
    return regra.avaliar(caso, alegacao, opcoes.fontes);
  });

  achados.push(...(await Promise.all(pendentes)));

  // Regras de jornada: síncronas, sem I/O.
  if (!opcoes.ignorarJornada && caso.jornada) {
    for (const regra of regrasDeJornada()) {
      const achado = regra.avaliar(caso);
      if (achado) achados.push(achado);
    }
  }

  // Regras de oferta: anúncio contra destino. Mesma forma das J — puras.
  if (caso.oferta) {
    for (const regra of regrasDeOferta()) {
      const achado = regra.avaliar(caso);
      if (achado) achados.push(achado);
    }
  }

  // Regras de fornecedor: identificação de quem vende.
  if (caso.fornecedor) {
    for (const regra of regrasDeFornecedor()) {
      const achado = regra.avaliar(caso);
      if (achado) achados.push(achado);
    }
  }

  const classificacao = classificar(achados);

  return {
    casoId: caso.id,
    categoria: caso.categoria,
    achados,
    classificacao,
    evidenciaRastreavel: rastreavel(achados),
    limitacoes: unicos(achados.map((a) => a.limitacao).filter(ehTexto)),
    cuidados: unicos(
      achados
        .filter((a) => a.resultado === 'Contradita' || a.resultado === 'Confirmada')
        .map((a) => a.cuidado),
    ),
  };
}

/**
 * Manual: "Nenhuma resposta sai sem evidência rastreável."
 *
 * Evidência de fonte externa precisa de URL e data de acesso. Evidência cujo
 * fonte é o material do próprio usuário é rastreável pelo material arquivado.
 * Um caso sem nenhuma evidência não é rastreável — não é um laudo, é um "não
 * consegui verificar".
 */
function rastreavel(achados: readonly AchadoRegra[]): boolean {
  const comEvidencia = achados.filter((a) => a.evidencias.length > 0);
  if (comEvidencia.length === 0) return false;
  return comEvidencia.every((a) =>
    a.evidencias.every(
      (e) => e.fonte === FONTE_MATERIAL || (ehTexto(e.url) && ehTexto(e.dataAcesso)),
    ),
  );
}

function ehTexto(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function unicos(valores: readonly string[]): string[] {
  return [...new Set(valores)];
}
