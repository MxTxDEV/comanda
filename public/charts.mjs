// Gráficos em SVG, desenhados na largura real da tela. Sem biblioteca externa.
import {e, brl, photoUrl} from './format.mjs';
import {weekdayOf} from './bi.mjs';

export const palette = ['#e2592c', '#2e8fe0', '#1f9d74', '#e6c04a'], OTHER = '#84918c';
const names = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const reais = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 0}), compact = new Intl.NumberFormat('pt-BR', {notation: 'compact', maximumFractionDigits: 1});
export const short = cents => { const v = cents / 100; return 'R$ ' + (Math.abs(v) >= 10000 ? compact.format(v) : reais.format(v)); };
export const dayLabel = day => day.slice(8) + '/' + day.slice(5, 7);
const fullDay = day => names[weekdayOf(day)] + ', ' + dayLabel(day);
const r1 = n => Math.round(n * 10) / 10;
/** Dica ao passar o mouse, tocar ou navegar pelo teclado: primeira linha é o valor em destaque. */
const tip = (...lines) => ' data-tip="' + e(lines.filter(Boolean).join('\n')) + '"';
const svg = (w, h, label, body) => '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" role="img" aria-label="' + e(label) + '">' + body + '</svg>';
const text = (x, y, value, attrs = '') => '<text x="' + r1(x) + '" y="' + r1(y) + '" ' + attrs + '>' + e(value) + '</text>';
/** Escala com topo redondo e até quatro linhas de grade. */
function ticks(max) { if (max <= 0) return [0, 1]; const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw), list = []; for (let v = 0; v < max + step * .999; v += step) list.push(v); return list; }
const grid = (list, y, x0, x1, format) => list.map(v => '<line class="grade" x1="' + x0 + '" x2="' + x1 + '" y1="' + r1(y(v)) + '" y2="' + r1(y(v)) + '"/>' + text(x0 - 8, y(v) + 4, format(v), 'text-anchor="end"')).join('');
/** Quantos rótulos cabem no eixo sem encostar. */
const every = (n, width, each) => Math.max(1, Math.ceil(n / Math.max(1, Math.floor(width / each))));
/** Curva suave que não passa do ponto: não inventa pico nem valor negativo. */
function curve(p) {
  if (p.length < 3) return p.map(([x, y], i) => (i ? 'L' : 'M') + r1(x) + ' ' + r1(y)).join('');
  const m = p.slice(1).map(([x, y], i) => (y - p[i][1]) / (x - p[i][0])), t = p.map((_, i) => i === 0 ? m[0] : i === p.length - 1 ? m[i - 1] : m[i - 1] * m[i] <= 0 ? 0 : 2 * m[i - 1] * m[i] / (m[i - 1] + m[i]));
  return 'M' + r1(p[0][0]) + ' ' + r1(p[0][1]) + p.slice(1).map(([x, y], i) => { const [a, b] = p[i], d = (x - a) / 3; return 'C' + [a + d, b + t[i] * d, x - d, y - t[i + 1] * d, x, y].map(r1).join(' '); }).join('');
}

