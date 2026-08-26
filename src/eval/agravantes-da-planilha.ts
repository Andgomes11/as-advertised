/**
 * SHIM DE AVALIAÇÃO — não faz parte do motor.
 *
 * O motor recebe agravantes como campos estruturados, preenchidos pelo passo
 * de extração (que ainda não existe). A planilha de validação, porém, só tem
 * prosa: "Domínio fora de gov.br; urgência; coleta de dados sensíveis;
 * cobrança imediata via Pix".
 *
 * Este arquivo faz a ponte por léxico, para que o fixture rode hoje. Ele vive
 * em src/eval/ de propósito: é andaime, não produto. Quando o extrator existir,
 * este arquivo morre e os agravantes passam a vir dele.
 *
 * Limitação conhecida e assumida: um léxico não distingue "cobrança imediata
 * via Pix" de "cobrança não informada" com a mesma confiabilidade que uma
 * leitura humana. Divergências entre o nível calculado e o nível anotado na
 * planilha devem ser lidas primeiro como falha deste shim, e só depois como
 * falha da classificação.
 */
import type { Agravantes } from '../domain/types.ts';
import type { CasoPlanilha } from './fixture.ts';

/** Campos que a planilha preenche com "não informado" em vez de deixar vazios. */
const AUSENTE = /^(n[ãa]o (informado|informada|detalhado|detalhada|preservado|preservada|se aplica)|-|—)$/i;

function informado(valor: string | null | undefined): string {
  if (!valor) return '';
  const t = valor.trim();
  if (AUSENTE.test(t)) return '';
  return t;
}

function juntar(...valores: Array<string | null | undefined>): string {
  return valores.map(informado).filter(Boolean).join(' | ');
}

const MEIO_DE_PAGAMENTO =
  /\b(pix|boleto|dep[óo]sito|dep[óo]sitos|cart[ãa]o|transfer[êe]ncia|aporte|aportes)\b/i;

/** "cobrança imediata", "falsa taxa" — afirmativo. Não casa com "cobrança não informada". */
const COBRANCA_AFIRMATIVA =
  /\b(taxa)\b(?![^.;|]*n[ãa]o informad)|cobran[çc]a (imediata|fraudulenta|indevida)|pedido de pagamento|pagamentos indevidos/i;

const DADOS_SENSIVEIS =
  /\bcpf\b|\brg\b|\bcnh\b|documento|dados banc[áa]ri|dados financeir|filia[çc][ãa]o|data de nascimento|senha|dados sens[íi]ve/i;

const IDENTIDADE_PUBLICA =
  /uso indevido (de |da )?(marcas? p[úu]blicas?|identidade|nome)|marcas? p[úu]blicas|identidade da (anvisa|receita|inep|detran|cvm)|personifica|se apresenta como (o )?([óo]rg[ãa]o|governo)|incompat[íi]vel com a fun[çc][ãa]o da ag[êe]ncia/i;

const ATO_RESTRITIVO =
  /apreens[ãa]o|proibi[çc][ãa]o|proibido|suspens[ãa]o|recolhimento|multa|cassa[çc][ãa]o|interdi[çc][ãa]o|determina[çc][ãa]o de suspens/i;

const DOMINIO_INCOMPATIVEL =
  /fora de gov\.br|dom[íi]nio (falso|fora|n[ãa]o oficial)|sites? falsos?|aus[êe]ncia de login gov\.br/i;

const RISCO_SANITARIO =
  /injet[áa]vel|via injet|incompat[íi]vel com suplemento|sem autoriza[çc][ãa]o sanit[áa]ria|sem registro, notifica[çc][ãa]o ou cadastro|n[ãa]o registrados?\/regularizados?|ingredientes n[ãa]o autorizados/i;

export function derivarAgravantes(caso: CasoPlanilha): Agravantes {
  const pagamento = juntar(caso.formaPagamento, caso.precoCobranca);
  const sinais = juntar(caso.sinaisIniciais);
  const dados = juntar(caso.dadosSolicitados);
  const dominio = informado(caso.dominio);
  const tudo = juntar(caso.sinaisIniciais, caso.precoCobranca, caso.formaPagamento, caso.dadosSolicitados);

  return {
    cobrancaConcreta:
      MEIO_DE_PAGAMENTO.test(pagamento) || COBRANCA_AFIRMATIVA.test(`${pagamento} | ${sinais}`),
    coletaDadosSensiveis: DADOS_SENSIVEIS.test(`${dados} | ${sinais}`),
    identidadePublicaUsada: IDENTIDADE_PUBLICA.test(tudo),
    atoOficialRestritivo: ATO_RESTRITIVO.test(tudo),
    dominioIncompativel: Boolean(dominio) && DOMINIO_INCOMPATIVEL.test(`${dominio} | ${sinais}`),
    riscoSanitario: RISCO_SANITARIO.test(tudo),
  };
}
