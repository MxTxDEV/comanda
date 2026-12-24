// Controles reutilizáveis do servidor; nenhum estado ou segredo vem do navegador.
import {isIP} from 'node:net';
import {createHash} from 'node:crypto';

export const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const opKey = (scope, op) => uuid(op) ? createHash('sha256').update(JSON.stringify([scope, op])).digest('hex') : null;

export function canonicalOrigin(value, insecure) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw && insecure) return ''; // Apenas desenvolvimento local.
  let url;
  try { url = new URL(raw); } catch { throw Error('Configure PUBLIC_ORIGIN com o endereço exato do sistema.'); }
  if (url.origin !== raw || !['https:', ...(insecure ? ['http:'] : [])].includes(url.protocol)) throw Error('PUBLIC_ORIGIN precisa ser uma origem HTTPS válida, sem caminho, credenciais ou consulta.');
  return url.origin;
}
const normalizedIp = value => String(value || '').trim().replace(/^::ffff:/i, '');
/** Só confia em proxy explicitamente configurado e no salto imediatamente anterior. */
export function trustedProxyIps(value) {
  const ips = String(value || '').split(',').map(normalizedIp).filter(Boolean);
  if (ips.some(ip => !isIP(ip))) throw Error('TRUST_PROXY_IPS deve conter somente IPs exatos, separados por vírgula.');
  return new Set(ips);
}
export function clientIp(req, trusted) {
  const direct = normalizedIp(req.socket.remoteAddress);
  const forwarded = normalizedIp(String(req.headers['x-forwarded-for'] || '').split(',').pop());
  return trusted.has(direct) && isIP(forwarded) ? forwarded : direct;
}

/** Reserva todas as cotas ANTES da verificação assíncrona da senha. */
export function createLimiter({maxEntries = 20000, now = Date.now, window = 600000} = {}) {
  const entries = new Map();
  const clean = () => { const t = now(); for (const [key, value] of entries) if (value.until <= t) entries.delete(key); };
  function reserve(keys) {
    const t = now();
    for (const [key, limit] of keys) {
      const old = entries.get(key);
      if (old && old.until <= t) entries.delete(key);
      else if (old && old.n >= limit) return false;
    }
    if (entries.size + keys.length > maxEntries) {
      clean();
      if (entries.size + keys.filter(([key]) => !entries.has(key)).length > maxEntries) return false;
    }
    for (const [key] of keys) {
      const old = entries.get(key);
      entries.set(key, old ? {...old, n: old.n + 1} : {n: 1, until: t + window});
    }
    return true;
  }
  return {reserve, clear: key => entries.delete(key), clean};
}
export const mediaType = value => String(value || '').split(';')[0].trim().toLowerCase();
