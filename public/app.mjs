import {newShop, upgrade, apply, due, total, openChecks, guestView, shopView, report, period, methods, can, tableName, waMessage, nextStage, previousStage, uid, liveLines} from './core.mjs';
import {$, e, brl, figure, stages, roleNames, store, icon, btn, field, moneyField, phoneField, choose, check, parseMoney, morph, flash, openModal, closeModal, modal, logo, digits, plural} from './ui.mjs';
import * as views from './views.mjs';
import {startGuest} from './guest.mjs';
import {insights} from './bi.mjs';
import {draw} from './charts.mjs';

const root = $('#app');
let live = false, data = null, report_ = null, reportOld = true, reportBusy = false, wa = null, drafts = new Map(), known = null;
const ui = {view: 'salao', check: null, pane: 'conta', category: 'Todos', query: '', stage: 'pendente', period: '7', metric: 'received', settingsTab: '', sound: store.get('comanda-som') !== 'nao'};

/* ---------- Demonstração: tudo fica neste navegador ---------- */
const demoKey = 'ideats-v3'; let demo;
function demoLoad() {
  try { const x = JSON.parse(store.get(demoKey)); if (x?.shops?.length) { x.shops.forEach(upgrade); return x; } } catch {}
  const s = newShop('Espetaria do Bairro', true);
  s.users = [{id: uid(), name: 'Proprietário', email: 'dono@exemplo.com', role: 'owner'}, {id: uid(), name: 'Bianca', email: 'bianca@exemplo.com', role: 'attendant'}, {id: uid(), name: 'Seu Zé', email: 'ze@exemplo.com', role: 'kitchen'}];
  return {shops: [s], selected: s.id, root: false, audit: []};
}
const demoSave = () => store.set(demoKey, JSON.stringify(demo));
const demoShop = () => demo.shops.find(s => s.id === demo.selected);
function demoState() {
  if (demo.root && !demo.selected) return {me: {name: 'ID System', role: 'super'}, shops: demo.shops.map(s => ({id: s.id, name: s.name, active: s.active, users: s.users.length})), admins: [{id: 'demo', name: 'ID System', email: 'admin@exemplo.com', active: true}], platformAudit: demo.audit};
  const s = demoShop(), shop = shopView(s, 'owner'); shop.week = report(s.checks, ...period('7'));
  return structuredClone({me: {name: demo.root ? 'ID System' : 'Proprietário', role: demo.root ? 'super' : 'owner', support: demo.root ? demo.selected : null}, shop, whatsapp: false});
}

/* ---------- Conversa com o servidor ---------- */
async function api(path, body) {
  const send = () => fetch('/api/' + path, body === undefined ? {cache: 'no-store'} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  let r;
  // Uma nova tentativa é segura: operações levam um identificador e o servidor ignora a repetida.
  try { r = await send(); } catch { if (body !== undefined && !body.op) throw Error('Sem conexão. Tente de novo.'); await new Promise(ok => setTimeout(ok, 900)); try { r = await send(); } catch { throw Error('Sem conexão com o sistema. Confira a internet e tente de novo.'); } }
  let j; try { j = await r.json(); } catch { throw Error('O sistema não respondeu. Tente de novo em instantes.'); }
  if (!r.ok) throw Object.assign(Error(j.error || 'Não foi possível concluir.'), {status: r.status});
  return j;
}
let refreshing = null, again = false;
/** Busca os dados mais novos. Pedidos simultâneos viram um só, com mais uma volta no fim. */
function refresh() {
  if (refreshing) { again = true; return refreshing; }
  return refreshing = (async () => { do { again = false; try { data = live ? await api('state') : demoState(); } catch (err) { if (err.status !== 401) throw err; signedOut(); } } while (again); })().finally(() => { refreshing = null; }).then(() => { listenKitchen(); render(); connectStream(); });
}
function signedOut() { data = null; ui.view = 'salao'; ui.check = null; drafts.clear(); known = null; report_ = reportFor = null; wa = null; stream?.close(); stream = null; streamShop = null; if (modal.open) closeModal(); }
/** Executa uma operação. Lança erro com texto pronto; quem chama decide onde mostrar. */
async function act(a) {
  let result;
  if (live) result = await api('action', {...a, op: uid()});
  else { const copy = {...a}, s = demoShop(); apply(s, copy); demoSave(); result = {check: copy.check}; }
  reportOld = true;
  try { await refresh(); } catch { flash('Salvo. A tela atualiza quando a conexão voltar.'); }
  return result;
}
let stream = null, streamShop = null;
function connectStream() {
  const id = live && data?.shop?.id || null;
  if (id === streamShop) return;
  stream?.close(); stream = null; streamShop = id;
  if (!id) return;
  stream = new EventSource('/api/events');
  const soon = () => { clearTimeout(soon.t); soon.t = setTimeout(() => refresh().catch(() => {}), 120); };
  stream.addEventListener('mudou', () => { reportOld = true; soon(); }); stream.addEventListener('encerrada', soon);
}

/* ---------- Som da cozinha ---------- */
let audio;
function listenKitchen() {
  if (!data?.shop) { known = null; return; }
  const now = new Set(openChecks(data.shop).flatMap(c => c.lines).filter(l => l.status === 'pendente').map(l => l.id));
  if (known && ui.sound && ui.view === 'cozinha' && [...now].some(id => !known.has(id))) beep();
  known = now;
}
function beep() {
  try {
    audio ??= new AudioContext(); audio.resume();
    [0, .18].forEach((t, i) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = i ? 1175 : 880; g.gain.setValueAtTime(.25, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + t + .3); o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .32); });
  } catch {}
}

