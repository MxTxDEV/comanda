import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {createPool} from '../lib/postgres.mjs';

// Precisa de um PostgreSQL. Cada teste cria um banco novo e apaga no fim; nada existente é tocado.
const SERVER = process.env.TEST_DATABASE_URL;
const it = (name, fn) => test(name, {skip: SERVER ? false : 'defina TEST_DATABASE_URL'}, fn);
const admin = SERVER && createPool(SERVER, 2);
async function newDatabase() { const name = 'comanda_teste_' + randomUUID().slice(0, 8), u = new URL(SERVER); u.pathname = '/' + name; await admin.query('CREATE DATABASE ' + name); return {url: u.href, drop: () => admin.query('DROP DATABASE ' + name + ' WITH (FORCE)')}; }
const PASSWORD = 'local-test-password';
const freePort = async () => { const s = http.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const {port} = s.address(); await new Promise(r => s.close(r)); return port; };
const until = async (fn, message, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 40)); } assert.fail(message); };
async function boot(url, extra = {}) {
  const port = await freePort(), base = 'http://localhost:' + port;
  const child = spawn(process.execPath, ['server.mjs'], {env: {...process.env, ROOT_EMAIL: 'root@example.test', ROOT_PASSWORD: PASSWORD, SECURE_COOKIE: 'false', PUBLIC_ORIGIN: base + '/', TRUST_PROXY_IPS: '127.0.0.1', DATABASE_URL: url, SQLITE_PATH: '/nao-existe', PORT: String(port), EVOLUTION_API_URL: '', EVOLUTION_API_KEY: '', ...extra}, stdio: ['ignore', 'pipe', 'pipe']});
  let log = ''; child.stderr.on('data', d => log += d);
  await new Promise((ok, no) => { const t = setTimeout(() => no(Error('servidor não iniciou: ' + log)), 10000); child.stdout.on('data', d => { if (String(d).includes('iniciado')) { clearTimeout(t); ok(); } }); child.once('exit', () => { clearTimeout(t); no(Error('servidor encerrou: ' + log)); }); });
  const call = async (c, path, body, expected = 200, headers = {}) => {
    const r = await fetch(base + '/api/' + path, {method: body === undefined ? 'GET' : 'POST', headers: {Origin: base, 'Content-Type': 'application/json', Cookie: c.cookie || '', ...headers}, ...(body === undefined ? {} : {body: JSON.stringify(body)})});
    const j = await r.json(); assert.equal(r.status, expected, path + ' ' + JSON.stringify(j));
    if (r.headers.get('set-cookie')) c.cookie = r.headers.get('set-cookie').split(';')[0];
    return j;
  };
  const login = async mail => { const c = {}; await call(c, 'login', {email: mail, password: PASSWORD}); return c; };
  const shop = async c => (await call(c, 'state')).shop;
  const act = (c, a, status = 200) => call(c, 'action', {op: randomUUID(), ...a}, status);
  return {base, call, login, shop, act, log: () => log, stop: () => new Promise(r => { child.once('exit', r); child.kill('SIGTERM'); })};
}
async function listen(base, path, cookie = '') {
  const ctrl = new AbortController(), r = await fetch(base + path, {headers: {Cookie: cookie}, signal: ctrl.signal}), events = [];
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /event-stream/);
  (async () => { try { for await (const chunk of r.body) for (const m of Buffer.from(chunk).toString().matchAll(/event: (\w+)/g)) events.push(m[1]); } catch {} })();
  return {events, stop: () => ctrl.abort()};
}

