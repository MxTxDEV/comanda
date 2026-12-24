import {existsSync} from 'node:fs';
import {createPool} from './postgres.mjs';
import {opKey} from './security.mjs';
import {upgrade, openShift, tableName, coldAddress, Aviso} from '../public/core.mjs';

if (!process.env.DATABASE_URL) throw Error('Configure DATABASE_URL com o endereço do PostgreSQL. Exemplo: postgres://usuario:senha@servidor:5432/banco');
const pool = createPool(process.env.DATABASE_URL);
export const {query, one, transaction: tx, end} = pool;

// Tudo fica no schema "comanda", para não misturar com tabelas de outro sistema no mesmo banco.
const SCHEMA = `CREATE SCHEMA IF NOT EXISTS comanda;
CREATE TABLE IF NOT EXISTS comanda.shops(id TEXT PRIMARY KEY, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS comanda.users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, shop TEXT REFERENCES comanda.shops(id), active BOOLEAN NOT NULL DEFAULT true);
CREATE INDEX IF NOT EXISTS users_shop ON comanda.users(shop);
CREATE TABLE IF NOT EXISTS comanda.sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES comanda.users(id), expires BIGINT NOT NULL, support TEXT);
CREATE INDEX IF NOT EXISTS sessions_user ON comanda.sessions(user_id);
CREATE TABLE IF NOT EXISTS comanda.platform_audit(id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, shop TEXT, at TEXT COLLATE "C" NOT NULL);
ALTER TABLE comanda.platform_audit ADD COLUMN IF NOT EXISTS details TEXT;
CREATE INDEX IF NOT EXISTS platform_audit_at ON comanda.platform_audit(at);
CREATE TABLE IF NOT EXISTS comanda.closed_checks(id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES comanda.shops(id), closed_at TEXT COLLATE "C" NOT NULL, data JSONB NOT NULL);
CREATE INDEX IF NOT EXISTS closed_checks_shop ON comanda.closed_checks(shop, closed_at);
CREATE TABLE IF NOT EXISTS comanda.shop_audit(id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES comanda.shops(id), at TEXT COLLATE "C" NOT NULL, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS comanda.links(token TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES comanda.shops(id), check_id TEXT NOT NULL UNIQUE, open BOOLEAN NOT NULL);
CREATE TABLE IF NOT EXISTS comanda.photos(id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES comanda.shops(id), type TEXT NOT NULL, data BYTEA NOT NULL, created_at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS photos_shop ON comanda.photos(shop);
CREATE TABLE IF NOT EXISTS comanda.ops(id TEXT PRIMARY KEY, at BIGINT NOT NULL, check_id TEXT);
CREATE TABLE IF NOT EXISTS comanda.wa_messages(id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES comanda.shops(id), check_id TEXT NOT NULL, token TEXT NOT NULL, phone TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, next_at BIGINT NOT NULL, error TEXT, created_at BIGINT NOT NULL, sent_at BIGINT);
CREATE INDEX IF NOT EXISTS wa_messages_shop ON comanda.wa_messages(shop, created_at);
CREATE INDEX IF NOT EXISTS wa_messages_check ON comanda.wa_messages(check_id, created_at);
CREATE INDEX IF NOT EXISTS wa_messages_queue ON comanda.wa_messages(status, next_at);`;

