// Cálculos dos relatórios. Roda igual no servidor e na demonstração.
import {ZONE, methods, total, liveLines, livePayments, dayOf, period, report, tableName, isDelivery} from './core.mjs';

const DAY = 86400000;
const clock = new Intl.DateTimeFormat('en-GB', {timeZone: ZONE, hour: '2-digit', minute: '2-digit', hour12: false});
/** Dia, hora e minuto no horário de Brasília. */
const quarters = new Map();
function local(value) {
  // Formatar data é caro e o histórico é grande: guarda o resultado por quarto de hora.
  const t = typeof value === 'number' ? value : Date.parse(value), q = Math.floor(t / 900000); let x = quarters.get(q);
  if (!x) { if (quarters.size > 50000) quarters.clear(); const d = new Date(q * 900000), [h, m] = clock.format(d).split(':').map(Number); quarters.set(q, x = {day: dayOf(d), hour: h % 24, start: h % 24 * 60 + m}); }
  return {day: x.day, hour: x.hour, minute: x.start + Math.floor((t - q * 900000) / 60000)};
}
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
const span = (from, to) => { const list = []; for (let d = from; d <= to && list.length < 400; d = addDays(d, 1)) list.push(d); return list; };
export const weekdayOf = day => new Date(day + 'T12:00:00Z').getUTCDay();

/** Período de comparação: mesmo tamanho, mesmos dias da semana e cortado na mesma hora, para não comparar meio dia com dia inteiro. */
export function previous(kind) {
  const [from, to] = period(kind);
  if (kind === 'mes') {
    const first = addDays(from, -1).slice(0, 8) + '01', last = addDays(from, -1), same = first.slice(0, 8) + to.slice(8);
    return [first, same > last ? last : same];
  }
  // Desloca em semanas cheias: sexta compara com sexta, nunca com segunda.
  const n = Math.ceil(span(from, to).length / 7) * 7;
  return [addDays(from, -n), addDays(to, -n)];
}