/* ---------- Tela ---------- */
const role = () => data.me.role === 'super' ? 'owner' : data.me.role;
const navFor = {owner: ['salao', 'cozinha', 'caixa', 'cardapio', 'relatorios', 'ajustes'], attendant: ['salao', 'ajustes'], kitchen: ['cozinha', 'ajustes'], cashier: ['salao', 'caixa', 'relatorios', 'ajustes'], platform: ['lojas', 'admins', 'historico', 'ajustes']};
const navNames = {salao: 'Salão', cozinha: 'Cozinha', caixa: 'Caixa', cardapio: 'Cardápio', relatorios: 'Relatórios', ajustes: 'Ajustes', lojas: 'Lojas', admins: 'Super Admins', historico: 'Histórico'};
const nav = () => data.shop ? navFor[role()] : navFor.platform;
const currentCheck = () => data.shop?.checks.find(c => c.id === ui.check);
const draft = () => drafts.get(ui.check) || [];
function context() {
  const r = data.shop ? role() : 'super';
  return {...ui, data, shop: data.shop, me: data.me, role: r, live, whatsapp: data.whatsapp, wa, report: report_, reportBusy, draft: draft(), can: type => can(r, type)};
}
function render() {
  if (!data) { if (!$('.entrada', root)) morph(root, views.login()); return; }
  if (!nav().includes(ui.view)) ui.view = nav()[0];
  const ctx = context(), c = ui.view === 'salao' && currentCheck(), s = data.shop;
  if (ui.view === 'salao' && ui.check && !c) ui.check = null;
  const attention = s ? openChecks(s).flatMap(c => c.lines).filter(l => l.status === (role() === 'kitchen' ? 'pendente' : 'pronto')).length : 0;
  const badge = k => attention && ((k === 'salao' && role() !== 'kitchen') || (k === 'cozinha' && role() === 'kitchen')) ? '<em>' + attention + '</em>' : '';
  const links = nav().map(k => '<button type="button" data-act="nav" data-id="' + k + '"' + (ui.view === k ? ' aria-current="page"' : '') + '>' + icon(k) + '<span>' + navNames[k] + '</span>' + badge(k) + '</button>').join('');
  morph(root, '<div class="casca"><aside class="lado">' + logo + '<nav aria-label="Principal">' + links + '</nav><div class="quem"><b>' + e(s?.name || 'ID System') + '</b><small>' + e(data.me.name) + '</small></div></aside><main class="tela' + (ui.view === 'relatorios' ? ' bi' : '') + '" data-key="tela-' + ui.view + (c ? c.id : '') + '">'
    + (data.me.support ? '<div class="faixa"><span>Você está em ' + e(s.name) + ' como suporte.</span>' + btn('Sair do suporte', 'shopExit', {cls: 'leve'}) + '</div>' : !live && demo.root ? '<div class="faixa"><span>Painel de quem administra todas as lojas.</span>' + btn('Voltar para a loja', 'demoShop', {cls: 'leve'}) + '</div>' : !live ? '<div class="faixa demo"><span>Demonstração com dados fictícios, salvos só neste navegador.</span></div>' : '')
    + (c ? views.comanda(ctx, c) : views[ui.view](ctx)) + '</main><nav class="rodape" aria-label="Principal">' + links + '</nav></div>');
  if (ui.view === 'relatorios') { drawCharts(); keepReport(); }
  if (ui.view === 'ajustes' && live && data.whatsapp && role() === 'owner' && s && !wa) loadWa();
}
const go = changes => { Object.assign(ui, changes); render(); scrollTo(0, 0); };
/** Busca o relatório quando falta, quando o período mudou ou quando entrou venda nova (no máximo a cada 3 segundos). */
let reportFor = null, reportAt = 0, reportTimer = null;
function keepReport() {
  if (reportFor === ui.period) return;
  if (report_?.kind !== ui.period) return loadReport();
  if (reportOld && !reportTimer) reportTimer = setTimeout(() => { reportTimer = null; if (ui.view === 'relatorios' && data?.shop) loadReport(); }, Math.max(0, reportAt + 3000 - Date.now()));
}
async function loadReport() {
  const kind = reportFor = ui.period; reportOld = false; reportBusy = !!report_ && report_.kind !== kind; if (reportBusy) $('.bi-corpo')?.classList.add('somando');
  try {
    const r = live ? await api('report?periodo=' + kind) : insights(demoShop(), demoShop().checks, kind);
    if (reportFor !== kind) return;
    report_ = r; reportFor = null;
  } catch (err) { if (reportFor !== kind) return; flash(err.message); setTimeout(() => { if (reportFor === kind) { reportFor = null; if (data) render(); } }, 10000); }
  reportBusy = false; reportAt = Date.now(); if (data) render();
}
async function loadWa() { try { wa = await api('whatsapp'); } catch (err) { wa = {state: 'erro', error: err.message}; } render(); }