// Evolution API de mentira: guarda o que recebeu e responde o que o teste mandar.
const evo = {sent: [], reply: null, state: 'open'};
let evoServer, base, app, root, one, two;
before(async () => {
  if (!SERVER) return;
  evoServer = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const json = (status, x) => { res.writeHead(status, {'Content-Type': 'application/json'}); res.end(JSON.stringify(x)); };
    if (req.headers.apikey !== 'chave') return json(401, {});
    if (req.url.startsWith('/message/sendText/')) { const m = {...JSON.parse(raw), instance: req.url.split('/').pop()}; evo.sent.push(m); const r = evo.reply?.(m); return r ? json(...r) : json(201, {key: {id: 'x'}}); }
    if (req.url.startsWith('/instance/connectionState/')) return evo.state ? json(200, {instance: {state: evo.state}}) : json(404, {});
    if (req.url.startsWith('/instance/connect/')) return evo.state ? json(200, {base64: 'data:image/png;base64,AAAA', code: '2@texto'}) : json(404, {});
    if (req.url === '/instance/create') { evo.created = JSON.parse(raw); return json(201, {qrcode: {base64: 'data:image/png;base64,BBBB'}}); }
    if (req.url.startsWith('/instance/logout/')) { evo.state = 'close'; return json(500, {}); }
    if (req.url.startsWith('/instance/fetchInstances')) return json(200, [{name: decodeURIComponent(req.url.split('=')[1]), ownerJid: '5531988887777@s.whatsapp.net'}]);
    json(404, {});
  });
  await new Promise(r => evoServer.listen(0, '127.0.0.1', r));
  base = await newDatabase();
  app = await boot(base.url, {EVOLUTION_API_URL: 'http://127.0.0.1:' + evoServer.address().port + '/', EVOLUTION_API_KEY: 'chave'});
  root = await app.login('root@example.test');
  for (const n of ['um', 'dois']) await app.call(root, 'platform', {type: 'create', shop: n, name: 'Dono', email: n + '@example.test', password: PASSWORD});
  one = await app.login('um@example.test'); two = await app.login('dois@example.test');
  for (const role of ['attendant', 'kitchen', 'cashier']) await app.call(one, 'team', {type: 'create', name: role, email: role + '@example.test', password: PASSWORD, role});
});
after(async () => { if (!SERVER) return; await app?.stop(); evoServer.close(); await base?.drop(); admin.end(); });

it('fluxo completo: pedido, cozinha, pagamento, fechamento e link expirado', async () => {
  const {call, act, shop} = app;
  await call({}, 'state', undefined, 401);
  let s = await shop(one);
  const {check} = await act(one, {type: 'open', table: s.tables[0].id});
  await act(one, {type: 'add', check, items: [{product: s.products[0].id, qty: 2}, {product: s.products[6].id, qty: 1}]});
  s = await shop(one); const c = s.checks.find(c => c.id === check);
  assert.deepEqual(c.lines.map(l => l.status), ['pendente', 'pronto'], 'bebida não passa pela cozinha');
  assert.equal((await call({}, 'guest?token=' + c.token)).total, 3800);
  await act(one, {type: 'shiftOpen', initial: 5000});
  await act(one, {type: 'pay', check, method: 'Pix', amount: 1000, due: 3800});
  await act(one, {type: 'pay', check, method: 'Pix', amount: 1000, due: 3800}, 400);
  await act(one, {type: 'pay', check, method: 'Dinheiro', amount: 2800});
  for (const status of ['preparando', 'pronto']) await act(one, {type: 'stage', check, line: c.lines[0].id, status});
  await act(one, {type: 'close', check}, 400);
  await act(one, {type: 'deliver', check}); await act(one, {type: 'close', check});
  await call({}, 'guest?token=' + c.token, undefined, 410);
  await call({}, 'guest?token=' + randomUUID(), undefined, 404);
  s = await shop(one); assert.equal(s.cash.expected, 7800); assert.equal(s.cash.byMethod.Pix, 1000); assert.equal(s.week.received, 3800);
  assert.equal((await call(one, 'report?periodo=hoje')).items[0].name, 'Espetinho de boi');
});

it('lojas isoladas e perfis só recebem o que usam', async () => {
  const {call, act, shop, login} = app;
  const s = await shop(one), {check} = await act(one, {type: 'open', table: s.tables[1].id, name: 'Ana', phone: '31 98888-1111'});
  assert.deepEqual((await shop(two)).checks, []);
  await act(two, {type: 'add', check, product: s.products[0].id, qty: 1}, 400);
  await call(two, 'platform', {type: 'enter', shop: s.id}, 403);
  const kitchen = await login('kitchen@example.test'), raw = JSON.stringify(await shop(kitchen));
  assert(!raw.includes('988881111') && !raw.includes('Ana'), 'cozinha não vê cliente');
  await act(kitchen, {type: 'pay', check, method: 'Pix', amount: 1}, 400);
  await call(kitchen, 'report', undefined, 403); await call(kitchen, 'whatsapp', undefined, 403);
  assert.equal((await shop(await login('attendant@example.test'))).cash, null);
  await act(one, {type: 'discard', check});
});