export const metrics = {
  received: {name: 'Recebido', now: s => s.received, old: s => s.prev, full: brl, axis: short},
  closed: {name: 'Comandas', now: s => s.closed, old: s => s.prevClosed, full: v => String(v), axis: v => Number.isInteger(v) ? String(v) : ''},
  ticket: {name: 'Ticket médio', now: s => s.closed ? s.sold / s.closed : 0, old: s => s.prevClosed ? s.prevSold / s.prevClosed : 0, full: v => brl(Math.round(v)), axis: short}
};
export function flow(r, w, {metric = 'received'} = {}) {
  const h = w < 520 ? 240 : 300, m = metrics[metric], s = r.slots, left = 58, right = w - 12, top = 18, bottom = h - 28;
  if (!s.length) return '';
  const scale = ticks(Math.max(...s.flatMap(x => [m.now(x), m.old(x)]))), max = scale.at(-1), step = (right - left) / Math.max(1, s.length - 1), x = i => s.length === 1 ? (left + right) / 2 : left + i * step, y = v => bottom - v / max * (bottom - top);
  const now = s.map((d, i) => [x(i), y(m.now(d))]), old = s.map((d, i) => [x(i), y(m.old(d))]), skip = every(s.length, right - left, r.hourly ? 44 : 60), best = s.reduce((b, d, i) => m.now(d) > m.now(s[b]) ? i : b, 0);
  const hit = s.map((d, i) => { const a = Math.max(left, x(i) - step / 2), b = Math.min(right, x(i) + step / 2) || right; return '<g class="alvo" tabindex="0"' + tip(m.full(m.now(d)), r.hourly ? d.label : fullDay(d.key), 'Período anterior: ' + m.full(m.old(d))) + '><rect x="' + r1(a) + '" y="' + top + '" width="' + r1(Math.max(1, s.length === 1 ? right - left : b - a)) + '" height="' + (bottom - top) + '"/><line x1="' + r1(x(i)) + '" x2="' + r1(x(i)) + '" y1="' + top + '" y2="' + bottom + '"/><circle cx="' + r1(x(i)) + '" cy="' + r1(now[i][1]) + '" r="5.5"/></g>'; }).join('');
  return svg(w, h, m.name + ' por ' + (r.hourly ? 'hora' : 'dia') + ', comparado com o período anterior', '<defs><linearGradient id="brasa" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#e2592c" stop-opacity=".55"/><stop offset="1" stop-color="#e2592c" stop-opacity="0"/></linearGradient></defs>'
    + grid(scale, y, left, right, m.axis) + s.map((d, i) => i % skip ? '' : text(x(i), h - 8, r.hourly ? d.label : s.length <= 7 ? names[weekdayOf(d.key)] : dayLabel(d.key), 'text-anchor="' + (i === 0 && s.length > 1 ? 'start' : x(i) > right - 14 ? 'end' : 'middle') + '"')).join('')
    + (now.length > 1 ? '<path class="surge" d="' + curve(now) + 'L' + r1(right) + ' ' + bottom + 'L' + left + ' ' + bottom + 'Z" fill="url(#brasa)"/>' : '') + '<path class="linha-antes" d="' + curve(old) + '"/><path class="linha-agora" pathLength="1" d="' + curve(now) + '"/>'
    + (m.now(s[best]) ? '<circle class="ponto" cx="' + r1(now[best][0]) + '" cy="' + r1(now[best][1]) + '" r="4.5"/>' + text(Math.min(right - 4, Math.max(left + 4, now[best][0])), Math.max(13, now[best][1] - 11), m.axis(Math.round(m.now(s[best]))), 'class="forte" text-anchor="' + (now[best][0] > right - 34 ? 'end' : now[best][0] < left + 34 ? 'start' : 'middle') + '"') : '') + hit);
}

export function candles(r, w) {
  const h = w < 520 ? 250 : 290, d = r.candles, left = 58, right = w - 8, top = 14, bottom = h - 28;
  if (!d.length) return '';
  const scale = ticks(Math.max(...d.map(c => c.high))), max = scale.at(-1), band = (right - left) / d.length, body = Math.min(24, Math.max(4, band * .6)), y = v => bottom - v / max * (bottom - top), skip = every(d.length, right - left, 48);
  return svg(w, h, 'Candles do ticket por dia', grid(scale, y, left, right, short) + d.map((c, i) => {
    const x = left + band * (i + .5), up = c.close >= c.open, a = y(Math.max(c.open, c.close)), b = y(Math.min(c.open, c.close));
    return '<g class="candle ' + (up ? 'alta' : 'baixa') + '" tabindex="0"' + tip(brl(c.close) + ' de ticket médio', fullDay(c.day) + ', ' + c.n + (c.n === 1 ? ' comanda' : ' comandas'), 'Dia anterior: ' + brl(c.open), 'Maior conta: ' + brl(c.high), 'Menor conta: ' + brl(c.low)) + '><rect class="toque" x="' + r1(left + band * i) + '" y="' + top + '" width="' + r1(band) + '" height="' + (bottom - top) + '"/><line x1="' + r1(x) + '" x2="' + r1(x) + '" y1="' + r1(y(c.high)) + '" y2="' + r1(y(c.low)) + '"/><rect class="corpo-candle" x="' + r1(x - body / 2) + '" y="' + r1(a) + '" width="' + r1(body) + '" height="' + r1(Math.max(3, b - a)) + '" rx="2"/></g>' + (i % skip ? '' : text(x, h - 8, dayLabel(c.day), 'text-anchor="middle"'));
  }).join(''));
}

