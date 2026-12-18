import { store, txInMonth, totals, byCategory, sortByDateDesc, SUBSCRIPTIONS } from '../store.js';
import { icon } from '../icons.js';
import { donut, incomeExpenseBars } from '../charts.js';
import { pageHeader, monthStrip, txList, emptyMini, categoryIcon, toast, serviceLogo } from '../components/ui.js';
import { investmentStatus, budgetOverview } from '../planning.js';
import { billsReport } from '../bills.js';
import { subscriptionReport } from '../subscriptions.js';
import { billIcon, payButton, bindPayButtons } from './bills.js';
import { openTransactionModal } from '../components/transaction-form.js';
import { INVEST_LABEL, INVEST_PILL, setGoalsTab } from './goals.js';
import { reviewList } from '../bank.js';

const BUDGET_LABEL = { ok: 'Dentro', warn: 'Atenção', over: 'Estourou' };
import {
  money, balanceMoney, percent, monthName, monthLabel, monthShort, addMonths, escapeHtml, dayLabel, defaultDateFor,
} from '../utils.js';

let categoryType = 'expense';

export function render(root, ctx) {
  const { month } = ctx;
  const header =
    pageHeader({
      title: 'Controle seus <span class="ring">gastos</span>',
      subtitle: `Resumo de ${monthLabel(month)}`,
      actions: `<button type="button" class="btn btn-primary" data-action="new-transaction">${icon('plus', 18)} Nova transação</button>`,
    }) + monthStrip(month);

  if (!store.state.transactions.length) {
    root.innerHTML = header + onboarding();
    root.querySelector('[data-load-sample]').addEventListener('click', () => {
      store.loadSample();
      toast('Dados de exemplo carregados');
    });
    return;
  }

  const list = txInMonth(month);
  const t = totals(list);
  const prevMonth = addMonths(month, -1);
  const prev = totals(txInMonth(prevMonth));
  const expenseDelta = prev.expense ? (t.expense - prev.expense) / prev.expense : null;
  const savingsRate = t.income ? t.balance / t.income : null;

  const cats = byCategory(list, categoryType);
  const catTotal = categoryType === 'expense' ? t.expense : t.income;

  const series = [];
  for (let i = 5; i >= 0; i--) {
    const key = addMonths(month, -i);
    series.push({ key, label: monthShort(key), ...totals(txInMonth(key)) });
  }

  const recent = sortByDateDesc(list).slice(0, 8);
  const payCard = payThisMonth(month);

  // Status das metas do mês (detalhes na tela Metas).
  const inv = investmentStatus(month);
  const ov = budgetOverview(month);
  const budgetRow = new Map(ov.rows.filter((r) => r.limit).map((r) => [r.category.id, r]));
  const goalsBlock = `
    <ul class="goal-lines">
      <li><a href="#/metas" data-goto-invest>
        <span class="tx-icon sm" style="--c:#1f9bd1">${icon('piggy', 16)}</span>
        <span class="row-main"><span>Meta de investimentos</span>
          <small>${inv.goal ? `${money(inv.invested)} de ${money(inv.goal)}${inv.status === 'progress' ? ` · faltam ${money(inv.remaining)}` : ''}` : `${money(inv.invested)} investidos · sem meta`}</small></span>
        ${inv.goal ? `<span class="status-pill ${INVEST_PILL[inv.status]}">${INVEST_LABEL[inv.status]}</span>` : `<span class="link">Definir</span>`}
      </a></li>
      <li><a href="#/metas" data-goto-budget>
        <span class="tx-icon sm" style="--c:var(--primary)">${icon('sliders', 16)}</span>
        <span class="row-main"><span>Orçamento do mês</span>
          <small>${ov.limit ? `${money(ov.spent)} de ${money(ov.limit)}${ov.counts.over ? ` · ${ov.counts.over} estourou` : ov.counts.warn ? ` · ${ov.counts.warn} em atenção` : ''}` : 'Nenhum limite definido'}</small></span>
        ${ov.limit ? `<span class="status-pill ${ov.status}">${BUDGET_LABEL[ov.status]}</span>` : `<span class="link">Definir</span>`}
      </a></li>
    </ul>`;

  const toReview = reviewList().length;
  const reviewNotice = toReview
    ? `<a class="notice bank-notice" href="#/bancos">${icon('database', 18)}<span><strong>${toReview} transaç${toReview === 1 ? 'ão chegou' : 'ões chegaram'} do banco</strong> — confira a categoria.</span><span class="notice-go">Revisar ${icon('chevron-right', 16)}</span></a>`
    : '';

  root.innerHTML = `${header}${reviewNotice}
  <div class="dash-grid">
    <section class="card balance-card">
      <div class="card-head">
        <h2>Saldo de ${monthName(month)}</h2>
        <a class="icon-btn soft" href="#/transacoes" title="Ver transações">${icon('chart')}</a>
      </div>
      <div class="balance-value${t.balance < 0 ? ' neg' : ''}">${balanceMoney(t.balance)}</div>
      <div class="stat-tiles">
        <div class="stat-tile">
          <span class="stat-ico up">${icon('trending-up', 16)}</span>
          <span class="stat-label">Receitas</span>
          <strong class="pos">+${money(t.income)}</strong>
        </div>
        <div class="stat-tile">
          <span class="stat-ico down">${icon('trending-down', 16)}</span>
          <span class="stat-label">Despesas</span>
          <strong class="neg">−${money(t.expense)}</strong>
        </div>
      </div>
      <ul class="insights">
        <li><span>Despesas vs ${monthName(prevMonth)}</span>
          <strong class="${expenseDelta > 0 ? 'neg' : expenseDelta < 0 ? 'pos' : ''}">${expenseDelta === null ? '—' : `${expenseDelta > 0 ? '+' : ''}${percent(expenseDelta, 1)}`}</strong></li>
        <li><span>Taxa de economia</span><strong>${savingsRate === null ? '—' : percent(savingsRate, 1)}</strong></li>
        <li><span>Transações no mês</span><strong>${list.length}</strong></li>
      </ul>
      ${goalsBlock}
    </section>

    ${payCard}

    <section class="card chart-card">
      <div class="card-head">
        <div>
          <h2>Receitas x Despesas</h2>
          <p class="card-sub">Últimos 6 meses · clique em um mês para selecioná-lo</p>
        </div>
        <div class="legend"><span><i style="--c:var(--income)"></i>Receitas</span><span><i style="--c:var(--expense)"></i>Despesas</span></div>
      </div>
      ${incomeExpenseBars(series, month)}
    </section>

    <section class="card categories-card">
      <div class="card-head">
        <h2>Categorias</h2>
        <div class="segmented sm" role="group" aria-label="Tipo de categoria">
          <button type="button" data-cat-type="expense" class="${categoryType === 'expense' ? 'active' : ''}">Despesas</button>
          <button type="button" data-cat-type="income" class="${categoryType === 'income' ? 'active' : ''}">Receitas</button>
        </div>
      </div>
      ${cats.length
        ? `<div class="cats-body">
            ${donut(
              cats.map((c) => ({ value: c.value, color: c.category.color, label: c.category.name })),
              { label: categoryType === 'expense' ? 'Total gasto' : 'Total recebido', value: money(catTotal) },
            )}
            <ul class="cat-list">
              ${cats.map((c) => `<li class="row">
                  ${categoryIcon(c.category)}
                  <span class="row-main"><strong>${escapeHtml(c.category.name)}</strong><small>${money(c.value)}${limitNote(budgetRow.get(c.category.id))}</small></span>
                  <span class="pct-pill">${Math.round(c.pct * 100)}%</span>
                </li>`).join('')}
            </ul>
          </div>`
        : emptyMini(`Nenhuma ${categoryType === 'expense' ? 'despesa' : 'receita'} em ${monthName(month)}.`, 'tag')}
    </section>

    <section class="card recent-card">
      <div class="card-head">
        <h2>Últimas transações</h2>
        <a class="link" href="#/transacoes">Ver todas</a>
      </div>
      <div class="scroll-area">
        ${recent.length ? txList(recent) : emptyMini(`Nada registrado em ${monthName(month)} ainda.`, 'arrows')}
      </div>
    </section>
  </div>`;

  // Atalhos para a aba certa de Metas.
  root.querySelector('[data-goto-budget]')?.addEventListener('click', () => setGoalsTab('orcamento'));
  root.querySelector('[data-goto-invest]')?.addEventListener('click', () => setGoalsTab('orcamento'));

  bindPayButtons(root);
  root.querySelectorAll('[data-sub-pay]').forEach((b) => b.addEventListener('click', () => {
    openTransactionModal(null, { type: 'expense', categoryId: SUBSCRIPTIONS, description: b.dataset.subPay, date: defaultDateFor(month) });
  }));

  root.querySelectorAll('[data-cat-type]').forEach((b) =>
    b.addEventListener('click', () => { categoryType = b.dataset.catType; render(root, ctx); }));
}

