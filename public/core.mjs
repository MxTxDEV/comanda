// Regras do sistema. Este arquivo roda igual no servidor e na demonstração do navegador.
export const uid = () => globalThis.crypto.randomUUID();
export const methods = ['Dinheiro', 'Pix', 'Cartão'];
export const ZONE = 'America/Sao_Paulo';

/** Erro esperado, com texto pronto para mostrar a quem usa o sistema. */
export class Aviso extends Error {}
const fail = message => { throw new Aviso(message); };
const need = (value, message) => { if (!value) fail(message); return value; };

export const money = n => Number.isSafeInteger(n) && n >= 0;
const str = (x, n = 100) => typeof x === 'string' ? x.trim().slice(0, n) : '';
const brl = n => new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'}).format(n / 100);
const dayFormat = new Intl.DateTimeFormat('en-CA', {timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'});
export const dayOf = value => dayFormat.format(new Date(value));
export const today = () => dayOf(Date.now());

export const liveLines = c => c.lines.filter(l => l.status !== 'cancelado');
export const livePayments = c => c.payments.filter(p => !p.voided);
export const itemsTotal = c => liveLines(c).reduce((sum, l) => sum + l.qty * l.price, 0);
/** Total da conta. No delivery, soma a taxa de entrega (que some se o pedido for cancelado). */
export const total = c => itemsTotal(c) + (c.kind === 'delivery' && c.status !== 'cancelada' ? c.fee || 0 : 0);
export const paid = c => livePayments(c).reduce((sum, p) => sum + p.amount, 0);
export const due = c => total(c) - paid(c);

/* ---------- WhatsApp ---------- */
const DDDS = new Set([11,12,13,14,15,16,17,18,19,21,22,24,27,28,31,32,33,34,35,37,38,41,42,43,44,45,46,47,48,49,51,53,54,55,61,62,63,64,65,66,67,68,69,71,73,74,75,77,79,81,82,83,84,85,86,87,88,89,91,92,93,94,95,96,97,98,99]);
/** Devolve só dígitos com DDI ("5531999998888"), vazio se nada foi digitado, ou avisa que o número está errado. */
export function normalizePhone(input) {
  const raw = str(input, 40);
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+') && !digits.startsWith('55')) {
    if (digits.length < 8 || digits.length > 15) fail('WhatsApp inválido. Confira o número com o código do país.');
    return digits;
  }
  digits = digits.replace(/^0+/, '');
  if (digits.length === 12 || digits.length === 13) {
    if (!digits.startsWith('55')) fail('WhatsApp inválido. Digite DDD e número.');
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) fail('WhatsApp inválido. Digite DDD e número.');
  if (!DDDS.has(Number(digits.slice(0, 2)))) fail('DDD inválido. Confira o WhatsApp do cliente.');
  if (digits.length === 11 && digits[2] !== '9') fail('WhatsApp inválido. Celular começa com 9 depois do DDD.');
  return '55' + digits;
}
export function formatPhone(digits) {
  const d = String(digits || '');
  if (!d.startsWith('55') || d.length < 12 || d.length > 13) return d ? '+' + d : '';
  return '(' + d.slice(2, 4) + ') ' + d.slice(4, -4) + '-' + d.slice(-4);
}
export const defaultWaText = 'Olá, {nome}! Aqui é {loja}. Sua comanda está aberta: {mesa}.\n\nAcompanhe os pedidos e o valor em tempo real:\n{link}\n\nO link para de funcionar quando a conta for fechada.';
export const defaultWaDeliveryText = 'Olá, {nome}! Aqui é {loja}. Recebemos seu pedido: {mesa}.\n\nAcompanhe o preparo e a entrega em tempo real:\n{link}\n\nO link para de funcionar quando o pedido for concluído.';
export function waMessage(s, c, link) {
  const values = {nome: str(c.name).split(/\s+/)[0] || '', loja: s.name, mesa: tableName(s, c), link};
  let text = c.kind === 'delivery' ? s.settings?.waDeliveryText || defaultWaDeliveryText : s.settings?.waText || defaultWaText;
  if (!values.nome) text = text.replace(/,?[ \t]*\{nome\}/g, '');
  return text.replace(/\{(nome|loja|mesa|link)\}/g, (_, key) => values[key]);
}

/* ---------- Estabelecimento ---------- */
export const baseProducts = [['Espetinho de boi','Espetinhos',1200,'🥩'],['Espetinho de frango','Espetinhos',1000,'🍢'],['Espetinho de porco','Espetinhos',1100,'🍖'],['Queijo coalho','Espetinhos',900,'🧀'],['Jantinha de boi','Jantinhas',2800,'🍛'],['Jantinha de frango','Jantinhas',2600,'🍽️'],['Cerveja 600 ml','Bebidas',1400,'🍺'],['Cerveja lata','Bebidas',700,'🍺'],['Refrigerante','Bebidas',600,'🥤'],['Água mineral','Bebidas',350,'💧'],['Farofa extra','Acompanhamentos',400,'🥣']];

/** Completa dados gravados por versões anteriores. Pode rodar várias vezes sem efeito colateral. */
export function upgrade(s) {
  s.settings ??= {};
  s.settings.waAuto ??= true;
  s.settings.waText ??= defaultWaText;
  s.settings.waDeliveryText ??= defaultWaDeliveryText;
  s.settings.guestOrders ??= 'confirm';
  s.version ??= 0;
  for (const key of ['products', 'tables', 'checks', 'shifts', 'audit', 'users', 'couriers', 'zones']) s[key] ??= [];
  for (const p of s.products) p.kitchen ??= p.category !== 'Bebidas';
  s.seq ??= 0;
  for (const c of s.checks) { c.number ??= ++s.seq; c.phone ??= ''; }
  return s;
}

export function newShop(name = 'Espetaria', example = false) {
  const s = upgrade({
    id: uid(), name, active: true,
    products: baseProducts.map(([name, category, price, icon]) => ({id: uid(), name, category, price, icon, active: true, description: category === 'Jantinhas' ? 'Arroz, vinagrete, farofa e carne' : ''})),
    tables: Array.from({length: 10}, (_, i) => ({id: uid(), name: 'Mesa ' + String(i + 1).padStart(2, '0')}))
  });
  if (example) fillExample(s);
  return s;
}

function fillExample(s) {
  const ago = min => new Date(Date.now() - min * 60000).toISOString();
  const line = (i, qty, status, min, note = '') => { const p = s.products[i]; return {id: uid(), productId: p.id, name: p.name, icon: p.icon, price: p.price, qty, note, status, ...(p.kitchen ? {} : {direct: true}), createdAt: ago(min), stageAt: ago(Math.max(1, min - 4))}; };
  const shift = {id: uid(), initial: 5000, openedAt: ago(200), openedBy: 'Proprietário', movements: []};
  s.shifts.push(shift);
  s.couriers.push(...[['Marcos', '5531900001001'], ['Júlia', '5531900001002']].map(([name, phone]) => ({id: uid(), name, phone, active: true})));
  s.zones.push(...[['Centro', 500], ['Pio XII', 700], ['Vila Nova', 800], ['Jardim América', 1000]].map(([name, fee]) => ({id: uid(), name, fee, active: true})));
  // Três meses de movimento fictício, com fim de semana forte, almoço fraco e jantar cheio. Sempre os mesmos números.
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = list => { let x = rnd() * list.reduce((n, [, w]) => n + w, 0); return list.find(([, w]) => (x -= w) <= 0)?.[0] ?? list[0][0]; };
  const people = [['Bianca', 5], ['Diego', 4], ['Larissa', 3]], hours = [[11, 2], [12, 4], [13, 3], [17, 2], [18, 6], [19, 10], [20, 13], [21, 11], [22, 6]], menu = [[0, 14], [1, 11], [2, 6], [3, 9], [4, 5], [5, 4], [6, 13], [7, 7], [8, 8], [9, 4], [10, 5]];
  const strength = [5, 0, 3, 4, 6, 10, 11], cook = [9, 8, 11, 5, 14, 13], midnight = Date.parse(today() + 'T00:00:00-03:00');
  for (let back = 100; back >= 0; back--) {
    const start = midnight - back * 86400000, weekday = new Date(start + 43200000).getUTCDay(), rounds = Math.round(strength[weekday] * (1.15 - back / 400) * (.75 + rnd() * .5));
    const opened = Array.from({length: rounds}, () => start + pick(hours) * 3600000 + Math.floor(rnd() * 60) * 60000).sort((a, b) => a - b);
    for (const t of opened) {
      const stay = Math.round(35 + rnd() * 75), end = t + stay * 60000; if (end > Date.now() - 60000) continue;
      const by = pick(people), chosen = new Set(), lines = [];
      for (let n = 2 + Math.floor(rnd() * 3); n > 0; n--) chosen.add(pick(menu));
      for (const k of chosen) { const p = s.products[k], at = t + Math.round(rnd() * stay * .4) * 60000, ready = at + (cook[k] || 6) * (.6 + rnd()) * 60000, drop = rnd() < .02; lines.push({id: uid(), productId: p.id, name: p.name, icon: p.icon, price: p.price, qty: 1 + Math.floor(rnd() * (k < 4 || k > 5 ? 4 : 2)), note: '', by, status: drop ? 'cancelado' : 'entregue', ...(drop ? {reason: pick([['Cliente desistiu', 3], ['Pedido errado', 2], ['Demorou', 1]])} : {}), ...(p.kitchen ? {readyAt: new Date(ready).toISOString()} : {direct: true}), createdAt: new Date(at).toISOString(), stageAt: new Date(ready).toISOString()}); }
      const c = {id: uid(), number: ++s.seq, token: uid(), table: s.tables[Math.floor(rnd() * 10)].id, name: '', phone: '', openedAt: new Date(t).toISOString(), closedAt: new Date(end).toISOString(), status: 'fechada', lines, payments: []};
      if (rnd() < .16) { const z = s.zones[Math.floor(rnd() * s.zones.length)], k = s.couriers[Math.floor(rnd() * s.couriers.length)]; Object.assign(c, {kind: 'delivery', table: null, address: {district: z.name}, fee: z.fee, zone: z.id, courier: k.id, courierName: k.name, outAt: new Date(end - 20 * 60000).toISOString(), deliveredAt: c.closedAt}); }
      if (!total(c)) continue;
      c.payments.push({id: uid(), method: pick([['Pix', 5], ['Cartão', 4], ['Dinheiro', 2]]), amount: total(c), shift: back ? 'historico-' + back : shift.id, at: c.closedAt});
      s.checks.push(c);
    }
  }
  const open = (table, name, min, lines) => s.checks.push({id: uid(), number: ++s.seq, token: uid(), table: s.tables[table].id, name, phone: '', openedAt: ago(min), status: 'aberta', lines, payments: []});
  open(0, 'Rafael', 48, [line(0, 3, 'entregue', 46), line(6, 2, 'entregue', 46), line(4, 1, 'preparando', 9, 'Sem vinagrete'), line(3, 2, 'pronto', 14)]);
  open(2, 'Camila', 26, [line(1, 4, 'preparando', 12), line(8, 2, 'entregue', 25), line(10, 1, 'pendente', 3)]);
  open(5, '', 7, [line(2, 2, 'pendente', 5, 'Bem passado'), line(7, 3, 'pronto', 6)]);
  s.products.push({id: uid(), name: 'Cerveja lata', category: 'Bebidas', price: 600, icon: '🍺', active: true, kitchen: false, description: '', photo: '', options: [['Brahma', 600], ['Skol', 600], ['Heineken', 900]].map(([name, price]) => ({id: uid(), name, price, active: true}))});
  const order = (name, phone, street, number, zone, min, lines, extra = {}) => { const z = s.zones[zone]; s.checks.push({id: uid(), kind: 'delivery', number: ++s.seq, token: uid(), table: null, name, phone, address: {street, number, district: z.name, complement: '', reference: ''}, fee: z.fee, zone: z.id, payHint: {method: 'Dinheiro', changeFor: 10000}, courier: '', openedAt: ago(min), status: 'aberta', lines, payments: [], ...extra}); };
  order('Patrícia', '5531900002001', 'Rua das Acácias', '120', 1, 18, [line(0, 4, 'preparando', 15), line(8, 2, 'pronto', 16)], {payHint: {method: 'Pix', changeFor: 0}});
  order('Fernando', '5531900002002', 'Avenida Brasil', '845', 2, 34, [line(4, 2, 'pronto', 31), line(6, 1, 'pronto', 31)]);
  order('Luciana', '5531900002003', 'Rua Sete', '33', 0, 41, [line(5, 1, 'entregue', 39), line(9, 2, 'entregue', 39)], {courier: s.couriers[0].id, courierName: 'Marcos', outAt: ago(9), address: {street: 'Rua Sete', number: '33', district: 'Centro', complement: 'Apto 202', reference: 'Prédio azul'}});
}

export const openShift = s => s.shifts.find(x => !x.closedAt);
export const openChecks = s => s.checks.filter(c => c.status === 'aberta');
export const isDelivery = c => c?.kind === 'delivery';
export const tableName = (s, c) => isDelivery(c) ? 'Delivery nº ' + c.number : s.tables.find(t => t.id === c.table)?.name || c.tableName || 'Mesa';
const shiftPayments = (s, shift) => s.checks.flatMap(c => c.payments.filter(p => p.shift === shift.id).map(p => ({...p, check: c.id, number: c.number, table: tableName(s, c)})));
export const cashExpected = (s, shift) => shift.initial
  + shiftPayments(s, shift).filter(p => !p.voided && p.method === 'Dinheiro').reduce((sum, p) => sum + p.amount, 0)
  + shift.movements.reduce((sum, m) => sum + (m.type === 'suprimento' ? m.amount : -m.amount), 0);
export function cashSummary(s) {
  const shift = openShift(s);
  if (!shift) return null;
  const payments = shiftPayments(s, shift).sort((a, b) => b.at.localeCompare(a.at)), live = payments.filter(p => !p.voided);
  return {...shift, payments, expected: cashExpected(s, shift), received: live.reduce((n, p) => n + p.amount, 0),
    byMethod: Object.fromEntries(methods.map(m => [m, live.filter(p => p.method === m).reduce((n, p) => n + p.amount, 0)]))};
}

/** Resumo de um período. `from` e `to` são dias no formato AAAA-MM-DD, os dois incluídos. */
export function report(checks, from, to) {
  const within = value => { const d = dayOf(value); return d >= from && d <= to; };
  const payments = checks.flatMap(livePayments).filter(p => within(p.at));
  const closed = checks.filter(c => c.status === 'fechada' && within(c.closedAt) && total(c) > 0);
  const items = Object.create(null), days = Object.create(null);
  for (let t = Date.parse(from + 'T12:00:00Z'), end = Date.parse(to + 'T12:00:00Z'), i = 0; t <= end && i < 400; t += 86400000, i++) days[new Date(t).toISOString().slice(0, 10)] = 0;
  for (const p of payments) days[dayOf(p.at)] += p.amount;
  for (const l of closed.flatMap(liveLines)) { const it = items[l.name] ??= {name: l.name, qty: 0, value: 0}; it.qty += l.qty; it.value += l.qty * l.price; }
  const sold = closed.reduce((n, c) => n + total(c), 0);
  return {from, to, received: payments.reduce((n, p) => n + p.amount, 0), closed: closed.length, ticket: closed.length ? Math.round(sold / closed.length) : 0,
    byMethod: Object.fromEntries(methods.map(m => [m, payments.filter(p => p.method === m).reduce((n, p) => n + p.amount, 0)])),
    days: Object.entries(days).map(([day, value]) => ({day, value})), items: Object.values(items).sort((a, b) => b.qty - a.qty || b.value - a.value)};
}
export function period(kind) {
  const to = today(), back = n => dayOf(Date.now() - n * 86400000);
  if (kind === 'hoje') return [to, to];
  if (kind === '30') return [back(29), to];
  if (kind === '90') return [back(89), to];
  if (kind === 'mes') return [to.slice(0, 8) + '01', to];
  return [back(6), to];
}

/* ---------- Delivery ---------- */
export const deliveryStepNames = {recebido: 'Recebido', preparando: 'Em preparo', pronto: 'Pronto para sair', saiu: 'Saiu para entrega', entregue: 'Entregue', cancelado: 'Cancelado'};
/** Etapa do pedido de delivery, tirada dos itens e das marcas de saída e de entrega. */
export function deliveryStep(c) {
  if (c.status === 'cancelada') return 'cancelado';
  if (c.deliveredAt) return 'entregue';
  if (c.outAt) return 'saiu';
  const lines = liveLines(c);
  if (lines.length && lines.every(l => ['pronto', 'entregue'].includes(l.status))) return 'pronto';
  return lines.some(l => l.status !== 'pendente') ? 'preparando' : 'recebido';
}
export const openDeliveries = s => openChecks(s).filter(isDelivery);
const plainKey = t => str(t, 60).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
/** Bairro cadastrado (e ativo) com o mesmo nome, sem ligar para acento e maiúscula. */
export const zoneFor = (s, district) => { const k = plainKey(district); return k ? s.zones.find(z => z.active !== false && plainKey(z.name) === k) : undefined; };
export const addressText = a => a ? [[a.street, a.number].filter(Boolean).join(', '), a.complement, a.district].filter(Boolean).join(' · ') : '';
function readAddress(a) {
  const x = {street: str(a.street, 120), number: str(a.number, 20), district: str(a.district, 60), complement: str(a.complement, 80), reference: str(a.reference, 120)};
  if (!x.street) fail('Informe a rua do cliente.');
  if (!x.number) fail('Informe o número da casa. Se não tiver, use S/N.');
  if (!x.district) fail('Informe o bairro.');
  return x;
}
/** Taxa digitada ou, se não vier, a do bairro cadastrado. */
function readFee(s, a, address) {
  const fee = a.fee === undefined || a.fee === null || a.fee === '' ? zoneFor(s, address.district)?.fee ?? 0 : a.fee;
  if (!money(fee) || fee > 100000) fail('Taxa de entrega inválida.');
  return fee;
}
const readHint = a => ({method: methods.includes(a.payMethod) ? a.payMethod : '', changeFor: a.payMethod === 'Dinheiro' && money(a.changeFor) ? a.changeFor : 0});
/** Para quem não precisa do endereço completo (pedido já encerrado): fica só o bairro, que serve para os relatórios. */
export const coldAddress = c => isDelivery(c) ? {...c, address: {district: c.address?.district || ''}} : c;

/* ---------- Opções do produto (marca, tipo ou tamanho: Brahma, Heineken, long neck...) ---------- */
/** Produto com opções só entra no pedido com uma opção escolhida, e cada opção tem preço próprio. */
export const sellingOptions = p => (p.options || []).filter(o => o.active);
function readOptions(list, p) {
  if (!Array.isArray(list) || list.length > 20) fail('Use no máximo 20 opções por produto.');
  const seen = new Set(), known = new Set((p?.options || []).map(o => o.id));
  return list.map(o => {
    const name = str(o?.name, 40);
    if (!name) fail('Dê um nome para cada opção, como Heineken ou Long neck.');
    if (seen.has(name.toLowerCase())) fail('A opção ' + name + ' está repetida.');
    seen.add(name.toLowerCase());
    if (!money(o.price) || o.price === 0 || o.price > 100000000) fail('Informe o preço de ' + name + '.');
    return {id: known.has(o.id) ? o.id : uid(), name, price: o.price, active: o.active !== false};
  });
}

/* ---------- Pedido pelo link do cliente ---------- */
export const guestModes = {off: 'Desligado: o cliente só acompanha a conta', confirm: 'A equipe confirma antes de ir para a cozinha', direct: 'Entra direto na cozinha'};
export const waitingRequests = c => (c.requests || []).filter(r => r.status === 'aguardando');
const items = a => Array.isArray(a.items) ? a.items : [a];
/** Monta as linhas do pedido com o preço de agora (congelado), conferindo produto, opção e quantidade. */
function makeLines(s, list, actor, now, maxItems, maxQty, noteSize = 250) {
  if (!list.length || list.length > maxItems) fail(list.length ? 'Pedido grande demais. Mande em partes.' : 'Escolha pelo menos um produto.');
  return list.map(it => {
    const p = need(s.products.find(p => p.id === it?.product && p.active), 'Um dos produtos não está mais disponível.');
    if (!Number.isInteger(it.qty) || it.qty < 1 || it.qty > maxQty) fail('Quantidade inválida. Use de 1 a ' + maxQty + '.');
    const o = p.options?.length ? need(p.options.find(o => o.id === it.option && o.active), 'Escolha a opção de ' + p.name + '. Ela pode ter acabado.') : null;
    return {id: uid(), productId: p.id, ...(o ? {optionId: o.id} : {}), name: o ? p.name + ' ' + o.name : p.name, icon: p.icon, price: o ? o.price : p.price, qty: it.qty, note: str(it.note, noteSize), by: actor, status: p.kitchen === false ? 'pronto' : 'pendente', ...(p.kitchen === false ? {direct: true} : {}), createdAt: now, stageAt: now};
  });
}

/* ---------- Permissões e operações ---------- */
const roles = {
  owner: ['requestAccept','requestReject','open','add','stage','deliver','cancelLine','contact','move','discard','pay','voidPay','close','product','table','tableEdit','tableRemove','shiftOpen','movement','shiftClose','rename','settings','deliveryOpen','deliveryEdit','dispatch','courierSet','deliveryBack','deliveryDone','deliveryCancel','courier','zone'],
  attendant: ['requestAccept','requestReject','open','add','stage','deliver','contact','move','discard','deliveryOpen','deliveryEdit','dispatch','courierSet','deliveryBack','deliveryDone'],
  kitchen: ['stage'],
  guest: ['guestOrder'],
  cashier: ['requestAccept','requestReject','stage','deliver','contact','discard','pay','close','shiftOpen','movement','shiftClose','deliveryOpen','deliveryEdit','dispatch','courierSet','deliveryBack','deliveryDone']
};
export const can = (role, type) => typeof role === 'string' && Object.hasOwn(roles, role) && roles[role].includes(type);
export const nextStage = {pendente: 'preparando', preparando: 'pronto', pronto: 'entregue'};
export const previousStage = {preparando: 'pendente', pronto: 'preparando', entregue: 'pronto'};
const stageName = {pendente: 'Recebido', preparando: 'Em preparo', pronto: 'Pronto', entregue: 'Entregue'};
/** Cozinha controla o preparo; garçom e caixa só confirmam (ou desfazem) a entrega na mesa. */
export function canStage(role, from, to) {
  if (nextStage[from] !== to && previousStage[from] !== to) return false;
  if (role === 'owner' || role === 'kitchen') return true;
  return can(role, 'stage') && ['pronto', 'entregue'].includes(from) && ['pronto', 'entregue'].includes(to);
}

export function apply(s, a, role = 'owner', actor = 'Demonstração') {
  if (!can(role, a?.type)) fail('Seu perfil não tem permissão para esta operação.');
  if (!s.active) fail('Estabelecimento suspenso.');
  const now = new Date().toISOString();
  const getCheck = () => need(s.checks.find(c => c.id === a.check && c.status === 'aberta'), 'Esta comanda já foi fechada.');
  const label = c => tableName(s, c) + (c.number && !isDelivery(c) ? ', comanda ' + c.number : '');
  const getDelivery = () => { const c = getCheck(); if (!isDelivery(c)) fail('Esta comanda não é de delivery.'); return c; };
  const pickCourier = id => { if (!id) return null; return need(s.couriers.find(x => x.id === id && x.active !== false), 'Escolha um entregador ativo.'); };
  const sameStage = 'No delivery, a saída da cozinha é marcada em “Saiu para entrega”.';
  const freeTable = id => { const t = need(s.tables.find(t => t.id === id), 'Escolha uma mesa válida.'); if (openChecks(s).some(c => c.table === t.id)) fail(t.name + ' já tem comanda aberta.'); return t; };
  let details = '';
  switch (a.type) {
    case 'open': {
      const table = freeTable(a.table), phone = normalizePhone(a.phone);
      const c = {id: uid(), number: ++s.seq, token: uid(), table: table.id, name: str(a.name, 60), phone, openedAt: now, status: 'aberta', lines: [], payments: []};
      s.checks.push(c); a.check = c.id; details = label(c); break;
    }
    case 'add': {
      const c = getCheck(), items = Array.isArray(a.items) ? a.items : [a];
      if (c.outAt) fail('Este pedido já saiu para entrega. Abra um novo pedido.');
      const lines = makeLines(s, items, actor, now, 50, 99);
      c.lines.push(...lines); details = label(c) + ': ' + lines.map(l => l.qty + '× ' + l.name).join(', '); break;
    }
    case 'guestOrder': {
      // O cliente pede pelo link. Dependendo do ajuste da loja, vai direto para a cozinha ou espera alguém da equipe confirmar.
      const c = getCheck(), mode = s.settings.guestOrders;
      if (mode === 'off') fail('Esta loja não recebe pedidos pelo link. Chame alguém da equipe.');
      if (c.outAt) fail('Seu pedido já saiu para entrega.');
      const lines = makeLines(s, items(a), actor, now, 20, 20, 120), what = lines.map(l => l.qty + '× ' + l.name).join(', ');
      if (mode === 'direct') { c.lines.push(...lines); details = label(c) + ' pelo link: ' + what; break; }
      c.requests ??= [];
      if (c.requests.filter(r => r.status === 'aguardando').length >= 5) fail('Aguarde a equipe confirmar os pedidos que você já mandou.');
      c.requests.push({id: uid(), at: now, status: 'aguardando', lines}); c.requests = c.requests.slice(-10);
      details = label(c) + ', pedido pelo link: ' + what; break;
    }
    case 'requestAccept': case 'requestReject': {
      const c = getCheck(), r = need(c.requests?.find(r => r.id === a.request && r.status === 'aguardando'), 'Este pedido do cliente já foi respondido.');
      if (a.type === 'requestReject') { Object.assign(r, {status: 'recusado', reason: str(a.reason), answeredAt: now}); details = label(c) + ': recusou pedido pelo link'; break; }
      if (c.outAt) fail('Este pedido já saiu para entrega.');
      c.lines.push(...r.lines.map(l => ({...l, createdAt: now, stageAt: now, acceptedBy: actor})));
      c.requests = c.requests.filter(x => x !== r); details = label(c) + ': aceitou ' + r.lines.map(l => l.qty + '× ' + l.name).join(', '); break;
    }
    case 'stage': {
      const c = getCheck(), l = need(c.lines.find(l => l.id === a.line), 'Item não encontrado.');
      if (l.status === a.status) return s;
      if (isDelivery(c) && (a.status === 'entregue' || l.status === 'entregue')) fail(sameStage);
      if (!canStage(role, l.status, a.status)) fail('Este item já mudou de etapa. Confira a tela.');
      l.status = a.status; l.stageAt = now; if (a.status === 'pronto') l.readyAt ??= now; else if (a.status !== 'entregue') delete l.readyAt;
      details = label(c) + ': ' + l.name + ', ' + stageName[l.status].toLowerCase(); break;
    }
    case 'deliver': {
      const c = getCheck(), ready = c.lines.filter(l => l.status === 'pronto');
      if (isDelivery(c)) fail(sameStage);
      if (!ready.length) fail('Nenhum item pronto para entregar.');
      for (const l of ready) { l.status = 'entregue'; l.stageAt = now; }
      details = label(c) + ': ' + ready.length + (ready.length === 1 ? ' item entregue' : ' itens entregues'); break;
    }
    case 'cancelLine': {
      const c = getCheck(), l = need(c.lines.find(l => l.id === a.line && l.status !== 'cancelado'), 'Este item já foi cancelado.'), reason = str(a.reason);
      if (!reason) fail('Informe o motivo do cancelamento.');
      if (total(c) - l.price * l.qty < paid(c)) fail('O cliente já pagou mais que o novo total. Cancele um pagamento antes.');
      l.status = 'cancelado'; l.reason = reason; details = label(c) + ': ' + l.qty + '× ' + l.name + ' (' + reason + ')'; break;
    }
    case 'contact': {
      const c = getCheck(), phone = normalizePhone(a.phone);
      if (isDelivery(c) && !phone) fail('Informe o WhatsApp do cliente.');
      // Trocou o número: o link antigo morre, para quem recebeu por engano não ver a conta.
      if (c.phone && c.phone !== phone) c.token = uid();
      c.name = str(a.name, 60); c.phone = phone; details = label(c); break;
    }
    case 'move': { if (isDelivery(getCheck())) fail('Pedido de delivery não tem mesa.'); const c = getCheck(), from = tableName(s, c), t = freeTable(a.table); c.table = t.id; details = from + ' para ' + t.name; break; }
    case 'discard': {
      const c = getCheck();
      if (waitingRequests(c).length) fail('O cliente mandou um pedido pelo link. Aceite ou recuse antes.');
      if (liveLines(c).length || livePayments(c).length) fail('Só dá para descartar comanda sem itens e sem pagamentos.');
      c.status = 'descartada'; c.closedAt = now; c.tableName = tableName(s, c); details = label(c); break;
    }
    case 'pay': {
      const c = getCheck(), shift = need(openShift(s), 'Abra o caixa antes de receber.');
      if (a.due !== undefined && a.due !== due(c)) fail('O saldo mudou para ' + brl(due(c)) + '. Confira antes de receber.');
      if (!methods.includes(a.method)) fail('Escolha a forma de pagamento.');
      if (!money(a.amount) || a.amount === 0) fail('Informe o valor recebido.');
      if (a.amount > due(c)) fail('O valor passa do saldo de ' + brl(due(c)) + '.');
      c.payments.push({id: uid(), method: a.method, amount: a.amount, shift: shift.id, at: now, by: actor}); details = label(c) + ': ' + brl(a.amount) + ' em ' + a.method; break;
    }
    case 'voidPay': {
      const c = getCheck(), p = need(c.payments.find(p => p.id === a.payment && !p.voided), 'Este pagamento já foi cancelado.'), reason = str(a.reason);
      if (!reason) fail('Informe o motivo.');
      const shift = openShift(s);
      if (shift?.id !== p.shift) fail('O caixa desse pagamento já foi fechado.');
      if (p.method === 'Dinheiro' && p.amount > cashExpected(s, shift)) fail('Não há dinheiro suficiente na gaveta para devolver.');
      Object.assign(p, {voided: true, voidedAt: now, reason}); details = label(c) + ': ' + brl(p.amount) + ' em ' + p.method + ' (' + reason + ')'; break;
    }
    case 'close': {
      const c = getCheck();
      if (waitingRequests(c).length) fail('O cliente mandou um pedido pelo link. Aceite ou recuse antes de fechar.');
      if (!liveLines(c).length) fail('Comanda sem itens. Use “Descartar comanda”.');
      if (isDelivery(c) && !c.deliveredAt) fail('Marque o pedido como entregue ao cliente antes de fechar.');
      if (due(c) !== 0) fail('Ainda falta receber ' + brl(due(c)) + '.');
      if (c.lines.some(l => !['entregue', 'cancelado'].includes(l.status))) fail('Ainda há itens para entregar.');
      c.status = 'fechada'; c.closedAt = now; c.tableName = tableName(s, c); details = label(c) + ': ' + brl(total(c)); break;
    }
    case 'product': {
      const name = str(a.name), category = str(a.category, 50);
      if (!name || !category) fail('Informe nome e categoria.');
      const p = a.id ? need(s.products.find(p => p.id === a.id), 'Produto não encontrado.') : null, options = a.options === undefined ? p?.options || [] : readOptions(a.options, p);
      if (!options.length && (!money(a.price) || a.price === 0 || a.price > 100000000)) fail('Informe um preço maior que zero.');
      // Com opções (Brahma, Heineken, long neck...), o preço do produto é o menor preço disponível, para mostrar "a partir de".
      const selling = options.filter(o => o.active), price = options.length ? Math.min(...(selling.length ? selling : options).map(o => o.price)) : a.price;
      const icon = [...new Intl.Segmenter('pt-BR').segment(str(a.icon, 40))][0]?.segment || '🍽️';
      const photo = a.photo === undefined ? p?.photo || '' : str(a.photo, 400000);
      if (photo && !/^([-a-f0-9]{36}|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/.test(photo)) fail('Foto inválida. Escolha outra.');
      const data = {name, category, photo, price, options, description: str(a.description, 250), icon, active: a.active !== false, kitchen: a.kitchen === undefined ? p?.kitchen ?? category !== 'Bebidas' : a.kitchen === true};
      if (p) Object.assign(p, data); else s.products.push({id: uid(), ...data});
      details = name + ', ' + (options.length ? options.map(o => o.name + ' ' + brl(o.price)).join(', ') : brl(price)); break;
    }
    case 'table': case 'tableEdit': {
      const name = str(a.name, 40), t = a.type === 'tableEdit' ? need(s.tables.find(t => t.id === a.id), 'Mesa não encontrada.') : null;
      if (!name) fail('Informe o nome da mesa.');
      if (s.tables.some(x => x !== t && x.name.toLowerCase() === name.toLowerCase())) fail('Já existe uma mesa com esse nome.');
      if (t) { details = t.name + ' para ' + name; t.name = name; } else { s.tables.push({id: uid(), name}); details = name; }
      break;
    }
    case 'tableRemove': {
      const t = need(s.tables.find(t => t.id === a.id), 'Mesa não encontrada.');
      if (openChecks(s).some(c => c.table === t.id)) fail('Feche a comanda de ' + t.name + ' antes de remover a mesa.');
      for (const c of s.checks) if (c.table === t.id) c.tableName ??= t.name;
      s.tables = s.tables.filter(x => x !== t); details = t.name; break;
    }
    case 'shiftOpen':
      if (openShift(s)) fail('O caixa já está aberto.');
      if (!money(a.initial)) fail('Informe o dinheiro inicial (pode ser zero).');
      s.shifts.push({id: uid(), initial: a.initial, openedAt: now, openedBy: actor, movements: []}); details = 'Inicial ' + brl(a.initial); break;
    case 'movement': {
      const shift = need(openShift(s), 'Abra o caixa primeiro.'), reason = str(a.reason);
      if (!['suprimento', 'sangria'].includes(a.kind) || !money(a.amount) || !a.amount || !reason) fail('Informe valor e motivo.');
      if (a.kind === 'sangria' && a.amount > cashExpected(s, shift)) fail('A gaveta tem só ' + brl(cashExpected(s, shift)) + '.');
      shift.movements.push({id: uid(), type: a.kind, amount: a.amount, reason, at: now, by: actor}); details = (a.kind === 'sangria' ? 'Sangria' : 'Suprimento') + ' de ' + brl(a.amount) + ' (' + reason + ')'; break;
    }
    case 'shiftClose': {
      const shift = need(openShift(s), 'O caixa não está aberto.'), expected = cashExpected(s, shift);
      if (!money(a.counted)) fail('Informe o dinheiro contado.');
      if (expected !== a.counted && !str(a.reason)) fail('Contado ' + brl(a.counted) + ', esperado ' + brl(expected) + '. Informe o motivo da diferença.');
      Object.assign(shift, {closedAt: now, closedBy: actor, counted: a.counted, expected, reason: str(a.reason)}); details = 'Contado ' + brl(a.counted) + ', esperado ' + brl(expected); break;
    }
    case 'rename': s.name = need(str(a.name), 'Informe o nome.'); details = s.name; break;
    case 'settings': {
      const text = str(a.waText, 900), delivery = a.waDeliveryText === undefined ? s.settings.waDeliveryText : str(a.waDeliveryText, 900);
      if (!text.includes('{link}')) fail('A mensagem precisa ter {link}, onde entra o link da comanda.');
      if (!delivery.includes('{link}')) fail('A mensagem do delivery precisa ter {link}, onde entra o link do pedido.');
      const guest = a.guestOrders === undefined ? s.settings.guestOrders : a.guestOrders;
      if (typeof guest !== 'string' || !Object.hasOwn(guestModes, guest)) fail('Escolha como recebe pedidos pelo link.');
      Object.assign(s.settings, {waAuto: a.waAuto === true, waText: text, waDeliveryText: delivery, guestOrders: guest}); break;
    }
    case 'deliveryOpen': {
      const name = need(str(a.name, 60), 'Informe o nome do cliente.'), phone = need(normalizePhone(a.phone), 'Informe o WhatsApp do cliente.'), address = readAddress(a);
      const c = {id: uid(), kind: 'delivery', number: ++s.seq, token: uid(), table: null, name, phone, address, fee: readFee(s, a, address), zone: zoneFor(s, address.district)?.id || '', payHint: readHint(a), courier: '', openedAt: now, status: 'aberta', lines: [], payments: []};
      s.checks.push(c); a.check = c.id; details = label(c) + ': ' + name + ', ' + address.district; break;
    }
    case 'deliveryEdit': {
      const c = getDelivery(), name = need(str(a.name, 60), 'Informe o nome do cliente.'), phone = need(normalizePhone(a.phone), 'Informe o WhatsApp do cliente.'), address = readAddress(a), fee = readFee(s, a, address);
      if (c.deliveredAt) fail('Este pedido já foi entregue.');
      if (itemsTotal(c) + fee < paid(c)) fail('O cliente já pagou mais que o novo total. Cancele um pagamento antes.');
      if (c.phone !== phone) c.token = uid(); // número novo: o link antigo para de abrir
      Object.assign(c, {name, phone, address, fee, zone: zoneFor(s, address.district)?.id || '', payHint: readHint(a)}); details = label(c) + ': ' + name + ', ' + address.district; break;
    }
    case 'dispatch': {
      const c = getDelivery(), lines = liveLines(c), courier = pickCourier(a.courier);
      if (c.outAt) fail('Este pedido já saiu para entrega.');
      if (!lines.length) fail('Lance os itens antes de despachar.');
      if (lines.some(l => !['pronto', 'entregue'].includes(l.status))) fail('Ainda há itens na cozinha.');
      if (!courier && s.couriers.some(x => x.active !== false)) fail('Escolha o entregador.');
      for (const l of lines) if (l.status === 'pronto') { l.status = 'entregue'; l.stageAt = now; }
      Object.assign(c, {outAt: now, courier: courier?.id || '', courierName: courier?.name || ''}); details = label(c) + (courier ? ' com ' + courier.name : ''); break;
    }
    case 'courierSet': {
      const c = getDelivery(), courier = pickCourier(a.courier);
      if (c.deliveredAt) fail('Este pedido já foi entregue.');
      if (!courier && c.outAt) fail('Escolha o entregador.');
      Object.assign(c, {courier: courier?.id || '', courierName: courier?.name || ''}); details = label(c) + ': ' + (courier?.name || 'sem entregador'); break;
    }
    case 'deliveryBack': {
      const c = getDelivery();
      if (!c.outAt) fail('O pedido ainda não saiu para entrega.');
      if (c.deliveredAt) fail('Este pedido já foi entregue.');
      delete c.outAt; for (const l of c.lines) if (l.status === 'entregue') { l.status = 'pronto'; l.stageAt = now; }
      details = label(c) + ': voltou para a loja'; break;
    }
    case 'deliveryDone': {
      const c = getDelivery();
      if (!c.outAt) fail('Marque “Saiu para entrega” primeiro.');
      if (c.deliveredAt) fail('Este pedido já foi entregue.');
      c.deliveredAt = now;
      // Já pago (Pix antes, por exemplo): entregou, encerrou. Senão, fica aberto até o caixa receber.
      if (due(c) === 0) Object.assign(c, {status: 'fechada', closedAt: now, tableName: tableName(s, c)});
      details = label(c) + (due(c) ? ': falta receber ' + brl(due(c)) : ': concluído, ' + brl(total(c))); break;
    }
    case 'deliveryCancel': {
      const c = getDelivery(), reason = str(a.reason);
      if (!reason) fail('Informe o motivo do cancelamento.');
      if (c.deliveredAt) fail('Este pedido já foi entregue.');
      if (livePayments(c).length) fail('Cancele os pagamentos deste pedido antes.');
      for (const l of c.lines) if (l.status !== 'cancelado') Object.assign(l, {status: 'cancelado', reason, stageAt: now});
      Object.assign(c, {status: 'cancelada', closedAt: now, reason, tableName: tableName(s, c)}); details = label(c) + ' (' + reason + ')'; break;
    }
    case 'courier': {
      const name = str(a.name, 60), x = a.id ? need(s.couriers.find(x => x.id === a.id), 'Entregador não encontrado.') : null;
      if (name.length < 2) fail('Informe o nome do entregador.');
      if (s.couriers.some(y => y !== x && y.name.toLowerCase() === name.toLowerCase())) fail('Já existe um entregador com esse nome.');
      const data = {name, phone: normalizePhone(a.phone), active: a.active !== false};
      if (x) Object.assign(x, data); else s.couriers.push({id: uid(), ...data});
      details = name + (data.active ? '' : ', inativo'); break;
    }
    case 'zone': {
      const name = str(a.name, 60), x = a.id ? need(s.zones.find(z => z.id === a.id), 'Bairro não encontrado.') : null;
      if (name.length < 2) fail('Informe o bairro.');
      if (!money(a.fee) || a.fee > 100000) fail('Informe a taxa de entrega (pode ser zero).');
      if (s.zones.some(z => z !== x && plainKey(z.name) === plainKey(name))) fail('Esse bairro já está cadastrado.');
      const data = {name, fee: a.fee, active: a.active !== false};
      if (x) Object.assign(x, data); else s.zones.push({id: uid(), ...data});
      details = name + ', ' + brl(a.fee); break;
    }
    default: fail('Operação inválida.');
  }
  s.audit.unshift({id: uid(), at: now, actor, type: a.type, details: details.slice(0, 300)});
  s.version++;
  return s;
}

/** O que o cliente vê pelo link. Nunca inclui nome, telefone, observações, pagamentos ou quem atendeu. */
export function guestView(s, token) {
  const c = s.checks.find(x => x.token === token && x.status === 'aberta');
  if (!c || !s.active) return null;
  return {shop: s.name, table: tableName(s, c), number: c.number, openedAt: c.openedAt, ...(isDelivery(c) ? {kind: 'delivery', step: deliveryStep(c), fee: c.fee || 0} : {}),
    lines: liveLines(c).map(({productId, name, icon, qty, price, status, createdAt}) => ({name, icon, photo: s.products.find(p => p.id === productId)?.photo || '', qty, price, status, createdAt})), total: total(c), paid: paid(c), due: due(c),
    ordering: s.settings.guestOrders !== 'off' && !c.outAt ? s.settings.guestOrders : 'off',
    requests: (c.requests || []).map(r => ({id: r.id, at: r.at, status: r.status, reason: r.reason || '', lines: r.lines.map(({name, qty, price, note}) => ({name, qty, price, note}))})),
    menu: s.products.filter(p => p.active && (!p.options?.length || p.options.some(o => o.active))).map(p => ({id: p.id, name: p.name, category: p.category, description: p.description || '', icon: p.icon, photo: p.photo || '', price: p.price, options: sellingOptions(p).map(({id, name, price}) => ({id, name, price}))}))};
}

/** Recorte do estabelecimento para cada perfil: ninguém recebe do servidor o que não usa. */
export function shopView(s, role) {
  const open = openChecks(s), closed = s.checks.filter(c => c.status === 'fechada' || c.status === 'cancelada').sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 20);
  const base = {id: s.id, name: s.name, version: s.version, active: s.active, tables: s.tables, shiftOpen: !!openShift(s)};
  if (role === 'kitchen') return {...base, products: [], settings: {}, shifts: [], audit: [], users: [], cash: null,
    couriers: [], zones: [], checks: open.map(c => ({id: c.id, kind: c.kind || '', number: c.number, table: c.table, status: c.status, openedAt: c.openedAt, name: '', phone: '', token: '', payments: [], requests: [], lines: c.lines.map(l => ({...l, price: 0}))}))};
  const finance = role === 'owner' || role === 'cashier';
  return {...base, products: s.products, settings: s.settings, couriers: s.couriers, zones: s.zones, checks: [...open, ...closed.map(c => role === 'owner' ? c : coldAddress({...c, phone: ''}))],
    shifts: finance ? s.shifts.filter(x => x.closedAt).slice(-20) : [], cash: finance ? cashSummary(s) : null, audit: role === 'owner' ? s.audit.slice(0, 80) : [], users: role === 'owner' ? s.users : []};
}
