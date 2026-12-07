// Painel remoto do NOSSO BUTECO: só LÊ do Supabase (login do dono + regras RLS).
// Sem biblioteca: fetch direto em /auth/v1 e /rest/v1. Textos montados com createElement (nunca innerHTML).
import { somarResumos, reais } from './somar.js';

const CFG = window.PAINEL_CONFIG ?? {};
const BASE = String(CFG.url ?? '').replace(/\/+$/, '');
const CHAVE = CFG.chavePublica ?? '';
const SESSAO = 'painel-buteco-sessao';
const ATUALIZAR_MS = 30_000;
const SEM_CONTATO_MS = 5 * 60_000;
const FUSO = 'America/Sao_Paulo';

const $ = (id) => document.getElementById(id);
function el(tag, atributos = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(atributos)) {
    if (k === 'classe') e.className = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) e.append(f);
  return e;
}
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hojeBrasilia = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const FORMAS = { DINHEIRO: 'Dinheiro', DEBITO: 'Débito', CREDITO: 'Crédito', PIX: 'PIX' };

function mensagem(texto, tipo = 'erro') {
  const m = $('msg');
  m.hidden = !texto;
  m.className = `mensagem ${tipo}`;
  m.textContent = texto ?? '';
}

// ---------- Sessão ----------

const lerSessao = () => { try { return JSON.parse(localStorage.getItem(SESSAO)); } catch { return null; } };
const guardarSessao = (j) => localStorage.setItem(SESSAO, JSON.stringify({
  token: j.access_token, renovar: j.refresh_token, validoAte: Date.now() + ((j.expires_in ?? 3600) - 120) * 1000,
}));

