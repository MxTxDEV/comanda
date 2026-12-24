// WhatsApp pela Evolution API, no mesmo esquema do sistema da barbearia: um servidor para todos,
// uma instância (um número) por estabelecimento, conectada por QR code.
import {query, one, getShop} from './db.mjs';
import {uid, waMessage, Aviso} from '../public/core.mjs';
import {publish} from './live.mjs';

const url = (process.env.EVOLUTION_API_URL || '').trim().replace(/\/+$/, ''), key = (process.env.EVOLUTION_API_KEY || '').trim();
export const configured = !!(url && key);
const instance = shop => 'comanda_' + shop;
const RETRY = [5000, 20000, 60000, 180000];

async function call(path, options = {}) {
  let res;
  try { res = await fetch(url + path, {...options, headers: {apikey: key, 'Content-Type': 'application/json'}, signal: AbortSignal.timeout(15000), redirect: 'error'}); }
  catch (e) { return {ok: false, status: 0, text: String(e.cause?.code || e.name), json: null}; }
  const text = await res.text().catch(() => '');
  let json = null; try { json = JSON.parse(text); } catch {}
  return {ok: res.ok, status: res.status, text, json};
}

/** Traduz o erro da Evolution para quem está no balcão, e diz se vale tentar de novo sozinho. */
function explain(r) {
  if (/"exists"\s*:\s*false/i.test(r.text)) return {text: 'Esse número não tem WhatsApp. Confira com o cliente.', retry: false};
  if (r.status === 401 || r.status === 403) return {text: 'A chave da Evolution API foi recusada. Avise o suporte.', retry: false};
  if (r.status === 404) return {text: 'WhatsApp da loja ainda não conectado. Conecte em Ajustes.', retry: false};
  if (/connection closed|not connected/i.test(r.text)) return {text: 'O WhatsApp da loja está desconectado. Reconecte em Ajustes.', retry: true};
  if (!r.status) return {text: 'Sem resposta do servidor de WhatsApp.', retry: true};
  return {text: 'O servidor de WhatsApp não aceitou a mensagem.', retry: r.status >= 500 || r.status === 429};
}

/* ---------- Conexão do número ---------- */
export async function connection(shop) {
  if (!configured) return {configured: false, state: 'close'};
  const r = await call('/instance/connectionState/' + instance(shop));
  if (r.status === 404) return {configured: true, state: 'close'};
  if (!r.ok) return {configured: true, state: 'erro', error: explain(r).text};
  const state = r.json?.instance?.state ?? r.json?.state;
  let number = '';
  if (state === 'open') {
    const list = await call('/instance/fetchInstances?instanceName=' + encodeURIComponent(instance(shop)));
    const x = [list.json].flat().find(x => (x?.name ?? x?.instanceName ?? x?.instance?.instanceName) === instance(shop));
    number = String(x?.ownerJid ?? x?.owner ?? x?.instance?.owner ?? '').split('@')[0].replace(/\D/g, '');
  }
  return {configured: true, state: ['open', 'connecting', 'close'].includes(state) ? state : 'close', number};
}
const qrOf = json => { const v = json?.base64 ?? json?.qrcode?.base64; if (typeof v !== 'string' || v.length > 1500000) return null; const b64 = v.replace(/^data:image\/png;base64,/, ''); return /^[A-Za-z0-9+/]+={0,2}$/.test(b64) ? 'data:image/png;base64,' + b64 : null; };
export async function connect(shop) {
  if (!configured) throw new Aviso('O servidor de WhatsApp ainda não foi configurado.');
  let r = await call('/instance/connect/' + instance(shop));
  if (r.status === 404) r = await call('/instance/create', {method: 'POST', body: JSON.stringify({instanceName: instance(shop), integration: 'WHATSAPP-BAILEYS', qrcode: true})});
  if (!r.ok) throw new Aviso(r.status === 404 ? 'O servidor de WhatsApp não respondeu como esperado.' : explain(r).text);
  return {qr: qrOf(r.json)};
}
export async function disconnect(shop) {
  if (!configured) return;
  const r = await call('/instance/logout/' + instance(shop), {method: 'DELETE'});
  // A Evolution às vezes responde erro mesmo tendo desconectado; vale o estado real.
  if (!r.ok && (await connection(shop)).state === 'open') throw new Aviso('Não foi possível desconectar. Tente de novo.');
}

/* ---------- Fila de envio ---------- */
export const cancelPending = (shop, check) => query("UPDATE comanda.wa_messages SET status='cancelado' WHERE shop=$1 AND check_id=$2 AND status='fila'", [shop, check]);
export const lastMessages = async shop => Object.fromEntries((await query('SELECT check_id,status,error,sent_at,created_at,phone FROM comanda.wa_messages WHERE shop=$1 AND created_at>$2 ORDER BY created_at', [shop, Date.now() - 2 * 86400000]))
  .map(m => [m.check_id, {status: m.status, error: m.error, at: m.sent_at || m.created_at, phone: m.phone}]));

/** Coloca o link da comanda na fila. Chame dentro da mesma transação que abriu ou alterou a comanda. */
export async function enqueue(s, c, origin) {
  if (!configured || !c.phone || c.status !== 'aberta') return false;
  await cancelPending(s.id, c.id);
  const now = Date.now();
  await query("INSERT INTO comanda.wa_messages(id,shop,check_id,token,phone,text,status,next_at,created_at) VALUES($1,$2,$3,$4,$5,$6,'fila',$7,$8)", [uid(), s.id, c.id, c.token, c.phone, waMessage(s, c, origin + '/c/' + c.token), now, now]);
  return true;
}

/** Reserva a próxima mensagem. Se o sistema cair no meio de um envio, ela volta para a fila depois de um minuto. */
const claim = () => one(`UPDATE comanda.wa_messages SET status='enviando', next_at=$2 WHERE id=(
  SELECT id FROM comanda.wa_messages WHERE status IN ('fila','enviando') AND next_at<=$1 ORDER BY next_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`, [Date.now(), Date.now() + 60000]);
let busy = false;
export async function pump() {
  if (busy || !configured) return;
  busy = true;
  try {
    for (let m; (m = await claim());) {
      const set = (status, {tries = m.tries, next = m.next_at, error = null, sent = null} = {}) => query('UPDATE comanda.wa_messages SET status=$1, tries=$2, next_at=$3, error=$4, sent_at=$5 WHERE id=$6', [status, tries, next, error, sent, m.id]);
      const link = await one('SELECT open FROM comanda.links WHERE token=$1 AND shop=$2 AND check_id=$3', [m.token, m.shop, m.check_id]);
      if (!link?.open || !(await getShop(m.shop))?.active) { await set('cancelado'); continue; }
      const r = await call('/message/sendText/' + instance(m.shop), {method: 'POST', body: JSON.stringify({number: m.phone, text: m.text})});
      if (r.ok) await set('enviado', {tries: m.tries + 1, sent: Date.now()});
      else {
        const why = explain(r), wait = why.retry ? RETRY[m.tries] : undefined;
        console.error('WhatsApp: envio falhou', r.status); // Resposta do provedor pode conter telefone, nome e link secreto.
        await set(wait ? 'fila' : 'falhou', {tries: m.tries + 1, next: Date.now() + (wait || 0), error: why.text});
      }
      publish(m.shop);
    }
  } catch (e) { console.error('WhatsApp: fila indisponível'); } finally { busy = false; }
}
export const start = () => { if (configured) setInterval(pump, 3000).unref(); };
