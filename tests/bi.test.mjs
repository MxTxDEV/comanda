import test from 'node:test';
import assert from 'node:assert/strict';
import {insights, previous} from '../public/bi.mjs';
import {newShop, uid, period, apply} from '../public/core.mjs';
import {draw, palette, colorOf} from '../public/charts.mjs';

const at = (day, time) => new Date(day + 'T' + time + ':00-03:00').toISOString();
const back = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10);
function check(s, day, time, value, extra = {}) {
  const p = s.products[extra.product || 0], when = at(day, time);
  return {id: uid(), number: 1, table: s.tables[0].id, status: 'fechada', openedAt: new Date(Date.parse(when) - 3600000).toISOString(), closedAt: when, payments: [{id: uid(), method: 'Pix', amount: value, at: when}],
    lines: [{id: uid(), productId: p.id, name: p.name, price: value, qty: 1, status: 'entregue', createdAt: when, ...extra.line}]};
}
const now = day => Date.parse(at(day, '15:00'));

test('compara períodos iguais, no mesmo dia da semana e até a mesma hora', () => {
  const [, today] = period('hoje'), s = newShop('T');
  assert.deepEqual(previous('hoje'), [back(today, 7), back(today, 7)]); assert.deepEqual(previous('7'), [back(today, 13), back(today, 7)]); assert.deepEqual(previous('30'), [back(today, 64), back(today, 35)]);
  const r = insights(s, [check(s, today, '14:00', 3000), check(s, back(today, 7), '14:30', 1000), check(s, back(today, 7), '20:00', 9000)], 'hoje', now(today));
  assert.deepEqual(r.kpis.received, [3000, 1000], 'venda da noite passada não entra na comparação da tarde'); assert.deepEqual(r.kpis.stay, [60, 60]);
  assert.deepEqual(r.slots.map(x => [x.label, x.received, x.prev]), [['14h', 3000, 1000]]);
});

test('candle: abre no ticket do dia anterior, fecha no do dia, pavio com menor e maior conta', () => {
  const [, today] = period('hoje'), s = newShop('T'), y = back(today, 1), z = back(today, 2);
  const r = insights(s, [check(s, z, '12:00', 2000), check(s, z, '13:00', 4000), check(s, y, '12:00', 1000), check(s, y, '13:00', 9000)], '7', now(today));
  assert.deepEqual(r.candles, [{day: z, open: 3000, close: 3000, low: 2000, high: 4000, n: 2}, {day: y, open: 3000, close: 5000, low: 1000, high: 9000, n: 2}]);
});

test('soma por produto, categoria, atendente, cozinha e cancelamento bate com o total', () => {
  const [, today] = period('hoje'), s = newShop('T'), t = at(today, '12:00');
  const a = check(s, today, '12:30', 2000, {line: {by: 'Bia', createdAt: t, readyAt: new Date(Date.parse(t) + 600000).toISOString()}}), b = check(s, today, '13:00', 500, {product: 6, line: {by: 'Bia', direct: true}});
  a.lines.push({...a.lines[0], id: uid(), status: 'cancelado', reason: 'Demorou', stageAt: t}); a.payments.push({id: uid(), method: 'Pix', amount: 700, at: t, voided: true});
  const r = insights(s, [a, b, {...check(s, today, '13:00', 0), status: 'descartada', lines: [], payments: []}], '7', now(today));
  assert.equal(r.received, 2500); assert.deepEqual(r.categories.map(c => [c.name, c.value]), [['Espetinhos', 2000], ['Bebidas', 500]]); assert.deepEqual(r.team, [{name: 'Bia', value: 2500, qty: 2}]);
  assert.deepEqual(r.kitchen.map(k => [k.minutes, k.n]), [[10, 1]]); assert.equal(r.kpis.cancelled[0], 2000); assert.equal(r.reasons[0].name, 'Demorou'); assert.equal(r.kpis.ticket[0], 1250); assert.deepEqual(r.highlights, []);
});

test('gráficos desenham com muito, pouco ou nenhum dado, sem número quebrado nem código injetado', () => {
  const full = newShop('T', true), blank = newShop('T'), [, today] = period('hoje'), evil = newShop('T'); evil.products[0].category = '"><script>x</script>';
  const one = check(evil, today, '10:00', 1234); one.lines[0].name = '<img src=x onerror=alert(1)>'; one.lines[0].icon = '"<b>';
  for (const [s, checks] of [[full, full.checks], [blank, []], [evil, [one]]]) for (const kind of ['hoje', '7', 'mes', '30', '90']) {
    const r = insights(s, checks, kind), order = [...new Set(s.products.map(p => p.category))];
    for (const w of [170, 330, 900]) for (const [name, fn] of Object.entries(draw)) for (const metric of name === 'flow' ? ['received', 'closed', 'ticket'] : ['received']) {
      const out = fn(r, w, {metric, order}); assert(!/NaN|Infinity|undefined/.test(out), name + ' ' + kind + ' ' + w); assert(!/<script|<img|<b>/.test(out), name);
    }
    const sum = r.products.reduce((n, p) => n + p.value, 0); assert.equal(sum, r.categories.reduce((n, c) => n + c.value, 0)); assert.equal(sum, r.tables.reduce((n, t) => n + t.value, 0));
    assert.equal(r.received, r.slots.reduce((n, x) => n + x.received, 0), 'gráfico e total são o mesmo número');
  }
  assert.equal(colorOf(['A', 'B'], 'B'), palette[1]); assert.equal(colorOf(['A', 'B'], 'Outros'), '#84918c');
});

test('pedidos novos guardam quem lançou e quando ficou pronto, e o cliente não vê isso', async () => {
  const {guestView, openChecks} = await import('../public/core.mjs'), s = newShop('T');
  apply(s, {type: 'open', table: s.tables[0].id}); const c = openChecks(s)[0]; apply(s, {type: 'add', check: c.id, product: s.products[0].id, qty: 1}, 'attendant', 'Bia'); const l = c.lines[0];
  for (const status of ['preparando', 'pronto']) apply(s, {type: 'stage', check: c.id, line: l.id, status}); assert(l.readyAt); assert.equal(l.by, 'Bia');
  apply(s, {type: 'stage', check: c.id, line: l.id, status: 'preparando'}); assert.equal(l.readyAt, undefined); assert(!JSON.stringify(guestView(s, c.token)).includes('Bia'));
});