it('duas pessoas ao mesmo tempo não se atrapalham; pedido repetido não duplica', async () => {
  const {act, shop} = app, s = await shop(one);
  const ids = await Promise.all([2, 3, 4, 5].map(async i => (await act(one, {type: 'open', table: s.tables[i].id})).check));
  await Promise.all(ids.flatMap(check => [1, 2, 3].map(() => act(one, {type: 'add', check, product: s.products[0].id, qty: 1}))));
  const op = randomUUID(), a = {op, type: 'add', check: ids[0], product: s.products[1].id, qty: 5};
  assert.deepEqual(await act(one, a), await act(one, a));
  const now = await shop(one);
  assert.equal(now.checks.find(c => c.id === ids[0]).lines.length, 4);
  for (const id of ids.slice(1)) assert.equal(now.checks.find(c => c.id === id).lines.length, 3);
});

it('WhatsApp: envia ao abrir, link abre a comanda ao vivo e morre ao fechar', async () => {
  const {base, act, shop, call} = app; evo.sent.length = 0;
  const s = await shop(one), {check} = await act(one, {type: 'open', table: s.tables[6].id, name: 'João Silva', phone: '(31) 97777-2222'});
  const m = await until(() => evo.sent[0], 'mensagem não saiu');
  assert.equal(m.number, '5531977772222'); assert.equal(m.instance, 'comanda_' + s.id);
  assert.match(m.text, /^Olá, João! Aqui é um. Sua comanda está aberta: Mesa 07/);
  const link = m.text.match(/https?:\S+/)[0], token = link.split('/').pop(); assert(link.startsWith(base + '/c/'));
  const page = await fetch(link); assert.equal(page.status, 200); assert.match(await page.text(), /noindex/);
  await until(async () => (await shop(one)).checks.find(c => c.id === check).wa?.status === 'enviado', 'status não chegou na tela');
  const guest = await listen(base, '/api/guest/events?token=' + token);
  await act(one, {type: 'add', check, product: s.products[8].id, qty: 1});
  await until(() => guest.events.includes('mudou'), 'cliente não foi avisado');
  const view = await call({}, 'guest?token=' + token); assert.equal(view.total, 600);
  assert(!JSON.stringify(view).includes('João') && !JSON.stringify(view).includes('97777'), 'página pública não mostra dados pessoais');
  await act(one, {type: 'pay', check, method: 'Pix', amount: 600}); await act(one, {type: 'deliver', check}); await act(one, {type: 'close', check});
  await until(() => guest.events.includes('encerrada'), 'cliente não soube do fechamento');
  await call({}, 'guest?token=' + token, undefined, 410); await call({}, 'guest/events?token=' + token, undefined, 410);
});

it('WhatsApp: número errado avisa, trocar número mata o link antigo, falha passageira tenta de novo', async () => {
  const {act, shop, call} = app; evo.sent.length = 0;
  const s = await shop(one), get = async id => (await shop(one)).checks.find(c => c.id === id);
  await act(one, {type: 'open', table: s.tables[7].id, phone: '31 1234'}, 400);
  evo.reply = () => [400, {response: {message: [{exists: false}]}}];
  const {check} = await act(one, {type: 'open', table: s.tables[7].id, phone: '31966660000'});
  await until(async () => (await get(check)).wa?.status === 'falhou', 'falha não apareceu');
  assert.match((await get(check)).wa.error, /não tem WhatsApp/); assert.equal(evo.sent.length, 1);
  const old = (await get(check)).token; let n = 0; evo.reply = () => n++ ? null : [500, {message: 'Connection Closed'}];
  await act(one, {type: 'contact', check, phone: '31966661111', name: ''});
  await call({}, 'guest?token=' + old, undefined, 404);
  await until(() => evo.sent.length === 3, 'não tentou de novo', 12000); evo.reply = null;
  await until(async () => (await get(check)).wa.status === 'enviado', 'reenvio não registrado');
  assert.match(evo.sent[2].text, /^Olá! Aqui é/); await call({}, 'guest?token=' + (await get(check)).token);
  await call(one, 'whatsapp', {type: 'resend', check}, 400);
  await act(one, {type: 'discard', check});
});

it('WhatsApp: conectar por QR code, ver número e desconectar', async () => {
  const {call} = app;
  assert.deepEqual(await call(one, 'whatsapp'), {configured: true, state: 'open', number: '5531988887777'});
  await call(one, 'whatsapp', {type: 'disconnect'}); assert.equal((await call(one, 'whatsapp')).state, 'close');
  evo.state = null; assert.match((await call(one, 'whatsapp', {type: 'connect'})).qr, /BBBB$/); assert.match(evo.created.instanceName, /^comanda_/); evo.state = 'open';
});