/** A cor segue a categoria, não a posição no ranking. */
export function colorOf(ctx, category) { const i = ctx.indexOf(category); return i < 0 || i >= palette.length || category === 'Outros' ? OTHER : palette[i]; }

/** Bolhas empacotadas do centro para fora: a área é o faturamento. */
export function bubbles(r, w, {order} = {}) {
  const h = w < 520 ? 330 : 360, list = r.products.slice(0, 16), sum = list.reduce((n, p) => n + p.value, 0);
  if (!sum) return '';
  const spots = []; let k = Math.sqrt(w * h * .56 / Math.PI / sum);
  for (let attempt = 0; attempt < 14; attempt++, k *= .94) {
    spots.length = 0; let fits = true;
    for (const p of list) {
      const rad = Math.min(h * .27, Math.max(13, k * Math.sqrt(p.value))); let best = null;
      if (!spots.length) best = [w / 2, h / 2];
      else for (const s of spots) for (let a = 0; a < 48; a++) {
        const q = s.rad + rad + 3, x = s.x + Math.cos(a * Math.PI / 24) * q, y = s.y + Math.sin(a * Math.PI / 24) * q;
        if (x < rad + 1 || x > w - rad - 1 || y < rad + 1 || y > h - rad - 1 || spots.some(o => Math.hypot(o.x - x, o.y - y) < o.rad + rad + 2.5)) continue;
        const cost = Math.hypot((x - w / 2) * h / w, y - h / 2); if (!best || cost < best[2]) best = [x, y, cost];
      }
      if (!best) { fits = false; break; }
      spots.push({p, rad, x: best[0], y: best[1]});
    }
    if (fits) break;
  }
  const edge = (f, g) => (Math.min(...spots.map(s => f(s) - s.rad)) + Math.max(...spots.map(s => f(s) + s.rad))) / 2 - g, dx = edge(s => s.x, w / 2), dy = edge(s => s.y, h / 2);
  for (const s of spots) { s.x -= dx; s.y -= dy; }
  /** Nome em até duas linhas; se não couber inteiro, fica só o ícone, porque “Espetinho de…” não diz qual é. */
  const wrap = (name, n) => { const lines = ['']; for (const word of name.split(' ')) { const now = lines.at(-1); if (!now) lines[lines.length - 1] = word; else if ((now + ' ' + word).length <= n) lines[lines.length - 1] = now + ' ' + word; else lines.push(word); } return lines.length <= 2 && lines.every(x => x.length <= n) ? lines : []; };
  return svg(w, h, 'Produtos por faturamento', spots.map(({p, rad, x, y}, i) => {
    const name = rad > 36 ? wrap(p.name, Math.floor(rad * 1.72 / 6.6)) : [], n = name.length, from = y + rad * (n > 1 ? .08 : .2);
    return '<g class="bolha" tabindex="0" style="--cor:' + colorOf(order, p.category) + ';--d:' + i * 35 + 'ms"' + tip(brl(p.value), p.name, p.qty + ' vendidos, ' + Math.round(p.value / sum * 100) + '% do total', p.category) + '><circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(rad) + '"/>'
      + (p.photo ? '<clipPath id="recorte-' + i + '"><circle cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(rad - 1) + '"/></clipPath><image href="' + e(photoUrl(p.photo)) + '" x="' + r1(x - rad) + '" y="' + r1(y - rad) + '" width="' + r1(rad * 2) + '" height="' + r1(rad * 2) + '" preserveAspectRatio="xMidYMid slice" clip-path="url(#recorte-' + i + ')"/><circle class="aro' + (n ? ' sombra' : '') + '" cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(rad) + '"/>' : p.icon ? text(x, y + (n ? -rad * (n > 1 ? .26 : .2) : rad * .28), p.icon, 'text-anchor="middle" style="font-size:' + r1(n ? rad * .46 : rad * .8) + 'px"') : '') + (n ? name.map((line, q) => text(x, from + q * 14, line, 'class="nome" text-anchor="middle"')).join('') + text(x, from + n * 14 + 2, short(p.value), 'class="forte" text-anchor="middle"') : '') + '</g>';
  }).join(''));
}

export function heat(r, w) {
  const active = Array.from({length: 24}, (_, h) => h).filter(h => r.heat.some(d => d[h])); if (!active.length) return '';
  const hours = []; for (let h = active[0]; h <= active.at(-1); h++) hours.push(h);
  const left = 38, gap = 3, cw = (w - left) / hours.length, ch = Math.min(38, Math.max(26, cw)), top = 4, h = top + ch * 7 + 24, max = Math.max(...r.heat.flat()), skip = every(hours.length, w - left, 34);
  return svg(w, h, 'Vendas por dia da semana e hora', [1, 2, 3, 4, 5, 6, 0].map((d, row) => text(0, top + ch * row + ch / 2 + 4, names[d]) + hours.map((hour, i) => {
    const v = r.heat[d][hour]; return '<rect class="celula" tabindex="' + (v ? 0 : -1) + '" x="' + r1(left + cw * i) + '" y="' + r1(top + ch * row) + '" width="' + r1(cw - gap) + '" height="' + r1(ch - gap) + '" rx="4" style="--q:' + (v ? Math.round(14 + 86 * Math.sqrt(v / max)) : 0) + '%"' + tip(brl(v), names[d] + ', das ' + hour + 'h às ' + (hour + 1) % 24 + 'h', 'Média por dia') + '/>';
  }).join('')).join('') + hours.map((hour, i) => i % skip ? '' : text(left + cw * i + (cw - gap) / 2, h - 6, hour + 'h', 'text-anchor="middle"')).join(''));
}

/** Rosca. `parts`: [{name, value, color}], na ordem fixa das cores. */
export function donut(parts, w, center) {
  const size = Math.min(210, w), R = size / 2 - 4, thick = 24, sum = parts.reduce((n, p) => n + p.value, 0), c = size / 2, len = 2 * Math.PI * (R - thick / 2); let at = 0;
  if (!sum) return '';
  const shown = parts.filter(p => p.value), gap = shown.length > 1 ? 3 : 0;
  return svg(size, size, center + ' ' + brl(sum), shown.map(p => { const q = p.value / sum * len, arc = '<circle class="fatia" tabindex="0" cx="' + c + '" cy="' + c + '" r="' + r1(R - thick / 2) + '" stroke="' + p.color + '" stroke-width="' + thick + '" stroke-dasharray="' + r1(Math.max(1, q - gap)) + ' ' + r1(len) + '" stroke-dashoffset="' + r1(-at) + '" transform="rotate(-90 ' + c + ' ' + c + ')"' + tip(brl(p.value), p.name, Math.round(p.value / sum * 100) + '% do total') + '/>'; at += q; return arc; }).join('')
    + text(c, c - 6, center, 'text-anchor="middle"') + text(c, c + 18, short(sum), 'class="miolo" text-anchor="middle"'));
}

export const draw = {flow, candles, bubbles, heat,
  methods: (r, w) => donut(Object.entries(r.byMethod).map(([name, value], i) => ({name, value, color: palette[i]})), w, 'Recebido'),
  categories: (r, w, {order}) => donut(categoryParts(r, order), w, 'Vendido')};
/** Quatro categorias com cor própria; da quinta em diante, somadas em cinza. */
export function categoryParts(r, order) {
  const main = order.slice(0, palette.length).map(name => ({name, value: r.categories.find(c => c.name === name)?.value || 0, color: colorOf(order, name)})), rest = r.categories.filter(c => !main.some(m => m.name === c.name)).reduce((n, c) => n + c.value, 0);
  return [...main, ...(rest ? [{name: 'Outras', value: rest, color: OTHER}] : [])].filter(p => p.value);
}
/** Linha miúda dentro do número principal. */
export function spark(values, w = 120, h = 34) { const max = Math.max(1, ...values), p = values.map((v, i) => [values.length > 1 ? 2 + i * (w - 4) / (values.length - 1) : w / 2, h - 3 - v / max * (h - 6)]); return '<svg class="mini" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path d="' + curve(p) + '"/></svg>'; }
