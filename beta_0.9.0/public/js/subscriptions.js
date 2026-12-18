// Cálculos da tela Assinaturas. Só leitura: tudo vem das transações na categoria Assinaturas.

import { store, txInMonth, totals, SUBSCRIPTIONS, getCategory } from './store.js';
import { SERVICES } from './services.js';
import { addMonths, currentMonth, normalize } from './utils.js';

const sum = (list) => list.reduce((a, t) => a + t.amount, 0);

/** Transações de assinatura (despesas na categoria Assinaturas). */
export const subscriptionTxs = (list = store.state.transactions) =>
  list.filter((t) => t.type === 'expense' && t.categoryId === SUBSCRIPTIONS);

/** Serviço conhecido pela descrição (Netflix, Spotify…) ou um serviço "genérico" com o nome da própria descrição. */
export function detectService(description) {
  const text = normalize(description);
  const known = SERVICES.find((s) => s.match.test(text));
  if (known) return known;
  const name = String(description ?? '').trim() || 'Assinatura';
  return { id: `outro:${text}`, name, color: getCategory(SUBSCRIPTIONS).color, generic: true };
}

/**
 * Relatório do mês: total, peso na renda e nas despesas, comparação com o mês anterior,
 * lista de serviços (com status de cobrança) e histórico dos últimos 6 meses.
 */
export function subscriptionReport(month) {
  const all = subscriptionTxs();
  const inMonth = all.filter((t) => t.date.startsWith(month));
  const total = sum(inMonth);
  const prevTotal = sum(all.filter((t) => t.date.startsWith(addMonths(month, -1))));

  const monthTotals = totals(txInMonth(month));
  const income = monthTotals.income || store.state.settings.monthlyIncome;

  // Serviços vistos nos 12 meses até o mês selecionado.
  const since = addMonths(month, -11);
  const map = new Map();
  for (const t of all) {
    const key = t.date.slice(0, 7);
    if (key < since || key > month) continue;
    const svc = detectService(t.description);
    const cur = map.get(svc.id) ?? { service: svc, months: new Set(), last: null, monthAmount: 0, count: 0 };
    cur.months.add(key);
    cur.count++;
    if (key === month) cur.monthAmount += t.amount;
    if (!cur.last || t.date > cur.last.date) cur.last = t;
    map.set(svc.id, cur);
  }

  const prev = addMonths(month, -1);
  const isCurrent = month === currentMonth();
  const services = [...map.values()].map((s) => {
    const lastMonth = s.last.date.slice(0, 7);
    let status;
    if (s.monthAmount) status = 'charged';
    else if (lastMonth === prev) status = isCurrent ? 'pending' : 'missing';
    else status = 'inactive';
    return {
      service: s.service,
      status,
      monthAmount: s.monthAmount,
      price: s.last.amount, // valor da última cobrança = preço atual estimado
      lastDate: s.last.date,
      monthsCharged: s.months.size,
    };
  });
  const order = { charged: 0, pending: 1, missing: 2, inactive: 3 };
  services.sort((a, b) => order[a.status] - order[b.status] || b.price - a.price);

  const active = services.filter((s) => s.status !== 'inactive');
  const monthlyEstimate = active.reduce((a, s) => a + s.price, 0);

  const history = [];
  for (let i = 5; i >= 0; i--) {
    const key = addMonths(month, -i);
    history.push({ key, value: sum(all.filter((t) => t.date.startsWith(key))) });
  }

  return {
    total,
    prevTotal,
    delta: prevTotal ? (total - prevTotal) / prevTotal : null,
    income,
    incomeIsEstimate: !monthTotals.income && Boolean(income),
    pctIncome: income ? total / income : null,
    pctExpense: monthTotals.expense ? total / monthTotals.expense : null,
    services,
    active,
    monthlyEstimate,
    yearlyEstimate: monthlyEstimate * 12,
    history,
    transactions: inMonth,
    hasAny: all.length > 0,
  };
}
