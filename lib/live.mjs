// Avisos em tempo real: sem dados pessoais, limitados por sessão, empresa e capacidade global.
const staff = new Map(), guests = new Map();
const entries = map => [...map.values()].flatMap(set => [...set]);
let total = 0;
const send = (res, event) => { if (!res.destroyed && !res.writableEnded) res.write('event: ' + event + '\ndata: 1\n\n'); };

function open(map, key, res, shop, principal, stillValid) {
  res.writeHead(200, {'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no'});
  res.write('retry: 3000\n\n');
  const entry = {res, shop, principal, stillValid, checking: false};
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(entry); total++;
  res.once('close', () => {
    const set = map.get(key); if (set?.delete(entry)) total--;
    if (!set?.size) map.delete(key);
  });
}
export const joinStaff = (shop, principal, res, stillValid) => {
  const list = staff.get(shop);
  if (total >= 1500 || (list?.size || 0) >= 100 || [...list || []].filter(x => x.principal === principal).length >= 8) return false;
  open(staff, shop, res, shop, principal, stillValid); return true;
};
export const joinGuest = (shop, check, res, stillValid) => {
  if (total >= 1500 || (guests.get(check)?.size || 0) >= 30) return false;
  open(guests, check, res, shop, null, stillValid); return true;
};

/** Revalida o direito antes de notificar e encerra o canal se o acesso tiver sido revogado. */
async function check(x, notify) {
  if (x.res.writableEnded || x.res.destroyed || x.checking) return;
  x.checking = true;
  try {
    const ok = await x.stillValid();
    if (x.res.writableEnded || x.res.destroyed) return;
    if (ok) notify(x.res); else { send(x.res, 'encerrada'); x.res.end(); }
  } catch { /* sem dados do banco, não emitir notificação */ } finally { x.checking = false; }
}
export function publish(shop, id) {
  for (const x of staff.get(shop) || []) check(x, res => send(res, 'mudou'));
  const targets = id === '*' ? entries(guests).filter(x => x.shop === shop) : id ? [...guests.get(id) || []].filter(x => x.shop === shop) : [];
  for (const x of targets) check(x, res => send(res, 'mudou'));
}
setInterval(() => { for (const map of [staff, guests]) for (const set of map.values()) for (const x of set) check(x, res => res.write(': ok\n\n')); }, 20000).unref();
export const closeAll = () => { for (const map of [staff, guests]) for (const set of map.values()) for (const x of set) x.res.end(); };
