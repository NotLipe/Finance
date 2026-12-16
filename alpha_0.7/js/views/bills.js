// Tela Contas: compras parceladas, parcelas do mês e quanto ainda cabe no orçamento.

import { store } from '../store.js';
import { icon } from '../icons.js';
import { monthBars } from '../charts.js';
import { pageHeader, monthStrip, progressBar, toast } from '../components/ui.js';
import { openBillModal } from '../components/bill-form.js';
import { confirmDialog } from '../components/modal.js';
import { billsReport, billStatus, groupStyle, SAFE_SHARE } from '../bills.js';
import { money, percent, monthName, monthLabel, monthShort, dayLabel, escapeHtml, todayISO, currentMonth } from '../utils.js';

const STATUS = {
  active: ['progress', 'Em andamento'],
  future: ['none', 'Começa depois'],
  late: ['over', 'Parcelas em aberto'],
  done: ['ok', 'Quitada'],
};

export function billIcon(bill, size = 20) {
  const s = groupStyle(bill.group);
  return `<span class="tx-icon" style="--c:${s.color}">${icon(s.icon, size)}</span>`;
}

/** Botão de pagar (ou selo "Paga", que desfaz) para a parcela do mês. */
export function payButton(item) {
  return item.payment
    ? `<button type="button" class="status-pill ok pill-btn" data-unpay="${escapeHtml(item.bill.id)}:${item.n}" title="Clique para desfazer">${icon('check', 14)} Paga</button>`
    : `<button type="button" class="btn btn-primary sm" data-pay="${escapeHtml(item.bill.id)}:${item.n}">Pagar</button>`;
}

/** Liga os botões Pagar/Paga (usado aqui e no dashboard). */
export function bindPayButtons(root) {
  root.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', () => {
    const [id, n] = b.dataset.pay.split(':');
    const bill = store.state.bills.find((x) => x.id === id);
    if (!bill) return;
    const month = b.closest('[data-month-ctx]')?.dataset.monthCtx ?? currentMonth();
    // Paga na data de hoje se for o mês atual; senão, no vencimento.
    const due = `${month}-${String(bill.dueDay).padStart(2, '0')}`;
    const date = month === currentMonth() ? todayISO() : due;
    store.payInstallment(id, Number(n), date);
    toast(`Parcela ${n}/${bill.count} de ${bill.name} registrada`);
  }));
  root.querySelectorAll('[data-unpay]').forEach((b) => b.addEventListener('click', async () => {
    const [id, n] = b.dataset.unpay.split(':');
    const bill = store.state.bills.find((x) => x.id === id);
    const ok = await confirmDialog({
      title: 'Desfazer pagamento?',
      message: `A transação da parcela ${n}/${bill?.count ?? ''} será apagada.`,
      confirmLabel: 'Desfazer',
      danger: true,
    });
    if (!ok) return;
    store.unpayInstallment(id, Number(n));
    toast('Pagamento desfeito');
  }));
}

function recommendationText(r) {
  const rec = r.rec;
  if (!rec.income) {
    return { kind: '', text: 'Informe sua <strong>renda mensal</strong> em Metas → Projeção para receber recomendações de quanto ainda cabe no seu mês.' };
  }
  const base = `Com renda de <strong>${money(rec.income)}</strong>, o recomendado é comprometer até ${percent(SAFE_SHARE)} (${money(rec.safeLimit)}) com parcelas.`;
  if (rec.value <= 0) {
    return {
      kind: 'warn',
      text: `${base} ${rec.limitedBy === 'cash'
        ? `Depois dos seus gastos e investimentos de costume (média de ${money(rec.avgOther)}) e das parcelas, não sobra espaço: <strong>evite novas parcelas agora</strong>.`
        : `Você já está em ${percent(rec.committed / rec.income, 1)}: <strong>evite novas parcelas agora</strong>.`}`,
    };
  }
  const why = rec.limitedBy === 'cash'
    ? `Pelo que sobra depois dos seus gastos e investimentos de costume (média de ${money(rec.avgOther)}) e das parcelas atuais, o ideal é assumir no máximo`
    : `Você já tem ${money(rec.committed)} em parcelas, então pode assumir no máximo`;
  return {
    kind: '',
    text: `${base} ${why} <strong>mais ${money(rec.value)} por mês</strong>. Ex.: algo de até ${money(rec.value * 10)} em 10x.`,
  };
}

