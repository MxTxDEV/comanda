// Textos e valores prontos para a tela.
export const e = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const brlFormat = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'});
export const brl = n => brlFormat.format(n / 100);
/** Endereço da foto: guardada no servidor ou, na demonstração, dentro do próprio navegador. */
export const photoUrl = (photo, token = '') => photo.startsWith('data:') ? photo : '/foto/' + encodeURIComponent(photo) + (token ? '?token=' + encodeURIComponent(token) : '');
/** Foto do produto ou, se não tiver, o emoji. */
export const figure = (p, cls = '', token = '') => p.photo ? '<img class="foto ' + cls + '" src="' + e(photoUrl(p.photo, token)) + '" alt="" loading="lazy" decoding="async">' : '<span class="figura ' + cls + '" aria-hidden="true">' + e(p.icon) + '</span>';