it('equipe: desativar corta o acesso na hora e redefinir senha funciona', async () => {
  const {call, login, shop} = app, c = await login('cashier@example.test'), users = (await shop(one)).users, id = users.find(u => u.role === 'cashier').id;
  await call(one, 'team', {type: 'toggle', id}); await call(c, 'state', undefined, 401); await call({}, 'login', {email: 'cashier@example.test', password: PASSWORD}, 401);
  await call(one, 'team', {type: 'toggle', id}); await call(one, 'team', {type: 'password', id, password: 'outra-senha-bem-grande'}); await call({}, 'login', {email: 'cashier@example.test', password: 'outra-senha-bem-grande'});
  await call(one, 'team', {type: 'toggle', id: users.find(u => u.role === 'owner').id}, 400); await call(two, 'team', {type: 'toggle', id}, 400);
});

it('segurança: origem, tentativas por pessoa, erros internos e arquivos', async () => {
  const {call, base, log} = app;
  await call(one, 'action', {type: 'rename', name: 'x'}, 403, {Origin: 'https://outro.test'});
  for (let i = 0; i < 10; i++) await call({}, 'login', {email: 'um@example.test', password: 'errada'}, 401, {'X-Forwarded-For': '1.1.1.1'});
  await call({}, 'login', {email: 'um@example.test', password: PASSWORD}, 429, {'X-Forwarded-For': '1.1.1.1'});
  await call({}, 'login', {email: 'um@example.test', password: PASSWORD}, 200, {'X-Forwarded-For': '2.2.2.2'});
  await call({}, 'login', {email: 'dois@example.test', password: PASSWORD}, 200, {'X-Forwarded-For': '1.1.1.1'});
  for (const p of ['/server.mjs', '/../server.mjs', '/lib/db.mjs', '/%2e%2e/package.json']) assert.equal((await fetch(base + p)).status, 404);
  for (const bad of ['null', '[]', '{', '"x"']) { const r = await fetch(base + '/api/action', {method: 'POST', headers: {Origin: base, 'Content-Type': 'application/json', Cookie: one.cookie}, body: bad}); assert.equal(r.status, 400); assert.equal((await r.json()).error, 'Pedido inválido.'); }
  const page = await fetch(base + '/'), etag = page.headers.get('etag'); assert.equal((await fetch(base + '/', {headers: {'If-None-Match': etag}})).status, 304);
  await call({}, 'health'); assert(!/Erro interno/.test(log()), log());
});

it('suporte entra, sai e suspensão derruba loja e links', async () => {
  const {call, act, shop} = app, id = (await shop(two)).id, s = await shop(two), {check} = await act(two, {type: 'open', table: s.tables[0].id}), token = (await shop(two)).checks.find(c => c.id === check).token;
  await call(root, 'platform', {type: 'enter', shop: id}); assert.equal((await shop(root)).id, id); await call(root, 'platform', {type: 'exit'});
  await call(root, 'platform', {type: 'toggle', shop: id}); await call(two, 'state', undefined, 401); await call({}, 'guest?token=' + token, undefined, 410);
  const st = await call(root, 'state'); assert.equal(st.shops.find(x => x.id === id).active, false); assert(st.platformAudit.some(x => x.shop === 'dois'));
});

