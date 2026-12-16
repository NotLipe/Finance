// Tela Assinaturas: mini dashboard das transações na categoria Assinaturas.

import { store, SUBSCRIPTIONS, sortByDateDesc } from '../store.js';
import { icon } from '../icons.js';
import { monthBars } from '../charts.js';
import { pageHeader, monthStrip, txList, emptyMini, serviceLogo, progressBar, toast } from '../components/ui.js';
import { openTransactionModal } from '../components/transaction-form.js';
import { subscriptionReport } from '../subscriptions.js';
import { SERVICES } from '../services.js';
import { money, percent, monthName, monthLabel, dayLabel, monthShort, defaultDateFor, escapeHtml, addMonths } from '../utils.js';

/** Serviços mais comuns, mostrados como atalho para registrar uma cobrança. */
const POPULAR = ['netflix', 'spotify', 'amazonprime', 'hbomax', 'disneyplus', 'youtube', 'globoplay', 'applemusic', 'paramountplus', 'chatgpt'];

const STATUS = {
  charged: ['ok', 'Cobrada'],
  pending: ['warn', 'Ainda não cobrada'],
  missing: ['over', 'Não cobrada'],
  inactive: ['none', 'Sem cobrança recente'],
};

export function render(root, ctx) {
  const { month } = ctx;
  const header = pageHeader({
    title: 'Controle suas <span class="ring">assinaturas</span>',
    subtitle: `Assinaturas de ${monthLabel(month)}`,
    actions: store.state.categories.some((c) => c.id === SUBSCRIPTIONS)
      ? `<button type="button" class="btn btn-primary" data-new-sub>${icon('plus', 18)} Nova cobrança</button>`
      : '',
  });

  // A categoria Assinaturas foi excluída: oferece recriar.
  if (!store.state.categories.some((c) => c.id === SUBSCRIPTIONS)) {
    root.innerHTML = `${header}<section class="card"><div class="notice warn">${icon('info', 18)}
      <span>A categoria <strong>Assinaturas</strong> foi excluída. Esta tela mostra as transações dessa categoria.</span>
      <button type="button" class="btn btn-primary sm" data-restore>Recriar categoria</button></div></section>`;
    root.querySelector('[data-restore]').addEventListener('click', () => {
      store.restoreDefaultCategory(SUBSCRIPTIONS);
      toast('Categoria Assinaturas recriada');
    });
    return;
  }

  const r = subscriptionReport(month);
  const quick = `
    <div class="svc-quick">
      <span class="svc-quick-label">Registrar cobrança:</span>
      ${POPULAR.map((id) => SERVICES.find((s) => s.id === id)).map((s) => `
        <button type="button" class="svc-chip" data-quick="${s.id}" title="${escapeHtml(s.name)}">${serviceLogo(s, 28)}<span>${escapeHtml(s.name)}</span></button>`).join('')}
    </div>`;

  if (!r.hasAny) {
    root.innerHTML = `${header}
      <section class="card onboarding">
        <div>
          <span class="eyebrow">Assinaturas</span>
          <h2>Todas as suas assinaturas num lugar só</h2>
          <p class="muted">Registre as cobranças na categoria <strong>Assinaturas</strong> (ou use os atalhos abaixo).
          O Finance reconhece o serviço pela descrição, mostra o logo e calcula quanto elas pesam no seu mês.</p>
        </div>
        ${quick}
      </section>`;
    bind(root, ctx);
    return;
  }

  const deltaText = r.delta === null ? '' : `${r.delta > 0 ? '+' : ''}${percent(r.delta, 1)} vs ${monthName(addMonths(month, -1))}`;
  const kpis = `
    <section class="card sub-kpis">
      <div class="sub-kpi main">
        <small>Gasto em ${monthName(month)}</small>
        <strong>${money(r.total)}</strong>
        <span class="${r.delta > 0 ? 'neg' : r.delta < 0 ? 'pos' : ''}">${deltaText || `${r.transactions.length} cobrança${r.transactions.length === 1 ? '' : 's'}`}</span>
      </div>
      <div class="sub-kpi">
        <small>Da sua renda</small>
        <strong>${r.pctIncome === null ? '—' : percent(r.pctIncome, 1)}</strong>
        ${r.pctIncome !== null ? progressBar(r.pctIncome * 5, 'var(--primary)') : ''}
        <span>${r.pctIncome === null ? 'Sem receitas no mês' : `de ${money(r.income)}${r.incomeIsEstimate ? ' (renda informada)' : ''}`}</span>
      </div>
      <div class="sub-kpi">
        <small>Das despesas do mês</small>
        <strong>${r.pctExpense === null ? '—' : percent(r.pctExpense, 1)}</strong>
        ${r.pctExpense !== null ? progressBar(r.pctExpense * 5, '#2bb5a8') : ''}
        <span>de tudo que saiu em ${monthName(month)}</span>
      </div>
      <div class="sub-kpi">
        <small>Assinaturas ativas</small>
        <strong>${r.active.length}</strong>
        <span>${money(r.monthlyEstimate)}/mês · ${money(r.yearlyEstimate)}/ano</span>
      </div>
    </section>`;

  const rows = r.services.map((s) => {
    const [cls, label] = STATUS[s.status];
    return `<li class="sub-row${s.status === 'inactive' ? ' inactive' : ''}">
      ${serviceLogo(s.service, 44)}
      <span class="row-main">
        <strong>${escapeHtml(s.service.name)}</strong>
        <small>Última cobrança: ${dayLabel(s.lastDate)} · ${s.monthsCharged} ${s.monthsCharged === 1 ? 'mês' : 'meses'} no último ano</small>
      </span>
      <span class="sub-price"><strong>${money(s.monthAmount || s.price)}</strong><small>${s.monthAmount ? `em ${monthName(month)}` : 'última cobrança'}</small></span>
      <span class="status-pill ${cls}">${label}</span>
    </li>`;
  }).join('');

  const chart = `
    <section class="card">
      <div class="card-head"><div><h2>Últimos 6 meses</h2><p class="card-sub">Clique em um mês para selecioná-lo</p></div></div>
      ${monthBars(r.history.map((h) => ({ ...h, label: monthShort(h.key) })), month, '#2bb5a8')}
    </section>`;

  const charges = `
    <section class="card sub-charges">
      <div class="card-head"><h2>Cobranças de ${monthName(month)}</h2></div>
      <div class="scroll-area">${r.transactions.length ? txList(sortByDateDesc(r.transactions)) : emptyMini(`Nenhuma cobrança em ${monthName(month)}.`, 'repeat')}</div>
    </section>`;

  root.innerHTML = `${header}${monthStrip(month)}
    ${kpis}
    <div class="sub-layout">
      <section class="card">
        <div class="card-head"><div><h2>Suas assinaturas</h2>
          <p class="card-sub">Reconhecidas pela descrição das cobranças dos últimos 12 meses.</p></div></div>
        <ul class="sub-list">${rows}</ul>
        ${quick}
      </section>
      <div class="stack">${chart}${charges}</div>
    </div>`;
  bind(root, ctx);
}

function bind(root, ctx) {
  const open = (description = '') => openTransactionModal(null, {
    type: 'expense', categoryId: SUBSCRIPTIONS, description, date: defaultDateFor(ctx.month),
  });
  root.querySelector('[data-new-sub]')?.addEventListener('click', () => open());
  root.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
    open(SERVICES.find((s) => s.id === b.dataset.quick)?.name ?? '');
  }));
}