/** Desenha os gráficos na largura de cada quadro. Só anima quando a pessoa troca o período ou a medida. */
function drawCharts() {
  if (!report_) return;
  const order = views.orderOf(data.shop);
  for (const box of root.querySelectorAll('[data-chart]')) {
    const width = Math.floor(box.clientWidth); if (!width) continue;
    const name = box.dataset.chart, look = report_.kind + (name === 'flow' ? ui.metric : ''), key = look + width + JSON.stringify([report_.kpis, report_.days.at(-1), report_.slots.length]);
    if (box.drawn === key) continue;
    box.classList.toggle('entra', box.look !== look); box.drawn = key; box.look = look;
    box.innerHTML = draw[name](report_, width, {metric: ui.metric, order});
  }
}
let resizing; addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (ui.view === 'relatorios' && data?.shop) drawCharts(); }, 150); });

/* ---------- Dica dos gráficos ---------- */
const hint = document.createElement('div'); hint.id = 'dica'; hint.hidden = true; document.body.append(hint);
let hinted = null;
function showHint(el, x, y) {
  if (hinted !== el) { hinted?.classList.remove('ativo'); hinted = el; el?.classList.add('ativo'); }
  hint.hidden = !el; if (!el) return;
  const [first, ...rest] = el.dataset.tip.split('\n'); hint.replaceChildren(Object.assign(document.createElement('b'), {textContent: first}), ...rest.map(t => Object.assign(document.createElement('span'), {textContent: t})));
  const {width, height} = hint.getBoundingClientRect(); hint.style.left = Math.max(8, Math.min(innerWidth - width - 8, x - width / 2)) + 'px'; hint.style.top = (y - height - 16 < 8 ? y + 22 : y - height - 16) + 'px';
}
for (const type of ['pointermove', 'pointerdown']) document.addEventListener(type, ev => { const el = ev.target.closest?.('[data-tip]'); if (el || hinted) showHint(el, ev.clientX, ev.clientY); });
document.addEventListener('focusin', ev => { const el = ev.target.closest?.('[data-tip]'); if (el?.matches(':focus-visible')) { const b = el.getBoundingClientRect(); showHint(el, b.left + b.width / 2, b.top + Math.min(20, b.height / 2)); } else if (hinted && !el) showHint(null); });
addEventListener('scroll', () => { if (hinted) showHint(null); }, {passive: true, capture: true});

/* ---------- Pedido em montagem ---------- */
function changeDraft(product, delta) {
  const list = draft().slice(), i = list.findIndex(x => x.product === product);
  if (i < 0) { const p = data.shop.products.find(p => p.id === product); list.push({product, name: p.name, price: p.price, qty: 1, note: ''}); }
  else { const qty = Math.min(99, list[i].qty + delta); if (qty < 1) list.splice(i, 1); else list[i] = {...list[i], qty}; }
  drafts.set(ui.check, list); render();
}

/* ---------- Link do cliente ---------- */
const guestUrl = c => live ? location.origin + '/c/' + c.token : location.origin + location.pathname + '?comanda=' + c.token;
function linkDialog(c) {
  const url = guestUrl(c), href = 'https://wa.me/' + c.phone + '?text=' + encodeURIComponent(waMessage(data.shop, c, url));
  openModal({title: 'Enviar link da comanda', body: '<p>Abra o WhatsApp com a mensagem pronta e toque em enviar.</p><a class="btn zap-verde largo" href="' + e(href) + '" target="_blank" rel="noopener">' + icon('zap') + '<span>Abrir no WhatsApp</span></a><label class="campo"><span>Ou copie o link</span><input readonly value="' + e(url) + '"></label>' + btn('Copiar link', 'copy', {id: url, ic: 'link', cls: 'largo'}) + (live ? '' : '<p class="fraco">Na demonstração, o link só abre neste mesmo navegador.</p>')});
}
async function sendLink(c) {
  if (!c.phone) return contactForm(c);
  if (!data.whatsapp || c.wa?.status === 'falhou') return linkDialog(c);
  await api('whatsapp', {type: 'resend', check: c.id}); await refresh(); flash('Link a caminho do WhatsApp do cliente.');
}
function contactForm(c) {
  openModal({title: 'Cliente da comanda', submit: data.whatsapp ? 'Salvar e enviar link' : 'Salvar', body: phoneField(c.phone, c.phone ? 'Se trocar o número, o link antigo para de funcionar.' : 'Ele recebe um link para acompanhar a conta até ela ser fechada.') + field('Nome', 'name', {value: c.name, attrs: 'maxlength="60" autocomplete="off"'}),
    onSubmit: async a => { await act({type: 'contact', check: c.id, phone: a.phone, name: a.name}); const now = currentCheck(); if (now?.phone && !data.whatsapp && now.phone !== c.phone) { linkDialog(now); return false; } flash('Cliente salvo.'); }});
}

/* ---------- Divisão da conta ---------- */
/** Quantas pessoas ainda faltam pagar em cada comanda dividida, para a próxima cobrança já abrir certa. */
const splits = new Map(), headcount = v => Math.min(200, Math.max(1, Number(digits(v)) || 1));
function stepPeople(delta) { const input = $('[name=people]', modal); if (!input) return; input.value = headcount(headcount(input.value) + delta); input.dispatchEvent(new Event('input', {bubbles: true})); }