it('SQLite da versão anterior entra no PostgreSQL sem perder nada, uma única vez', async () => {
  const d = await mkdtemp(join(tmpdir(), 'comanda-antigo-'));
  const old = new DatabaseSync(join(d, 'test.sqlite'));
  old.exec('CREATE TABLE shops(id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, shop TEXT REFERENCES shops(id));');
  const shop = randomUUID(), token = randomUUID(), t = randomUUID(), at = i => new Date(Date.now() - i * 3600000).toISOString();
  const line = {id: randomUUID(), productId: 'p', name: 'Boi', price: 1000, qty: 1, note: '', status: 'entregue', createdAt: at(1)};
  const checks = Array.from({length: 60}, (_, i) => ({id: randomUUID(), token: randomUUID(), table: t, name: '', openedAt: at(i), closedAt: at(i), status: 'fechada', lines: [line], payments: [{id: randomUUID(), method: 'Pix', amount: 1000, shift: 'velho', at: at(i)}]}));
  checks.push({id: randomUUID(), token, table: t, name: '', openedAt: at(0), status: 'aberta', lines: [{...line, status: 'pendente'}], payments: []});
  old.prepare('INSERT INTO shops VALUES(?,?)').run(shop, JSON.stringify({id: shop, name: 'Antiga', active: true, products: [{id: 'p', name: 'Boi', category: 'Bebidas', price: 1000, icon: '🥩', active: true}], tables: [{id: t, name: 'Mesa 1'}], checks, shifts: [], audit: [], users: [], version: 7})); old.close();
  const target = await newDatabase(), env = {SQLITE_PATH: join(d, 'test.sqlite')}; let app = await boot(target.url, env);
  try {
    assert.equal((await app.call({}, 'guest?token=' + token)).total, 1000);
    const r = await app.login('root@example.test'); await app.call(r, 'platform', {type: 'enter', shop});
    const s = await app.shop(r); assert.equal(s.checks.length, 21); assert.equal(s.products[0].kitchen, false);
    const rep = await app.call(r, 'report?periodo=7'); assert.equal(rep.closed, 60); assert.equal(rep.received, 60000);
    await app.act(r, {type: 'rename', name: 'Nome novo'}); await app.stop(); app = await boot(target.url, env);
    const again = await app.login('root@example.test'), st = await app.call(again, 'state'); assert.deepEqual(st.shops.map(x => x.name), ['Nome novo'], 'a importação só roda uma vez');
  } finally { await app.stop(); await target.drop(); await rm(d, {recursive: true, force: true}); }
});

it('banco: valores, erros, transação desfeita e conexão derrubada', async () => {
  const pool = createPool(SERVER, 3);
  const odd = 'ação 🍢 \' " \\ $1 \n'; const r = await pool.one('SELECT $1::text AS t, $2::jsonb AS j, $3::bigint AS n, $4::boolean AS b, $5::text AS v', [odd, {x: [odd]}, 1798042185000, false, null]);
  assert.deepEqual(r, {t: odd, j: {x: [odd]}, n: 1798042185000, b: false, v: null});
  const big = 'é'.repeat(700000); assert.equal((await pool.one('SELECT $1::text AS t', [big])).t, big);
  await assert.rejects(pool.query('SELECT nada'), e => e.code === '42703'); assert.equal((await pool.one('SELECT 1 AS n')).n, 1);
  await pool.query('CREATE TABLE IF NOT EXISTS teste_tx(n INT)');
  try {
    await assert.rejects(pool.transaction(async () => { await pool.query('INSERT INTO teste_tx VALUES(1)'); throw Error('para'); }), /para/);
    assert.equal((await pool.one('SELECT count(*) AS n FROM teste_tx')).n, 0);
    assert.deepEqual((await Promise.all(Array.from({length: 40}, (_, n) => pool.one('SELECT $1::int AS n', [n])))).map(x => x.n), Array.from({length: 40}, (_, n) => n));
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='id-comanda' AND pid<>pg_backend_pid() AND datname=current_database() AND state='idle'");
    await pool.transaction(() => pool.query('INSERT INTO teste_tx VALUES(2)')); assert.equal((await pool.one('SELECT count(*) AS n FROM teste_tx')).n, 1);
  } finally { await pool.query('DROP TABLE teste_tx'); pool.end(); }
  const wrong = new URL(SERVER); wrong.password = 'errada'; const bad = createPool(wrong.href, 1); await assert.rejects(bad.query('SELECT 1'), e => e.code === '28P01'); await assert.rejects(bad.query('SELECT 1'), e => e.code === '28P01');
});

it('o mesmo pedido repetido ao mesmo tempo entra uma vez só, e a loja não fica travada', async () => {
  const {act, shop} = app, s = await shop(one), {check} = await act(one, {type: 'open', table: s.tables[9].id}), op = randomUUID();
  await Promise.all(Array.from({length: 15}, () => act(one, {op, type: 'add', check, product: s.products[0].id, qty: 1})));
  assert.equal((await shop(one)).checks.find(c => c.id === check).lines.length, 1);
});