const KEEP_CLOSED = 20, KEEP_AUDIT = 200;
/** Com `lock`, segura o estabelecimento até o fim da transação: duas pessoas nunca gravam uma por cima da outra. */
export async function getShop(id, lock = false) { const r = await one('SELECT data FROM comanda.shops WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [id]); return r ? upgrade(r.data) : null; }
export const insertShop = s => query('INSERT INTO comanda.shops VALUES($1,$2)', [s.id, s]);
export const syncLink = (s, c) => query('INSERT INTO comanda.links AS current_link(token,shop,check_id,open) VALUES($1,$2,$3,$4) ON CONFLICT(check_id) DO UPDATE SET token=excluded.token, open=excluded.open WHERE current_link.shop=excluded.shop RETURNING check_id', [c.token, s.id, c.id, c.status === 'aberta']).then(rows => { if (!rows.length) throw new Aviso('Identificador de comanda inválido.'); });

/**
 * Grava o estabelecimento. O registro "quente" guarda só o que a operação usa (comandas abertas, as do turno atual
 * e as últimas fechadas); o restante vai para tabelas próprias, para o sistema não ficar lento com os meses.
 */
export async function saveShop(s) {
  const shift = openShift(s)?.id, done = s.checks.filter(c => c.status !== 'aberta').sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const cold = new Set(done.slice(KEEP_CLOSED).filter(c => !shift || !c.payments.some(p => p.shift === shift)));
  for (const c of cold) await query('INSERT INTO comanda.closed_checks AS current_check VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET data=excluded.data WHERE current_check.shop=excluded.shop RETURNING id', [c.id, s.id, c.closedAt, coldAddress({...c, phone: '', tableName: tableName(s, c)})]).then(rows => { if (!rows.length) throw new Aviso('Identificador de comanda inválido.'); });
  if (cold.size) s.checks = s.checks.filter(c => !cold.has(c));
  for (const x of s.audit.splice(KEEP_AUDIT)) await query('INSERT INTO comanda.shop_audit VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [x.id, s.id, x.at, x]);
  await query('UPDATE comanda.shops SET data=$1 WHERE id=$2', [s, s.id]);
}
/** Todas as comandas que podem ter movimento a partir de `sinceDay` (AAAA-MM-DD). Uma comanda arquivada entre as duas leituras não conta em dobro. */
export async function checksSince(s, sinceDay) {
  const hot = new Set(s.checks.map(c => c.id));
  return [...s.checks, ...(await query('SELECT data FROM comanda.closed_checks WHERE shop=$1 AND closed_at>=$2', [s.id, sinceDay])).map(r => r.data).filter(c => !hot.has(c.id))];
}

/** Pedido repetido (toque duplo, rede caiu e o aparelho reenviou) não pode lançar item nem pagamento duas vezes. */
// O ID enviado pelo cliente é único apenas dentro do estabelecimento e principal autenticado.
// Registros antigos sem escopo são mantidos durante a janela de repetição, mas não devolvem dados a outro usuário.
function checkedOpKey(scope, op) { const key = opKey(scope, op); if (!key) throw new Aviso('Operação inválida. Atualize a tela e tente de novo.'); return key; }
export async function previousOp(scope, op) {
  const record = await one('SELECT check_id FROM comanda.ops WHERE id=$1', [checkedOpKey(scope, op)]);
  if (record) return record;
  if (await one('SELECT 1 FROM comanda.ops WHERE id=$1', [op])) throw new Aviso('Operação de uma versão anterior. Confira a tela antes de repetir.');
}
export const recordOp = (scope, op, check) => query('INSERT INTO comanda.ops VALUES($1,$2,$3)', [checkedOpKey(scope, op), Date.now(), check || null]);

export async function cleanup() {
  const now = Date.now();
  await query('DELETE FROM comanda.ops WHERE at<$1', [now - 86400000]);
  await query('DELETE FROM comanda.sessions WHERE expires<$1', [now]);
  await query("DELETE FROM comanda.wa_messages WHERE created_at<$1 AND status NOT IN ('fila','enviando')", [now - 7 * 86400000]);
  // Foto enviada que nunca foi salva em um produto.
  await query("DELETE FROM comanda.photos f WHERE created_at<$1 AND NOT EXISTS (SELECT 1 FROM comanda.shops s, jsonb_array_elements(s.data->'products') p WHERE s.id=f.shop AND p->>'photo'=f.id)", [now - 86400000]);
  await query('DELETE FROM comanda.links WHERE NOT open AND check_id IN (SELECT id FROM comanda.closed_checks WHERE closed_at<$1)', [new Date(now - 30 * 86400000).toISOString()]);
}

/* ---------- Fotos dos produtos ---------- */
/** Descobre o formato pelo conteúdo; o tipo que o aparelho informa não é confiável. */
export function imageType(b) {
  if (b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 100 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (b.length > 100 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
export const addPhoto = (id, shop, type, data) => query('INSERT INTO comanda.photos VALUES($1,$2,$3,$4,$5)', [id, shop, type, data, Date.now()]);
export const getPhoto = (id, shop) => one("SELECT f.type,f.data FROM comanda.photos f JOIN comanda.shops s ON s.id=f.shop WHERE f.id=$1 AND f.shop=$2 AND (s.data->>'active')::boolean", [id, shop]);
export const hasPhoto = async (id, shop) => !!await one('SELECT 1 FROM comanda.photos WHERE id=$1 AND shop=$2', [id, shop]);
export const countPhotos = async shop => (await one('SELECT count(*) AS n FROM comanda.photos WHERE shop=$1', [shop])).n;
export const dropPhoto = (id, shop) => query('DELETE FROM comanda.photos WHERE id=$1 AND shop=$2', [id, shop]);

/** Traz os dados da versão antiga (SQLite) uma única vez, só se o PostgreSQL ainda estiver vazio. O arquivo antigo não é alterado. */
async function importSqlite() {
  const path = process.env.SQLITE_PATH || process.env.DB_PATH || '/data/comanda.sqlite';
  if (!existsSync(path) || await one('SELECT 1 FROM comanda.users LIMIT 1')) return;
  const {DatabaseSync} = await import('node:sqlite'), old = new DatabaseSync(path, {readOnly: true});
  try {
    const has = name => !!old.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
    if (!has('users') || !has('shops')) return;
    const shops = old.prepare('SELECT data FROM shops').all().map(r => upgrade(JSON.parse(r.data))), users = old.prepare('SELECT * FROM users').all();
    for (const s of shops) { await insertShop(s); for (const c of s.checks) await syncLink(s, c); await saveShop(s); }
    for (const u of users) await query('INSERT INTO comanda.users VALUES($1,$2,$3,$4,$5,$6,$7)', [u.id, u.email, u.name, u.password, u.role, u.shop, u.active !== 0]);
    if (has('platform_audit')) for (const a of old.prepare('SELECT * FROM platform_audit').all()) await query('INSERT INTO comanda.platform_audit VALUES($1,$2,$3,$4,$5)', [a.id, a.actor, a.action, a.shop, a.at]);
    console.log('Dados do SQLite importados: ' + shops.length + ' estabelecimento(s), ' + users.length + ' usuário(s).');
  } finally { old.close(); }
}

/** Prepara o banco. No deploy, o PostgreSQL pode subir depois do sistema: tenta por até um minuto. */
export async function init() {
  for (let i = 0; ; i++) {
    try { await one('SELECT 1'); break; }
    catch (e) { if ((!e.connection && e.code !== '57P03') || i >= 30) throw Error('Não foi possível entrar no PostgreSQL: ' + e.message + ' Confira a DATABASE_URL.'); if (!i) console.log('Aguardando o PostgreSQL…'); await new Promise(ok => setTimeout(ok, 2000)); }
  }
  await tx(async () => { await query('SELECT pg_advisory_xact_lock(727001)'); await pool.script(SCHEMA); await importSqlite(); });
}
