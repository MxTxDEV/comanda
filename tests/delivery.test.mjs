import test from 'node:test';
import assert from 'node:assert/strict';
import {newShop, apply, total, due, guestView, shopView, waMessage, deliveryStep, openDeliveries, coldAddress, period, uid} from '../public/core.mjs';
import {insights} from '../public/bi.mjs';

const address = {street: 'Rua das Acácias', number: '120', district: 'pio xii', complement: 'Casa 2', reference: 'Perto da praça'};
function setup() {
  const s = newShop('Teste');
  apply(s, {type: 'zone', name: 'Pio XII', fee: 700});
  apply(s, {type: 'courier', name: 'Marcos', phone: '31988887777'});
  apply(s, {type: 'deliveryOpen', name: 'Patrícia Souza', phone: '(31) 99999-1111', ...address, payMethod: 'Dinheiro', changeFor: 10000});
  const c = openDeliveries(s)[0];
  apply(s, {type: 'add', check: c.id, items: [{product: s.products[0].id, qty: 2}, {product: s.products[8].id, qty: 1}]});
  return {s, c};
}
const ready = (s, c) => { for (const l of c.lines) for (const status of ['preparando', 'pronto']) if (l.status !== 'pronto') apply(s, {type: 'stage', check: c.id, line: l.id, status}, 'kitchen'); };

test('delivery: taxa do bairro sem ligar para acento, cozinha, saída, entrega, pagamento e fechamento', () => {
  const {s, c} = setup();
  assert.equal(c.fee, 700, 'a taxa veio do bairro cadastrado'); assert.equal(c.zone, s.zones[0].id);
  assert.equal(total(c), 2 * 1200 + 600 + 700); assert.equal(deliveryStep(c), 'preparando');
  assert.deepEqual(c.payHint, {method: 'Dinheiro', changeFor: 10000});
  assert.throws(() => apply(s, {type: 'dispatch', check: c.id, courier: s.couriers[0].id}), /cozinha/);
  ready(s, c); assert.equal(deliveryStep(c), 'pronto');
  assert.throws(() => apply(s, {type: 'stage', check: c.id, line: c.lines[0].id, status: 'entregue'}), /Saiu para entrega/, 'a saída é pelo botão do delivery');
  assert.throws(() => apply(s, {type: 'deliver', check: c.id}), /Saiu para entrega/);
  assert.throws(() => apply(s, {type: 'dispatch', check: c.id}), /entregador/, 'com entregador cadastrado, precisa escolher');
  apply(s, {type: 'dispatch', check: c.id, courier: s.couriers[0].id}, 'attendant');
  assert.equal(deliveryStep(c), 'saiu'); assert.equal(c.courierName, 'Marcos'); assert(c.lines.every(l => l.status === 'entregue'));
  assert.throws(() => apply(s, {type: 'add', check: c.id, product: s.products[0].id, qty: 1}), /já saiu/);
  assert.throws(() => apply(s, {type: 'close', check: c.id}), /entregue/);
  apply(s, {type: 'deliveryBack', check: c.id}); assert.equal(deliveryStep(c), 'pronto'); assert(c.lines.every(l => l.status === 'pronto'));
  apply(s, {type: 'dispatch', check: c.id, courier: s.couriers[0].id});
  apply(s, {type: 'deliveryDone', check: c.id}, 'cashier');
  assert.equal(c.status, 'aberta', 'sem pagamento, fica aberto em "falta receber"'); assert.equal(deliveryStep(c), 'entregue');
  apply(s, {type: 'shiftOpen', initial: 0}); apply(s, {type: 'pay', check: c.id, method: 'Dinheiro', amount: due(c)}, 'cashier');
  apply(s, {type: 'close', check: c.id}, 'cashier'); assert.equal(c.status, 'fechada'); assert.equal(guestView(s, c.token), null);
});

test('delivery já pago fecha sozinho na entrega; sem entregador cadastrado sai sem escolher', () => {
  const s = newShop('T');
  apply(s, {type: 'deliveryOpen', name: 'Ana', phone: '31977776666', street: 'Rua A', number: 'S/N', district: 'Centro', fee: 500});
  const c = openDeliveries(s)[0];
  apply(s, {type: 'add', check: c.id, product: s.products[6].id, qty: 2});
  assert.equal(deliveryStep(c), 'pronto', 'bebida já entra pronta');
  apply(s, {type: 'shiftOpen', initial: 0}); apply(s, {type: 'pay', check: c.id, method: 'Pix', amount: 3300});
  apply(s, {type: 'dispatch', check: c.id}); apply(s, {type: 'deliveryDone', check: c.id});
  assert.equal(c.status, 'fechada'); assert(c.deliveredAt);
});

