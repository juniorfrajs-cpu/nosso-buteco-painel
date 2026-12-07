// Soma os resumos de vários dias (tabela resumos_dia) num resumo só, para o "Histórico" do painel.
// Funciona no navegador e no Node (testado em servidor/test/painel-pagina.test.js). Valores em centavos.

const FORMAS = ['DINHEIRO', 'DEBITO', 'CREDITO', 'PIX'];

/** Junta linhas pela chave, somando os campos numéricos indicados. */
function juntar(listas, chave, campos) {
  const mapa = new Map();
  for (const linha of listas.flat()) {
    const k = chave(linha);
    const atual = mapa.get(k);
    if (!atual) { mapa.set(k, { ...linha }); continue; }
    for (const c of campos) atual[c] = (atual[c] ?? 0) + (linha[c] ?? 0);
  }
  return [...mapa.values()];
}

const maisRecentePrimeiro = (a, b) => String(b.quando ?? '').localeCompare(String(a.quando ?? ''));

/**
 * @param {Array<{dia: string, dados: object}>} resumos  linhas de resumos_dia
 * @returns resumo no mesmo formato do relatório de um dia (sem "em aberto", que é só de agora)
 */
export function somarResumos(resumos) {
  const dias = [...resumos].sort((a, b) => a.dia.localeCompare(b.dia));
  const d = dias.map((r) => r.dados ?? {});
  const vendas = { contas: 0, subtotalCentavos: 0, taxaCentavos: 0, descontoCentavos: 0, totalCentavos: 0 };
  for (const r of d) for (const k of Object.keys(vendas)) vendas[k] += r.vendas?.[k] ?? 0;
  vendas.ticketMedioCentavos = vendas.contas ? Math.round(vendas.totalCentavos / vendas.contas) : 0;

  const formas = FORMAS.map((forma) => {
    const f = { forma, recebidoCentavos: 0, estornadoCentavos: 0, liquidoCentavos: 0 };
    for (const r of d) {
      const x = (r.formas ?? []).find((y) => y.forma === forma);
      if (x) for (const k of ['recebidoCentavos', 'estornadoCentavos', 'liquidoCentavos']) f[k] += x[k] ?? 0;
    }
    return f;
  });

  const porValor = (a, b) => (b.valorCentavos ?? 0) - (a.valorCentavos ?? 0) || String(a.nome ?? a.categoria).localeCompare(String(b.nome ?? b.categoria), 'pt-BR');
  const produtos = juntar(d.map((r) => r.produtos ?? []), (p) => `${p.produtoId}|${p.nome}`, ['quantidade', 'valorCentavos']).sort(porValor);
  const categorias = juntar(d.map((r) => r.categorias ?? []), (c) => c.categoriaId, ['quantidade', 'valorCentavos']).sort(porValor);
  const garcons = juntar(d.map((r) => r.garcons ?? []), (g) => g.garcomId, ['itens', 'valorItensCentavos', 'taxaCentavos'])
    .sort((a, b) => b.valorItensCentavos - a.valorItensCentavos || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));

  // Um caixa que virou a noite aparece nos dois dias: fica uma vez (a versão do dia mais recente)
  const caixas = [...new Map(d.flatMap((r) => r.caixas ?? []).map((c) => [c.sessaoId, c])).values()]
    .sort((a, b) => String(a.abertaEm).localeCompare(String(b.abertaEm)));

  return {
    periodo: { de: dias[0]?.dia ?? null, ate: dias.at(-1)?.dia ?? null, dias: dias.length },
    vendas,
    formas,
    produtos,
    categorias,
    garcons,
    descontos: d.flatMap((r) => r.descontos ?? []).sort(maisRecentePrimeiro),
    cancelamentos: {
      itens: d.flatMap((r) => r.cancelamentos?.itens ?? []).sort(maisRecentePrimeiro),
      contas: d.flatMap((r) => r.cancelamentos?.contas ?? []).sort(maisRecentePrimeiro),
    },
    estornos: d.flatMap((r) => r.estornos ?? []).sort(maisRecentePrimeiro),
    caixas,
  };
}

/** Centavos → "R$ 1.234,56" (sem ponto flutuante na conta). */
export function reais(centavos) {
  const n = Math.round(Number(centavos) || 0);
  const sinal = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sinal}R$ ${inteiro},${String(abs % 100).padStart(2, '0')}`;
}
