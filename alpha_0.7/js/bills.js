// Cálculos da tela Contas (compras parceladas). Só leitura: nada aqui altera dados.

import {
  store, txInMonth, totals, INSTALLMENTS, installmentValue, installmentInMonth, lastMonthOf, paymentOf, dueDate,
} from './store.js';
import { addMonths, normalize } from './utils.js';
import { CATEGORY_COLORS } from './components/category-form.js';

/** Parte máxima da renda que é saudável comprometer com parcelas (regra de mercado: até 30%). */
export const SAFE_SHARE = 0.3;

export const BILL_GROUP_PRESETS = [
  'Dispositivos', 'Eletrodomésticos', 'Móveis', 'Veículo', 'Viagem', 'Educação', 'Saúde', 'Roupas', 'Casa', 'Outros',
];

const sum = (list, fn = (x) => x) => list.reduce((a, x) => a + fn(x), 0);

/** Categorias livres já usadas + as sugeridas (para o campo com sugestões). */
export function billGroups() {
  const used = store.state.bills.map((b) => b.group);
  const seen = new Set();
  return [...used, ...BILL_GROUP_PRESETS].filter((g) => {
    const k = normalize(g);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Cor e ícone de uma categoria livre: o ícone vem do nome; a cor é sempre a mesma para o mesmo nome. */
export function groupStyle(group) {
  const g = normalize(group);
  const icon =
    /celular|dispositiv|eletronic|notebook|computador|tablet|fone|periferic/.test(g) ? 'phone'
    : /eletrodom|geladeira|fogao|maquina/.test(g) ? 'zap'
    : /movel|moveis|casa|sofa|cama/.test(g) ? 'home'
    : /viage|passage/.test(g) ? 'plane'
    : /veicul|carro|moto/.test(g) ? 'car'
    : /educa|curso|faculdade/.test(g) ? 'graduation'
    : /saude|medic|dentist/.test(g) ? 'heart'
    : /roupa|moda|sapato|tenis/.test(g) ? 'bag'
    : /presente/.test(g) ? 'gift'
    : 'card';
  let h = 0;
  for (const ch of g) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { icon, color: CATEGORY_COLORS[h % (CATEGORY_COLORS.length - 1)] };
}

/** Parcelas que caem no mês, com situação de pagamento. */
export function installmentsOf(month, { excludeId = null } = {}) {
  return store.state.bills
    .filter((b) => b.id !== excludeId)
    .map((bill) => {
      const n = installmentInMonth(bill, month);
      if (!n) return null;
      return { bill, n, value: installmentValue(bill, n), due: dueDate(bill, month), payment: paymentOf(bill.id, n) };
    })
    .filter(Boolean)
    .sort((a, b) => a.due.localeCompare(b.due));
}

/** Situação geral de uma conta, vista a partir do mês selecionado. */
export function billStatus(bill, month) {
  let paidCount = 0;
  let paidValue = 0;
  for (let n = 1; n <= bill.count; n++) {
    if (paymentOf(bill.id, n)) { paidCount++; paidValue += installmentValue(bill, n); }
  }
  const end = lastMonthOf(bill);
  let status;
  if (paidCount === bill.count) status = 'done';
  else if (end < month) status = 'late';
  else if (bill.firstMonth > month) status = 'future';
  else status = 'active';
  return { paidCount, paidValue, remaining: bill.total - paidValue, end, status, n: installmentInMonth(bill, month) };
}

/** Renda considerada: a renda mensal informada em Metas ou, sem ela, as receitas do mês. */
function incomeFor(month) {
  return store.state.settings.monthlyIncome || totals(txInMonth(month)).income;
}

/** Média mensal dos gastos que não são parcelas (3 meses anteriores com registros). */
function otherSpendingAverage(month) {
  const withData = new Set(store.state.transactions.map((t) => t.date.slice(0, 7)));
  const months = [1, 2, 3].map((n) => addMonths(month, -n)).filter((k) => withData.has(k));
  if (!months.length) return 0;
  const list = store.state.transactions.filter((t) =>
    t.type === 'expense' && !t.billId && t.categoryId !== INSTALLMENTS && months.includes(t.date.slice(0, 7)));
  return Math.round(sum(list, (t) => t.amount) / months.length);
}

/**
 * Quanto ainda dá para assumir por mês em novas parcelas.
 * É o menor entre: (a) o que falta para chegar a 30% da renda e (b) o que sobra depois dos gastos de costume e das parcelas.
 */
export function recommendation(month, { excludeId = null } = {}) {
  const income = incomeFor(month);
  const committed = sum(installmentsOf(month, { excludeId }), (i) => i.value);
  const avgOther = otherSpendingAverage(month);
  const safeLimit = Math.round(income * SAFE_SHARE);
  const room = safeLimit - committed;
  const freeCash = income - avgOther - committed;
  const value = Math.max(0, Math.floor(Math.min(room, freeCash) / 1000) * 1000); // múltiplos de R$ 10
  return { income, committed, avgOther, safeLimit, room, freeCash, value, limitedBy: freeCash < room ? 'cash' : 'share' };
}

/** Relatório do mês para a tela Contas e o dashboard. */
export function billsReport(month) {
  const items = installmentsOf(month);
  const committed = sum(items, (i) => i.value);
  const paid = sum(items.filter((i) => i.payment), (i) => i.value);
  const pending = committed - paid;
  const t = totals(txInMonth(month));
  const expenseWithPending = t.expense + pending; // o que já saiu + parcelas que ainda vão sair
  const rec = recommendation(month);

  // Compromisso dos próximos 12 meses (inclui o selecionado).
  const forecast = [];
  for (let i = 0; i < 12; i++) {
    const key = addMonths(month, i);
    forecast.push({ key, value: sum(installmentsOf(key), (x) => x.value) });
  }
  const ends = store.state.bills.map(lastMonthOf).filter((e) => e >= month).sort();
  const freeFrom = ends.length ? addMonths(ends[ends.length - 1], 1) : null;

  // Total por categoria livre no mês.
  const byGroup = new Map();
  for (const i of items) byGroup.set(i.bill.group, (byGroup.get(i.bill.group) ?? 0) + i.value);

  return {
    items,
    committed,
    paid,
    pending,
    income: rec.income,
    pctIncome: rec.income ? committed / rec.income : null,
    pctExpense: expenseWithPending ? committed / expenseWithPending : null,
    rec,
    forecast,
    freeFrom,
    groups: [...byGroup].map(([group, value]) => ({ group, value })).sort((a, b) => b.value - a.value),
    hasAny: store.state.bills.length > 0,
  };
}