test('delivery: dados obrigatórios, cancelamento com motivo e permissões', () => {
  const {s, c} = setup();
  for (const bad of [{phone: ''}, {name: ''}, {street: ''}, {number: ''}, {district: ''}, {fee: -1}]) assert.throws(() => apply(s, {type: 'deliveryOpen', name: 'X', phone: '31977776666', ...address, ...bad}), JSON.stringify(bad));
  assert.throws(() => apply(s, {type: 'deliveryOpen', name: 'X', phone: '31977776666', ...address}, 'kitchen'));
  assert.throws(() => apply(s, {type: 'deliveryCancel', check: c.id, reason: 'Desistiu'}, 'attendant'));
  assert.throws(() => apply(s, {type: 'courier', name: 'Zé'}, 'cashier')); assert.throws(() => apply(s, {type: 'zone', name: 'Centro', fee: 0}, 'attendant'));
  assert.throws(() => apply(s, {type: 'zone', name: 'PIO  xii', fee: 100}), /cadastrado/, 'bairro repetido, mesmo com outra escrita');
  assert.throws(() => apply(s, {type: 'move', check: c.id, table: s.tables[0].id}), /mesa/);
  apply(s, {type: 'shiftOpen', initial: 0}); apply(s, {type: 'pay', check: c.id, method: 'Pix', amount: 1000});
  assert.throws(() => apply(s, {type: 'deliveryCancel', check: c.id, reason: 'Desistiu'}), /pagamentos/);
  apply(s, {type: 'voidPay', check: c.id, payment: c.payments[0].id, reason: 'Errado'});
  assert.throws(() => apply(s, {type: 'deliveryCancel', check: c.id, reason: ''}), /motivo/);
  apply(s, {type: 'deliveryCancel', check: c.id, reason: 'Cliente desistiu'});
  assert.equal(c.status, 'cancelada'); assert.equal(total(c), 0, 'cancelado não cobra taxa'); assert(c.lines.every(l => l.status === 'cancelado' && l.reason === 'Cliente desistiu'));
});

test('delivery: trocar o WhatsApp mata o link antigo; cliente e cozinha não veem dados pessoais', () => {
  const {s, c} = setup(), token = c.token;
  const g = guestView(s, token), raw = JSON.stringify(g);
  assert.equal(g.kind, 'delivery'); assert.equal(g.step, 'preparando'); assert.equal(g.fee, 700); assert.equal(g.table, 'Delivery nº ' + c.number);
  for (const secret of ['Patrícia', 'Acácias', '99999', 'Marcos']) assert(!raw.includes(secret), secret);
  const kitchen = JSON.stringify(shopView(s, 'kitchen'));
  for (const secret of ['Acácias', 'Patrícia', '5531999991111']) assert(!kitchen.includes(secret), 'cozinha: ' + secret);
  assert.equal(shopView(s, 'kitchen').checks[0].kind, 'delivery');
  apply(s, {type: 'deliveryEdit', check: c.id, name: 'Patrícia', phone: '31999991111', ...address, district: 'Centro', fee: 900});
  assert.equal(c.token, token, 'mesmo número, mesmo link'); assert.equal(c.fee, 900); assert.equal(c.zone, '');
  apply(s, {type: 'deliveryEdit', check: c.id, name: 'Patrícia', phone: '31999992222', ...address});
  assert.notEqual(c.token, token); assert.equal(guestView(s, token), null); assert.equal(c.fee, 700, 'sem taxa digitada, volta a do bairro');
  const cold = coldAddress(c); assert.deepEqual(cold.address, {district: 'pio xii'}); assert.equal(c.address.street, 'Rua das Acácias', 'não mexe no original');
});

test('delivery: mensagem do WhatsApp própria e configurável', () => {
  const {s, c} = setup();
  assert.match(waMessage(s, c, 'http://l'), /^Olá, Patrícia! Aqui é Teste\. Recebemos seu pedido: Delivery nº \d+\.[^]*http:\/\/l/);
  assert.throws(() => apply(s, {type: 'settings', waAuto: true, waText: s.settings.waText, waDeliveryText: 'sem link'}), /delivery/);
  apply(s, {type: 'settings', waAuto: true, waText: s.settings.waText, waDeliveryText: 'Pedido {mesa}: {link}'});
  assert.equal(waMessage(s, c, 'x'), 'Pedido Delivery nº ' + c.number + ': x');
  apply(s, {type: 'settings', waAuto: false, waText: s.settings.waText}); assert.equal(s.settings.waDeliveryText, 'Pedido {mesa}: {link}', 'sem o campo, mantém o texto');
});

