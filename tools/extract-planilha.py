#!/usr/bin/env python3
"""
Converte a planilha de validação preenchida no fixture de gabarito usado pelo
harness de avaliação.

Uso:
    python3 tools/extract-planilha.py <planilha.xlsx> fixtures/casos.json

Regra de integridade: este script NÃO interpreta nem corrige nada. Ele só
transpõe as colunas. Qualquer normalização acontece em src/eval/fixture.ts,
onde fica versionada e testável.
"""
import json
import sys
from datetime import date, datetime

import openpyxl

CASO_COLS = {
    "id": "ID",
    "categoria": "Categoria",
    "grupoAlvo": "Grupo-alvo",
    "plataforma": "Plataforma",
    "dataVista": "Data vista",
    "origem": "Origem do caso",
    "textoPromessa": "Texto/promessa principal",
    "entidadeMencionada": "Entidade mencionada",
    "anunciante": "Anunciante/empresa",
    "urlInicial": "URL inicial",
    "urlFinal": "URL final",
    "dominio": "Domínio",
    "precoCobranca": "Preço/cobrança",
    "dadosSolicitados": "Dados solicitados",
    "formaPagamento": "Forma de pagamento",
    "sinaisIniciais": "Sinais iniciais",
    "conclusaoManual": "Conclusão manual",
    "gravidade": "Gravidade",
    "confianca": "Confiança",
    "evidenciaRastreavel": "Evidência rastreável?",
    "fontePrincipal": "Fonte principal",
    "tempoAnaliseMin": "Tempo de análise (min)",
    "resultadoUtil": "Resultado útil?",
    "potencialAutomacao": "Potencial de automação",
    "falsoPositivo": "Falso positivo?",
    "decisaoAlterada": "Decisão alterada?",
    "observacoes": "Observações",
}

ALEGACAO_COLS = {
    "id": "Alegação ID",
    "casoId": "Caso ID",
    "ordem": "Ordem",
    "texto": "Texto exato ou paráfrase",
    "tipo": "Tipo de alegação",
    "entidade": "Entidade",
    "regraAplicada": "Regra aplicada",
    "resultado": "Resultado",
    "gravidade": "Gravidade",
    "confianca": "Confiança",
    "evidenciaResumida": "Evidência resumida",
    "fonteUrl": "Fonte URL",
    "dataConsulta": "Data da consulta",
    "observacoes": "Observações",
}

EVIDENCIA_COLS = {
    "id": "Evidência ID",
    "casoId": "Caso ID",
    "alegacaoId": "Alegação ID",
    "tipo": "Tipo",
    "fonte": "Fonte/órgão",
    "forcaFonte": "Força da fonte",
    "relacao": "Relação",
    "achadoObjetivo": "Achado objetivo",
    "url": "URL",
    "dataAcesso": "Data de acesso",
    "statusRevisao": "Status da revisão",
}


def norm(value):
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned or None
    return value


def find_header_row(ws, first_col_name, limit=8):
    for row_idx in range(1, limit + 1):
        row = next(ws.iter_rows(min_row=row_idx, max_row=row_idx, values_only=True))
        if row and row[0] == first_col_name:
            return row_idx
    raise SystemExit(f"cabeçalho '{first_col_name}' não encontrado na aba {ws.title}")


def read_sheet(ws, colmap, first_col_name, required=("id",)):
    header_row = find_header_row(ws, first_col_name)
    header = list(next(ws.iter_rows(min_row=header_row, max_row=header_row, values_only=True)))
    index = {}
    for key, label in colmap.items():
        if label not in header:
            raise SystemExit(f"coluna '{label}' ausente na aba {ws.title}")
        index[key] = header.index(label)

    rows = []
    for row in ws.iter_rows(min_row=header_row + 1, values_only=True):
        if not row:
            continue
        # A planilha vem com IDs pré-semeados em linhas vazias (slots do
        # template). Uma linha só conta como preenchida se todas as colunas
        # obrigatórias tiverem valor.
        if any(norm(row[index[key]]) is None for key in required):
            continue
        rows.append({key: norm(row[pos]) for key, pos in index.items()})
    return rows


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    src, dest = sys.argv[1], sys.argv[2]
    wb = openpyxl.load_workbook(src, data_only=True)

    casos = read_sheet(wb["Validação 30"], CASO_COLS, "ID", required=("id", "categoria"))
    alegacoes = read_sheet(
        wb["Alegações"], ALEGACAO_COLS, "Alegação ID", required=("id", "casoId", "resultado")
    )
    evidencias = read_sheet(
        wb["Evidências"], EVIDENCIA_COLS, "Evidência ID", required=("id", "casoId", "alegacaoId")
    )

    ids = {c["id"] for c in casos}
    orfas = sorted({a["casoId"] for a in alegacoes} - ids)
    if orfas:
        raise SystemExit(f"alegações apontam para casos inexistentes: {orfas}")
    alegacao_ids = {a["id"] for a in alegacoes}
    orfas_ev = sorted({e["alegacaoId"] for e in evidencias if e["alegacaoId"]} - alegacao_ids)
    if orfas_ev:
        raise SystemExit(f"evidências apontam para alegações inexistentes: {orfas_ev}")

    payload = {
        "origem": src.split("/")[-1],
        "natureza": "pesquisa documental retrospectiva — NÃO é teste cego",
        "casos": casos,
        "alegacoes": alegacoes,
        "evidencias": evidencias,
    }
    with open(dest, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)

    print(f"casos={len(casos)} alegacoes={len(alegacoes)} evidencias={len(evidencias)} -> {dest}")


if __name__ == "__main__":
    main()