/**
 * "A pagar no mês": parcelas das contas + assinaturas ativas, num lugar só.
 * Assinatura conta como paga quando já há cobrança dela no mês.
 */
function payThisMonth(month) {
  const bills = billsReport(month);
  const subs = subscriptionReport(month).services.filter((s) => s.status !== 'inactive');
  if (!bills.items.length && !subs.length) return '';

  const subTotal = subs.reduce((a, s) => a + (s.monthAmount || s.price), 0);
  const subPending = subs.filter((s) => !s.monthAmount).reduce((a, s) => a + s.price, 0);
  const total = bills.committed + subTotal;
  const pending = bills.pending + subPending;

  const billTiles = bills.items.map((i) => `
    <li class="pay-item">
      ${billIcon(i.bill)}
      <span class="row-main"><strong>${escapeHtml(i.bill.name)}</strong><small>Parcela ${i.n}/${i.bill.count} · vence ${dayLabel(i.due)}</small></span>
      <span class="pay-side"><strong>${money(i.value)}</strong>${payButton(i)}</span>
    </li>`).join('');
  const subTiles = subs.map((s) => `
    <li class="pay-item">
      ${serviceLogo(s.service, 40)}
      <span class="row-main"><strong>${escapeHtml(s.service.name)}</strong><small>Assinatura${s.monthAmount ? '' : ` · última em ${dayLabel(s.lastDate)}`}</small></span>
      <span class="pay-side"><strong>${money(s.monthAmount || s.price)}</strong>${s.monthAmount
        ? `<span class="status-pill ok">${icon('check', 14)} Paga</span>`
        : `<button type="button" class="btn btn-ghost sm" data-sub-pay="${escapeHtml(s.service.name)}">Registrar</button>`}</span>
    </li>`).join('');

  return `<section class="card pay-card" data-month-ctx="${month}">
    <div class="card-head">
      <div><h2>A pagar em ${monthName(month)}</h2>
        <p class="card-sub">Contas parceladas e assinaturas do mês${pending ? ` · <strong>falta ${money(pending)}</strong>` : ' · tudo pago'}</p></div>
      <div class="pay-total"><small>Total</small><strong>${money(total)}</strong></div>
    </div>
    <ul class="pay-list">${billTiles}${subTiles}</ul>
    <div class="pay-links"><a class="link" href="#/contas">Ver contas</a><a class="link" href="#/assinaturas">Ver assinaturas</a></div>
  </section>`;
}

