import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {canonicalOrigin, trustedProxyIps, clientIp, createLimiter, opKey, uuid, mediaType} from '../lib/security.mjs';
import {newShop, apply, report, guestView, today, can} from '../public/core.mjs';
// As funções de composição retornam HTML; o módulo de UI inicializa referências do DOM ao importar.
globalThis.document = {querySelector: () => ({addEventListener() {}}), addEventListener() {}};
const {guestHtml} = await import('../public/guest.mjs');
const {comanda} = await import('../public/views.mjs');
delete globalThis.document;
import {parseUrl} from '../lib/postgres.mjs';
import * as live from '../lib/live.mjs';

test('origem HTTPS obrigatória e proxy explicitamente confiável', () => {
  assert.throws(() => canonicalOrigin('', false));
  assert.throws(() => canonicalOrigin('http://example.test', false));
  assert.throws(() => canonicalOrigin('https://example.test/a', false));
  assert.equal(canonicalOrigin('https://example.test/', false), 'https://example.test');
  assert.equal(canonicalOrigin('http://localhost:3000', true), 'http://localhost:3000');
  const req = {socket: {remoteAddress: '::ffff:127.0.0.1'}, headers: {'x-forwarded-for': '198.51.100.3, 203.0.113.7'}};
  assert.equal(clientIp(req, trustedProxyIps('')), '127.0.0.1');
  assert.equal(clientIp(req, trustedProxyIps('127.0.0.1')), '203.0.113.7');
  req.headers['x-forwarded-for'] = 'invalid'; assert.equal(clientIp(req, trustedProxyIps('127.0.0.1')), '127.0.0.1');
  assert.throws(() => trustedProxyIps('10.0.0.0/8'));
  assert.equal(mediaType('Application/JSON; charset=utf-8'), 'application/json');
  assert.equal(mediaType('application/jsonx'), 'application/jsonx');
});
test('reservas de cota concorrentes são limitadas antes de await; memória limitada e expiração', () => {
  let now = 1; const r = createLimiter({maxEntries: 3, now: () => now, window: 100});
  assert(r.reserve([['ip', 3], ['account', 2]]));
  assert(r.reserve([['ip', 3], ['account', 2]]));
  assert(!r.reserve([['ip', 3], ['account', 2]]));
  assert(r.reserve([['ip', 3], ['other', 2]])); assert(!r.reserve([['ip', 3]]));
  assert(!r.reserve([['new', 2]])); now = 101; assert(r.reserve([['new', 2]]));
});
test('operação idempotente tem escopo de empresa, usuário e cliente', () => {
  const id = '00000000-0000-4000-8000-000000000000';
  assert(uuid(id)); assert(!uuid('-'.repeat(36))); assert.equal(opKey(['a','staff','u'], id), opKey(['a','staff','u'], id));
  assert.notEqual(opKey(['a','staff','u'], id), opKey(['b','staff','u'], id));
  assert.notEqual(opKey(['a','staff','u'], id), opKey(['a','guest','u'], id));
  assert.notEqual(opKey(['a','guest','c1'], id), opKey(['a','guest','c2'], id));
});
test('atributo da categoria é texto escapado no cardápio do cliente e do garçom', () => {
  const category = 'X" data-audit="1"><b>texto</b>', s = newShop('Teste');
  apply(s, {type:'product', name:'Teste', category, price:100});
  apply(s, {type:'open', table:s.tables[0].id}); const c = s.checks[0], token = c.token;
  const guest = guestHtml(guestView(s, token), {tab:'cardapio', token});
  assert(!guest.includes('data-id="X" data-audit="1"'));
  assert(guest.includes('data-id="X&quot; data-audit=&quot;1&quot;&gt;&lt;b&gt;texto&lt;/b&gt;"'));
  const staff = comanda({shop:s, role:'owner', can:()=>true, draft:[], category:'Todos', query:'', pane:'cardapio', me:{role:'owner'}}, c);
  assert(!staff.includes('data-id="X" data-audit="1"'));
  assert(staff.includes('data-id="X&quot; data-audit=&quot;1&quot;&gt;&lt;b&gt;texto&lt;/b&gt;"'));
});
test('relatórios tratam nomes reservados como dados; modos e cargos são próprios do objeto', () => {
  const s = newShop('Teste');
  apply(s, {type:'product', name:'__proto__', category:'Teste', price:100});
  apply(s, {type:'open', table:s.tables[0].id}); const c=s.checks[0];
  apply(s, {type:'add', check:c.id, product:s.products.at(-1).id, qty:1});
  c.status='fechada'; c.closedAt=new Date().toISOString();
  assert.equal(report(s.checks,today(),today()).items[0].name,'__proto__');
  assert.equal(Object.prototype.qty,undefined); assert(!can('__proto__','pay'));
  assert.throws(() => apply(s,{type:'settings', guestOrders:'constructor', waText:'{link}', waDeliveryText:'{link}'}));
});
test('TLS aceita apenas modos conhecidos', () => {
  assert.equal(parseUrl('postgres://u:p@localhost/test?sslmode=verify-full').ssl,'verify-full');
  assert.throws(()=>parseUrl('postgres://u:p@localhost/test?sslmode=oops'));
});
class FakeResponse extends EventEmitter {
  data=''; writableEnded=false; destroyed=false;
  writeHead(){} write(chunk){this.data += chunk;} end(){if(this.writableEnded)return; this.writableEnded=true; this.emit('close');}
}
const settle = () => new Promise(ok=>setImmediate(ok));
test('SSE limita sessões e revalida; publicação de uma loja não alcança outra', async () => {
  let valid=true; const a=new FakeResponse(), b=new FakeResponse(), staff=new FakeResponse();
  assert(live.joinGuest('A','c-a',a,async()=>true)); assert(live.joinGuest('B','c-b',b,async()=>true)); assert(live.joinStaff('A','s',staff,async()=>valid));
  const extra=[]; for(let i=0;i<7;i++){const x=new FakeResponse();assert(live.joinStaff('A','s',x,async()=>true));extra.push(x);}
  assert(!live.joinStaff('A','s',new FakeResponse(),async()=>true));
  live.publish('A','*'); await settle(); assert(a.data.includes('event: mudou')); assert(!b.data.includes('event: mudou')); assert(staff.data.includes('event: mudou'));
  valid=false; live.publish('A','*'); await settle(); assert(staff.writableEnded); assert(staff.data.includes('event: encerrada'));
  live.closeAll(); assert(extra.every(x=>x.writableEnded));
});