/* ---------- Fotos ---------- */
/** Corta no centro e diminui no próprio aparelho: a foto sobe leve e sem os dados de localização da câmera. */
async function preparePhoto(file) {
  const image = new Image();
  try {
    const source = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
    await new Promise((ok, no) => { image.onload = ok; image.onerror = no; image.src = source; });
  } catch { throw Error('Não consegui abrir essa foto. Tente outra, em JPG ou PNG.'); }
  const size = Math.min(live ? 720 : 320, Math.max(image.naturalWidth, image.naturalHeight)), side = Math.min(image.naturalWidth, image.naturalHeight), canvas = Object.assign(document.createElement('canvas'), {width: size, height: size}), g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.imageSmoothingQuality = 'high';
  g.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', live ? .82 : .7);
}
async function uploadPhoto(dataUrl) {
  if (!live) return dataUrl;
  const raw = atob(dataUrl.split(',')[1]), blob = new Blob([Uint8Array.from(raw, c => c.charCodeAt(0))], {type: 'image/jpeg'});
  let r; try { r = await fetch('/api/photo', {method: 'POST', headers: {'Content-Type': 'image/jpeg'}, body: blob}); } catch { throw Error('A foto não subiu. Confira a internet e tente de novo.'); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'A foto não subiu. Tente de novo.');
  return j.photo;
}