async function auth(tipo, corpo) {
  let r;
  try {
    r = await fetch(`${BASE}/auth/v1/token?grant_type=${tipo}`, {
      method: 'POST', headers: { apikey: CHAVE, 'content-type': 'application/json' }, body: JSON.stringify(corpo),
    });
  } catch { throw new Error('Sem internet no celular.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(tipo === 'password' ? 'E-mail ou senha errados.' : 'Entre de novo.'), { status: r.status });
  guardarSessao(j);
}

// Uma renovação por vez (as leituras em paralelo esperam a mesma)
let renovando = null;
function renovar() {
  const s = lerSessao();
  if (!s) return Promise.reject(Object.assign(new Error('Entre com seu e-mail e senha.'), { sair: true }));
  renovando ??= auth('refresh_token', { refresh_token: s.renovar })
    .catch((e) => { if (e.status) e.sair = true; throw e; })
    .finally(() => { renovando = null; });
  return renovando;
}

async function tokenValido() {
  const s = lerSessao();
  if (!s) throw Object.assign(new Error('Entre com seu e-mail e senha.'), { sair: true });
  if (Date.now() < s.validoAte) return s.token;
  await renovar();
  return lerSessao().token;
}

/** GET na API REST (só leitura). Com 401, renova a sessão uma vez e tenta de novo. */
async function ler(caminho, tentativa = 0) {
  const token = await tokenValido();
  let r;
  try { r = await fetch(`${BASE}/rest/v1/${caminho}`, { headers: { apikey: CHAVE, authorization: `Bearer ${token}` } }); }
  catch { throw new Error('Sem internet no celular.'); }
  if (r.status === 401 && tentativa === 0) { await renovar(); return ler(caminho, 1); }
  if (r.status === 401) { localStorage.removeItem(SESSAO); throw Object.assign(new Error('Entre de novo.'), { sair: true }); }
  if (!r.ok) throw new Error(`Erro ao ler o painel (${r.status}).`);
  return r.json();
}

// ---------- Blocos ----------

const numero = (rotulo, valor, detalhe) => el('div', { classe: 'numero' },
  el('div', { classe: 'rotulo' }, rotulo), el('div', { classe: 'valor' }, valor), detalhe ? el('div', { classe: 'suave' }, detalhe) : null);

function tabela(titulo, cabecalho, linhas, vazio = 'Nada ainda.') {
  return el('section', { classe: 'cartao' }, el('h2', {}, titulo),
    linhas.length
      ? el('table', {}, el('thead', {}, el('tr', {}, cabecalho.map((c, i) => el('th', { classe: i ? 'v' : '' }, c)))),
        el('tbody', {}, linhas.map((l) => el('tr', {}, l.map((c, i) => el('td', { classe: i ? 'v' : '' }, String(c)))))))
      : el('p', { classe: 'suave' }, vazio));
}

function blocosDoResumo(r, { comListas = true } = {}) {
  const v = r.vendas ?? {};
  const blocos = [
    el('div', { classe: 'numeros' },
      numero('Vendido', reais(v.totalCentavos), `${v.contas ?? 0} conta(s) paga(s)`),
      numero('Média por conta', reais(v.ticketMedioCentavos)),
      numero('Taxa de serviço', reais(v.taxaCentavos)),
      numero('Descontos', reais(v.descontoCentavos))),
    tabela('Formas de pagamento', ['Forma', 'Recebido', 'Estornos', 'Líquido'],
      (r.formas ?? []).map((f) => [FORMAS[f.forma] ?? f.forma, reais(f.recebidoCentavos), reais(f.estornadoCentavos), reais(f.liquidoCentavos)])),
    tabela('Produtos mais vendidos', ['Produto', 'Qtd.', 'Valor'], (r.produtos ?? []).slice(0, 15).map((p) => [p.nome, p.quantidade, reais(p.valorCentavos)])),
    tabela('Garçons e taxa de serviço', ['Garçom', 'Itens', 'Vendido', 'Taxa'],
      (r.garcons ?? []).map((g) => [g.nome, g.itens, reais(g.valorItensCentavos), reais(g.taxaCentavos)])),
  ];
  if (comListas) {
    const canc = r.cancelamentos ?? {};
    blocos.push(
      tabela('Cancelamentos', ['O quê', 'Valor', 'Quem / motivo'], [
        ...(canc.itens ?? []).map((i) => [`GS ${i.numero}: ${i.nome} (${dataHora(i.quando)})`, reais(i.valorCentavos), `${i.porNome}: ${i.motivo}`]),
        ...(canc.contas ?? []).map((c) => [`GS ${c.numero}: conta inteira (${dataHora(c.quando)})`, '', `${c.porNome}: ${c.motivo}`]),
      ], 'Nenhum cancelamento.'),
      tabela('Estornos', ['Pagamento', 'Valor', 'Quem / motivo'],
        (r.estornos ?? []).map((e) => [`GS ${e.numero}: ${FORMAS[e.forma] ?? e.forma} (${dataHora(e.quando)})`, reais(e.valorCentavos), `${e.porNome}: ${e.motivo}`]), 'Nenhum estorno.'),
      tabela('Descontos', ['Conta', 'Valor', 'Quem / motivo'],
        (r.descontos ?? []).map((d) => [`GS ${d.numero} (${dataHora(d.quando)})`, reais(d.valorCentavos), `${d.porNome}: ${d.motivo}`]), 'Nenhum desconto.'),
      tabela('Caixa', ['Abertura', 'Esperado', 'Contado', 'Diferença'],
        (r.caixas ?? []).map((c) => [dataHora(c.abertaEm), reais(c.esperadoCentavos), c.contadoCentavos === null ? 'aberto' : reais(c.contadoCentavos),
          c.diferencaCentavos === null ? '—' : reais(c.diferencaCentavos)]), 'Nenhum caixa.'),
    );
  }
  return blocos;
}

function textoDoEvento(e) {
  // Campo que faltar (evento antigo) aparece vazio, nunca como "undefined"
  const d = new Proxy(e.dados ?? {}, { get: (o, k) => o[k] ?? '' });
  const gs = d.numeroLocal ? `GS ${d.numeroLocal}` : '';
  switch (e.tipo) {
    case 'PEDIDO_LANCADO': return [`${gs} · ${d.garcom}: ${(Array.isArray(d.itens) ? d.itens : []).map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}`, false];
    case 'CONTA_ABERTA': return [`${gs} · conta aberta por ${d.abertaPor}`, false];
    case 'CONTA_FECHADA': return [`${gs} · conta paga: ${reais(d.totalCentavos)}`, false];
    case 'PAGAMENTO': return [`Pagamento ${FORMAS[d.forma] ?? d.forma}: ${reais(d.valorCentavos)}`, false];
    case 'ITEM_CANCELADO': return [`${gs} · CANCELADO ${d.nome} (${reais(d.precoUnitarioCentavos)}) por ${d.canceladoPor}: ${d.motivo}`, true];
    case 'CONTA_CANCELADA': return [`${gs} · CONTA CANCELADA por ${d.canceladaPor}: ${d.motivo}`, true];
    case 'ESTORNO': return [`ESTORNO ${FORMAS[d.forma] ?? d.forma} ${reais(d.valorCentavos)}: ${d.motivo}`, true];
    case 'CONTA_REABERTA': return [`${gs} · CONTA REABERTA: ${d.motivo}`, true];
    case 'ITENS_TRANSFERIDOS': return [`GS ${d.numeroLocalOrigem} → GS ${d.numeroLocalDestino}: ${d.quantidade} item(ns) (${d.por}: ${d.motivo})`, false];
    case 'CONTAS_JUNTADAS': return [`GS ${d.numeroLocalOrigem} juntada com GS ${d.numeroLocalDestino} (${d.por}: ${d.motivo})`, false];
    case 'CAIXA_ABERTO': return [`Caixa aberto com ${reais(d.fundoTrocoCentavos)} de troco`, false];
    case 'CAIXA_FECHADO': return [`Caixa fechado · diferença ${reais(d.diferencaCentavos)}`, d.diferencaCentavos !== 0];
    case 'MOVIMENTO_CAIXA': return [`${d.tipo === 'SANGRIA' ? 'Sangria (retirada)' : 'Suprimento (troco)'} ${reais(d.valorCentavos)}: ${d.motivo}`, d.tipo === 'SANGRIA'];
    case 'ESTOQUE_BAIXO': return [`Estoque baixo: ${d.nome} (${d.estoqueAtual}, mínimo ${d.estoqueMinimo})`, false];
    default: return [e.tipo, false];
  }
}

// ---------- Telas ----------

async function carregarAgora() {
  const hoje = hojeBrasilia();
  const [estados, abertas, eventos, resumos] = await Promise.all([
    ler('estado?select=*&id=eq.1'),
    ler('contas?select=numero,aberta_por,aberta_em,total_centavos,pago_centavos,atualizado_em&status=eq.ABERTA&order=aberta_em.asc'),
    // Movimento do dia: desde a meia-noite de Brasília (03:00 UTC)
    ler(`eventos?select=tipo,quando,dados&quando=gte.${encodeURIComponent(`${hoje}T03:00:00.000Z`)}&order=quando.desc&limit=80`),
    ler(`resumos_dia?select=dia,dados&dia=eq.${hoje}`),
  ]);
  const estado = estados[0];
  const vida = $('vida');
  if (!estado) { vida.className = 'mensagem alerta'; vida.textContent = 'O quiosque ainda não enviou nada.'; }
  else if (Date.now() - Date.parse(estado.ultimo_contato) > SEM_CONTATO_MS) {
    vida.className = 'mensagem alerta';
    vida.textContent = `Quiosque sem internet (ou desligado) desde ${dataHora(estado.ultimo_contato)}. Os números abaixo são de lá.`;
  } else {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(estado.ultimo_contato)) / 60_000));
    vida.className = 'mensagem ok';
    vida.textContent = `Atualizado ${min ? `há ${min} min` : 'agora'} (${hora(estado.ultimo_contato)}).`;
  }
  const r = resumos[0]?.dados ?? {};
  const agora = Date.now();
  // O quiosque reenvia todas as contas abertas a cada rodada: conta não atualizada na última rodada
  // (ex.: desfeita por uma restauração de backup) não está mais aberta
  const ultimaRodada = estado ? Date.parse(estado.ultimo_contato) - 60_000 : 0;
  const abertasDeVerdade = abertas.filter((c) => Date.parse(c.atualizado_em) >= ultimaRodada);
  $('aba-agora').replaceChildren(...[
    el('div', { classe: 'numeros' },
      numero('Vendido hoje', reais(r.vendas?.totalCentavos), `${r.vendas?.contas ?? 0} conta(s) paga(s)`),
      numero('Contas abertas', String(estado?.abertas_qtd ?? 0), `${reais(estado?.abertas_centavos)} a receber`),
      numero('Caixa', estado?.caixa_aberto ? 'Aberto' : 'Fechado', estado?.caixa_aberto_em ? `desde ${hora(estado.caixa_aberto_em)}` : null)),
    (estado?.estoque_baixo ?? []).length
      ? el('p', { classe: 'mensagem alerta' }, `Estoque baixo: ${estado.estoque_baixo.map((p) => `${p.nome} (${p.estoqueAtual})`).join(', ')}`) : null,
    tabela('Contas abertas', ['Guarda-sol', 'A receber', 'Aberta há'],
      abertasDeVerdade.map((c) => [`GS ${c.numero} · ${c.aberta_por}`, reais(c.total_centavos - c.pago_centavos), `${Math.max(0, Math.round((agora - Date.parse(c.aberta_em)) / 60_000))} min`]),
      'Nenhuma conta aberta.'),
    el('section', { classe: 'cartao' }, el('h2', {}, 'Movimento'),
      eventos.length ? eventos.map((e) => {
        const [texto, sensivel] = textoDoEvento(e);
        return el('div', { classe: `evento${sensivel ? ' sensivel' : ''}` }, el('span', { classe: 'hora' }, dataHora(e.quando)), texto);
      }) : el('p', { classe: 'suave' }, 'Nada ainda.')),
    ...blocosDoResumo(r, { comListas: false }),
  ].filter(Boolean));
}