it('Super Admin: cria outro, desativa, troca senha, e loja nenhuma consegue isso', async () => {
  const {call, login} = app, email = 'novo@example.test', admins = async c => (await call(c, 'state')).admins;
  await call(one, 'admins', {type: 'create', name: 'Intruso', email: 'intruso@example.test', password: PASSWORD}, 403);
  await call(one, 'team', {type: 'create', name: 'Intruso', email: 'intruso@example.test', password: PASSWORD, role: 'super'}, 400);
  assert.equal((await call(one, 'state')).admins, undefined);
  await call(root, 'admins', {type: 'create', name: 'Novo', email, password: 'curta'}, 400);
  await call(root, 'admins', {type: 'create', name: 'Novo', email: 'um@example.test', password: PASSWORD}, 400);
  await call(root, 'admins', {type: 'create', name: 'Novo', email, password: PASSWORD});
  const second = await login(email), list = await admins(second), id = list.find(x => x.email === email).id, first = list.find(x => x.email === 'root@example.test').id;
  assert.deepEqual(Object.keys(list[0]).sort(), ['active', 'email', 'id', 'name'], 'senha não vai para a tela');
  await call(second, 'admins', {type: 'toggle', id}, 400);
  await call(root, 'admins', {type: 'toggle', id: (await app.shop(one)).users[0].id}, 400);
  await call(root, 'admins', {type: 'password', id, password: 'outra-senha-bem-grande'}); await call(second, 'state', undefined, 401);
  await call(second, 'login', {email, password: 'outra-senha-bem-grande'});
  const tries = await Promise.all([[root, id], [second, first]].map(([c, id]) => fetch(app.base + '/api/admins', {method: 'POST', headers: {Origin: app.base, 'Content-Type': 'application/json', Cookie: c.cookie}, body: JSON.stringify({type: 'toggle', id})}).then(r => r.status)));
  assert.equal(tries.filter(x => x === 200).length, 1, 'os dois não podem se desativar juntos');
  const left = tries[0] === 200 ? root : second, st = await call(left, 'state');
  assert.equal(st.admins.filter(x => x.active).length, 1); assert(st.platformAudit.some(x => x.action === 'super_criado' && x.details === 'Novo'));
  if (left === second) { await call(second, 'admins', {type: 'toggle', id: first}); root = await login('root@example.test'); }
});

it('fotos: sobe, aparece para o cliente, troca apaga a antiga e uma loja não usa a da outra', async () => {
  const {call, act, shop, base, login} = app, jpeg = n => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, n), Buffer.from([0, 39, 92, 255])]);
  const send = async (c, body, type = 'image/jpeg', origin = base) => { const r = await fetch(base + '/api/photo', {method: 'POST', headers: {Origin: origin, 'Content-Type': type, Cookie: c.cookie || ''}, body}); return {status: r.status, ...await r.json()}; };
  assert.equal((await send({}, jpeg(1))).status, 401); assert.equal((await send(await login('attendant@example.test'), jpeg(1))).status, 403); assert.equal((await send(one, jpeg(1), 'image/jpeg', 'https://outro.test')).status, 403);
  assert.equal((await send(one, Buffer.from('<svg onload=alert(1)>'.repeat(20)), 'image/svg+xml')).status, 415); assert.equal((await send(one, Buffer.alloc(1600000, 1))).status, 400);
  const first = (await send(one, jpeg(1))).photo, s = await shop(one), p = s.products[0], save = (c, photo, status) => act(c, {type: 'product', id: p.id, name: p.name, category: p.category, price: p.price, icon: p.icon, photo}, status);
  await save(one, first); const photo = (id, c = one, token = '') => fetch(base + '/foto/' + id + (token ? '?token=' + token : ''), {headers: {Cookie: c.cookie || ''}});
  assert.equal((await photo(first, {})).status, 404); let r = await photo(first); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.match(r.headers.get('cache-control'), /no-store/); assert(Buffer.from(await r.arrayBuffer()).equals(jpeg(1)), 'bytes iguais aos enviados');
  await act(one, {type: 'product', id: p.id, name: p.name, category: p.category, price: p.price}); assert.equal((await shop(one)).products[0].photo, first, 'editar sem mexer na foto não apaga');
  const other = await login('root@example.test'); await call(other, 'platform', {type: 'create', shop: 'tres', name: 'Dono', email: 'tres@example.test', password: PASSWORD}); const three = await login('tres@example.test'), q = (await shop(three)).products[0];
  await act(three, {type: 'product', id: q.id, name: q.name, category: q.category, price: q.price, photo: first}, 400); await act(one, {type: 'product', id: p.id, name: p.name, category: p.category, price: p.price, photo: 'data:image/png;base64,AAAA'}, 400);
  const at = await shop(one), {check} = await act(one, {type: 'open', table: at.tables.find(t => !at.checks.some(c => c.status === 'aberta' && c.table === t.id)).id}), c = (await shop(one)).checks.find(c => c.id === check);
  await act(one, {type: 'add', check, product: p.id, qty: 1}); assert.equal((await call({}, 'guest?token=' + c.token)).lines[0].photo, first);
  assert.equal((await photo(first, three)).status, 404); assert.equal((await photo(first, {}, c.token)).status, 200); assert.equal((await photo(first, {}, randomUUID())).status, 404);
  const second = (await send(one, jpeg(2))).photo; await save(one, second); assert.equal((await photo(first)).status, 404); assert.equal((await photo(second)).status, 200); assert.equal((await photo(second, {}, c.token)).status, 200);
  await save(one, ''); assert.equal((await photo(second)).status, 404); assert.equal((await photo(randomUUID())).status, 404);
});

