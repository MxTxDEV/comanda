// Peças de interface usadas em todas as telas.
import {ZONE, formatPhone} from './core.mjs';
import {e, brl, figure, photoUrl} from './format.mjs';
export const $ = (sel, root = document) => root.querySelector(sel);
export {e, brl, figure, photoUrl};
const fmt = options => { const f = new Intl.DateTimeFormat('pt-BR', {timeZone: ZONE, ...options}); return v => f.format(new Date(v)); };
export const dateTime = fmt({day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
export const time = fmt({hour: '2-digit', minute: '2-digit'});
export const minutes = v => Math.max(0, Math.floor((Date.now() - new Date(v)) / 60000));
export const ago = v => { const m = minutes(v); return m < 1 ? 'agora' : m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : Math.floor(m / 1440) + (m < 2880 ? ' dia' : ' dias'); };
export const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
export const digits = v => String(v ?? '').replace(/\D/g, '');
export const store = {get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} }};

export const stages = {pendente: 'Recebido', preparando: 'Em preparo', pronto: 'Pronto', entregue: 'Entregue', cancelado: 'Cancelado'};
export const roleNames = {owner: 'Administrador', attendant: 'Garçom', kitchen: 'Cozinha', cashier: 'Caixa', super: 'Super Admin'};

const paths = {
  salao: 'M3 8h18M5 8l-1 11M19 8l1 11M8 8v5h8V8', cozinha: 'M4 20h16M12 3c1 3 5 5 5 9.500a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.500 1.500 2 2 2 .8-2-.5-5 1-7.500', caixa: 'M3 7h18v11H3zM12 10a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M6 12.500h.01M18 12.500h.01',
  cardapio: 'M6 3h12v18H6zM9.500 8h5M9.500 12h5M9.500 16h3', relatorios: 'M4 20h16M7 16v-4M12 16V6M17 16v-7', ajustes: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', admins: 'M9 5a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M3 20c0-3.500 2.500-5.500 6-5.500s6 2 6 5.500M18 9v6M15 12h6', lojas: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5', historico: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.500-5.800L4 8M4 4v4h4',
  delivery: 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 18.500a1.500 1.500 0 1 0 0 .01M17 18.500a1.500 1.500 0 1 0 0 .01', mapa: 'M12 21s-6-5.500-6-11a6 6 0 0 1 12 0c0 5.500-6 11-6 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  mais: 'M12 5v14M5 12h14', menos: 'M5 12h14', voltar: 'M15 5l-7 7 7 7', fechar: 'M6 6l12 12M18 6L6 18', certo: 'M5 12.500l4.500 4.500L19 7.500', busca: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4.500 4.500', mover: 'M4 9h14l-4-4M20 15H6l4 4', imprimir: 'M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z', lixo: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  som: 'M4 10v4h4l5 4V6L8 10zM17 9a4 4 0 0 1 0 6', mudo: 'M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4', link: 'M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1', sol: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M19 5l-1.500 1.500M6.500 17.500L5 19',
  zap: 'M4 20l1.300-4A8 8 0 1 1 8.500 19zM9 9c0 3.500 2.500 6 6 6l.8-1.800-2-1-1 .9a4 4 0 0 1-1.900-1.900l.9-1-1-2z'
};
export const icon = k => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[k] + '"/></svg>';
export const logo = '<span class="logo"><svg viewBox="0 0 192 192" aria-hidden="true"><rect width="192" height="192" rx="42" fill="#c8401a"/><path d="M64 50v92M64 50h64M64 96h38M64 142h64" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/><circle cx="128" cy="96" r="11" fill="#f2b01e"/></svg>ID Eats</span>';

/** Botão. `act` é o nome da ação em app.mjs; `id` vai junto. */
export const btn = (label, act, {id = '', cls = '', ic = '', aria = '', off = false} = {}) => '<button type="button" class="btn ' + cls + '" data-act="' + e(act) + '" data-id="' + e(id) + '"' + (aria ? ' aria-label="' + e(aria) + '" title="' + e(aria) + '"' : '') + (off ? ' disabled' : '') + '>' + (ic ? icon(ic) : '') + (label ? '<span>' + e(label) + '</span>' : '') + '</button>';
export const field = (label, name, {type = 'text', value = '', attrs = '', hint = ''} = {}) => '<label class="campo"><span>' + e(label) + '</span><input name="' + e(name) + '" type="' + type + '" value="' + e(value) + '" ' + attrs + '>' + (hint ? '<small>' + e(hint) + '</small>' : '') + '</label>';
export const moneyField = (label, name, cents = null, hint = '') => field(label, name, {value: cents === null ? '' : brl(cents), attrs: 'data-mask="money" inputmode="numeric" autocomplete="off" placeholder="R$ 0,00" required', hint});
export const phoneField = (value = '', hint = '') => field('WhatsApp do cliente', 'phone', {type: 'tel', value: formatPhone(value), attrs: 'data-mask="phone" inputmode="tel" autocomplete="off" placeholder="(31) 99999-9999"', hint});
export const choose = (label, name, options, value) => '<label class="campo"><span>' + e(label) + '</span><select name="' + e(name) + '">' + options.map(([v, n]) => '<option value="' + e(v) + '"' + (v === value ? ' selected' : '') + '>' + e(n) + '</option>').join('') + '</select></label>';
export const check = (label, name, on, hint = '') => '<label class="marca"><input type="checkbox" name="' + e(name) + '"' + (on ? ' checked' : '') + '><span>' + e(label) + (hint ? '<small>' + e(hint) + '</small>' : '') + '</span></label>';
export const empty = (text, action = '') => '<div class="vazio"><p>' + e(text) + '</p>' + action + '</div>';
export const parseMoney = v => { const d = digits(v); return d ? Number(d) : NaN; };