/** "· de R$ 500" colorido pelo status do limite da categoria. */
function limitNote(r) {
  if (!r) return '';
  return ` · <span class="lim ${r.status}" title="${BUDGET_LABEL[r.status] ?? ''}">limite ${money(r.limit)}</span>`;
}

function onboarding() {
  const features = [
    ['arrows', 'Receitas e despesas', 'Registre tudo em segundos, com categoria e data.'],
    ['tag', 'Categorias', 'Use as sugeridas ou crie as suas, com cor e ícone.'],
    ['chart', 'Resumo mensal', 'Saldo, gráficos e comparação com o mês anterior.'],
    ['upload', 'Importar extrato', 'Traga transações de um CSV do seu banco.'],
  ];
  return `<section class="card onboarding">
    <div>
      <span class="eyebrow">beta 0.9.0</span>
      <h2>Bem-vindo ao Finance</h2>
      <p class="muted">Comece registrando sua primeira transação, importe um extrato ou explore o app com dados de exemplo.
      Seus dados ficam salvos apenas neste navegador.</p>
      <div class="onboarding-actions">
        <button type="button" class="btn btn-primary" data-action="new-transaction">${icon('plus', 18)} Nova transação</button>
        <a class="btn btn-ghost" href="#/importar">${icon('upload', 18)} Importar extrato</a>
        <button type="button" class="btn btn-ghost" data-load-sample>${icon('sparkles', 18)} Ver com dados de exemplo</button>
      </div>
    </div>
    <ul class="feature-list">
      ${features.map(([ic, title, text]) => `<li class="row"><span class="tx-icon" style="--c:var(--primary)">${icon(ic)}</span>
        <span class="row-main"><strong>${title}</strong><small>${text}</small></span></li>`).join('')}
    </ul>
  </section>`;
}
