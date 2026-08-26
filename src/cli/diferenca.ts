/**
 * O que mudou entre as duas últimas rodadas de uma marca.
 *
 *   npm run diferenca -- "Aurelia"
 *
 * Existe para virar mensagem. Laudo se manda uma vez; "apareceu um domínio novo
 * no seu nome nesta semana" se manda todo mês, e é a diferença entre um trabalho
 * pontual e uma assinatura. Por isso a saída é prosa em frases inteiras, e não
 * tabela: o destino dela é o corpo de um e-mail.
 */
import { comparar, type RodadaParaDiff } from '../console/diferenca.ts';
import { lerRodadas, slugDe, type RodadaLida } from '../console/relatorios.ts';

/** Same variable the console honours, so the demo dataset works here too. */
const DIR_JSON = `${process.env.PASTA_DADOS || 'resultados'}/json`;

const args = process.argv.slice(2);
const marca = args.find((a) => !a.startsWith('--'));

if (!marca) {
  console.error('uso: npm run diferenca -- "<marca>"');
  process.exit(1);
}

const paraDiff = (r: RodadaLida): RodadaParaDiff => ({
  marca: r.marca,
  rodadaEm: r.rodadaEm,
  respostasRdapDegradadas: r.respostasRdapDegradadas,
  motor: r.motor,
  variacoes: r.candidatosGerados,
  achados: r.achados.map((a) => ({
    dominio: a.dominio,
    natureza: a.natureza,
    ameaca: a.ameaca,
    titular: a.titular,
    destino: a.destino,
    hash: a.impressao?.hash,
    idadeDias: a.idadeDias,
  })),
});

const alvo = slugDe(marca);
const rodadas = lerRodadas(DIR_JSON)
  .filter((r) => slugDe(r.marca) === alvo)
  .sort((a, b) => b.rodadaEm.localeCompare(a.rodadaEm));

const quando = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} às ${p(d.getHours())}h${p(d.getMinutes())}`;
};

if (rodadas.length === 0) {
  console.error(`\n  Nenhuma rodada gravada para "${marca}". Varra primeiro:`);
  console.error(`  npm run vigiar -- "${marca}" --oficiais dominio.com.br --json ${DIR_JSON}/${alvo}.json\n`);
  process.exit(1);
}
if (rodadas.length === 1) {
  // Uma rodada só não é falha: é o estado normal na primeira vez. Dizer o que
  // fazer em seguida vale mais que dizer que faltou dado.
  console.log(`\n  ${rodadas[0]!.marca} tem uma rodada só, de ${quando(rodadas[0]!.rodadaEm)}.`);
  console.log('  Comparação precisa de duas. Varra de novo e rode isto outra vez —');
  console.log('  é a segunda leitura que produz notícia.\n');
  process.exit(0);
}

const [atual, anterior] = rodadas;
const d = comparar(paraDiff(anterior!), paraDiff(atual!));

const TITULO: Record<string, string> = {
  novo_vendendo: 'APARECEU JÁ VENDENDO',
  virou_loja: 'ESCALOU — passou a vender',
  mudou_de_dono: 'TROCOU DE TITULAR',
  pagina_mudou: 'REESCREVEU A PÁGINA',
  destino_mudou: 'MUDOU DE DESTINO',
  novo: 'APARECEU',
  sumiu: 'DEIXOU DE EXISTIR',
  nao_testado: 'FORA DO CONJUNTO TESTADO — não confunda com sumiço',
  testado_agora: 'ENTROU NO CONJUNTO TESTADO — não confunda com novo',
  agora_deu_para_ler: 'AGORA DEU PARA LER — não confunda com mudança',
  nao_deu_para_ler: 'NÃO DEU PARA LER NESTA RODADA',
};

const linha = (c = '─') => console.log(`  ${c.repeat(70)}`);

console.log(`\n  ${d.marca.toUpperCase()} · o que mudou`);
console.log(`  de ${quando(d.de)} para ${quando(d.para)}`);
linha();
console.log(`  ${d.mudancas.length} mudança(s) · ${d.iguais} domínio(s) sem nenhuma alteração`);
if (d.aviso) console.log(`\n  ⚠ ${d.aviso}`);

if (d.mudancas.length === 0) {
  console.log('\n  Nada mudou entre as duas leituras. Isso é um resultado, não uma falha —');
  console.log('  e é a resposta certa para a maior parte das semanas.\n');
  process.exit(0);
}

let tipoAtual = '';
for (const m of d.mudancas) {
  if (m.tipo !== tipoAtual) {
    tipoAtual = m.tipo;
    console.log(`\n  ${TITULO[m.tipo] ?? m.tipo}`);
  }
  console.log(`   · ${m.resumo}`);
}

console.log('\n  Nada aqui é veredito. Domínio parecido pode ser revendedor autorizado');
console.log('  ou parceiro; e "não deu para ler" não é ausência de problema.\n');
