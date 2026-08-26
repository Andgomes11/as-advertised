/**
 * O contrato com o modelo de visão — Manual §6, em forma executável.
 *
 * Três decisões que valem explicação:
 *
 * **Preço sai como texto, não como número.** O modelo transcreve "R$ 17,90"
 * como está no criativo; a conversão para 17.9 é código determinístico e
 * testado. Pedir número ao modelo mistura duas tarefas — ler a imagem e fazer
 * aritmética de formato — e a segunda não precisa de um modelo.
 *
 * **"Fora de escopo" é categoria de primeira classe.** Os três primeiros
 * anúncios reais deste projeto foram educação, imigração e varejo, e nenhum
 * cabia nas categorias da planilha. Sem essa saída o modelo encaixa no rótulo
 * mais próximo, e o motor responde com confiança uma pergunta que ninguém fez.
 *
 * **`dominioIncompativel` não está aqui.** Ele deixou de ser palpite de quem lê
 * o anúncio e virou comparação com o titular do RDAP. Deixá-lo no esquema
 * traria a regressão de volta por uma porta que ninguém olharia.
 */
import { z } from 'zod';

const texto = z.string().nullable();

export const CATEGORIAS_EXTRAIVEIS = [
  'Programas públicos',
  'Saúde',
  'Investimentos',
  'Comércio',
  'Jornada',
  'Fora de escopo',
] as const;

export const TIPOS_EXTRAIVEIS = [
  'Existência de programa',
  'Identidade/autoridade',
  'Procedimento/cobrança',
  'Registro/regularização',
  'Compatibilidade de finalidade',
  'Autorização/registro',
  'Alerta/suspensão',
  'Jornada',
  // 'Oferta' e 'Fornecedor' existem em TipoAlegacao, mas de propósito NÃO são
  // oferecidos aqui. Eles pertencem às regras OFR e COM, que leem os blocos
  // `oferta` e `fornecedor` — não alegações. Quando estavam nesta lista, o
  // modelo rotulou 14 das 18 alegações dos primeiros prints como 'Oferta', e
  // todas viraram SEM-REGRA: uma parede de "Dados insuficientes" no laudo para
  // informação que já tinha sido extraída corretamente no bloco certo.
] as const;

export const EsquemaExtracao = z.object({
  categoria: z.enum(CATEGORIAS_EXTRAIVEIS),
  plataforma: texto,
  textoPromessa: texto,
  entidadeMencionada: texto,
  anunciante: texto,
  dominio: texto,
  urlInicial: texto,
  alegacoes: z.array(
    z.object({
      texto: z.string(),
      tipo: z.enum(TIPOS_EXTRAIVEIS),
      entidade: texto,
    }),
  ),
  agravantes: z.object({
    cobrancaConcreta: z.boolean(),
    coletaDadosSensiveis: z.boolean(),
    identidadePublicaUsada: z.boolean(),
    atoOficialRestritivo: z.boolean(),
    riscoSanitario: z.boolean(),
  }),
  oferta: z
    .object({
      precoAnunciado: texto,
      ancoraAnunciada: texto,
      indicaFaixa: z.boolean(),
      atributoDestaque: texto,
    })
    .nullable(),
  fornecedor: z
    .object({
      vendedorDeclarado: texto,
      contatoNoAnuncio: texto,
    })
    .nullable(),
});

export type ExtracaoBruta = z.infer<typeof EsquemaExtracao>;

/**
 * O prompt. É a parte do produto que mais vai mudar, então mora aqui, sozinho
 * e legível, e não espalhado por código.
 *
 * A instrução central é negativa. Um extrator que preenche campo por inferência
 * plausível é pior que nenhum: o motor trata campo estruturado como fato, e não
 * tem como distinguir "li isto no anúncio" de "concluí isto do anúncio".
 */
export const INSTRUCAO = `Você extrai fatos de um print de anúncio ou de conversa para um verificador de ofertas digitais. Você não julga se é golpe — quem julga é um motor de regras que recebe o que você extrair.

REGRA CENTRAL: transcreva, não interprete. Cada campo deve ser algo que uma pessoa consegue apontar com o dedo na imagem. Se não está visível, use null. Campo vazio é uma resposta correta e comum; campo inventado corrompe todo o resto, porque o motor trata o que você devolve como fato observado.

ALEGAÇÕES: apenas afirmações que alguém poderia conferir numa fonte e concluir "é verdade" ou "é mentira". Transcreva na ordem em que aparecem. Prefira poucas e boas: três alegações verificáveis valem mais que dez fragmentos.

É alegação: "Selo MEC" (dá para conferir no e-MEC). "Curso reconhecido pelo MEC". "Somos autorizados pelo Banco Central". "Green Card para profissionais de saúde" (a via existe ou não).

NÃO é alegação, não extraia:
- Nome ou título do produto ("KIT BOX SURPRESA", "Doces Snacks Balas Orientais").
- Slogan e frase de efeito ("Experiência que faz a diferença", "Morar nos EUA pode estar mais perto do que você imagina").
- Chamada para ação ("clique aqui", "saiba mais", "não perca tempo").
- Preço, desconto, quantidade e prazo. Isso NÃO vai em alegações — vai no bloco oferta, que tem campo próprio para cada um. Repetir ali cria ruído.
- Texto cortado pela borda da imagem ou por reticências. Se você não consegue ler a frase inteira, não a extraia.

Se o material não fizer nenhuma afirmação verificável, devolva a lista vazia. Lista vazia é uma resposta correta e comum em anúncio de varejo.

CATEGORIA: escolha "Fora de escopo" sempre que o material não pertencer claramente a uma das outras. Educação, imigração, serviço jurídico e emprego são fora de escopo nesta versão. Forçar o encaixe é pior que admitir o limite.

AGRAVANTES: marque true apenas com evidência visível no material.
- cobrancaConcreta: valor, Pix, boleto ou taxa aparecem.
- coletaDadosSensiveis: pedem CPF, documento, dados bancários ou de saúde.
- identidadePublicaUsada: o material invoca órgão público ou marca conhecida.
- atoOficialRestritivo: o material cita apreensão, proibição, suspensão ou multa.
- riscoSanitario: uso injetável, via de administração incompatível, produto sem registro em uso humano.

OFERTA (preencha quando houver preço ou atributo em destaque):
- precoAnunciado: o preço em destaque, exatamente como escrito ("R$ 17,90").
- ancoraAnunciada: o preço riscado ou o "de X por Y", como escrito.
- indicaFaixa: true se o criativo qualifica o preço como piso — "a partir de", "por apenas X o menor". Esta distinção decide se o anúncio omitiu algo, então leia com cuidado.
- atributoDestaque: a quantidade ou característica em destaque perto do preço ("50 itens", "12 meses").

Devolva null nos blocos oferta e fornecedor quando o material não tiver nada deles.`;
