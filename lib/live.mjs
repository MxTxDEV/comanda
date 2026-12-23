// Avisos em tempo real (Server-Sent Events). O aviso só diz "mudou"; os dados são buscados de novo com as permissões de cada um.
const staff = new Map(), guests = new Map();
const add = (map, key, entry) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(entry); };
const drop = (map, key, entry) => { const set = map.get(key); set?.delete(entry); if (!set?.size) map.delete(key); };
const send = (res, event) => { res.write('event: ' + event + '\ndata: 1\n\n'); };

function open(map, key, res, stillValid) {
  res.writeHead(200, {'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no'});
  res.write('retry: 3000\n\n');
  const entry = {res, stillValid};
  add(map, key, entry);
  res.on('close', () => drop(map, key, entry));
}
export const joinStaff = (shop, res, stillValid) => open(staff, shop, res, stillValid);
export const joinGuest = (check, res, stillValid) => { if ((guests.get(check)?.size || 0) >= 30) return false; open(guests, check, res, stillValid); return true; };

/** Avisa quem ainda pode ver e encerra quem não pode mais. Se o banco falhar na hora, a conexão fica e tenta na próxima. */
async function check(x, notify) {
  let ok; try { ok = await x.stillValid(); } catch { return; }
  if (x.res.writableEnded || x.res.destroyed) return;
  if (ok) notify(x.res); else { send(x.res, 'encerrada'); x.res.end(); }
}
export function publish(shop, id) {
  for (const x of staff.get(shop) || []) send(x.res, 'mudou');
  const targets = id === '*' ? [...guests.values()].flatMap(set => [...set]) : id ? [...guests.get(id) || []] : [];
  for (const x of targets) check(x, res => send(res, 'mudou'));
}
setInterval(() => { for (const map of [staff, guests]) for (const set of map.values()) for (const x of set) check(x, res => res.write(': ok\n\n')); }, 20000).unref();
export const closeAll = () => { for (const map of [staff, guests]) for (const set of map.values()) for (const x of set) x.res.end(); };
