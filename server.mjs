import http from 'node:http';
import {randomBytes, scrypt as scryptCb, timingSafeEqual, createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {gzipSync} from 'node:zlib';
import {readdirSync, readFileSync} from 'node:fs';
import {extname, join} from 'node:path';
import {newShop, apply, guestView, shopView, report, period, can, uid, Aviso} from './public/core.mjs';
import {insights, previous} from './public/bi.mjs';
import {query, one, tx, init, end, getShop, insertShop, saveShop, syncLink, checksSince, previousOp, recordOp, cleanup, imageType, addPhoto, getPhoto, hasPhoto, countPhotos, dropPhoto} from './lib/db.mjs';
import * as live from './lib/live.mjs';
import * as wa from './lib/whatsapp.mjs';
import {canonicalOrigin, trustedProxyIps, clientIp, createLimiter, uuid, mediaType} from './lib/security.mjs';

const scrypt = promisify(scryptCb);
const insecure = process.env.SECURE_COOKIE === 'false';
const publicOrigin = canonicalOrigin(process.env.PUBLIC_ORIGIN, insecure);
const trustedProxies = trustedProxyIps(process.env.TRUST_PROXY_IPS);
const HOURS12 = 12 * 3600000;

/* ---------- Senhas, usuários e sessões ---------- */
const sha = s => createHash('sha256').update(s).digest('hex');
const makePassword = async p => { const salt = randomBytes(16).toString('hex'); return salt + ':' + (await scrypt(p, salt, 64)).toString('hex'); };
const checkPassword = async (p, stored) => { const [salt, value] = String(stored).split(':'); const expected = Buffer.from(value || '', 'hex'), got = await scrypt(p, salt, 64); return expected.length === got.length && timingSafeEqual(got, expected); };
const nobody = await makePassword(randomBytes(16).toString('hex'));
const email = x => String(x || '').trim().toLowerCase().slice(0, 200);
const goodPassword = p => { if (typeof p !== 'string' || p.length < 12 || p.length > 200) throw new Aviso('A senha precisa ter pelo menos 12 caracteres.'); return p; };
/** Valida e calcula o hash fora da transação; devolve a função que grava dentro dela. */
async function newUser(a, role) {
  const mail = email(a.email), name = String(a.name || '').trim().slice(0, 100);
  if (!name) throw new Aviso('Informe o nome.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Aviso('Informe um e-mail válido.');
  const password = await makePassword(goodPassword(a.password));
  return async shop => { const added = await query('INSERT INTO comanda.users(id,email,name,password,role,shop) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(email) DO NOTHING RETURNING id', [uid(), mail, name, password, role, shop]); if (!added.length) throw new Aviso('Este e-mail já está cadastrado.'); };
}
await init();
if (!await one("SELECT 1 FROM comanda.users WHERE role='super' LIMIT 1")) {
  const {ROOT_EMAIL, ROOT_PASSWORD} = process.env;
  if (!ROOT_EMAIL || !ROOT_PASSWORD || ROOT_PASSWORD.startsWith('CHANGE_TO')) throw Error('Configure ROOT_EMAIL e uma ROOT_PASSWORD própria antes de iniciar.');
  await (await newUser({email: ROOT_EMAIL, password: ROOT_PASSWORD, name: 'ID System'}, 'super'))(null);
}
const cookie = (res, value, seconds) => res.setHeader('Set-Cookie', 'sid=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + seconds + (insecure ? '' : '; Secure'));
const findSession = token => one('SELECT u.id,u.email,u.name,u.role,u.shop,s.token,s.support FROM comanda.sessions s JOIN comanda.users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires>$2 AND u.active', [token, Date.now()]);
const session = async req => { const raw = req.headers.cookie?.match(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/)?.[1]; return raw ? findSession(sha(raw)) : null; };
const isRoot = u => u.role === 'super';
const shopOf = u => isRoot(u) ? u.support : u.shop;
const roleOf = u => isRoot(u) ? 'owner' : u.role;
const actorOf = u => isRoot(u) ? u.name + ' (suporte)' : u.name;
const audit = (u, action, shop, details) => query('INSERT INTO comanda.platform_audit(id,actor,action,shop,at,details) VALUES($1,$2,$3,$4,$5,$6)', [uid(), u.id, action, shop || null, new Date().toISOString(), details || null]);
const shopAudit = (s, u, type, details) => s.audit.unshift({id: uid(), at: new Date().toISOString(), actor: actorOf(u), type, details});

/* ---------- Limite de tentativas de login ---------- */
const attempts = createLimiter();
let authInFlight = 0;
const authLog = result => console.info(JSON.stringify({event: 'auth.login', result, at: new Date().toISOString()}));

/* ---------- Respostas e arquivos ---------- */
const reply = (res, status, obj) => { res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}); res.end(JSON.stringify(obj)); };
async function bytes(req, limit, message) {
  const chunks = []; let size = 0;
  // Um pouco acima do limite, lê até o fim sem guardar, para a resposta chegar inteira; muito acima, corta.
  for await (const c of req) { size += c.length; if (size <= limit) chunks.push(c); else if (size > limit * 10) break; }
  if (size > limit) throw new Aviso(message);
  return Buffer.concat(chunks);
}
async function body(req) {
  const raw = (await bytes(req, 65536, 'Pedido grande demais.')).toString() || '{}';
  if (raw.includes('\\u0000')) throw new Aviso('Pedido inválido.'); // o PostgreSQL não guarda esse caractere
  let parsed; try { parsed = JSON.parse(raw); } catch { throw new Aviso('Pedido inválido.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Aviso('Pedido inválido.');
  return parsed;
}
const mime = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json'};
const publicDir = join(import.meta.dirname, 'public');
const files = new Map(readdirSync(publicDir).filter(f => mime[extname(f)]).map(f => { const data = readFileSync(join(publicDir, f)), type = mime[extname(f)]; return ['/' + f, {data, type, gzip: /text|json|svg/.test(type) ? gzipSync(data) : null, etag: '"' + sha(data).slice(0, 20) + '"'}]; }));
const index = files.get('/index.html');
const guestHtml = Buffer.from(index.data.toString().replace('<title>', '<meta name="robots" content="noindex"><meta property="og:title" content="Sua comanda"><meta property="og:description" content="Acompanhe seus pedidos e o valor da conta em tempo real."><title>'));
const guestIndex = {...index, data: guestHtml, gzip: gzipSync(guestHtml), etag: '"' + sha(guestHtml).slice(0, 20) + '"'};
function sendFile(req, res, f) {
  const headers = {'Content-Type': f.type, 'Cache-Control': 'no-cache', ETag: f.etag, Vary: 'Accept-Encoding'};
  if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, headers); return res.end(); }
  const zip = f.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] || ''), data = zip ? f.gzip : f.data;
  res.writeHead(200, {...headers, 'Content-Length': data.length, ...(zip ? {'Content-Encoding': 'gzip'} : {})});
  res.end(req.method === 'HEAD' ? undefined : data);
}