test('produto com opções (ex.: Cerveja lata: Brahma, Heineken): preço por opção, escolha obrigatória e opção que acabou não entra', () => {
  const s = newShop('T'), base = {type: 'product', name: 'Heineken', category: 'Cerveja', kitchen: false};
  assert.throws(() => apply(s, {...base, options: [{name: 'Lata', price: 900}, {name: 'lata', price: 1000}]}), /repetida/);
  assert.throws(() => apply(s, {...base, options: [{name: 'Lata', price: 0}]}), /preço de Lata/);
  assert.throws(() => apply(s, {...base, options: [{name: '', price: 900}]}), /nome/);
  apply(s, {...base, options: [{name: 'Long neck', price: 1100}, {name: 'Lata', price: 900}, {name: '600 ml', price: 1600, active: false}]});
  const p = s.products.at(-1); assert.equal(p.price, 900, 'mostra "a partir de" com o menor preço disponível'); assert.equal(p.options.length, 3);
  apply(s, {type: 'open', table: s.tables[0].id}); const c = s.checks[0], [neck, lata, big] = p.options;
  assert.throws(() => apply(s, {type: 'add', check: c.id, product: p.id, qty: 1}), /opção/);
  assert.throws(() => apply(s, {type: 'add', check: c.id, product: p.id, option: big.id, qty: 1}), /opção/);
  apply(s, {type: 'add', check: c.id, items: [{product: p.id, option: neck.id, qty: 2}, {product: p.id, option: lata.id, qty: 1}]});
  assert.deepEqual(c.lines.map(l => [l.name, l.price, l.status, l.optionId]), [['Heineken Long neck', 1100, 'pronto', neck.id], ['Heineken Lata', 900, 'pronto', lata.id]]);
  apply(s, {...base, id: p.id, options: [{id: neck.id, name: 'Long neck', price: 1200}]});
  assert.equal(p.options[0].id, neck.id, 'editar mantém o tipo'); assert.equal(c.lines[0].price, 1100, 'conta aberta mantém o preço');
  apply(s, {...base, id: p.id, options: [], price: 1000}); assert.deepEqual(p.options, []); assert.equal(p.price, 1000);
  assert.throws(() => apply(s, {...base, id: p.id, options: []}), /preço/);
});

test('relatório: delivery entra como um lugar só, com taxas, bairros e entregadores, e as somas batem', () => {
  const s = newShop('T', true), [, today] = period('hoje');
  const r = insights(s, s.checks, '90');
  assert(r.delivery.orders > 0 && r.delivery.fees > 0 && r.delivery.minutes > 0);
  assert(r.tables.some(t => t.name === 'Delivery')); assert(!r.tables.some(t => t.name.startsWith('Delivery nº')));
  const sum = r.products.reduce((n, p) => n + p.value, 0); assert.equal(sum, r.tables.reduce((n, t) => n + t.value, 0));
  assert.equal(r.delivery.districts.reduce((n, d) => n + d.closed, 0), r.delivery.orders);
  assert.equal(r.delivery.couriers.reduce((n, d) => n + d.fees, 0), r.delivery.fees);
  const one = {id: uid(), kind: 'delivery', number: 1, table: null, status: 'fechada', fee: 500, address: {district: 'Centro'}, openedAt: today + 'T12:00:00-03:00', closedAt: today + 'T12:40:00-03:00', deliveredAt: today + 'T12:40:00-03:00', payments: [{id: uid(), method: 'Pix', amount: 1700, at: today + 'T12:40:00-03:00'}], lines: [{id: uid(), productId: s.products[0].id, name: 'X', price: 1200, qty: 1, status: 'entregue', createdAt: today + 'T12:00:00-03:00'}]};
  const day = insights(s, [one], 'hoje', Date.parse(today + 'T15:00:00-03:00'));
  assert.deepEqual([day.delivery.orders, day.delivery.fees, day.delivery.minutes, day.kpis.received[0], day.kpis.stay[0]], [1, 500, 40, 1700, 0], 'delivery não entra no tempo de mesa');
});
