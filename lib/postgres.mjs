// Cliente PostgreSQL enxuto, sem dependências: protocolo 3, senha SCRAM/MD5, TLS opcional e grupo de conexões.
// O resto do sistema só usa `query` e `transaction`, então dá para trocar por outro driver mexendo só aqui.
import net from 'node:net';
import tls from 'node:tls';
import {createHash, createHmac, pbkdf2 as pbkdf2Cb, randomBytes, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {AsyncLocalStorage} from 'node:async_hooks';

const pbkdf2 = promisify(pbkdf2Cb);
const CONNECT_MS = 10000, QUERY_MS = 30000;
const parsers = {16: v => v === 't', 17: v => Buffer.from(v.slice(2), 'hex'), 20: Number, 21: Number, 23: Number, 26: Number, 700: Number, 701: Number, 114: JSON.parse, 3802: JSON.parse};
const lost = text => Object.assign(Error(text), {connection: true});

export function parseUrl(value) {
  let u; try { u = new URL(value); } catch { throw Error('DATABASE_URL inválida. Use postgres://usuario:senha@servidor:5432/banco'); }
  if (!/^postgres(ql)?:$/.test(u.protocol) || !u.hostname) throw Error('DATABASE_URL inválida. Use postgres://usuario:senha@servidor:5432/banco');
  const user = decodeURIComponent(u.username) || 'postgres', ssl = u.searchParams.get('sslmode') || 'disable';
  if (!['disable', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(ssl)) throw Error('sslmode do PostgreSQL inválido.');
  return {host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port || 5432), user, password: decodeURIComponent(u.password), database: decodeURIComponent(u.pathname.slice(1)) || user, ssl};
}

const cstr = s => Buffer.from(s + '\0');
const int16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const int32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const packet = (type, ...parts) => { const data = Buffer.concat(parts); return Buffer.concat([Buffer.from(type), int32(data.length + 4), data]); };
const encode = v => v === null || v === undefined ? null : Buffer.from(Buffer.isBuffer(v) ? '\\x' + v.toString('hex') : typeof v === 'object' ? JSON.stringify(v) : String(v));

class Connection {
  dead = false; #opened = false; #socket; #chunks = []; #size = 0; #job = null; #tail = Promise.resolve(); #onClose;
  constructor(onClose) { this.#onClose = onClose; }

  async open(cfg) {
    const raw = net.connect({host: cfg.host, port: cfg.port, noDelay: true, keepAlive: true, keepAliveInitialDelay: 30000});
    let socket = raw; const timer = setTimeout(() => socket.destroy(lost('O PostgreSQL demorou para responder.')), CONNECT_MS);
    try {
      const ready = (s, event) => new Promise((ok, no) => { s.once(event, ok); s.once('error', e => no(lost(e.message || e.code))); s.once('close', () => no(lost('O PostgreSQL recusou a conexão.'))); });
      await ready(raw, 'connect');
      if (cfg.ssl !== 'disable') {
        const answer = ready(raw, 'data'); raw.write(Buffer.concat([int32(8), int32(80877103)]));
        const accepted = (await answer).toString() === 'S';
        if (accepted) {
          // Mesmo sentido do libpq: "require" só cifra; "verify-full" também confere o certificado.
          socket = tls.connect({socket: raw, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: cfg.ssl.startsWith('verify'), ...(cfg.ssl === 'verify-full' ? {checkServerIdentity: (_, cert) => tls.checkServerIdentity(cfg.host, cert)} : cfg.ssl === 'verify-ca' ? {checkServerIdentity: () => undefined} : {})});
          await ready(socket, 'secureConnect');
        } else if (cfg.ssl !== 'prefer') throw Error('Este PostgreSQL não aceita conexão com SSL. Confira o sslmode da DATABASE_URL.');
      }
      this.#socket = socket;
      socket.on('data', chunk => { try { this.#read(chunk); } catch (e) { this.destroy(e); } });
      socket.on('error', e => this.#closed(e)); socket.on('close', () => this.#closed());
      await this.#run(() => { const data = Buffer.concat([int32(196608), cstr('user'), cstr(cfg.user), cstr('database'), cstr(cfg.database), cstr('application_name'), cstr('id-comanda'), cstr('client_encoding'), cstr('UTF8'), Buffer.from([0])]); socket.write(Buffer.concat([int32(data.length + 4), data])); }, {cfg});
      this.#opened = true;
      return this;
    } catch (e) { this.dead = true; socket.destroy(); raw.destroy(); throw e; } finally { clearTimeout(timer); }
  }

  /** Uma operação por vez em cada conexão; as demais esperam a vez. */
  #run(send, extra = {}) {
    const task = () => new Promise((resolve, reject) => {
      if (this.dead) return reject(lost('A conexão com o PostgreSQL caiu.'));
      const timer = setTimeout(() => this.destroy(lost('O PostgreSQL demorou demais.')), QUERY_MS);
      this.#job = {rows: [], count: 0, columns: [], error: null, ...extra, resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); }};
      send();
    });
    const result = this.#tail.then(task); this.#tail = result.catch(() => {}); return result;
  }
  query(sql, params) {
    if (!params) return this.#run(() => this.#socket.write(packet('Q', cstr(sql))));
    return this.#run(() => {
      const values = params.map(encode).flatMap(v => v ? [int32(v.length), v] : [int32(-1)]);
      this.#socket.write(Buffer.concat([packet('P', cstr(''), cstr(sql), int16(0)), packet('B', cstr(''), cstr(''), int16(0), int16(params.length), ...values, int16(0)), packet('D', Buffer.from('P\0')), packet('E', cstr(''), int32(0)), packet('S')]));
    });
  }

  #read(chunk) {
    this.#chunks.push(chunk); this.#size += chunk.length;
    while (this.#size >= 5) {
      if (this.#chunks[0].length < 5) this.#chunks = [Buffer.concat(this.#chunks)];
      const end = this.#chunks[0].readInt32BE(1) + 1;
      if (this.#size < end) return;
      const all = this.#chunks.length > 1 ? Buffer.concat(this.#chunks) : this.#chunks[0], rest = all.subarray(end);
      this.#chunks = rest.length ? [rest] : []; this.#size = rest.length;
      this.#message(String.fromCharCode(all[0]), all.subarray(5, end));
    }
  }
  #message(type, b) {
    const job = this.#job; if (!job) return;
    if (type === 'D') {
      const row = {}; let at = 2;
      for (const {name, parse} of job.columns) { const n = b.readInt32BE(at); at += 4; if (n < 0) row[name] = null; else { const text = b.toString('utf8', at, at + n); row[name] = parse ? parse(text) : text; at += n; } }
      job.rows.push(row);
    } else if (type === 'T') {
      job.columns = []; let at = 2;
      for (let i = b.readInt16BE(0); i > 0; i--) { const end = b.indexOf(0, at); job.columns.push({name: b.toString('utf8', at, end), parse: parsers[b.readInt32BE(end + 7)]}); at = end + 19; }
    } else if (type === 'C') job.count = Number(b.toString('utf8', 0, b.length - 1).split(' ').pop()) || 0;
    else if (type === 'E') {
      const f = {}; for (let at = 0; b[at];) { const end = b.indexOf(0, at + 1); f[String.fromCharCode(b[at])] = b.toString('utf8', at + 1, end); at = end + 1; }
      job.error = Object.assign(Error('PostgreSQL: ' + f.M), {code: f.C, constraint: f.n});
      if (job.cfg) { this.#job = null; job.reject(job.error); this.destroy(); }
    } else if (type === 'Z') { this.#job = null; if (job.error) job.reject(job.error); else { job.rows.count = job.count; job.resolve(job.rows); } }
    else if (type === 'R') this.#auth(b, job).catch(e => this.destroy(e));
  }
  async #auth(b, job) {
    const kind = b.readInt32BE(0), {user, password} = job.cfg, send = data => this.#socket.write(packet('p', data));
    if (kind === 0) return;
    if (kind === 3) return send(cstr(password));
    if (kind === 5) { const md5 = x => createHash('md5').update(x).digest('hex'); return send(cstr('md5' + md5(Buffer.concat([Buffer.from(md5(password + user)), b.subarray(4, 8)])))); }
    if (kind === 10) {
      if (!b.toString('utf8', 4).split('\0').includes('SCRAM-SHA-256')) throw Error('O PostgreSQL pediu um tipo de senha não suportado.');
      job.nonce = randomBytes(18).toString('base64'); const first = Buffer.from('n,,n=,r=' + job.nonce);
      return send(Buffer.concat([cstr('SCRAM-SHA-256'), int32(first.length), first]));
    }
    if (kind === 11) {
      const text = b.toString('utf8', 4), {r, s, i} = Object.fromEntries(text.split(',').map(x => [x[0], x.slice(2)]));
      const iterations = Number(i);
      if (!r?.startsWith(job.nonce) || r.length <= job.nonce.length || r.length > 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s || '') || s.length > 1024 || !Number.isInteger(iterations) || iterations < 4096 || iterations > 1000000) throw Error('Resposta de autenticação inválida do PostgreSQL.');
      const hmac = (key, data) => createHmac('sha256', key).update(data).digest(), salted = await pbkdf2(password.normalize('NFKC'), Buffer.from(s, 'base64'), iterations, 32, 'sha256');
      const key = hmac(salted, 'Client Key'), final = 'c=biws,r=' + r, message = 'n=,r=' + job.nonce + ',' + text + ',' + final, sign = hmac(createHash('sha256').update(key).digest(), message);
      job.signature = hmac(hmac(salted, 'Server Key'), message);
      return send(Buffer.from(final + ',p=' + Buffer.from(key.map((x, n) => x ^ sign[n])).toString('base64')));
    }
    if (kind === 12) { const got = Buffer.from(b.toString('utf8', 4).slice(2), 'base64'); if (got.length !== 32 || !timingSafeEqual(got, job.signature)) throw Error('O servidor PostgreSQL não provou conhecer a senha.'); return; }
    throw Error('O PostgreSQL pediu um tipo de senha não suportado.');
  }
  #closed(error) { if (this.dead) return; this.dead = true; const job = this.#job; this.#job = null; job?.reject(error?.message ? Object.assign(error, {connection: true}) : lost('A conexão com o PostgreSQL caiu.')); if (this.#opened) this.#onClose(this); }
  destroy(error) { const s = this.#socket; this.#closed(error); s?.destroy(); }
  end() { if (!this.dead) { this.#socket.end(packet('X')); this.dead = true; } }
}

export function createPool(url, max = 10) {
  const cfg = parseUrl(url), idle = [], waiting = [], current = new AsyncLocalStorage(); let size = 0, ended = false;
  const forget = c => { size--; const i = idle.indexOf(c); if (i >= 0) idle.splice(i, 1); wake(); };
  function wake() { while (waiting.length && (idle.length || size < max)) waiting.shift()(); }
  async function take() {
    for (;;) {
      if (ended) throw lost('O sistema está encerrando.');
      const free = idle.pop(); if (free) return free;
      if (size < max) { size++; const c = new Connection(forget); try { return await c.open(cfg); } catch (e) { size--; wake(); throw e; } }
      await new Promise(ok => waiting.push(ok));
    }
  }
  function give(c) { if (c.dead) return; if (ended) return c.end(); idle.push(c); wake(); }
  /** Conexão parada pode ter caído sem aviso. Repetir só é seguro antes de qualquer escrita. */
  async function start(sql, params) {
    for (let i = 0; ; i++) { const c = await take(); try { return {c, rows: await c.query(sql, params)}; } catch (e) { give(c); if (!e.connection || i > max) throw e; } }
  }
  /** Consulta. Dentro de `transaction`, usa sozinha a conexão da transação. */
  async function query(sql, params = []) {
    const inside = current.getStore(); if (inside) return inside.query(sql, params);
    if (/^\s*SELECT/i.test(sql)) { const {c, rows} = await start(sql, params); give(c); return rows; }
    const c = await take(); try { return await c.query(sql, params); } finally { give(c); }
  }
  async function transaction(fn) {
    if (current.getStore()) return fn();
    const {c} = await start('BEGIN');
    try { const r = await current.run(c, fn); await c.query('COMMIT'); return r; }
    catch (e) { if (!c.dead) await c.query('ROLLBACK').catch(() => c.destroy()); throw e; } finally { give(c); }
  }
  return {query, transaction, one: async (sql, params) => (await query(sql, params))[0], script: async sql => { const c = current.getStore(); if (c) return c.query(sql); const x = await take(); try { return await x.query(sql); } finally { give(x); } }, end() { ended = true; for (const c of idle.splice(0)) c.end(); }};
}