it('delivery: pedido com taxa do bairro, link no WhatsApp, cozinha sem endereço, saída, entrega e fechamento', async () => {
  const {act, shop, call, login} = app; evo.sent.length = 0;
  for (const role of ['attendant', 'kitchen', 'cashier']) await call(one, 'team', {type: 'create', name: role + ' do delivery', email: 'entrega-' + role + '@example.test', password: PASSWORD, role});
  const attendant = await login('entrega-attendant@example.test'), kitchen = await login('entrega-kitchen@example.test'), cashier = await login('entrega-cashier@example.test');
  await act(attendant, {type: 'zone', name: 'Centro', fee: 600}, 400);
  await act(one, {type: 'zone', name: 'Centro', fee: 600}); await act(one, {type: 'courier', name: 'Marcos'});
  let s = await shop(attendant); assert.equal(s.zones[0].fee, 600); assert.equal(s.couriers[0].name, 'Marcos');
  const {check} = await act(attendant, {type: 'deliveryOpen', name: 'Rita Alves', phone: '(31) 96666-1111', street: 'Rua Um', number: '10', district: 'centro', payMethod: 'Pix'});
  const m = await until(() => evo.sent[0], 'mensagem do delivery não saiu');
  assert.match(m.text, /^Olá, Rita! Aqui é um\. Recebemos seu pedido: Delivery nº \d+/); const token = m.text.match(/https?:\S+/)[0].split('/').pop();
  await act(attendant, {type: 'add', check, items: [{product: s.products[0].id, qty: 1}]});
  let guest = await call({}, 'guest?token=' + token); assert.equal(guest.kind, 'delivery'); assert.equal(guest.step, 'recebido'); assert.equal(guest.total, 1800);
  assert(!/Rita|Rua Um|96666/.test(JSON.stringify(guest)), 'página pública sem dados pessoais');
  const forKitchen = await shop(kitchen); assert(!/Rita|Rua Um|96666/.test(JSON.stringify(forKitchen)), 'cozinha não recebe endereço nem telefone');
  const line = forKitchen.checks.find(c => c.id === check).lines[0].id;
  for (const status of ['preparando', 'pronto']) await act(kitchen, {type: 'stage', check, line, status});
  await act(kitchen, {type: 'stage', check, line, status: 'entregue'}, 400);
  await act(attendant, {type: 'dispatch', check}, 400);
  await act(attendant, {type: 'dispatch', check, courier: (await shop(one)).couriers[0].id});
  guest = await call({}, 'guest?token=' + token); assert.equal(guest.step, 'saiu');
  await act(attendant, {type: 'deliveryDone', check});
  await act(cashier, {type: 'pay', check, method: 'Pix', amount: 1800, due: 1800}); await act(cashier, {type: 'close', check});
  await call({}, 'guest?token=' + token, undefined, 410);
  s = await shop(one); const done = s.checks.find(c => c.id === check);
  assert.equal(done.status, 'fechada'); assert.equal(done.courierName, 'Marcos'); assert.equal(done.address.street, 'Rua Um', 'o dono ainda vê o endereço nas últimas fechadas');
  assert.equal((await shop(cashier)).checks.find(c => c.id === check).address.street, undefined, 'para a equipe, pedido encerrado fica só com o bairro');
});

