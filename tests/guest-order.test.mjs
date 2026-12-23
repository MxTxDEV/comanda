import test from 'node:test';
import assert from 'node:assert/strict';
import {newShop, apply, total, guestView, shopView, openChecks, waitingRequests} from '../public/core.mjs';

function setup() {
  const s = newShop('Teste');
  apply(s, {type: 'product', name: 'Cerveja lata', category: 'Bebidas', kitchen: false, options: [{name: 'Brahma', price: 600}, {name: 'Heineken', price: 900}, {name: 'Skol', price: 600, active: false}]});
  apply(s, {type: 'open', table: s.tables[0].id, phone: '31988887777', name: 'Bia'});
  return {s, c: openChecks(s)[0], beer: s.products.at(-1)};
}

test('cliente vê o cardápio com opções e preços, sem o que acabou e sem dados da loja', () => {
  const {s, c, beer} = setup(); s.products[1].active = false;
  const g = guestView(s, c.token), item = g.menu.find(p => p.id === beer.id);
  assert.equal(g.ordering, 'confirm', 'por padrão a equipe confirma');
  assert.deepEqual(item.options.map(o => [o.name, o.price]), [['Brahma', 600], ['Heineken', 900]], 'opção que acabou não aparece');
  assert(!g.menu.some(p => p.id === s.products[1].id), 'produto pausado não aparece');
  assert(!JSON.stringify(g).includes('Bia') && !JSON.stringify(g).includes('98888'));
});

test('pedido pelo link espera a equipe; aceitar manda para a cozinha com o preço do pedido, recusar avisa o cliente', () => {
  const {s, c, beer} = setup(), [brahma, heineken] = beer.options;
  apply(s, {type: 'guestOrder', check: c.id, items: [{product: s.products[0].id, qty: 2, note: 'Bem passado'}, {product: beer.id, option: heineken.id, qty: 1}]}, 'guest', 'Cliente pelo link');
  assert.equal(c.lines.length, 0, 'nada vai para a cozinha antes de confirmar'); assert.equal(total(c), 0);
  const [r] = waitingRequests(c); assert.deepEqual(r.lines.map(l => [l.name, l.price, l.qty]), [['Espetinho de boi', 1200, 2], ['Cerveja lata Heineken', 900, 1]]);
  assert.equal(guestView(s, c.token).requests[0].status, 'aguardando');
  assert.throws(() => apply(s, {type: 'close', check: c.id}), /link/); assert.throws(() => apply(s, {type: 'discard', check: c.id}), /link/);
  assert.equal(shopView(s, 'kitchen').checks[0].requests.length, 0, 'a cozinha só vê depois de aceito');
  apply(s, {type: 'product', id: s.products[0].id, name: 'Espetinho de boi', category: 'Espetinhos', price: 1500});
  apply(s, {type: 'requestAccept', check: c.id, request: r.id}, 'attendant', 'Bianca');
  assert.deepEqual(c.lines.map(l => [l.name, l.price, l.status, l.by, l.acceptedBy]), [['Espetinho de boi', 1200, 'pendente', 'Cliente pelo link', 'Bianca'], ['Cerveja lata Heineken', 900, 'pronto', 'Cliente pelo link', 'Bianca']]);
  assert.equal(total(c), 3300); assert.equal(waitingRequests(c).length, 0);
  assert.throws(() => apply(s, {type: 'requestAccept', check: c.id, request: r.id}), /respondido/, 'não aceita duas vezes');
  apply(s, {type: 'guestOrder', check: c.id, items: [{product: beer.id, option: brahma.id, qty: 3}]}, 'guest', 'Cliente pelo link');
  apply(s, {type: 'requestReject', check: c.id, request: waitingRequests(c)[0].id, reason: 'Acabou'}, 'cashier');
  const g = guestView(s, c.token); assert.deepEqual(g.requests.map(x => [x.status, x.reason]), [['recusado', 'Acabou']]); assert.equal(c.lines.length, 2);
});

test('pedido pelo link: modos da loja, limites e quem pode', () => {
  const {s, c, beer} = setup(), skol = beer.options[2];
  assert.throws(() => apply(s, {type: 'guestOrder', check: c.id, items: [{product: beer.id, qty: 1}]}, 'guest'), /opção/);
  assert.throws(() => apply(s, {type: 'guestOrder', check: c.id, items: [{product: beer.id, option: skol.id, qty: 1}]}, 'guest'), /opção/);
  assert.throws(() => apply(s, {type: 'guestOrder', check: c.id, items: [{product: s.products[0].id, qty: 21}]}, 'guest'), /Quantidade/);
  assert.throws(() => apply(s, {type: 'guestOrder', check: c.id, items: Array.from({length: 21}, () => ({product: s.products[0].id, qty: 1}))}, 'guest'), /grande/);
  assert.throws(() => apply(s, {type: 'add', check: c.id, product: s.products[0].id, qty: 1}, 'guest'), /permissão/, 'pelo link só se pede');
  assert.throws(() => apply(s, {type: 'requestAccept', check: c.id, request: 'x'}, 'kitchen'), /permissão/);
  for (let i = 0; i < 5; i++) apply(s, {type: 'guestOrder', check: c.id, items: [{product: s.products[0].id, qty: 1}]}, 'guest');
  assert.throws(() => apply(s, {type: 'guestOrder', check: c.id, items: [{product: s.products[0].id, qty: 1}]}, 'guest'), /Aguarde/, 'no máximo 5 esperando');
  apply(s, {type: 'settings', waAuto: true, waText: s.settings.waText, guestOrders: 'direct'});
  const before = c.lines.length; apply(s, {type: 'guestOrder', check: c.id, items: [{product: s.products[0].id, qty: 1}]}, 'guest', 'Cliente pelo link');
  assert.equal(c.lines.length, before + 1, 'no modo direto entra na cozinha na hora'); assert.equal(c.lines.at(-1).status, 'pendente');
  apply(s, {type: 'settings', waAuto: true, waText: s.settings.waText, guestOrders: 'off'});
  assert.equal(guestView(s, c.token).ordering, 'off'); assert(guestView(s, c.token).menu.length, 'desligado, o cardápio continua para ver');
  assert.throws(() => apply(s, {type: 'guestOrder', check: c.id, items: [{product: s.products[0].id, qty: 1}]}, 'guest'), /não recebe pedidos/);
  assert.throws(() => apply(s, {type: 'settings', waAuto: true, waText: s.settings.waText, guestOrders: 'tudo'}), /link/);
});

test('delivery: depois que saiu, o link não recebe mais pedido', () => {
  const s = newShop('T');
  apply(s, {type: 'deliveryOpen', name: 'Ana', phone: '31977776666', street: 'Rua A', number: '1', district: 'Centro', fee: 0});
  const c = openChecks(s)[0]; apply(s, {type: 'add', check: c.id, product: s.products[6].id, qty: 1}); apply(s, {type: 'dispatch', check: c.id});
  assert.equal(guestView(s, c.token).ordering, 'off');
  assert.throws(() => apply(s, {type: 'guestOrder', check: c.id, items: [{product: s.products[6].id, qty: 1}]}, 'guest'), /saiu/);
});