async function carregarHistorico() {
  const de = $('de').value;
  const ate = $('ate').value;
  if (!de || !ate || de > ate) { mensagem('Escolha um período válido (a data "De" antes da "Até").'); return; }
  const linhas = await ler(`resumos_dia?select=dia,dados&dia=gte.${de}&dia=lte.${ate}&order=dia.asc`);
  const r = somarResumos(linhas);
  $('historico').replaceChildren(
    el('p', { classe: 'suave' }, linhas.length ? `${linhas.length} dia(s) com movimento entre ${de.split('-').reverse().join('/')} e ${ate.split('-').reverse().join('/')}.` : 'Nenhum movimento nesse período.'),
    ...blocosDoResumo(r));
}

// ---------- Início ----------

function mostrarEntrada(texto) {
  $('app').hidden = true;
  $('sair').hidden = true;
  $('entrar').hidden = false;
  mensagem(texto, 'alerta');
}

async function erroGeral(e) {
  if (e.sair) { localStorage.removeItem(SESSAO); mostrarEntrada(e.message); return; }
  mensagem(e.message);
}

let relogio = null;
async function abrirApp() {
  const papeis = await ler('papeis?select=papel');
  if (!papeis.some((p) => p.papel === 'dono')) {
    localStorage.removeItem(SESSAO);
    mostrarEntrada('Este usuário não tem acesso ao painel.');
    return;
  }
  $('entrar').hidden = true;
  $('app').hidden = false;
  $('sair').hidden = false;
  mensagem('');
  await carregarAgora();
  clearInterval(relogio);
  relogio = setInterval(() => { if (!$('aba-agora').hidden && !document.hidden) carregarAgora().then(() => mensagem('')).catch(erroGeral); }, ATUALIZAR_MS);
}