/* ---------- Dados para a tela ---------- */
const weeks = new Map();
async function weekOf(s) {
  const [from, to] = period('7'), key = s.version + to, hit = weeks.get(s.id);
  if (hit?.key === key) return hit.value;
  const value = report(await checksSince(s, from), from, to);
  weeks.set(s.id, {key, value});
  return value;
}
const reports = new Map();
/** Relatório completo. Vale por um minuto enquanto nada mudar na loja, para vários aparelhos não refazerem a mesma conta. */
async function reportOf(s, kind) {
  const id = s.id + kind, key = s.version + ' ' + Math.floor(Date.now() / 60000), hit = reports.get(id);
  if (hit?.key === key) return hit.value;
  const since = [previous(kind)[0], period('30')[0]].sort()[0], value = insights(s, await checksSince(s, since), kind);
  if (reports.size > 200) reports.clear();
  reports.set(id, {key, value});
  return value;
}
async function state(u) {
  const id = shopOf(u), me = {id: u.id, name: u.name, email: u.email, role: u.role, support: u.support};
  if (!id && !isRoot(u)) throw new Aviso('Estabelecimento inválido. Fale com o suporte.');
  if (!id) return {me,
    shops: await query("SELECT s.id, s.data->>'name' AS name, (s.data->>'active')::boolean AS active, (SELECT count(*) FROM comanda.users WHERE shop=s.id AND active) AS users FROM comanda.shops s ORDER BY lower(s.data->>'name')"),
    admins: await query("SELECT id,name,email,active FROM comanda.users WHERE role='super' ORDER BY active DESC, lower(name)"),
    platformAudit: await query("SELECT a.action,a.at,a.details,u.name AS actor,s.data->>'name' AS shop FROM comanda.platform_audit a LEFT JOIN comanda.shops s ON s.id=a.shop LEFT JOIN comanda.users u ON u.id=a.actor ORDER BY a.at DESC LIMIT 100")};
  const s = await getShop(id), role = roleOf(u);
  if (!s || !s.active) throw new Aviso('Estabelecimento suspenso. Fale com o suporte.');
  if (role === 'owner') s.users = await query('SELECT id,name,email,role,active FROM comanda.users WHERE shop=$1 ORDER BY active DESC, lower(name)', [id]);
  const shop = shopView(s, role);
  if (role !== 'kitchen') { const messages = await wa.lastMessages(id); for (const c of shop.checks) if (c.status === 'aberta') c.wa = messages[c.id] || null; }
  if (role === 'owner') shop.week = await weekOf(s);
  return {me, shop, whatsapp: wa.configured};
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if (!insecure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  try {
    const target = new URL('http://local' + (req.url.startsWith('/') ? req.url.replace(/^\/+/, '/') : '/')), p = target.pathname, get = req.method === 'GET';
    if (!p.startsWith('/api/')) {
      if (!get && req.method !== 'HEAD') return reply(res, 405, {error: 'Método inválido.'});
      if (/^\/c\/[-a-f0-9]{36}$/.test(p)) return sendFile(req, res, guestIndex);
      const photo = p.match(/^\/foto\/([-a-f0-9]{36})$/)?.[1];
      if (uuid(photo)) {
        // O cardápio do cliente só pode abrir imagens presentes na sua própria comanda, enquanto o link está ativo.
        const guestToken = target.searchParams.get('token');
        let photoShop;
        if (uuid(guestToken)) {
          const link = await one('SELECT shop,check_id,open FROM comanda.links WHERE token=$1', [guestToken]);
          const s = link?.open ? await getShop(link.shop) : null, view = s ? guestView(s, guestToken) : null;
          if (view && [...view.lines, ...view.menu].some(x => x.photo === photo)) photoShop = link.shop;
        } else {
          const viewer = await session(req);
          if (viewer && roleOf(viewer) !== 'kitchen') photoShop = shopOf(viewer);
        }
        const f = photoShop && await getPhoto(photo, photoShop);
        if (!f) return reply(res, 404, {error: 'Foto não encontrada.'});
        res.writeHead(200, {'Content-Type': f.type, 'Content-Length': f.data.length, 'Cache-Control': 'private, no-store'});
        return res.end(req.method === 'HEAD' ? undefined : f.data);
      }
      const f = files.get(p === '/' ? '/index.html' : p);
      return f ? sendFile(req, res, f) : reply(res, 404, {error: 'Não encontrado.'});
    }
    if (p === '/api/health' && get) { await one('SELECT 1'); return reply(res, 200, {ok: true}); }
    if (p === '/api/mode' && get) return reply(res, 200, {mode: 'production'});

    /* Cliente, pelo link da comanda */
    if ((p === '/api/guest' || p === '/api/guest/events') && get) {
      const token = target.searchParams.get('token') || '';
      const link = uuid(token) ? await one('SELECT shop,check_id,open FROM comanda.links WHERE token=$1', [token]) : null;
      if (!link) return reply(res, 404, {error: 'Link inválido.'});
      const s = link.open ? await getShop(link.shop) : null, view = s ? guestView(s, token) : null;
      if (!view) return reply(res, 410, {error: 'Comanda encerrada.'});
      if (p === '/api/guest') return reply(res, 200, view);
      const valid = async () => !!await one("SELECT 1 FROM comanda.links l JOIN comanda.shops s ON s.id=l.shop WHERE l.token=$1 AND l.open AND (s.data->>'active')::boolean", [token]);
      if (!live.joinGuest(link.shop, link.check_id, res, valid)) return reply(res, 429, {error: 'Muitas telas abertas neste link.'});
      return;
    }

    if (req.method === 'POST') {
      const expected = publicOrigin || (insecure ? 'http' : 'https') + '://' + req.headers.host;
      if (req.headers.origin !== expected) return reply(res, 403, {error: 'Endereço não autorizado. Confira PUBLIC_ORIGIN.'});
      if (!(p === '/api/photo' ? ['image/jpeg', 'image/png', 'image/webp'].includes(mediaType(req.headers['content-type'])) : mediaType(req.headers['content-type']) === 'application/json')) return reply(res, 415, {error: 'Pedido inválido.'});
    }
    /* Cliente pede pelo link: sem login, só com o link válido da comanda aberta. */
    if (p === '/api/guest/order' && req.method === 'POST') {
      const a = await body(req), token = uuid(a.token) ? a.token : '', ip = clientIp(req, trustedProxies);
      if (!attempts.reserve([['pedido ' + ip, 40], ...(token ? [['link ' + token, 12]] : [])])) return reply(res, 429, {error: 'Muitos pedidos seguidos. Aguarde alguns minutos ou chame alguém da equipe.'});
      const link = token ? await one('SELECT shop,check_id,open FROM comanda.links WHERE token=$1', [token]) : null;
      if (!link) return reply(res, 404, {error: 'Link inválido.'});
      if (!link.open) return reply(res, 410, {error: 'Comanda encerrada.'});
      await tx(async () => {
        const s = await getShop(link.shop, true), c = s?.checks.find(c => c.id === link.check_id && c.token === token && c.status === 'aberta');
        if (!c || !s.active) throw new Aviso('Esta comanda não está mais aberta.');
        const scope = [s.id, 'guest', c.id];
        if (await previousOp(scope, a.op)) return;
        apply(s, {type: 'guestOrder', check: c.id, items: a.items}, 'guest', 'Cliente pelo link');
        await saveShop(s); await recordOp(scope, a.op, c.id);
      });
      live.publish(link.shop, link.check_id);
      return reply(res, 200, {ok: true});
    }
    if (p === '/api/login' && req.method === 'POST') {
      const a = await body(req), mail = email(a.email), ip = clientIp(req, trustedProxies), byIp = 'ip ' + ip, byUser = 'usuario ' + ip + ' ' + mail, byAccount = 'conta ' + mail;
      if (authInFlight >= 8 || !attempts.reserve([[byIp, 60], [byUser, 10], [byAccount, 40]])) {
        authLog('limitado'); return reply(res, 429, {error: 'Muitas tentativas. Aguarde 10 minutos.'});
      }
      authInFlight++;
      try {
        const u = await one('SELECT * FROM comanda.users WHERE email=$1 AND active', [mail]);
        const ok = await checkPassword(typeof a.password === 'string' ? a.password.slice(0, 200) : '', u?.password || nobody);
        if (!u || !ok) { authLog('rejeitado'); return reply(res, 401, {error: 'E-mail ou senha incorretos.'}); }
        if (u.shop && !(await getShop(u.shop))?.active) return reply(res, 403, {error: 'Estabelecimento suspenso. Fale com o suporte.'});
        // Confere se a conta/senha continuam válidas após o cálculo de scrypt.
        const token = randomBytes(32).toString('hex');
        const created = await tx(async () => {
          if (u.shop && !(await getShop(u.shop, true))?.active) return false;
          if (!await one('SELECT 1 FROM comanda.users WHERE id=$1 AND active AND password=$2 FOR SHARE', [u.id, u.password])) return false;
          await query('INSERT INTO comanda.sessions(token,user_id,expires,support) VALUES($1,$2,$3,NULL)', [sha(token), u.id, Date.now() + HOURS12]);
          return true;
        });
        if (!created) { authLog('rejeitado'); return reply(res, 401, {error: 'E-mail ou senha incorretos.'}); }
        attempts.clear(byUser); attempts.clear(byAccount);
        authLog('aceito');
        cookie(res, token, HOURS12 / 1000);
        return reply(res, 200, {ok: true});
      } finally { authInFlight--; }
    }

    const u = await session(req);
    if (!u) return reply(res, 401, {error: 'Entre na sua conta.'});
    const shopId = shopOf(u), role = roleOf(u);
    const ownShop = async lock => { const s = shopId && await getShop(shopId, lock); if (!s) throw new Aviso('Selecione um estabelecimento.'); if (!s.active) throw new Aviso('Estabelecimento suspenso.'); return s; };
    if (get) {
      if (p === '/api/state') return reply(res, 200, await state(u));
      if (p === '/api/events' && shopId) {
        await ownShop();
        if (!live.joinStaff(shopId, u.token, res, async () => { const x = await findSession(u.token); return !!x && shopOf(x) === shopId && !!(await getShop(shopId))?.active; })) return reply(res, 429, {error: 'Muitas telas abertas. Feche uma aba e tente novamente.'});
        return;
      }
      if (p === '/api/report') {
        if (!['owner', 'cashier'].includes(role)) return reply(res, 403, {error: 'Sem permissão.'});
        const kind = target.searchParams.get('periodo');
        return reply(res, 200, await reportOf(await ownShop(), ['hoje', '7', 'mes', '30', '90'].includes(kind) ? kind : '7'));
      }
      if (p === '/api/whatsapp') { if (role !== 'owner') return reply(res, 403, {error: 'Sem permissão.'}); await ownShop(); return reply(res, 200, await wa.connection(shopId)); }
      return reply(res, 404, {error: 'Não encontrado.'});
    }
    if (req.method !== 'POST') return reply(res, 405, {error: 'Método inválido.'});
    if (p === '/api/photo') {
      if (!can(role, 'product')) return reply(res, 403, {error: 'Sem permissão.'});
      await ownShop();
      const data = await bytes(req, 1500000, 'Foto grande demais. Escolha outra.'), type = imageType(data);
      if (!type || type !== mediaType(req.headers['content-type'])) throw new Aviso('Formato não aceito. Use uma foto em JPG, PNG ou WebP.');
      const id = uid();
      await tx(async () => { await ownShop(true); if (await countPhotos(shopId) >= 1000) throw new Aviso('Limite de fotos da loja atingido.'); await addPhoto(id, shopId, type, data); });
      return reply(res, 200, {photo: id});
    }
    const a = await body(req);

    if (p === '/api/logout') {
      await tx(async () => { if (u.support) await audit(u, 'saida_suporte', u.support); await query('DELETE FROM comanda.sessions WHERE token=$1', [u.token]); });
      cookie(res, '', 0); return reply(res, 200, {ok: true});
    }
    if (p === '/api/password') {
      const key = 'senha ' + u.id;
      if (!attempts.reserve([[key, 10]])) return reply(res, 429, {error: 'Muitas tentativas. Aguarde 10 minutos.'});
      if (typeof a.old !== 'string' || a.old.length > 200 || !await checkPassword(a.old, (await one('SELECT password FROM comanda.users WHERE id=$1', [u.id])).password)) { throw new Aviso('A senha atual não confere.'); }
      const password = await makePassword(goodPassword(a.password));
      await tx(async () => { await query('UPDATE comanda.users SET password=$1 WHERE id=$2', [password, u.id]); await query('DELETE FROM comanda.sessions WHERE user_id=$1 AND token<>$2', [u.id, u.token]); await audit(u, 'senha_propria_alterada', u.shop); });
      attempts.clear(key);
      return reply(res, 200, {ok: true});
    }
    if (p === '/api/platform') {
      if (!isRoot(u)) return reply(res, 403, {error: 'Sem permissão.'});
      const target = async () => { const s = await getShop(String(a.shop), true); if (!s) throw new Aviso('Estabelecimento não encontrado.'); return s; };
      const enter = async shop => { if (u.support) await audit(u, 'saida_suporte', u.support); await query('UPDATE comanda.sessions SET support=$1 WHERE token=$2', [shop, u.token]); };
      if (a.type === 'create') {
        const name = String(a.shop || '').trim().slice(0, 100); if (!name) throw new Aviso('Informe o nome da empresa.');
        const save = await newUser(a, 'owner'), s = newShop(name);
        await tx(async () => { await insertShop(s); await save(s.id); await audit(u, 'empresa_criada', s.id); });
      } else if (a.type === 'toggle') {
        const s = await tx(async () => { const s = await target(); s.active = !s.active; s.version++; await saveShop(s); if (!s.active) await query('DELETE FROM comanda.sessions WHERE user_id IN (SELECT id FROM comanda.users WHERE shop=$1)', [s.id]); await audit(u, s.active ? 'empresa_ativada' : 'empresa_suspensa', s.id); return s; });
        live.publish(s.id, '*');
      } else if (a.type === 'enter') await tx(async () => { const s = await target(); if (!s.active) throw new Aviso('Ative a empresa antes de entrar.'); await enter(s.id); await audit(u, 'entrada_suporte', s.id); });
      else if (a.type === 'exit') await tx(() => enter(null));
      else throw new Aviso('Operação inválida.');
      return reply(res, 200, {ok: true});
    }
    if (p === '/api/admins') {
      if (!isRoot(u)) return reply(res, 403, {error: 'Sem permissão.'});
      const change = fn => tx(async () => {
        // Um por vez, conferindo quem pede: dois Super Admins não conseguem desativar um ao outro ao mesmo tempo.
        await query('SELECT pg_advisory_xact_lock(727002)');
        if (!await one("SELECT 1 FROM comanda.users WHERE id=$1 AND role='super' AND active", [u.id])) throw new Aviso('Seu acesso foi desativado.');
        await fn();
      });
      const other = async () => { const m = await one("SELECT * FROM comanda.users WHERE id=$1 AND role='super'", [String(a.id)]); if (!m) throw new Aviso('Super Admin não encontrado.'); return m; };
      if (a.type === 'create') { const save = await newUser(a, 'super'); await change(async () => { await save(null); await audit(u, 'super_criado', null, String(a.name).trim().slice(0, 100)); }); }
      else if (a.type === 'toggle') await change(async () => {
        const m = await other(); if (m.id === u.id) throw new Aviso('Você não pode desativar o próprio acesso.');
        await query('UPDATE comanda.users SET active=$1 WHERE id=$2', [!m.active, m.id]); await query('DELETE FROM comanda.sessions WHERE user_id=$1', [m.id]);
        await audit(u, m.active ? 'super_desativado' : 'super_ativado', null, m.name);
      });
      else if (a.type === 'password') { const password = await makePassword(goodPassword(a.password)); await change(async () => {
        const m = await other(); if (m.id === u.id) throw new Aviso('Para a sua conta, use “Alterar senha”.');
        await query('UPDATE comanda.users SET password=$1 WHERE id=$2', [password, m.id]); await query('DELETE FROM comanda.sessions WHERE user_id=$1', [m.id]); await audit(u, 'super_senha', null, m.name);
      }); }
      else throw new Aviso('Operação inválida.');
      return reply(res, 200, {ok: true});
    }
    if (p === '/api/team') {
      if (role !== 'owner' || !shopId) return reply(res, 403, {error: 'Sem permissão.'});
      const type = a.type || 'create';
      const member = async () => { const m = await one('SELECT * FROM comanda.users WHERE id=$1 AND shop=$2', [String(a.id), shopId]); if (!m) throw new Aviso('Usuário não encontrado.'); return m; };
      if (type === 'create') {
        if (!['attendant', 'kitchen', 'cashier', 'owner'].includes(a.role)) throw new Aviso('Escolha a função.');
        const save = await newUser(a, a.role);
        await tx(async () => { const s = await ownShop(true); await save(shopId); shopAudit(s, u, 'usuario_criado', String(a.name).trim().slice(0, 100)); await saveShop(s); });
      } else if (type === 'toggle') await tx(async () => {
        const s = await ownShop(true), m = await member();
        if (m.id === u.id) throw new Aviso('Você não pode desativar o próprio acesso.');
        if (m.active && m.role === 'owner' && (await one("SELECT count(*) AS n FROM comanda.users WHERE shop=$1 AND role='owner' AND active", [shopId])).n < 2) throw new Aviso('A loja precisa de pelo menos um administrador ativo.');
        await query('UPDATE comanda.users SET active=$1 WHERE id=$2', [!m.active, m.id]); await query('DELETE FROM comanda.sessions WHERE user_id=$1', [m.id]);
        shopAudit(s, u, m.active ? 'usuario_desativado' : 'usuario_ativado', m.name); await saveShop(s);
      });
      else if (type === 'password') {
        const password = await makePassword(goodPassword(a.password));
        await tx(async () => { const s = await ownShop(true), m = await member(); if (m.id === u.id) throw new Aviso('Para a sua conta, use “Alterar senha”.'); await query('UPDATE comanda.users SET password=$1 WHERE id=$2', [password, m.id]); await query('DELETE FROM comanda.sessions WHERE user_id=$1', [m.id]); shopAudit(s, u, 'senha_redefinida', m.name); await saveShop(s); });
      } else throw new Aviso('Operação inválida.');
      if (isRoot(u)) await audit(u, 'equipe_alterada', shopId);
      live.publish(shopId);
      return reply(res, 200, {ok: true});
    }
    if (p === '/api/whatsapp') {
      await ownShop();
      if (a.type === 'resend') {
        if (!can(role, 'contact')) return reply(res, 403, {error: 'Sem permissão.'});
        await tx(async () => {
          const s = await getShop(shopId, true), c = s.checks.find(c => c.id === a.check && c.status === 'aberta');
          if (!c) throw new Aviso('Esta comanda já foi fechada.');
          if (!c.phone) throw new Aviso('Coloque o WhatsApp do cliente primeiro.');
          if (!wa.configured) throw new Aviso('O envio automático ainda não foi configurado.');
          const last = (await wa.lastMessages(shopId))[c.id];
          if (last && ['fila', 'enviando', 'enviado'].includes(last.status) && last.phone === c.phone && Date.now() - last.at < 30000) throw new Aviso('Acabou de ser enviado. Aguarde um pouco para reenviar.');
          await wa.enqueue(s, c, req.headers.origin);
        });
        wa.pump(); live.publish(shopId);
        return reply(res, 200, {ok: true});
      }
      if (role !== 'owner') return reply(res, 403, {error: 'Sem permissão.'});
      if (a.type === 'connect') return reply(res, 200, await wa.connect(shopId));
      if (a.type === 'disconnect') { await wa.disconnect(shopId); return reply(res, 200, {ok: true}); }
      throw new Aviso('Operação inválida.');
    }
    if (p === '/api/action') {
      const done = await tx(async () => {
        const s = await ownShop(true), scope = [s.id, 'staff', u.id];
        if (!can(role, a.type)) throw new Aviso('Seu perfil não tem permissão para esta operação.');
        const repeated = await previousOp(scope, a.op);
        if (repeated) return {check: repeated.check_id};
        const before = s.checks.find(c => c.id === a.check), token = before?.token, oldPhoto = a.type === 'product' && s.products.find(p => p.id === a.id)?.photo;
        if (a.type === 'product' && a.photo && !await hasPhoto(String(a.photo), shopId)) throw new Aviso('A foto não foi recebida. Escolha de novo.');
        apply(s, a, role, actorOf(u));
        if (oldPhoto && s.products.find(p => p.id === a.id).photo !== oldPhoto) await dropPhoto(oldPhoto, shopId);
        const c = s.checks.find(c => c.id === a.check);
        if (c) {
          await syncLink(s, c);
          if (c.status !== 'aberta') await wa.cancelPending(s.id, c.id);
          else if (['open', 'deliveryOpen'].includes(a.type) ? s.settings.waAuto : ['contact', 'deliveryEdit'].includes(a.type) && (c.token !== token || !(await wa.lastMessages(shopId))[c.id])) await wa.enqueue(s, c, req.headers.origin);
          if (a.type === 'contact' && !c.phone) await wa.cancelPending(s.id, c.id);
        }
        await saveShop(s);
        await recordOp(scope, a.op, c?.id);
        if (isRoot(u)) await audit(u, a.type, shopId);
        return {check: c?.id};
      });
      live.publish(shopId, ['rename', 'tableEdit'].includes(a.type) ? '*' : done.check);
      wa.pump();
      return reply(res, 200, {ok: true, check: done.check});
    }
    return reply(res, 404, {error: 'Não encontrado.'});
  } catch (e) {
    if (res.headersSent) return res.end();
    if (e instanceof Aviso) return reply(res, 400, {error: e.message});
    console.error('Erro interno:', /^[A-Z]{1,10}$/.test(req.method) ? req.method : 'HTTP', e?.code && /^[A-Z0-9]{5,20}$/.test(e.code) ? e.code : 'INTERNAL');
    reply(res, 500, {error: 'Não foi possível concluir. Tente de novo.'});
  }
});
await cleanup();
setInterval(() => { cleanup().catch(() => console.error('Limpeza: falha no banco')); attempts.clean(); }, 3600000).unref();
wa.start();
server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('ID Eats iniciado'));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { live.closeAll(); server.close(() => { end(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); });