/* ---------- Ações ---------- */
const find = id => data.shop.checks.find(c => c.id === id);
const actions = {
  nav: id => go({view: id, check: null, query: '', category: 'Todos'}),
  dismiss: closeModal, back: () => go({check: null, query: '', category: 'Todos'}),
  check: id => go({view: 'salao', check: id, pane: 'conta', query: '', category: 'Todos'}),
  pane: id => { ui.pane = id; render(); scrollTo(0, 0); }, category: id => { ui.category = id; render(); }, kitchenTab: id => { ui.stage = id; render(); }, settingsTab: id => { ui.settingsTab = id; wa = null; render(); },
  period: id => { if (id === ui.period) return; ui.period = id; render(); }, metric: id => { ui.metric = id; render(); },
  more: id => changeDraft(id, 1), less: id => changeDraft(id, -1),
  theme: () => { const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; store.set('comanda-theme', next); },
  sound: () => { ui.sound = !ui.sound; store.set('comanda-som', ui.sound ? 'sim' : 'nao'); if (ui.sound) beep(); render(); },
  open(id) {
    const free = data.shop.tables.filter(t => !openChecks(data.shop).some(c => c.table === t.id));
    if (!free.length) return flash('Todas as mesas estão ocupadas.');
    openModal({title: 'Abrir comanda', submit: 'Abrir comanda', body: choose('Mesa', 'table', free.map(t => [t.id, t.name]), id) + phoneField('', 'Opcional. O cliente recebe um link para acompanhar a conta em tempo real.') + field('Nome', 'name', {attrs: 'maxlength="60" autocomplete="off" placeholder="Opcional"'}),
      onSubmit: async a => { const {check} = await act({type: 'open', ...a}); go({view: 'salao', check, pane: 'cardapio', query: '', category: 'Todos'}); const c = currentCheck(); if (c?.phone && !data.whatsapp) { linkDialog(c); return false; } flash(c?.phone && data.shop.settings.waAuto ? 'Comanda aberta. O link vai para o WhatsApp do cliente.' : 'Comanda aberta.'); }});
  },
  async sendDraft() {
    const id = ui.check, items = draft(); if (!items.length) return;
    await act({type: 'add', check: id, items: items.map(({product, qty, note}) => ({product, qty, note}))});
    drafts.delete(id); ui.pane = 'conta'; render(); scrollTo(0, 0); flash(plural(items.reduce((n, i) => n + i.qty, 0), 'item lançado.', 'itens lançados.'));
  },
  async stage(id) {
    const [check, line] = id.split('|'), l = find(check).lines.find(l => l.id === line), from = l.status, to = nextStage[from]; if (!to) return;
    await act({type: 'stage', check, line, status: to});
    flash(l.name + ': ' + stages[to].toLowerCase() + '.', {label: 'Desfazer', run: () => run(() => act({type: 'stage', check, line, status: previousStage[to]}))});
  },
  async deliver(id) { await act({type: 'deliver', check: id}); flash('Itens entregues.'); },
  cancelLine: id => { const l = currentCheck().lines.find(l => l.id === id), check = ui.check; openModal({title: 'Cancelar ' + l.qty + '× ' + l.name, submit: 'Cancelar item', cancel: 'Voltar', danger: true, body: field('Motivo', 'reason', {attrs: 'required maxlength="100"'}), onSubmit: a => act({type: 'cancelLine', check, line: id, reason: a.reason})}); },
  contact: id => contactForm(find(id)), sendLink: id => sendLink(find(id)),
  async copy(url) { try { await navigator.clipboard.writeText(url); closeModal(); flash('Link copiado.'); } catch { const i = $('input[readonly]', modal); i?.focus(); i?.select(); flash('Segure no link para copiar.'); } },
  move: id => { const free = data.shop.tables.filter(t => !openChecks(data.shop).some(c => c.table === t.id)); if (!free.length) return flash('Não há mesa livre.'); openModal({title: 'Trocar de mesa', submit: 'Trocar', body: choose('Nova mesa', 'table', free.map(t => [t.id, t.name])), onSubmit: a => act({type: 'move', check: id, table: a.table})}); },
  discard: id => openModal({title: 'Descartar comanda', submit: 'Descartar', cancel: 'Voltar', danger: true, body: '<p>A mesa fica livre e esta comanda vazia não entra nos relatórios.</p>', onSubmit: async () => { await act({type: 'discard', check: id}); go({check: null}); }}),
  pay(id) {
    if (!data.shop.shiftOpen) return can(role(), 'shiftOpen') ? openModal({title: 'O caixa está fechado', submit: 'Ir para o caixa', body: '<p>Abra o caixa para começar a receber.</p>', onSubmit: () => go({view: 'caixa', check: null})}) : flash('Abra o caixa antes de receber.');
    const c = find(id), balance = due(c), people = splits.get(id) || 1, share = n => Math.ceil(balance / n);
    openModal({title: 'Receber de ' + tableName(data.shop, c), submit: 'Registrar pagamento', body: '<fieldset class="opcoes"><legend>Forma de pagamento</legend>' + methods.map((m, i) => '<label><input type="radio" name="method" value="' + m + '"' + (i === 1 ? ' checked' : '') + '><span>' + m + '</span></label>').join('') + '</fieldset>' + moneyField('Valor', 'amount', Math.ceil(balance / people), 'Falta pagar ' + brl(balance)) + '<div class="dividir"><div><b>Dividir por quantas pessoas?</b><output></output></div>' + btn('', 'splitLess', {ic: 'menos', cls: 'so-icone', aria: 'Uma pessoa a menos'}) + '<input name="people" inputmode="numeric" autocomplete="off" maxlength="3" value="' + people + '" aria-label="Quantidade de pessoas">' + btn('', 'splitMore', {ic: 'mais', cls: 'so-icone', aria: 'Uma pessoa a mais'}) + '</div><div class="troco" hidden>' + field('Cliente entregou', 'given', {attrs: 'data-mask="money" inputmode="numeric" autocomplete="off" placeholder="Para calcular o troco"'}) + '<output></output></div><p class="fraco">Confirme Pix e cartão no banco ou na maquininha antes de registrar.</p>',
      onSubmit: async a => { await act({type: 'pay', check: id, method: a.method, amount: parseMoney(a.amount), due: balance});
        const rest = due(find(id)), n = headcount(a.people), left = n > 1 && parseMoney(a.amount) === share(n) ? n - 1 : 0;
        if (rest && left) splits.set(id, left); else splits.delete(id);
        flash(!rest ? 'Conta paga.' : left ? 'Recebido. ' + (left === 1 ? 'Falta 1 pessoa, com ' : 'Faltam ' + left + ' pessoas, ') + brl(Math.ceil(rest / left)) + (left === 1 ? '.' : ' cada.') : 'Recebido. Falta ' + brl(rest) + '.');
      }});
    const form = $('form', modal), sync = () => { const cash = new FormData(form).get('method'), box = $('.troco', form), change = parseMoney(form.elements.given.value) - parseMoney(form.elements.amount.value); box.hidden = cash !== 'Dinheiro'; $('output', box).textContent = change > 0 ? 'Troco ' + brl(change) : ''; const n = headcount(form.elements.people.value); $('.dividir output', form).textContent = n > 1 && parseMoney(form.elements.amount.value) === share(n) ? brl(share(n)) + ' por pessoa' : ''; };
    form.addEventListener('input', ev => { if (ev.target.name === 'people') { ev.target.value = digits(ev.target.value); form.elements.amount.value = brl(share(headcount(ev.target.value))); return sync(); } setTimeout(sync); });
    form.addEventListener('focusout', ev => { if (ev.target.name === 'people') ev.target.value = headcount(ev.target.value); });
    sync();
  },
  splitLess: () => stepPeople(-1), splitMore: () => stepPeople(1),
  voidPay: id => { const check = ui.check, p = currentCheck().payments.find(p => p.id === id); openModal({title: 'Cancelar pagamento de ' + brl(p.amount), submit: 'Cancelar pagamento', cancel: 'Voltar', danger: true, body: '<p>O valor volta para o saldo da comanda. A devolução no Pix ou cartão é feita por você no banco ou na maquininha.</p>' + field('Motivo', 'reason', {attrs: 'required maxlength="100"'}), onSubmit: a => act({type: 'voidPay', check, payment: id, reason: a.reason})}); },
  close(id) {
    const c = find(id), pending = liveLines(c).filter(l => l.status !== 'entregue');
    if (due(c) > 0) return flash('Ainda falta receber ' + brl(due(c)) + '.');
    if (pending.length) return flash(plural(pending.length, 'item ainda não foi entregue.', 'itens ainda não foram entregues.'));
    openModal({title: 'Fechar comanda', submit: 'Fechar comanda', body: '<p>' + e(tableName(data.shop, c)) + ' fica livre, com ' + brl(total(c)) + ' recebidos.' + (c.phone ? ' O link do cliente para de funcionar.' : '') + '</p>', onSubmit: async () => { await act({type: 'close', check: id}); go({check: null}); flash('Comanda fechada.'); }});
  },
  print: () => window.print(),
  preview: token => { const box = document.createElement('div'); box.className = 'previa'; box.innerHTML = '<div class="previa-topo">' + btn('Voltar para o sistema', 'endPreview', {ic: 'voltar'}) + '</div><div></div>'; document.body.append(box); startGuest(box.lastChild, async () => { const g = guestView(demoShop(), token); if (!g) throw Object.assign(Error(), {status: 410}); return g; }); $('button', box).onclick = () => { box.remove(); document.title = 'ID Eats'; }; },
  product(id) {
    const p = data.shop.products.find(x => x.id === id), cats = [...new Set(data.shop.products.map(p => p.category))];
    let photo = p?.photo || '', fresh = false;
    openModal({title: p ? 'Editar produto' : 'Novo produto', submit: 'Salvar produto', body: '<div class="escolher-foto"><div class="previa-foto"></div><div><label class="btn"><input type="file" accept="image/*" aria-label="Escolher foto do produto"><span></span></label><button type="button" class="btn leve" data-photo="remove"><span>Remover foto</span></button></div></div>' + field('Nome', 'name', {value: p?.name, attrs: 'required maxlength="100"'}) + '<div class="par">' + moneyField('Preço', 'price', p?.price ?? null) + field('Emoji, se não tiver foto', 'icon', {value: p?.icon || '🍢'}) + '</div>' + field('Categoria', 'category', {value: p?.category || 'Espetinhos', attrs: 'required maxlength="50" list="categorias"'}) + '<datalist id="categorias">' + cats.map(c => '<option value="' + e(c) + '">').join('') + '</datalist>' + field('Descrição', 'description', {value: p?.description, attrs: 'maxlength="250"'}) + check('Passa pela cozinha', 'kitchen', p?.kitchen ?? true, 'Desligue para bebidas: elas já entram prontas para entregar') + check('Disponível para vender', 'active', p?.active ?? true),
      onSubmit: async a => { if (fresh) { photo = await uploadPhoto(photo); fresh = false; } await act({type: 'product', id: id || undefined, ...a, photo, price: parseMoney(a.price), kitchen: a.kitchen === 'on', active: a.active === 'on'}); flash('Produto salvo.'); }});
    const form = $('form', modal), file = $('[type=file]', form), show = () => { $('.previa-foto', form).innerHTML = figure({photo, icon: form.elements.icon.value}); $('.escolher-foto label span', form).textContent = photo ? 'Trocar foto' : 'Escolher foto'; $('[data-photo]', form).hidden = !photo; };
    file.onchange = async () => {
      const error = $('.erro', form); error.hidden = true; if (!file.files[0]) return;
      try { photo = await preparePhoto(file.files[0]); fresh = true; show(); } catch (err) { error.textContent = err.message; error.hidden = false; }
      file.value = '';
    };
    $('[data-photo]', form).onclick = () => { photo = ''; fresh = false; show(); }; form.elements.icon.oninput = show; show();
  },
  shiftOpen: () => openModal({title: 'Abrir caixa', submit: 'Abrir caixa', body: moneyField('Dinheiro na gaveta agora', 'initial', 0, 'Conte as notas e moedas do troco'), onSubmit: a => act({type: 'shiftOpen', initial: parseMoney(a.initial)})}),
  movement: id => openModal({title: id === 'sangria' ? 'Sangria' : 'Suprimento', submit: id === 'sangria' ? 'Registrar sangria' : 'Registrar suprimento', body: '<p>' + (id === 'sangria' ? 'Dinheiro que sai da gaveta.' : 'Dinheiro que entra na gaveta sem ser venda.') + '</p>' + moneyField('Valor', 'amount') + field('Motivo', 'reason', {attrs: 'required maxlength="100"'}), onSubmit: a => act({type: 'movement', kind: id, amount: parseMoney(a.amount), reason: a.reason})}),
  shiftClose() {
    const expected = data.shop.cash.expected, open = openChecks(data.shop).length;
    openModal({title: 'Fechar caixa', submit: 'Fechar caixa', body: (open ? '<p>' + plural(open, 'comanda continua aberta', 'comandas continuam abertas') + ' e só poderá receber no próximo turno.</p>'.replace('poderá', open === 1 ? 'poderá' : 'poderão') : '') + moneyField('Dinheiro contado na gaveta', 'counted', null, 'O sistema espera ' + brl(expected)) + field('Motivo da diferença', 'reason', {attrs: 'maxlength="100" placeholder="Só se os valores não baterem"'}), onSubmit: async a => { await act({type: 'shiftClose', counted: parseMoney(a.counted), reason: a.reason}); flash('Caixa fechado.'); }});
  },
  rename: () => openModal({title: 'Nome da loja', body: field('Nome', 'name', {value: data.shop.name, attrs: 'required maxlength="100"'}), onSubmit: a => act({type: 'rename', name: a.name})}),
  tableAdd: () => openModal({title: 'Nova mesa', submit: 'Criar mesa', body: field('Nome', 'name', {attrs: 'required maxlength="40" placeholder="Ex.: Mesa 11, Balcão 2"'}), onSubmit: a => act({type: 'table', name: a.name})}),
  tableEdit: id => openModal({title: 'Renomear mesa', body: field('Nome', 'name', {value: data.shop.tables.find(t => t.id === id).name, attrs: 'required maxlength="40"'}), onSubmit: a => act({type: 'tableEdit', id, name: a.name})}),
  tableRemove: id => openModal({title: 'Remover ' + data.shop.tables.find(t => t.id === id).name, submit: 'Remover mesa', cancel: 'Voltar', danger: true, body: '<p>O histórico das comandas dela continua guardado.</p>', onSubmit: () => act({type: 'tableRemove', id})}),
  userAdd: () => openModal({title: 'Novo usuário', submit: 'Criar usuário', body: field('Nome', 'name', {attrs: 'required maxlength="100"'}) + field('E-mail', 'email', {type: 'email', attrs: 'required autocomplete="off" autocapitalize="none"'}) + field('Senha inicial', 'password', {type: 'password', attrs: 'required minlength="12" autocomplete="new-password"', hint: 'Mínimo de 12 caracteres'}) + choose('Função', 'role', ['attendant', 'kitchen', 'cashier', 'owner'].map(r => [r, roleNames[r]])), onSubmit: async a => { await api('team', {type: 'create', ...a}); await refresh(); flash('Usuário criado.'); }}),
  userToggle: id => { const u = data.shop.users.find(u => u.id === id), off = u.active !== false; openModal({title: (off ? 'Desativar ' : 'Reativar ') + u.name, submit: off ? 'Desativar' : 'Reativar', cancel: 'Voltar', danger: off, body: '<p>' + (off ? 'O acesso é cortado na hora em todos os aparelhos. Você pode reativar depois.' : 'A pessoa volta a entrar com a mesma senha.') + '</p>', onSubmit: async () => { await api('team', {type: 'toggle', id}); await refresh(); }}); },
  userPassword: id => openModal({title: 'Nova senha de ' + data.shop.users.find(u => u.id === id).name, submit: 'Trocar senha', body: field('Nova senha', 'password', {type: 'password', attrs: 'required minlength="12" autocomplete="new-password"', hint: 'Mínimo de 12 caracteres. A pessoa precisa entrar de novo.'}), onSubmit: async a => { await api('team', {type: 'password', id, password: a.password}); flash('Senha trocada.'); }}),
  password: () => openModal({title: 'Alterar senha', submit: 'Alterar senha', body: field('Senha atual', 'old', {type: 'password', attrs: 'required autocomplete="current-password"'}) + field('Nova senha', 'password', {type: 'password', attrs: 'required minlength="12" autocomplete="new-password"', hint: 'Mínimo de 12 caracteres'}), onSubmit: async a => { await api('password', a); flash('Senha alterada.'); }}),
  async waOn() {
    const show = async () => { const {qr} = await api('whatsapp', {type: 'connect'}); return qr ? '<img class="qr" alt="QR code para conectar o WhatsApp" src="' + e(qr) + '">' : '<p>Preparando o QR code…</p>'; };
    openModal({title: 'Conectar WhatsApp da loja', body: '<p>No celular da loja, abra o WhatsApp, toque em Aparelhos conectados e depois em Conectar um aparelho. Aponte para o código.</p><div id="qr">' + await show() + '</div>'});
    for (let i = 1; modal.open && $('#qr') && i < 80; i++) {
      await new Promise(r => setTimeout(r, 3000)); if (!modal.open || !$('#qr')) break;
      try { const now = await api('whatsapp'); if (now.state === 'open') { wa = now; closeModal(); render(); flash('WhatsApp conectado.'); return; } if (i % 10 === 0 && $('#qr')) $('#qr').innerHTML = await show(); } catch {}
    }
    wa = null; render();
  },
  waOff: () => openModal({title: 'Desconectar WhatsApp', submit: 'Desconectar', cancel: 'Voltar', danger: true, body: '<p>Os links param de sair sozinhos até você conectar de novo.</p>', onSubmit: async () => { await api('whatsapp', {type: 'disconnect'}); wa = null; render(); }}),
  async logout() { await api('logout', {}); signedOut(); render(); },
  shopAdd: () => openModal({title: 'Novo estabelecimento', submit: 'Criar estabelecimento', body: field('Nome da loja', 'shop', {attrs: 'required maxlength="100"'}) + field('Nome do responsável', 'name', {attrs: 'required maxlength="100"'}) + field('E-mail do responsável', 'email', {type: 'email', attrs: 'required autocomplete="off" autocapitalize="none"'}) + (live ? field('Senha inicial', 'password', {type: 'password', attrs: 'required minlength="12" autocomplete="new-password"', hint: 'Mínimo de 12 caracteres'}) : ''), onSubmit: a => platform({type: 'create', ...a})}),
  adminAdd: () => openModal({title: 'Novo Super Admin', submit: 'Criar Super Admin', body: '<p>Esta pessoa terá acesso a todos os estabelecimentos.</p>' + field('Nome', 'name', {attrs: 'required maxlength="100"'}) + field('E-mail', 'email', {type: 'email', attrs: 'required autocomplete="off" autocapitalize="none"'}) + field('Senha inicial', 'password', {type: 'password', attrs: 'required minlength="12" autocomplete="new-password"', hint: 'Mínimo de 12 caracteres'}), onSubmit: async a => { await api('admins', {type: 'create', ...a}); await refresh(); flash('Super Admin criado.'); }}),
  adminToggle: id => { const u = data.admins.find(u => u.id === id), off = u.active; openModal({title: (off ? 'Desativar ' : 'Reativar ') + u.name, submit: off ? 'Desativar' : 'Reativar', cancel: 'Voltar', danger: off, body: '<p>' + (off ? 'O acesso é cortado na hora em todos os aparelhos. Você pode reativar depois.' : 'A pessoa volta a entrar com a mesma senha e a ver todas as lojas.') + '</p>', onSubmit: async () => { await api('admins', {type: 'toggle', id}); await refresh(); }}); },
  adminPassword: id => openModal({title: 'Nova senha de ' + data.admins.find(u => u.id === id).name, submit: 'Trocar senha', body: field('Nova senha', 'password', {type: 'password', attrs: 'required minlength="12" autocomplete="new-password"', hint: 'Mínimo de 12 caracteres. A pessoa precisa entrar de novo.'}), onSubmit: async a => { await api('admins', {type: 'password', id, password: a.password}); flash('Senha trocada.'); }}),
  shopEnter: id => platform({type: 'enter', shop: id}), shopExit: () => platform({type: 'exit'}),
  shopToggle: id => { const s = data.shops.find(s => s.id === id); if (!s.active) return platform({type: 'toggle', shop: id}); openModal({title: 'Suspender ' + s.name, submit: 'Suspender', cancel: 'Voltar', danger: true, body: '<p>A equipe sai do sistema na hora e os links dos clientes param de abrir.</p>', onSubmit: () => platform({type: 'toggle', shop: id})}); },
  super: () => { demo.root = true; demo.selected = null; demoSave(); go({view: 'lojas', check: null}); return refresh(); },
  demoShop: () => { demo.root = false; demo.selected = (demo.shops.find(s => s.active) || demo.shops[0]).id; demoSave(); ui.view = 'salao'; return refresh(); },
  reset: () => openModal({title: 'Reiniciar demonstração', submit: 'Reiniciar', cancel: 'Voltar', danger: true, body: '<p>Os dados fictícios deste navegador voltam ao começo.</p>', onSubmit: async () => { store.del(demoKey); demo = demoLoad(); demoSave(); drafts.clear(); reportOld = true; Object.assign(ui, {view: 'salao', check: null}); await refresh(); }})
};
async function platform(a) {
  if (live) await api('platform', a);
  else {
    if (a.type === 'create') { const s = newShop(a.shop); s.users = [{id: uid(), name: a.name, email: a.email, role: 'owner'}]; demo.shops.push(s); }
    else if (a.type === 'toggle') { const s = demo.shops.find(s => s.id === a.shop); s.active = !s.active; a.type = s.active ? 'empresa_ativada' : 'empresa_suspensa'; }
    else demo.selected = a.type === 'enter' ? a.shop : null;
    demo.audit.unshift({action: {create: 'empresa_criada', enter: 'entrada_suporte', exit: 'saida_suporte'}[a.type] || a.type, shop: demo.shops.find(s => s.id === a.shop)?.name || a.shop, at: new Date().toISOString()}); demoSave();
  }
  if (a.type === 'enter') Object.assign(ui, {view: 'salao', check: null}); if (a.type === 'exit') Object.assign(ui, {view: 'lojas', check: null});
  wa = null; report_ = reportFor = null; await refresh();
}

