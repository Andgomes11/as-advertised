#!/bin/zsh
# Vigilância em lote sobre uma lista "marca|domínios oficiais".
#
#   ./tools/rodada.sh fixtures/marcas-rodada2.txt saida.txt
#
# Série de propósito: o rdap.registro.br degrada em rajada e para de publicar o
# documento do titular — e degrada para MENOS achado, que se lê como "está tudo
# limpo". Cada marca imprime o contador de respostas degradadas; se ele subir,
# refazer aquela marca com --pausa maior antes de confiar no número.
#
# NÃO EDITE O CÓDIGO ENQUANTO ISTO RODA. Cada marca sobe um processo novo, então
# uma edição no meio troca o motor debaixo da rodada — e em 26/08/2026 um import
# quebrado por 30 segundos matou 24 das 30 marcas, cada uma em silêncio, num
# arquivo que terminava dizendo "concluído: 30 marcas". É por isso que existe a
# conferência no fim deste script.
set -u
LISTA=${1:?uso: rodada.sh <lista> <saida>}
SAIDA=${2:?uso: rodada.sh <lista> <saida>}
cd "$(dirname "$0")/.."
: > "$SAIDA"
JSON_DIR="$(dirname "$SAIDA")/json"
mkdir -p "$JSON_DIR"
# O nome carrega o instante, como no console. A versão anterior gravava
# `<slug>.json` fixo e a segunda rodada apagava a primeira — destruindo a única
# base de comparação que existe. Rodada não registrada foi o defeito de 26/08;
# rodada que apaga a anterior é o mesmo defeito com outra roupa.
INSTANTE=$(date +%Y%m%d-%H%M)

esperadas=0
grep -vE '^\s*(#|$)' "$LISTA" | while IFS='|' read -r marca oficiais; do
  slug=$(echo "$marca" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | sed 's/-$//')
  echo "════════ $marca" >> "$SAIDA"
  # Saída inteira, não só o RESUMO. O filtro `sed -n '/^RESUMO/,$p'` que estava
  # aqui descartava a linha por domínio — e domínio classificado como `conteudo`
  # ou `inacessivel` não tem bloco de detalhe no resumo. Os quatro `cortez.*`
  # de parking teriam desaparecido do arquivo nas 30 marcas, sem deixar rastro
  # de que existiram. O arquivo é a trilha de auditoria: o que ele não guarda
  # não dá para reclassificar depois sem rodar tudo de novo.
  npm run vigiar -- "$marca" --oficiais "$oficiais" \
    --limite 800 --pausa 1000 --json "$JSON_DIR/$slug-$INSTANTE.json" >> "$SAIDA" 2>&1
done

# ── conferência ────────────────────────────────────────────────────────────
# Marca que abortou deixa o cabeçalho e nenhum RESUMO. Contar cabeçalho, que era
# o que este script fazia, mede quantas foram TENTADAS — nunca falha, e é a
# direção que se lê como sucesso.
esperadas=$(grep -vcE '^\s*(#|$)' "$LISTA")
tentadas=$(grep -c '^════════' "$SAIDA")
comResumo=$(grep -c '^RESUMO' "$SAIDA")
# Marca sem nenhum domínio ativo em DNS sai antes do RESUMO, e isso é RESULTADO,
# não falha — o `vigiar` diz isso em voz alta. A primeira versão desta conferência
# contava só RESUMO e chamou de incompleta uma rodada de 30 que estava inteira,
# por causa de duas marcas legitimamente vazias. Errar para "incompleta" é o lado
# seguro, mas continua sendo errar.
semDominio=$(grep -c 'Nenhum candidato ativo' "$SAIDA")
concluidas=$((comResumo + semDominio))

{
  echo ""
  echo "════════ CONFERÊNCIA DA RODADA"
  echo "  marcas na lista        $esperadas"
  echo "  marcas tentadas        $tentadas"
  echo "  marcas com resumo      $comResumo"
  echo "  sem domínio ativo      $semDominio   ← resultado válido, não falha"
} >> "$SAIDA"

if [ "$concluidas" -ne "$esperadas" ]; then
  {
    echo "  ⚠ $((esperadas - concluidas)) marca(s) não chegaram ao fim — nem resumo, nem"
    echo "    'nenhum candidato ativo'. Essas abortaram. A rodada está incompleta."
  } >> "$SAIDA"
  echo "rodada INCOMPLETA: $concluidas/$esperadas marcas chegaram ao fim — ver $SAIDA" >&2
  exit 1
fi

echo "  ✓ rodada completa" >> "$SAIDA"
echo "rodada completa: $concluidas/$esperadas marcas ($comResumo com resumo, $semDominio sem domínio ativo)" >&2
