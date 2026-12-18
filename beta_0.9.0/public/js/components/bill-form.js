import { store, installmentValue } from '../store.js';
import { icon } from '../icons.js';
import { escapeHtml, formatAmountInput, parseAmount, money, currentMonth, monthLabel, addMonths, monthShort } from '../utils.js';
import { openModal, confirmDialog } from './modal.js';
import { toast } from './ui.js';
import { billGroups, recommendation } from '../bills.js';

/** Modal de criar/editar conta parcelada. `bill` nulo = nova conta. */
export function openBillModal(bill = null, { month = currentMonth() } = {}) {
  const editing = Boolean(bill);

  const content = `
    <form class="form" novalidate>
      <div class="field">
        <label for="bill-name">Nome</label>
        <input class="input" id="bill-name" name="name" maxlength="40" placeholder="Ex.: Celular novo, Geladeira"
          value="${escapeHtml(bill?.name ?? '')}" autofocus>
      </div>
      <div class="field">
        <label for="bill-group">Categoria</label>
        <input class="input" id="bill-group" name="group" maxlength="30" list="bill-groups" autocomplete="off"
          placeholder="Digite ou escolha (ex.: Dispositivos)" value="${escapeHtml(bill?.group ?? '')}">
        <datalist id="bill-groups">${billGroups().map((g) => `<option value="${escapeHtml(g)}"></option>`).join('')}</datalist>
        <div class="group-chips">${billGroups().slice(0, 8).map((g) => `<button type="button" class="chip-btn" data-group="${escapeHtml(g)}">${escapeHtml(g)}</button>`).join('')}</div>
      </div>
      <div class="field-row">
        <div class="field">
          <span class="field-label">Valor total</span>
          <label class="amount-field sm"><span>R$</span>
            <input name="total" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor total"
              value="${bill ? formatAmountInput(bill.total) : ''}"></label>
        </div>
        <div class="field">
          <label for="bill-count">Parcelas</label>
          <input class="input" id="bill-count" name="count" type="number" min="1" max="120" step="1" inputmode="numeric" value="${bill?.count ?? 10}">
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="bill-first">Primeira parcela</label>
          <input class="input" id="bill-first" name="firstMonth" type="month" value="${escapeHtml(bill?.firstMonth ?? month)}">
        </div>
        <div class="field">
          <label for="bill-due">Dia do vencimento</label>
          <input class="input" id="bill-due" name="dueDay" type="number" min="1" max="28" step="1" inputmode="numeric" value="${bill?.dueDay ?? 10}">
        </div>
      </div>
      <p class="invest-hint" data-bill-hint aria-live="polite" hidden></p>
      <p class="form-error" role="alert" hidden></p>
      <div class="modal-actions">
        ${editing ? `<button type="button" class="btn btn-danger-ghost" data-delete>${icon('trash', 18)} Excluir</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary">${icon('check', 18)} Salvar</button>
      </div>
    </form>`;

  openModal({
    title: editing ? 'Editar conta' : 'Nova conta',
    size: 'md',
    content,
    onMount(el, close) {
      const form = el.querySelector('form');
      const f = form.elements;
      const error = el.querySelector('.form-error');
      const hint = el.querySelector('[data-bill-hint]');

      const read = () => {
        const total = Math.abs(parseAmount(f.total.value));
        const count = Math.round(Number(f.count.value));
        return { total, count, firstMonth: f.firstMonth.value, dueDay: Math.round(Number(f.dueDay.value)) };
      };

      /** Mostra o valor da parcela e se ela cabe na recomendação do mês da primeira parcela. */
      function updateHint() {
        const { total, count, firstMonth } = read();
        if (!Number.isFinite(total) || total <= 0 || !(count >= 1)) { hint.hidden = true; return; }
        const parcel = installmentValue({ total, count }, 2);
        const start = /^\d{4}-\d{2}$/.test(firstMonth) ? firstMonth : month;
        const rec = recommendation(start, { excludeId: bill?.id });
        const end = addMonths(start, count - 1);
        const fits = parcel <= rec.value;
        hint.className = `invest-hint ${fits ? 'ok' : 'warn'}`;
        hint.innerHTML = `${icon(fits ? 'check' : 'alert', 14)}<span><strong>${count}x de ${money(parcel)}</strong>, até ${monthShort(end).toLowerCase()}. `
          + (rec.income
            ? (fits
              ? `Cabe na recomendação para ${monthLabel(start)} (até ${money(rec.value)} por mês).`
              : `Passa da recomendação para ${monthLabel(start)}: o ideal é até ${money(rec.value)} por mês.`)
            : 'Informe sua renda em Metas → Projeção para ver se cabe no orçamento.')
          + '</span>';
        hint.hidden = false;
      }

      el.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { f.group.value = b.dataset.group; }));
      ['input', 'change'].forEach((ev) => form.addEventListener(ev, updateHint));
      f.total.addEventListener('blur', () => {
        const c = parseAmount(f.total.value);
        if (Number.isFinite(c) && c !== 0) f.total.value = formatAmountInput(Math.abs(c));
      });

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fail = (msg) => { error.textContent = msg; error.hidden = false; };
        const data = read();
        const name = f.name.value.trim();
        if (!name) return fail('Dê um nome para a conta.');
        if (!Number.isFinite(data.total) || data.total <= 0) return fail('Informe o valor total.');
        if (!(data.count >= 1 && data.count <= 120)) return fail('Parcelas: de 1 a 120.');
        if (!/^\d{4}-\d{2}$/.test(data.firstMonth)) return fail('Informe o mês da primeira parcela.');
        if (!(data.dueDay >= 1 && data.dueDay <= 28)) return fail('Dia do vencimento: de 1 a 28.');
        const payload = { ...data, name, group: f.group.value.trim() };
        if (editing) store.updateBill(bill.id, payload);
        else store.addBill(payload);
        toast(editing ? 'Conta atualizada' : 'Conta criada');
        close();
      });

      el.querySelector('[data-delete]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Excluir “${bill.name}”?`,
          message: 'As parcelas já pagas continuam registradas como transações.',
          confirmLabel: 'Excluir',
          danger: true,
        });
        if (!ok) return;
        store.deleteBill(bill.id);
        toast('Conta excluída');
        close();
      });

      updateHint();
    },
  });
}