/* ---------- Eventos ---------- */
const running = new Set();
async function run(fn, key) {
  if (key && running.has(key)) return; if (key) running.add(key);
  try { await fn(); } catch (err) { flash(err.message); if (live && data) refresh().catch(() => {}); } finally { running.delete(key); }
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b || b.closest('.previa') || !actions[b.dataset.act]) return;
  const {act: name, id} = b.dataset, fast = ['more', 'less'].includes(name);
  run(() => actions[name](id), fast ? null : name + id);
});
root.addEventListener('input', ev => {
  if (ev.target.id === 'search') { ui.query = ev.target.value; render(); }
  const product = ev.target.dataset?.note; if (product) { const i = draft().find(i => i.product === product); if (i) i.note = ev.target.value; }
});
root.addEventListener('submit', async ev => {
  const form = ev.target, kind = form.dataset.form; if (!kind) return; ev.preventDefault();
  const a = Object.fromEntries(new FormData(form)), button = $('[type=submit]', form), error = $('.erro', form); button.disabled = true; if (error) error.hidden = true;
  try {
    if (kind === 'login') { await api('login', a); await refresh(); }
    else { await act({type: 'settings', waAuto: a.waAuto === 'on', waText: a.waText}); flash('Mensagem salva.'); }
  } catch (err) { if (error) { error.textContent = err.message; error.hidden = false; } else flash(err.message); } finally { button.disabled = false; }
});