export function insights(s, checks, kind, now = Date.now()) {
  const [from, to] = period(kind), [prevFrom, prevTo] = previous(kind), cut = local(now).minute, hourly = kind === 'hoje';
  const inside = x => x.day >= from && x.day <= to, before = x => x.day >= prevFrom && (x.day < prevTo || (x.day === prevTo && x.minute <= cut));
  const base = report(checks, from, to), products = new Map(s.products.map(p => [p.id, p]));
  const days = span(from, to), prevDays = span(prevFrom, prevTo), hours = Array.from({length: 24}, (_, h) => h);
  const slots = (hourly ? hours.map(h => ({key: h, label: String(h).padStart(2, '0') + 'h'})) : days.map(day => ({key: day, label: day}))).map(x => ({...x, received: 0, prev: 0, closed: 0, prevClosed: 0, sold: 0, prevSold: 0}));
  const slotOf = (x, list) => hourly ? slots[x.hour] : slots[list.indexOf(x.day)];
  const now_ = {received: 0, closed: 0, sold: 0, items: 0, stay: 0, seated: 0, cancelled: 0}, old = {...now_};
  const items = new Map(), cats = new Map(), team = new Map(), kitchen = new Map(), tables = new Map(), reasons = new Map(), byDay = new Map(), districts = new Map(), couriers = new Map();
  const delivery = {orders: 0, fees: 0, minutes: 0, timed: 0, cancelled: 0};
  // “Hoje” sozinho não forma mapa: nesse caso ele mostra as últimas quatro semanas.
  const heat = Array.from({length: 7}, () => Array(24).fill(0)), heatDays = hourly ? span(addDays(to, -27), to) : days, perHour = Array(24).fill(0);
  const bump = (map, key, seed, change) => { if (!map.has(key)) map.set(key, seed()); change(map.get(key)); };

  for (const c of checks) {
    for (const p of livePayments(c)) {
      const x = local(p.at);
      if (inside(x)) { now_.received += p.amount; slotOf(x, days).received += p.amount; }
      else if (before(x)) { old.received += p.amount; const slot = slotOf(x, prevDays); if (slot) slot.prev += p.amount; }
    }
    if (c.status === 'descartada') continue;
    if (c.status === 'cancelada' && isDelivery(c) && inside(local(c.closedAt))) delivery.cancelled++;
    for (const l of c.lines) if (l.status === 'cancelado') {
      const x = local(l.stageAt || l.createdAt), value = l.qty * l.price;
      if (inside(x)) { now_.cancelled += value; bump(reasons, (l.reason || 'Sem motivo').toLowerCase(), () => ({name: l.reason || 'Sem motivo', qty: 0, value: 0}), r => { r.qty += l.qty; r.value += value; }); }
      else if (before(x)) old.cancelled += value;
    }
    const value = total(c);
    if (c.status !== 'fechada' || !value) continue;
    const x = local(c.closedAt), current = inside(x), past = !current && before(x);
    if (x.day >= heatDays[0] && x.day <= to) for (const l of liveLines(c)) { const at = local(l.createdAt); heat[weekdayOf(at.day)][at.hour] += l.qty * l.price; if (current) perHour[at.hour] += l.qty * l.price; }
    if (!current && !past) { if (x.day < from) bump(byDay, x.day, () => [], d => d.push([c.closedAt, value])); continue; }
    const side = current ? now_ : old, slot = slotOf(x, current ? days : prevDays), lines = liveLines(c), stay = Math.min(720, Math.max(0, (new Date(c.closedAt) - new Date(c.openedAt)) / 60000));
    side.closed++; side.sold += value; if (!isDelivery(c)) { side.stay += stay; side.seated++; } for (const l of lines) side.items += l.qty;
    if (slot) { slot[current ? 'closed' : 'prevClosed']++; slot[current ? 'sold' : 'prevSold'] += value; }
    bump(byDay, x.day, () => [], d => d.push([c.closedAt, value]));
    if (!current) continue;
    // Todo delivery entra como um lugar só, e sem a taxa: aqui a soma bate com a dos produtos.
    const place = isDelivery(c) ? 'Delivery' : tableName(s, c), fee = isDelivery(c) ? c.fee || 0 : 0;
    bump(tables, place, () => ({name: place, value: 0, closed: 0, stay: 0}), t => { t.value += value - fee; t.closed++; t.stay += stay; });
    if (isDelivery(c)) {
      delivery.orders++; delivery.fees += fee;
      if (c.deliveredAt) { delivery.minutes += Math.min(720, Math.max(0, (new Date(c.deliveredAt) - new Date(c.openedAt)) / 60000)); delivery.timed++; }
      const district = c.address?.district || 'Sem bairro';
      bump(districts, district.toLowerCase(), () => ({name: district, value: 0, closed: 0, fees: 0}), d => { d.value += value; d.closed++; d.fees += fee; });
      if (c.courierName) bump(couriers, c.courierName, () => ({name: c.courierName, value: 0, closed: 0, fees: 0}), d => { d.value += value; d.closed++; d.fees += fee; });
    }
    for (const l of lines) {
      const p = products.get(l.productId), v = l.qty * l.price, category = p?.category || 'Outros';
      bump(items, l.name, () => ({name: l.name, icon: l.icon || p?.icon || '', photo: p?.photo || '', category, qty: 0, value: 0}), i => { i.qty += l.qty; i.value += v; });
      bump(cats, category, () => ({name: category, value: 0, qty: 0}), k => { k.value += v; k.qty += l.qty; });
      if (l.by) bump(team, l.by, () => ({name: l.by, value: 0, qty: 0}), t => { t.value += v; t.qty += l.qty; });
      if (l.readyAt && !l.direct) bump(kitchen, l.name, () => ({name: l.name, icon: l.icon || '', photo: products.get(l.productId)?.photo || '', sum: 0, n: 0}), k => { k.sum += Math.max(0, (new Date(l.readyAt) - new Date(l.createdAt)) / 60000); k.n++; });
    }
  }
  // Mapa de calor em média por dia da semana: um mês com cinco sextas não parece mais forte só por isso.
  const count = Array(7).fill(0); for (const d of heatDays) count[weekdayOf(d)]++;
  for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) heat[d][h] = count[d] ? Math.round(heat[d][h] / count[d]) : 0;

  // Candle do ticket: abre no ticket médio do dia de movimento anterior, fecha no do dia; o pavio vai da menor à maior conta.
  const candles = []; let last = null;
  for (const [day, list] of [...byDay].sort(([a], [b]) => a.localeCompare(b))) {
    const values = list.map(x => x[1]), mean = Math.round(values.reduce((n, v) => n + v, 0) / values.length);
    if (day >= addDays(from, hourly ? -13 : 0) && day <= to) candles.push({day, open: last ?? mean, close: mean, low: Math.min(...values), high: Math.max(...values), n: values.length});
    last = mean;
  }
  const pair = (f = x => x) => [Math.round(f(now_)), Math.round(f(old))], mean = (x, key) => x.closed ? x[key] / x.closed : 0, byValue = map => [...map.values()].sort((a, b) => b.value - a.value);
  const result = {...base, kind, prevFrom, prevTo, hourly,
    kpis: {received: pair(x => x.received), closed: pair(x => x.closed), ticket: pair(x => mean(x, 'sold')), items: pair(x => x.items), stay: pair(x => x.seated ? x.stay / x.seated : 0), cancelled: pair(x => x.cancelled)},
    slots: hourly ? slots.filter((x, i) => slots.some((y, j) => j <= i && (y.received || y.prev || y.closed)) && slots.some((y, j) => j >= i && (y.received || y.prev || y.closed))) : slots,
    candles: candles.slice(-31), products: byValue(items), categories: byValue(cats), team: byValue(team), tables: byValue(tables).map(t => ({...t, stay: Math.round(t.stay / t.closed)})), reasons: byValue(reasons),
    delivery: {orders: delivery.orders, fees: delivery.fees, cancelled: delivery.cancelled, minutes: delivery.timed ? Math.round(delivery.minutes / delivery.timed) : 0, districts: byValue(districts), couriers: byValue(couriers)},
    kitchen: [...kitchen.values()].map(({sum, n, ...k}) => ({...k, n, minutes: Math.round(sum / n * 10) / 10})).sort((a, b) => b.minutes - a.minutes), heat};
  result.highlights = highlights(result, perHour);
  return result;
}

const week = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
/** Leitura pronta dos números, só com o que os dados do período sustentam. */
function highlights(r, perHour) {
  const list = []; if (r.closed < 5) return list; // com meia dúzia de contas qualquer conclusão é chute
  const perDay = r.heat.map(x => x.reduce((a, b) => a + b, 0)), best = perDay.indexOf(Math.max(...perDay));
  if (r.days.length >= 7 && perDay[best]) list.push(week[best] + ' é o dia mais forte.');
  const peak = perHour.indexOf(Math.max(...perHour));
  if (perHour[peak]) list.push('O pico de pedidos é das ' + peak + 'h às ' + (peak + 1) % 24 + 'h.');
  const top = r.products[0], sold = r.products.reduce((n, p) => n + p.value, 0);
  if (top && r.products.length > 1) list.push(top.name + ' faz ' + Math.round(top.value / sold * 100) + '% das vendas.');
  const slow = r.kitchen.filter(k => k.n >= 5)[0]; if (slow) list.push(slow.name + ' é o que mais demora na cozinha: ' + String(slow.minutes).replace('.', ',') + ' min.');
  return list;
}
