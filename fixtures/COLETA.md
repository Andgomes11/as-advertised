# Protocolo de coleta de anúncios

Prompt para um agente com **Claude in Chrome** conectado. É autocontido: quem
recebe não precisa conhecer este projeto.

O que ele mede depende inteiramente de **como** a amostra é colhida, e a
instrução mais importante é a de não escolher. Amostra curada mede a intuição de
quem colheu, não o sistema.

---

```
Preciso que você colete anúncios da Meta Ad Library usando o Chrome, para eu
medir um verificador de ofertas digitais. Você só coleta — não analisa nada.

## Contexto

Estou avaliando um motor de regras que recebe o print de um anúncio mais o link
de destino e diz se a oferta é enganosa. Preciso de duas amostras separadas.

## Amostra 1 — pasta `anuncios/` — 20 anúncios

Abra https://www.facebook.com/ads/library/ e configure:
  - País: Brasil
  - Categoria do anúncio: Todos os anúncios
  - Status: Ativos

Busque estes cinco termos, e pegue os 4 PRIMEIROS resultados de cada um:
  kit
  combo
  frete grátis
  promoção
  caixa surpresa

REGRA MAIS IMPORTANTE: pegue os primeiros da lista, na ordem em que aparecem.
NÃO escolha os que parecem suspeitos, chamativos, golpe ou "mais interessantes".
NÃO pule anúncio por parecer honesto ou sem graça. Se o primeiro resultado for
uma loja grande e conhecida, colete assim mesmo. O valor desta amostra vem
exatamente de ela ser comum — se você filtrar, o número que eu calcular depois
mede o seu critério, não o sistema.

Se um anúncio não puder ser capturado (só vídeo sem quadro legível, ou sem
botão de destino), pule para o próximo da lista e me diga quais pulou e por quê.

## Amostra 2 — pasta `suspeitos/` — 10 anúncios

Mesma configuração, mas agora buscando de propósito por termos de risco:
  renda extra
  ganhe dinheiro
  investimento garantido
  emagrecer rápido
  benefício do governo

Aqui pode pegar os 2 primeiros de cada. Esta pasta é separada de propósito:
misturar as duas destrói o significado das duas.

## Para cada anúncio, duas coisas

1. UM SCREENSHOT do criativo, salvo como PNG na pasta correspondente.

   O print PRECISA mostrar, quando existirem:
     - o preço em destaque
     - o preço riscado / "de X por Y"
     - a quantidade ou atributo em destaque ("50 itens", "12 meses", "3 unidades")
     - qualquer selo ou órgão citado ("MEC", "Anvisa", "Banco Central")

   Print cortado no preço é inútil para mim. Não precisa ser bonito nem
   recortado com precisão — precisa estar legível e completo.

   Nomeie 01.png, 02.png, ... em cada pasta.

2. O LINK DE DESTINO do anúncio.

   ATENÇÃO, é o erro mais fácil de cometer: eu quero o endereço para onde o
   anúncio LEVA (ex.: https://loja.com.br/produto-x), NÃO o endereço da página
   do Ad Library (facebook.com/ads/library/?id=...).

   Pegue com botão direito no botão de ação do anúncio ("Saiba mais", "Comprar
   agora") → copiar endereço do link. Se vier embrulhado como
   l.facebook.com/l.php?u=..., pode me entregar assim mesmo.

   Se o anúncio não tiver link de destino, deixe-o fora do urls.json — mas
   mantenha o print.

## Entregável

Em cada pasta, um arquivo `urls.json` mapeando arquivo → link:

{
  "01.png": "https://loja.exemplo.com.br/produto-x",
  "02.png": "https://outraloja.com.br/kit-10-itens"
}

Confira que cada chave existe como arquivo na pasta. Nome errado no urls.json
não dá erro em lugar nenhum — o anúncio simplesmente roda sem link e o
resultado sai limpo, o que eu leria como "nenhum problema" quando na verdade
nada foi verificado.

No fim, me diga: quantos coletou em cada pasta, quantos ficaram sem link,
quais você pulou e por quê.

## Limite

Isso é navegação assistida, no volume de uma sessão manual — 30 anúncios, uma
vez. Não construa paginação automatizada, não varra centenas de páginas e não
deixe nada rodando em loop. O Ad Library é ferramenta pública de transparência,
mas acesso automatizado em massa viola os termos, e rodar no meu navegador não
muda isso. Se achar que precisa de mais volume, me pergunte antes.
```

---

## Depois da coleta

Traga as duas pastas para a máquina onde o motor roda e rode, para cada uma:

```bash
npm run lote -- ./anuncios --conferir   # não gasta chamada; caça erro de manifesto
npm run lote -- ./anuncios              # uma chamada ao modelo por imagem
```

Rode as duas pastas **separadamente** e nunca compare os totais entre elas: a
`anuncios/` responde "o produto é usável?" (taxa de alerta baixa é bom) e a
`suspeitos/` responde "o produto serve para alguma coisa?" (taxa de alerta baixa
é ruim). Um motor que nunca alerta ganha a primeira e perde a segunda.