/* ---------- Início ---------- */
document.documentElement.dataset.theme = store.get('comanda-theme') || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
const token = location.pathname.match(/^\/c\/([-a-f0-9]{36})$/)?.[1] || new URLSearchParams(location.search).get('comanda');
async function start() {
  if (!globalThis.COMANDA_DEMO) {
    let r; try { r = await fetch('/api/mode', {cache: 'no-store'}); } catch { throw Error('offline'); }
    if (r.ok) live = (await r.json().catch(() => ({}))).mode === 'production'; else if (r.status !== 404) throw Error('offline');
  }
  if (!live) { demo = demoLoad(); demoSave(); }
  if (token) return startGuest(root, live ? () => api('guest?token=' + encodeURIComponent(token)) : async () => { demo = demoLoad(); for (const s of demo.shops) { const g = guestView(s, token); if (g) return g; } throw Object.assign(Error(), {status: 410}); }, live ? '/api/guest/events?token=' + encodeURIComponent(token) : null);
  await refresh();
  // Reforço para quando o aviso em tempo real cai, e para os minutos na tela andarem.
  setInterval(() => { if (!data || document.hidden) return; if (live) refresh().catch(() => {}); else render(); }, 20000);
  addEventListener('online', () => refresh().catch(() => {})); document.addEventListener('visibilitychange', () => { if (!document.hidden && data) refresh().catch(() => {}); });
}
start().catch(() => { root.innerHTML = '<div class="carregando"><p>Não foi possível conectar ao sistema.</p><button type="button" class="btn principal"><span>Tentar de novo</span></button></div>'; $('button', root).onclick = () => location.reload(); });
