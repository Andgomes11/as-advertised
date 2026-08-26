/**
 * CLI de verificação das fontes ao vivo.
 *
 * Existe porque o contêiner onde este código foi escrito não tem saída para
 * rdap.registro.br nem brasilapi.com.br — todas as chamadas voltaram 403 do
 * proxy. Os clientes estão testados contra `fetch` injetado, mas ninguém
 * confirmou ainda que o formato real das duas fontes é o que o parser espera.
 *
 * Uso:
 *   npm run consultar -- --dominio gov.br
 *   npm run consultar -- --cnpj 19.131.243/0001-97
 *   npm run consultar -- --dominio caixa.gov.br --cnpj 00.360.305/0001-04
 *   npm run consultar -- --smoke        # bateria fixa contra alvos conhecidos
 *
 * Saída é deliberadamente crua: o objetivo é comparar com a fonte no
 * navegador e ver se algum campo veio vazio ou errado.
 */
import { criarConsultaDominioRdap } from '../sources/rdap.ts';
import { criarConsultaCnpj } from '../sources/cnpj.ts';
import { descreverIdade } from '../sources/consultas.ts';
import { faixaDeIdade } from '../engine/enriquecer.ts';

function argumento(nome: string): string | undefined {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const linha = (c = '─') => console.log(c.repeat(72));

async function verDominio(alvo: string): Promise<boolean> {
  const c = criarConsultaDominioRdap({ timeoutMs: 12_000 });
  const r = await c.consultar(alvo);

  console.log(`\nDOMÍNIO  ${alvo}`);
  linha();
  if (r.status !== 'ok') {
    console.log(`  status     ${r.status}`);
    console.log(`  detalhe    ${'motivo' in r ? r.motivo : 'detalhe' in r ? r.detalhe : r.faltando.join(', ')}`);
    return r.status === 'nada_localizado';
  }

  const d = r.dados;
  const idade = d.idadeDias !== undefined ? `${descreverIdade(d.idadeDias)} (${faixaDeIdade(d.idadeDias)})` : '—';
  console.log(`  registrado em   ${d.criadoEm?.slice(0, 10) ?? '—'}`);
  console.log(`  idade           ${idade}`);
  const titular = d.titular
    ? d.titular
    : d.titularRedigido
      ? '[redigido por privacidade]'
      : d.titularAusenteNaFonte
        ? '[não publicado pelo registry — normal em .com/.net]'
        : '—';
  console.log(`  titular         ${titular}`);
  console.log(`  documento       ${d.titularDocumento ?? '—'}`);
  console.log(`  registrador     ${d.registrador ?? '—'}`);
  console.log(`  servidores      ${d.servidoresNome.join(', ') || '—'}`);
  console.log(`  status          ${d.status.join(', ') || '—'}`);
  console.log(`  fonte           ${r.url}`);

  const faltando = [
    !d.criadoEm && 'data de registro',
    // Titular ausente por arquitetura do registry NÃO é campo vazio por bug.
    !d.titular && !d.titularRedigido && !d.titularAusenteNaFonte && 'titular',
    d.servidoresNome.length === 0 && 'servidores de nome',
  ].filter(Boolean);
  if (faltando.length) console.log(`  ⚠ campo vazio   ${faltando.join(', ')}`);
  return true;
}

async function verCnpj(alvo: string): Promise<boolean> {
  const c = criarConsultaCnpj({ timeoutMs: 12_000 });
  const r = await c.consultar(alvo);

  console.log(`\nCNPJ  ${alvo}`);
  linha();
  if (r.status !== 'ok') {
    console.log(`  status     ${r.status}`);
    console.log(`  detalhe    ${'motivo' in r ? r.motivo : 'detalhe' in r ? r.detalhe : r.faltando.join(', ')}`);
    return r.status === 'nada_localizado';
  }

  const d = r.dados;
  console.log(`  razão social    ${d.razaoSocial}`);
  console.log(`  nome fantasia   ${d.nomeFantasia ?? '—'}`);
  console.log(`  situação        ${d.situacaoCadastral ?? '—'}${d.ativa === false ? '  ⚠ não ativa' : ''}`);
  console.log(`  abertura        ${d.aberturaEm ?? '—'}`);
  console.log(`  idade           ${d.idadeDias !== undefined ? descreverIdade(d.idadeDias) : '—'}`);
  console.log(`  natureza        ${d.naturezaJuridica ?? '—'}`);
  console.log(`  CNAE            ${d.cnaePrincipal ? `${d.cnaePrincipal.codigo} — ${d.cnaePrincipal.descricao}` : '—'}`);
  console.log(`  local           ${[d.municipio, d.uf].filter(Boolean).join('/') || '—'}`);
  console.log(`  sócios          ${d.socios.join('; ') || '—'}`);
  console.log(`  fonte           ${r.url}`);

  const faltando = [!d.razaoSocial && 'razão social', !d.aberturaEm && 'data de abertura'].filter(Boolean);
  if (faltando.length) console.log(`  ⚠ campo vazio   ${faltando.join(', ')}`);
  return true;
}

/** Alvos com resposta conhecida e estável, para conferir o parser. */
const SMOKE = {
  dominios: [
    'caixa.gov.br',
    'registro.br',
    'example.com', // TLD genérico: exercita o bootstrap da IANA
    'gov.br', // sufixo público: deve ser recusado antes da rede
    'nao-existe-mesmo-9z8y.com.br',
  ],
  cnpjs: [
    '00.360.305/0001-04', // Caixa Econômica Federal
    '19.131.243/0001-97', // Instituto Nacional de Tecnologia da Informação
    '11.222.333/0001-80', // DV inválido de propósito
    '12.ABC.345/01DE-35', // alfanumérico
  ],
};

async function main() {
  const dominio = argumento('dominio');
  const cnpj = argumento('cnpj');
  const smoke = process.argv.includes('--smoke');

  if (!dominio && !cnpj && !smoke) {
    console.log('uso: npm run consultar -- [--dominio <d>] [--cnpj <c>] [--smoke]');
    process.exit(2);
  }

  let ok = 0;
  let total = 0;

  if (smoke) {
    console.log('BATERIA DE VERIFICAÇÃO DAS FONTES AO VIVO');
    console.log('Compare cada campo com a fonte no navegador. Campo vazio é o que importa.');
    for (const d of SMOKE.dominios) {
      total++;
      if (await verDominio(d)) ok++;
    }
    for (const c of SMOKE.cnpjs) {
      total++;
      if (await verCnpj(c)) ok++;
    }
    console.log('');
    linha('═');
    console.log(`${ok}/${total} consultas responderam de forma utilizável.`);
    console.log('');
    console.log('Esperado nesta bateria:');
    console.log('  caixa.gov.br, registro.br   ok, com titular e data');
    console.log('  example.com                 ok — valida o caminho domain/ do bootstrap IANA');
    console.log('  gov.br                      dados_insuficientes (sufixo público, sem rede)');
    console.log('  nao-existe-...              nada_localizado');
    console.log('  os 2 primeiros CNPJ         ok, com razão social e situação');
    console.log('  11.222.333/0001-80          nada_localizado (DV inválido, sem rede)');
    console.log('  12.ABC.345/01DE-35          indisponivel (alfanumérico)');
    console.log('');
    console.log('Qualquer desvio disso é bug, não fonte pobre.');
    linha('═');
    return;
  }

  if (dominio) await verDominio(dominio);
  if (cnpj) await verCnpj(cnpj);
}

await main();
