// Textos e valores prontos para a tela.
export const e = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const brlFormat = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'});
export const brl = n => brlFormat.format(n / 100);
