// Pedaços de interface reutilizados pelas telas.

import { icon } from '../icons.js';
import { store, getCategory, SUBSCRIPTIONS } from '../store.js';
import { detectService } from '../subscriptions.js';
import {
  escapeHtml, money, signedMoney, balanceMoney, addMonths, monthShort, currentMonth, dayLabel, weekday,
} from '../utils.js';

export function pageHeader({ title, subtitle = '', actions = '' }) {
  return `<header class="page-header">
    <div>
      <h1 class="page-title">${title}</h1>
      ${subtitle ? `<p class="page-sub">${subtitle}</p>` : ''}
    </div>
    <div class="page-actions">${actions}</div>
  </header>`;
}

/** Faixa de meses em vidro (cliques tratados globalmente em app.js via data-month / data-month-step). */
export function monthStrip(month) {
  const chips = [];
  for (let i = -3; i <= 3; i++) {
    const key = addMonths(month, i);
    chips.push(`<button type="button" class="month-chip d${Math.abs(i)}${i === 0 ? ' active' : ''}" data-month="${key}"
      ${i === 0 ? 'aria-current="true"' : ''}>${monthShort(key)}</button>`);
  }
  const today = currentMonth();
  return `<nav class="month-strip" aria-label="Selecionar mês">
    <button type="button" class="icon-btn" data-month-step="-1" aria-label="Mês anterior">${icon('chevron-left')}</button>
    <div class="month-chips">${chips.join('')}</div>
    <button type="button" class="icon-btn" data-month-step="1" aria-label="Próximo mês">${icon('chevron-right')}</button>
    ${month !== today ? `<button type="button" class="today-btn" data-month="${today}">Mês atual</button>` : ''}
  </nav>`;
}

export function categoryIcon(category, size = 20) {
  return `<span class="tx-icon" style="--c:${escapeHtml(category.color)}">${icon(category.icon, size)}</span>`;
}

/**
 * "Fotinha" do serviço de assinatura: logo oficial (Simple Icons) em branco sobre a cor da marca,
 * ou um selo com a sigla quando não há logo. Serviços desconhecidos usam o ícone da categoria.
 */
export function serviceLogo(svc, size = 40) {
  const style = `--c:${escapeHtml(svc.color)};width:${size}px;height:${size}px`;
  if (svc.path) {
    return `<span class="svc-logo" style="${style}" role="img" aria-label="${escapeHtml(svc.name)}">
      <svg viewBox="0 0 24 24" width="${Math.round(size * 0.5)}" height="${Math.round(size * 0.5)}" aria-hidden="true"><path d="${svc.path}"/></svg></span>`;
  }
  if (svc.mono) {
    return `<span class="svc-logo mono" style="${style};font-size:${Math.round(size * (svc.mono.length > 2 ? 0.27 : 0.38))}px" role="img" aria-label="${escapeHtml(svc.name)}">${escapeHtml(svc.mono)}</span>`;
  }
  return `<span class="tx-icon" style="--c:${escapeHtml(svc.color)};width:${size}px;height:${size}px">${icon('tv', Math.round(size * 0.48))}</span>`;
}

export function txRow(t) {
  const c = getCategory(t.categoryId, t.type);
  const goal = t.goalId ? store.state.goals.find((g) => g.id === t.goalId) : null;
  const svc = t.categoryId === SUBSCRIPTIONS ? detectService(t.description) : null;
  return `<button type="button" class="tx-row" data-edit-tx="${escapeHtml(t.id)}" title="Clique para editar">
    ${svc && !svc.generic ? serviceLogo(svc) : categoryIcon(c)}
    <span class="row-main">
      <strong>${escapeHtml(t.description)}${t.source === 'bank' ? ` <em class="tag-bank${t.review ? ' review' : ''}" title="${escapeHtml(t.bank.account)}">${t.review ? 'revisar' : 'banco'}</em>` : ''}</strong>
      <small>${escapeHtml(c.name)}${goal ? ` · ${escapeHtml(goal.name)}` : ''}${t.notes ? ` · ${escapeHtml(t.notes)}` : ''}</small>
    </span>
    <span class="tx-amount ${t.type}">${signedMoney(t.amount, t.type)}</span>
  </button>`;
}

/** Lista agrupada por dia. Espera a lista já ordenada. */
export function txList(list, { dayTotals = false } = {}) {
  const groups = new Map();
  for (const t of list) {
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }
  return [...groups]
    .map(([date, items]) => {
      const net = items.reduce((a, t) => a + (t.type === 'income' ? t.amount : -t.amount), 0);
      return `<div class="tx-group">
        <div class="tx-day">
          <span>${dayLabel(date)} <small>${weekday(date)}</small></span>
          ${dayTotals ? `<small class="${net < 0 ? 'neg' : 'pos'}">${balanceMoney(net)}</small>` : ''}
        </div>
        ${items.map(txRow).join('')}
      </div>`;
    })
    .join('');
}

export function emptyMini(text, iconName = 'file') {
  return `<div class="empty-mini">${icon(iconName, 28)}<p>${text}</p></div>`;
}

export function progressBar(ratio, color) {
  return `<span class="bar-track"><span class="bar-fill" style="width:${Math.max(0, Math.min(100, ratio * 100)).toFixed(1)}%;--c:${escapeHtml(color)}"></span></span>`;
}

/** Notificação temporária no canto da tela. */
export function toast(message, kind = 'success') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : 'check', 18)}<span>${escapeHtml(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, 2800);
}