$('entrar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    await auth('password', { email: $('email').value.trim(), password: $('senha').value });
    $('senha').value = '';
    await abrirApp();
  } catch (e) { mensagem(e.message); }
});
$('sair').addEventListener('click', () => {
  const s = lerSessao();
  // Encerra a sessão também no Supabase (o token de renovação deixa de valer); sem internet, sai só do celular
  if (s) fetch(`${BASE}/auth/v1/logout`, { method: 'POST', headers: { apikey: CHAVE, authorization: `Bearer ${s.token}` } }).catch(() => {});
  localStorage.removeItem(SESSAO);
  clearInterval(relogio);
  mostrarEntrada('Você saiu.');
});
for (const b of document.querySelectorAll('.abas button')) {
  b.addEventListener('click', () => {
    for (const x of document.querySelectorAll('.abas button')) x.classList.toggle('ativa', x === b);
    $('aba-agora').hidden = b.dataset.aba !== 'agora';
    $('aba-historico').hidden = b.dataset.aba !== 'historico';
    if (b.dataset.aba === 'agora') carregarAgora().catch(erroGeral);
  });
}
$('periodo').addEventListener('submit', (ev) => { ev.preventDefault(); mensagem(''); carregarHistorico().catch(erroGeral); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('app').hidden && !$('aba-agora').hidden) carregarAgora().catch(erroGeral); });

const ontem = new Date(Date.now() - 27 * 3600_000).toISOString().slice(0, 10);
$('de').value = ontem.slice(0, 8) + '01';
$('ate').value = hojeBrasilia();

if (!BASE || !CHAVE || BASE.includes('SEU-PROJETO')) mostrarEntrada('Painel ainda não configurado (falta o config.js).');
else if (lerSessao()) abrirApp().catch(erroGeral);
else mostrarEntrada('');
