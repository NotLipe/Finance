import { store, getCategory, categoriesOf, isInvestment, SUBSCRIPTIONS } from '../store.js';
import { icon } from '../icons.js';
import { escapeHtml, formatAmountInput, parseAmount, todayISO, isValidISO, money, monthName, percent } from '../utils.js';
import { investmentStatus } from '../planning.js';
import { subscriptionReport, detectService } from '../subscriptions.js';
import { openModal, confirmDialog } from './modal.js';
import { toast, serviceLogo } from './ui.js';
import { openCategoryModal } from './category-form.js';

/** Modal de criar/editar transação. `tx` nulo = nova transação. */
export function openTransactionModal(tx = null, defaults = {}) {
  const editing = Boolean(tx);
  let type = tx?.type ?? defaults.type ?? 'expense';
  let categoryId = tx?.categoryId ?? defaults.categoryId ?? null;
  const initialGoal = tx?.goalId ?? defaults.goalId ?? '';

  const content = `
    <form class="form" novalidate>
      <div class="form-cols">
        <div class="form">
          <div class="segmented full" role="group" aria-label="Tipo">
            <button type="button" data-type="expense">${icon('trending-down', 16)} Despesa</button>
            <button type="button" data-type="income">${icon('trending-up', 16)} Receita</button>
          </div>
          <label class="amount-field">
            <span>R$</span>
            <input name="amount" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor"
              value="${tx ? formatAmountInput(tx.amount) : ''}" autofocus>
          </label>
          <div class="field">
            <label for="tx-desc">Descrição</label>
            <input class="input" id="tx-desc" name="description" maxlength="120" placeholder="Ex.: Supermercado, Uber, Salário"
              value="${escapeHtml(tx?.description ?? defaults.description ?? '')}">
          </div>
          <div class="field">
            <label for="tx-date">Data</label>
            <input class="input" type="date" id="tx-date" name="date" value="${escapeHtml(tx?.date ?? defaults.date ?? todayISO())}">
          </div>
          <div class="field">
            <label for="tx-notes">Observação <span class="opt">(opcional)</span></label>
            <textarea class="input" id="tx-notes" name="notes" rows="2" maxlength="500">${escapeHtml(tx?.notes ?? '')}</textarea>
          </div>
          ${tx?.source === 'bank' ? `<p class="bank-origin">${icon(tx.bank.kind === 'card' ? 'card' : 'database', 16)}
            <span>Veio do banco · ${escapeHtml(tx.bank.account)}${tx.bank.raw && tx.bank.raw !== tx.description
              ? `<br><small>No extrato: ${escapeHtml(tx.bank.raw)}</small>` : ''}</span></p>` : ''}
        </div>
        <div class="field">
          <span class="field-label">Categoria</span>
          <div class="cat-picker" data-cat-picker></div>
          <p class="invest-hint" data-invest-hint aria-live="polite" hidden></p>
          <p class="invest-hint sub-hint" data-sub-hint aria-live="polite" hidden></p>
          <div class="field goal-field" data-goal-field hidden>
            <label for="tx-goal">Destinar a um objetivo <span class="opt">(opcional)</span></label>
            <select class="select input" id="tx-goal" name="goal">
              <option value="">Nenhum objetivo</option>
              ${store.state.goals.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === initialGoal ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
      <p class="form-error" role="alert" hidden></p>
      <div class="modal-actions">
        ${editing ? `<button type="button" class="btn btn-danger-ghost" data-delete>${icon('trash', 18)} Excluir</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary">${icon('check', 18)} Salvar</button>
      </div>
    </form>`;

  openModal({
    title: editing ? 'Editar transação' : 'Nova transação',
    size: 'lg',
    content,
    onMount(el, close) {
      const form = el.querySelector('form');
      const f = form.elements;
      const picker = el.querySelector('[data-cat-picker]');
      const error = el.querySelector('.form-error');

      // Aporte = despesa numa categoria de investimento. Só nele aparecem o objetivo e o resumo da meta.
      const isContribution = () => type === 'expense' && categoryId && isInvestment(getCategory(categoryId, type));
      const goalField = el.querySelector('[data-goal-field]');
      const goalVisible = () => isContribution() && store.state.goals.length > 0;
      const hint = el.querySelector('[data-invest-hint]');

      /** Resumo discreto: quanto já foi investido no mês da data e como fica com esta transação. */
      function updateInvestHint() {
        if (!isContribution()) { hint.hidden = true; return; }
        const month = isValidISO(f.date.value) ? f.date.value.slice(0, 7) : todayISO().slice(0, 7);
        const s = investmentStatus(month, { excludeId: tx?.id });
        const amount = Math.abs(parseAmount(f.amount.value));
        const withThis = s.invested + (Number.isFinite(amount) ? amount : 0);
        const mName = monthName(month);
        let text;
        let kind = 'none';
        if (!s.goal) {
          text = `Investido em ${mName}: <strong>${money(s.invested)}</strong>${withThis !== s.invested ? ` · com esta: <strong>${money(withThis)}</strong>` : ''}. <a href="#/metas" data-close>Definir meta</a>`;
        } else {
          kind = withThis >= s.goal ? 'ok' : 'progress';
          const after = withThis >= s.goal
            ? (s.invested >= s.goal ? 'meta já cumprida' : 'bate a meta')
            : `faltam ${money(s.goal - withThis)}`;
          text = `Investido em ${mName}: <strong>${money(s.invested)}</strong> de ${money(s.goal)} (${percent(s.pct)})`
            + (withThis !== s.invested ? ` · com esta: <strong>${money(withThis)}</strong>, ${after}` : s.invested >= s.goal ? ' · meta cumprida' : '');
        }
        hint.className = `invest-hint ${kind}`;
        hint.innerHTML = `${icon(kind === 'ok' ? 'check' : 'piggy', 14)}<span>${text}</span>`;
        hint.hidden = false;
      }

      /** Assinatura: mostra o serviço reconhecido e quanto as assinaturas pesam no mês da data. */
      const subHint = el.querySelector('[data-sub-hint]');
      function updateSubHint() {
        if (type !== 'expense' || categoryId !== SUBSCRIPTIONS) { subHint.hidden = true; return; }
        const month = isValidISO(f.date.value) ? f.date.value.slice(0, 7) : todayISO().slice(0, 7);
        const r = subscriptionReport(month);
        const current = editing && tx.categoryId === SUBSCRIPTIONS && tx.date.startsWith(month) ? tx.amount : 0;
        const amount = Math.abs(parseAmount(f.amount.value));
        const withThis = r.total - current + (Number.isFinite(amount) ? amount : 0);
        const svc = detectService(f.description.value);
        const pct = r.income ? ` (${percent(withThis / r.income, 1)} da renda)` : '';
        subHint.innerHTML = `${svc.generic ? icon('tv', 14) : serviceLogo(svc, 18)}<span>`
          + `${svc.generic ? '' : `<strong>${escapeHtml(svc.name)}</strong> · `}`
          + `Assinaturas em ${monthName(month)}: <strong>${money(r.total - current)}</strong>`
          + `${withThis !== r.total - current ? ` · com esta: <strong>${money(withThis)}</strong>` : ''}${pct}</span>`;
        subHint.hidden = false;
      }

      const updateGoalField = () => { goalField.hidden = !goalVisible(); updateInvestHint(); updateSubHint(); };

      function paint() {
        el.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('active', b.dataset.type === type));
        const cats = categoriesOf(type);
        if (!cats.some((c) => c.id === categoryId)) categoryId = null;
        picker.innerHTML = cats
          .map((c) => `<button type="button" class="cat-option${c.id === categoryId ? ' selected' : ''}" data-cat="${escapeHtml(c.id)}" style="--c:${escapeHtml(c.color)}">
              <span class="tx-icon">${icon(c.icon, 18)}</span><span>${escapeHtml(c.name)}</span></button>`)
          .join('')
          + `<button type="button" class="cat-option cat-add" data-add-cat>
              <span class="tx-icon">${icon('plus', 18)}</span><span>Nova categoria</span></button>`;
        updateGoalField();
      }

      el.querySelectorAll('[data-type]').forEach((b) =>
        b.addEventListener('click', () => { type = b.dataset.type; paint(); }));

      picker.addEventListener('click', (e) => {
        // "+ Nova categoria": cria a categoria (já no tipo atual) e a deixa selecionada.
        if (e.target.closest('[data-add-cat]')) {
          openCategoryModal(null, {
            type,
            onSaved: (cat) => { categoryId = cat.id; error.hidden = true; paint(); },
          });
          return;
        }
        const b = e.target.closest('[data-cat]');
        if (!b) return;
        categoryId = b.dataset.cat;
        picker.querySelectorAll('.cat-option').forEach((o) => o.classList.toggle('selected', o === b));
        updateGoalField();
        error.hidden = true;
      });

      const updateHints = () => { updateInvestHint(); updateSubHint(); };
      f.amount.addEventListener('input', updateHints);
      f.date.addEventListener('input', updateHints);
      f.date.addEventListener('change', updateHints);
      f.description.addEventListener('input', updateSubHint);

      f.amount.addEventListener('blur', () => {
        const cents = parseAmount(f.amount.value);
        if (Number.isFinite(cents) && cents !== 0) f.amount.value = formatAmountInput(Math.abs(cents));
      });

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fail = (msg) => { error.textContent = msg; error.hidden = false; };
        const amount = Math.abs(parseAmount(f.amount.value));
        if (!Number.isFinite(amount) || amount <= 0) return fail('Informe um valor maior que zero.');
        if (!categoryId) return fail('Escolha uma categoria.');
        if (!isValidISO(f.date.value)) return fail('Informe uma data válida.');

        const data = {
          type,
          amount,
          description: f.description.value.trim() || getCategory(categoryId, type).name,
          categoryId,
          date: f.date.value,
          notes: f.notes.value.trim(),
          goalId: goalVisible() ? f.goal.value || null : null,
        };
        // Editar uma transação do banco conta como revisada.
        if (editing && tx.source === 'bank') Object.assign(data, { review: false, dup: null });
        if (editing) store.updateTransaction(tx.id, data);
        else store.addTransaction(data);
        toast(editing ? 'Transação atualizada' : 'Transação adicionada');
        close();
      });

      el.querySelector('[data-delete]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Excluir transação?',
          message: `“${escapeHtml(tx.description)}” será removida permanentemente.`,
          confirmLabel: 'Excluir',
          danger: true,
        });
        if (!ok) return;
        store.deleteTransaction(tx.id);
        toast('Transação excluída');
        close();
      });

      paint();
    },
  });
}