/** O espeto: cada item da comanda é um pedaço, e a cor mostra a etapa. */
export const piece = status => '<i class="pedaco ' + e(status) + '"></i>';
export function skewer(lines) {
  const live = lines.filter(l => l.status !== 'cancelado'), shown = live.slice(-9);
  return '<span class="espeto" aria-hidden="true">' + shown.map(l => piece(l.status)).join('') + (live.length > 9 ? '<b>+' + (live.length - 9) + '</b>' : '') + '</span>';
}

/** Atualiza a tela mexendo só no que mudou: não perde foco, rolagem nem o que está sendo digitado. */
export function morph(root, html) {
  const next = document.createElement(root.tagName); next.innerHTML = html;
  patch(root, next);
}
function patch(a, b) {
  const olds = [...a.childNodes], keyed = new Map(olds.filter(n => n.dataset?.key).map(n => [n.dataset.key, n]));
  let cursor = a.firstChild;
  for (const want of [...b.childNodes]) {
    const key = want.dataset?.key;
    let have = key ? keyed.get(key) : cursor;
    while (!key && have?.dataset?.key) have = have.nextSibling;
    if (have && have.nodeType === want.nodeType && have.nodeName === want.nodeName && (have.dataset?.key || '') === (key || '')) {
      if (have !== cursor) a.insertBefore(have, cursor); else cursor = cursor.nextSibling;
      if (have.nodeType !== 1) { if (have.nodeValue !== want.nodeValue) have.nodeValue = want.nodeValue; continue; }
      for (const {name} of [...have.attributes]) if (!want.hasAttribute(name) && name !== 'open') have.removeAttribute(name);
      for (const {name, value} of [...want.attributes]) if (have.getAttribute(name) !== value) have.setAttribute(name, value);
      if (have.nodeName === 'INPUT' && have !== document.activeElement && have.value !== want.value) have.value = want.value;
      if (have.dataset?.chart) continue; // o desenho é feito à parte, em app.mjs
      if (have.nodeName !== 'TEXTAREA' || have !== document.activeElement) patch(have, want);
    } else a.insertBefore(want, cursor);
  }
  while (cursor) { const next = cursor.nextSibling; cursor.remove(); cursor = next; }
}

/* ---------- Avisos e janelas ---------- */
const toastBox = $('#toast'); let toastTimer;
if (toastBox.showPopover) toastBox.popover = 'manual';
export function flash(text, action) {
  toastBox.innerHTML = '<span>' + e(text) + '</span>' + (action ? '<button type="button">' + e(action.label) + '</button>' : '');
  if (action) $('button', toastBox).onclick = () => { toastBox.classList.remove('on'); action.run(); };
  // Recolocar no topo faz o aviso aparecer também por cima de uma janela aberta.
  if (toastBox.showPopover) { if (toastBox.matches(':popover-open')) toastBox.hidePopover(); toastBox.showPopover(); }
  toastBox.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastBox.classList.remove('on'), action ? 6000 : 3500);
}
export const modal = $('#modal');
export const closeModal = () => modal.close();
/** Abre uma janela. Com `onSubmit`, vira formulário: erro aparece dentro dela e nada do que foi digitado se perde. */
export function openModal({title, body, submit = 'Salvar', onSubmit, danger = false, cancel = 'Cancelar'}) {
  modal.innerHTML = '<form method="dialog" novalidate><header><h2>' + e(title) + '</h2>' + btn('', 'dismiss', {ic: 'fechar', cls: 'so-icone', aria: 'Fechar janela'}) + '</header><div class="corpo">' + body + '<p class="erro" role="alert" hidden></p></div>' + (onSubmit ? '<footer>' + btn(cancel, 'dismiss') + '<button class="btn ' + (danger ? 'perigo' : 'principal') + '" type="submit"><span>' + e(submit) + '</span></button></footer>' : '') + '</form>';
  const form = $('form', modal);
  form.onsubmit = async ev => {
    ev.preventDefault(); if (!onSubmit) return;
    const error = $('.erro', form), button = $('footer [type=submit]', form), invalid = $(':invalid', form);
    error.hidden = true;
    if (invalid) { invalid.focus(); error.textContent = invalid.validity.valueMissing ? 'Preencha “' + (invalid.closest('.campo')?.firstChild.textContent || 'o campo') + '”.' : invalid.validationMessage; error.hidden = false; return; }
    if (button.disabled) return; button.disabled = true;
    try { if (await onSubmit(Object.fromEntries(new FormData(form))) !== false) closeModal(); }
    catch (err) { error.textContent = err.message; error.hidden = false; }
    finally { button.disabled = false; }
  };
  if (!modal.open) modal.showModal();
  $('.corpo input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([readonly]), .corpo select, .corpo textarea', modal)?.focus();
}
modal.addEventListener('click', ev => { if (ev.target === modal) closeModal(); });
document.addEventListener('input', ev => {
  const kind = ev.target.dataset?.mask, el = ev.target;
  if (kind === 'money') { const d = digits(el.value).replace(/^0+/, '').slice(0, 9); el.value = d ? brl(Number(d)) : digits(el.value) ? brl(0) : ''; }
  if (kind === 'phone' && !el.value.trim().startsWith('+') && el.selectionStart === el.value.length) {
    const typed = digits(el.value), d = (typed.length > 11 && typed.startsWith('55') ? typed.slice(2) : typed).slice(0, 11);
    el.value = d.length < 3 ? d : '(' + d.slice(0, 2) + ') ' + (d.length < 7 ? d.slice(2) : d.slice(2, d.length > 10 ? 7 : 6) + '-' + d.slice(d.length > 10 ? 7 : 6));
  }
});