export function render(root, ctx) {
  const { month } = ctx;
  const header = pageHeader({
    title: 'Controle suas <span class="ring">contas</span>',
    subtitle: `Parcelas de ${monthLabel(month)}`,
    actions: `<button type="button" class="btn btn-primary" data-new-bill>${icon('plus', 18)} Nova conta</button>`,
  });
  const r = billsReport(month);

  if (!r.hasAny) {
    root.innerHTML = `${header}
      <section class="card onboarding">
        <div>
          <span class="eyebrow">Contas</span>
          <h2>Acompanhe suas compras parceladas</h2>
          <p class="muted">Cadastre o item com nome, valor e número de parcelas. Todo mês o Finance mostra o que pagar, quanto isso pesa na sua renda
          e quanto ainda cabe em novas compras.</p>
          <div class="onboarding-actions"><button type="button" class="btn btn-primary" data-new-bill>${icon('plus', 18)} Cadastrar primeira conta</button></div>
        </div>
        <ul class="feature-list">
          ${[['card', 'Nome, valor e parcelas', 'Ex.: Celular novo, R$ 2.500 em 10x.'],
            ['tag', 'Categoria livre', 'Digite a que quiser: Dispositivos, Móveis, Viagem…'],
            ['sparkles', 'Recomendação', 'Quanto ainda dá para parcelar sem apertar o mês.']]
            .map(([ic, t, d]) => `<li class="row"><span class="tx-icon" style="--c:var(--primary)">${icon(ic)}</span>
              <span class="row-main"><strong>${t}</strong><small>${d}</small></span></li>`).join('')}
        </ul>
      </section>`;
    bind(root, ctx);
    return;
  }

  const rt = recommendationText(r);
  const kpis = `
    <section class="card sub-kpis">
      <div class="sub-kpi main bills">
        <small>Parcelas em ${monthName(month)}</small>
        <strong>${money(r.committed)}</strong>
        <span>${r.items.length} conta${r.items.length === 1 ? '' : 's'}${r.pending ? ` · falta pagar ${money(r.pending)}` : r.items.length ? ' · tudo pago' : ''}</span>
      </div>
      <div class="sub-kpi">
        <small>Da sua renda</small>
        <strong class="${r.pctIncome > SAFE_SHARE ? 'neg' : ''}">${r.pctIncome === null ? '—' : percent(r.pctIncome, 1)}</strong>
        ${r.pctIncome !== null ? progressBar(r.pctIncome / SAFE_SHARE, r.pctIncome > SAFE_SHARE ? 'var(--expense)' : '#d9822b') : ''}
        <span>${r.pctIncome === null ? 'Informe a renda em Metas' : `limite saudável: ${percent(SAFE_SHARE)}`}</span>
      </div>
      <div class="sub-kpi">
        <small>Dos gastos do mês</small>
        <strong>${r.pctExpense === null ? '—' : percent(r.pctExpense, 1)}</strong>
        ${r.pctExpense !== null ? progressBar(r.pctExpense, '#2bb5a8') : ''}
        <span>contando as parcelas ainda não pagas</span>
      </div>
      <div class="sub-kpi">
        <small>Pode assumir por mês</small>
        <strong class="${r.rec.income && r.rec.value <= 0 ? 'neg' : 'pos'}">${r.rec.income ? money(r.rec.value) : '—'}</strong>
        <span>em novas parcelas</span>
      </div>
    </section>
    <div class="notice rec-notice ${rt.kind}">${icon(rt.kind === 'warn' ? 'alert' : 'sparkles', 18)}<span>${rt.text}</span></div>`;

  const bills = [...store.state.bills]
    .map((b) => ({ bill: b, s: billStatus(b, month) }))
    .sort((a, b) => ['active', 'late', 'future', 'done'].indexOf(a.s.status) - ['active', 'late', 'future', 'done'].indexOf(b.s.status)
      || a.s.end.localeCompare(b.s.end));

  const rows = bills.map(({ bill, s }) => {
    const item = r.items.find((i) => i.bill.id === bill.id);
    const [cls, label] = STATUS[s.status];
    return `<li class="bill-row${s.status === 'done' ? ' done' : ''}">
      <div class="bill-top">
        ${billIcon(bill)}
        <span class="row-main">
          <strong>${escapeHtml(bill.name)} <em class="tag-fixed">${escapeHtml(bill.group)}</em></strong>
          <small>${money(bill.total)} em ${bill.count}x · ${item ? `parcela <strong>${item.n}/${bill.count}</strong>, vence ${dayLabel(item.due)}` : s.status === 'future' ? `começa em ${monthShort(bill.firstMonth).toLowerCase()}` : `terminou em ${monthShort(s.end).toLowerCase()}`}</small>
        </span>
        ${item ? `<span class="sub-price"><strong>${money(item.value)}</strong><small>em ${monthName(month)}</small></span>${payButton(item)}`
          : `<span class="status-pill ${cls}">${label}</span>`}
        <button type="button" class="icon-btn" data-edit-bill="${escapeHtml(bill.id)}" aria-label="Editar ${escapeHtml(bill.name)}" title="Editar">${icon('pencil', 18)}</button>
      </div>
      <div class="bill-progress">
        ${progressBar(s.paidCount / bill.count, s.status === 'done' ? 'var(--income)' : groupStyle(bill.group).color)}
        <small>${s.paidCount} de ${bill.count} pagas · ${s.remaining ? `falta ${money(s.remaining)} · termina em ${monthShort(s.end).toLowerCase()}` : 'quitada'}</small>
      </div>
    </li>`;
  }).join('');

  const chart = `
    <section class="card">
      <div class="card-head"><div><h2>Próximos 12 meses</h2>
        <p class="card-sub">${r.freeFrom ? `Sem parcelas a partir de <strong>${monthShort(r.freeFrom).toLowerCase()}</strong>, se não entrar nada novo.` : 'Nenhuma parcela pela frente.'}</p></div></div>
      ${monthBars(r.forecast.map((h) => ({ ...h, label: monthShort(h.key).split(' ')[0] })), month, '#d9822b')}
    </section>`;

  const groups = r.groups.length ? `
    <section class="card">
      <div class="card-head"><h2>Por categoria</h2></div>
      <ul class="summary">${r.groups.map((g) => `<li><span class="group-name">${icon(groupStyle(g.group).icon, 16)} ${escapeHtml(g.group)}</span><strong>${money(g.value)}</strong></li>`).join('')}</ul>
    </section>` : '';

  root.innerHTML = `${header}${monthStrip(month)}
    ${kpis}
    <div class="sub-layout" data-month-ctx="${month}">
      <section class="card">
        <div class="card-head"><div><h2>Suas contas</h2><p class="card-sub">Clique em “Pagar” para registrar a parcela como despesa (categoria Parcelas).</p></div></div>
        <ul class="sub-list">${rows}</ul>
      </section>
      <div class="stack">${chart}${groups}</div>
    </div>`;
  bind(root, ctx);
}

function bind(root, ctx) {
  root.querySelectorAll('[data-new-bill]').forEach((b) => b.addEventListener('click', () => openBillModal(null, { month: ctx.month })));
  root.querySelectorAll('[data-edit-bill]').forEach((b) => b.addEventListener('click', () => {
    const bill = store.state.bills.find((x) => x.id === b.dataset.editBill);
    if (bill) openBillModal(bill, { month: ctx.month });
  }));
  bindPayButtons(root);
}