it('pedido pelo link: cliente pede sem login, equipe aceita, e o link não serve para outra comanda', async () => {
  const {base, act, shop, call} = app;
  let s = await shop(one); const table = s.tables.find(t => !s.checks.some(c => c.status === 'aberta' && c.table === t.id));
  const {check} = await act(one, {type: 'open', table: table.id});
  s = await shop(one); const c = s.checks.find(x => x.id === check), product = s.products[0].id;
  const order = (body, status = 200, headers = {}) => call({}, 'guest/order', body, status, headers);
  await order({token: c.token, items: [{product, qty: 1}]}, 403, {Origin: 'https://outro.example'});
  await order({token: '00000000-0000-4000-8000-000000000000', items: [{product, qty: 1}]}, 404);
  await order({token: c.token, items: [{product: 'nao-existe', qty: 1}]}, 400);
  const op = randomUUID();
  await order({token: c.token, op, items: [{product, qty: 2, note: 'Sem sal'}]}); await order({token: c.token, op, items: [{product, qty: 2}]});
  const guest = await call({}, 'guest?token=' + c.token); assert.equal(guest.requests.length, 1, 'pedido repetido entra uma vez só'); assert(guest.menu.length > 0);
  s = await shop(one); const r = s.checks.find(x => x.id === check).requests[0]; assert.equal(r.lines[0].note, 'Sem sal');
  await act(one, {type: 'requestAccept', check, request: r.id});
  assert.equal((await call({}, 'guest?token=' + c.token)).total, 2400);
  await act(one, {type: 'pay', check, method: 'Pix', amount: 2400}); await act(one, {type: 'cancelLine', check, line: (await shop(one)).checks.find(x => x.id === check).lines[0].id, reason: 'teste'}, 400);
  for (const l of (await shop(one)).checks.find(x => x.id === check).lines) for (const status of ['preparando', 'pronto', 'entregue']) await act(one, {type: 'stage', check, line: l.id, status});
  await act(one, {type: 'close', check});
  await order({token: c.token, items: [{product, qty: 1}]}, 410);
  assert(base);
});


it('segurança: mesmo op em duas empresas não revela nem impede operações; foto exige sessão ou link ativo', async () => {
  const db = await newDatabase(); let local;
  try {
    local = await boot(db.url, {TRUST_PROXY_IPS: ''});
    const {call, login, shop, act, base} = local, root = await login('root@example.test');
    for (const name of ['alfa', 'beta']) await call(root, 'platform', {type: 'create', shop: name, name: 'Dono', email: name + '@example.test', password: PASSWORD});
    const a = await login('alfa@example.test'), b = await login('beta@example.test'), sa = await shop(a), sb = await shop(b), op = randomUUID();
    const ca = await act(a, {type: 'open', table: sa.tables[0].id, op});
    const cb = await act(b, {type: 'open', table: sb.tables[0].id, op});
    assert.notEqual(ca.check, cb.check);
    assert.equal((await act(a, {type: 'open', table: sa.tables[0].id, op})).check, ca.check);
    assert.equal((await shop(a)).checks.length, 1);
    await call({}, 'login', {email: 'alfa@example.test', password: PASSWORD}, 200);
    for (let i = 0; i < 10; i++) await call({}, 'login', {email: 'alfa@example.test', password: 'errada'}, 401, {'X-Forwarded-For': '203.0.113.' + (i + 1)});
    await call({}, 'login', {email: 'alfa@example.test', password: PASSWORD}, 429, {'X-Forwarded-For': '203.0.113.99'});
    const payload = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 1)]);
    let r = await fetch(base + '/api/photo', {method: 'POST', headers: {Origin: base, 'Content-Type': 'image/jpeg', Cookie: a.cookie}, body: payload});
    assert.equal(r.status, 200); const {photo} = await r.json(), p = sa.products[0];
    await act(a, {type: 'product', id: p.id, name: p.name, category: p.category, price: p.price, photo});
    const token = (await shop(a)).checks[0].token, other = (await shop(b)).checks[0].token;
    const read = (c, tok) => fetch(base + '/foto/' + photo + (tok ? '?token=' + tok : ''), {headers: {Cookie: c?.cookie || ''}});
    assert.equal((await read(a)).status, 200); assert.equal((await read(b)).status, 404);
    assert.equal((await read(null, other)).status, 404); assert.equal((await read(null, token)).status, 200);
    await act(a, {type: 'discard', check: ca.check}); assert.equal((await read(null, token)).status, 404);
  } finally { await local?.stop(); await db.drop(); }
});
