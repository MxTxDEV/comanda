// Telas do sistema. Cada função recebe `ctx` (dados + estado da tela) e devolve HTML.
import {total, paid, due, liveLines, methods, nextStage, canStage, can, tableName, openChecks, formatPhone, isDelivery, openDeliveries, deliveryStep, deliveryStepNames, addressText, waitingRequests, guestModes} from './core.mjs';
import {e, brl, dateTime, time, ago, minutes, plural, stages, roleNames, icon, btn, empty, piece, skewer, logo, field, check, figure} from './ui.mjs';
import {palette, metrics, spark, categoryParts, dayLabel} from './charts.mjs';

const money = (n, cls = '') => '<span class="valor ' + cls + '">' + brl(n) + '</span>';
const head = (title, side = '', back = '') => '<header class="topo">' + back + '<h1>' + e(title) + '</h1><div class="acoes">' + side + '</div></header>';
const figures = list => '<dl class="numeros">' + list.map(([label, value]) => '<div><dt>' + e(label) + '</dt><dd>' + e(value) + '</dd></div>').join('') + '</dl>';
const row = (main, sub, side = '', key = '') => '<div class="linha"' + (key ? ' data-key="' + e(key) + '"' : '') + '><div><b>' + main + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div><div class="acoes">' + side + '</div></div>';
const tabs = (list, current, act) => '<div class="abas" role="tablist">' + list.map(([k, n]) => '<button type="button" role="tab" aria-selected="' + (k === current) + '" data-act="' + e(act) + '" data-id="' + e(k) + '">' + e(n) + '</button>').join('') + '</div>';

/* ---------- Salão ---------- */
/** A frase que diz o que esta mesa precisa agora. */
function need(c) {
  const lines = liveLines(c), n = status => lines.filter(l => l.status === status).length, ready = n('pronto'), cooking = n('preparando'), waiting = n('pendente');
  if (waitingRequests(c).length) return ['Cliente pediu pelo link', 'pronto'];
  if (!lines.length) return ['Sem pedidos', ''];
  if (ready) return [plural(ready, 'item pronto para levar', 'itens prontos para levar'), 'pronto'];
  if (cooking || waiting) return [plural(cooking + waiting, 'item na cozinha', 'itens na cozinha'), 'preparando'];
  return due(c) ? ['Tudo entregue', 'entregue'] : ['Paga, pode fechar', 'entregue'];
}
export function salao(ctx) {
  const s = ctx.shop, open = openChecks(s).filter(c => !isDelivery(c)), free = s.tables.filter(t => !open.some(c => c.table === t.id));
  const lines = open.flatMap(liveLines), numbers = [['Comandas abertas', open.length], ['A receber', brl(open.reduce((n, c) => n + due(c), 0))], ['Na cozinha', lines.filter(l => ['pendente', 'preparando'].includes(l.status)).length]];
  if (s.week) numbers.push(['Recebido hoje', brl(s.week.days.at(-1)?.value || 0)]);
  const closed = s.checks.filter(c => c.status === 'fechada' && !isDelivery(c));
  return head('Salão', ctx.can('open') ? btn('Abrir comanda', 'open', {ic: 'mais', cls: 'principal'}) : '') + figures(numbers)
    + (open.length ? '<section class="comandas">' + open.map(c => { const [text, tone] = need(c); return '<button type="button" class="mesa" data-key="' + c.id + '" data-act="check" data-id="' + c.id + '"><span class="mesa-topo"><b>' + e(tableName(s, c)) + '</b>' + money(due(c)) + '</span><span class="mesa-quem">' + e(c.name || 'Comanda ' + c.number) + '<time>' + ago(c.openedAt) + '</time></span>' + skewer(c.lines) + '<span class="mesa-estado ' + tone + '">' + e(text) + '</span></button>'; }).join('') + '</section>'
      : empty('Nenhuma comanda aberta. Toque em uma mesa livre para começar.'))
    + (ctx.can('open') ? '<section><h2>Mesas livres</h2>' + (free.length ? '<div class="livres">' + free.map(t => '<button type="button" data-key="' + t.id + '" data-act="open" data-id="' + t.id + '">' + e(t.name) + '</button>').join('') + '</div>' : '<p class="fraco">Todas as mesas estão ocupadas.</p>') + '</section>' : '')
    + (closed.length ? '<section><h2>Últimas fechadas</h2><div class="lista">' + closed.map(c => row(e(tableName(s, c)) + ' <span class="fraco">nº ' + c.number + '</span>', e(dateTime(c.closedAt)), money(total(c)) + btn('Ver', 'check', {id: c.id, cls: 'leve'}), c.id)).join('') + '</div></section>' : '');
}

/* ---------- Comanda ---------- */
const waText = {fila: 'Enviando link', enviando: 'Enviando link', enviado: 'Link enviado', falhou: 'Link não enviado', cancelado: 'Envio cancelado'};
function whatsappRow(ctx, c) {
  if (!ctx.can('contact')) return '';
  const m = c.wa, bad = m?.status === 'falhou' || (m?.error && m.status === 'fila');
  const text = !c.phone ? 'O cliente acompanha a conta pelo celular' : bad ? m.error : m ? waText[m.status] + (m.status === 'enviado' ? ' às ' + time(m.at) : '') : 'Link ainda não enviado';
  return '<div class="zap' + (bad ? ' ruim' : '') + '">' + icon('zap') + '<div><b>' + e(c.phone ? formatPhone(c.phone) : 'WhatsApp do cliente') + '</b><small>' + e(text) + '</small></div>' + (c.phone ? btn('Enviar', 'sendLink', {id: c.id, cls: 'leve'}) + (isDelivery(c) ? '' : btn('Editar', 'contact', {id: c.id, cls: 'leve'})) : btn('Adicionar', 'contact', {id: c.id, cls: 'leve'})) + '</div>';
}
export const draftTotal = items => items.reduce((n, i) => n + i.qty * i.price, 0);
export const draftCount = items => items.reduce((n, i) => n + i.qty, 0);
function draftBox(items) {
  if (!items.length) return '';
  return '<section class="pedido"><h2>Novo pedido</h2>' + items.map(i => '<div class="pedido-item" data-key="' + e(i.key) + '"><div class="linha"><div><b>' + e(i.name) + '</b><small>' + brl(i.price * i.qty) + '</small></div><div class="passo">' + btn('', 'less', {id: i.key, ic: i.qty > 1 ? 'menos' : 'lixo', cls: 'so-icone', aria: 'Tirar um ' + i.name}) + '<output>' + i.qty + '</output>' + btn('', 'more', {id: i.key, ic: 'mais', cls: 'so-icone', aria: 'Mais um ' + i.name}) + '</div></div><input data-note="' + e(i.key) + '" value="' + e(i.note) + '" maxlength="250" placeholder="Observação, ex.: sem sal" aria-label="Observação de ' + e(i.name) + '"></div>').join('')
    + '<button type="button" class="btn principal largo" data-act="sendDraft"><span>Lançar ' + plural(draftCount(items), 'item', 'itens') + '</span>' + money(draftTotal(items)) + '</button></section>';
}
const verbs = {preparando: 'Iniciar', pronto: 'Pronto', entregue: 'Entregar'};
export function comanda(ctx, c) {
  const s = ctx.shop, open = c.status === 'aberta', delivery = isDelivery(c), adding = open && ctx.can('add') && !c.outAt, lines = c.lines, balance = due(c), items = ctx.draft, ready = lines.filter(l => l.status === 'pronto').length;
  const products = s.products.filter(p => p.active), cats = ['Todos', ...new Set(products.map(p => p.category))], plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const found = products.filter(p => (ctx.category === 'Todos' || p.category === ctx.category) && plain(p.name).includes(plain(ctx.query)));
  const menu = !adding ? '' : '<section class="cardapio"><label class="busca">' + icon('busca') + '<input id="search" type="search" value="' + e(ctx.query) + '" placeholder="Buscar no cardápio" aria-label="Buscar no cardápio"></label>' + tabs(cats.map(x => [x, x]), ctx.category, 'category')
    + (found.length ? '<div class="produtos' + (products.some(p => p.photo) ? ' com-fotos' : '') + '">' + found.map(p => { const q = items.filter(i => i.product === p.id).reduce((n, i) => n + i.qty, 0), kinds = p.options?.filter(o => o.active).length; return '<button type="button" class="produto' + (q ? ' marcado' : '') + '" data-key="' + p.id + '" data-act="more" data-id="' + p.id + '">' + figure(p, 'capa') + '<b>' + e(p.name) + '</b>' + (kinds ? '<small class="fraco">' + plural(kinds, 'opção', 'opções') + ', a partir de</small>' : '') + money(p.price) + (q ? '<span class="conta" aria-label="' + q + ' no pedido">' + q + '</span>' : '') + '</button>'; }).join('') + '</div>' : empty('Nenhum produto com esse nome.'))
    + (items.length ? '<button type="button" class="btn principal barra" data-act="pane" data-id="conta"><span>Revisar ' + plural(draftCount(items), 'item', 'itens') + '</span>' + money(draftTotal(items)) + '</button>' : '') + '</section>';
  const list = lines.length ? '<ul class="itens">' + lines.map(l => {
    const to = nextStage[l.status], step = open && to && !(delivery && to === 'entregue') && canStage(ctx.role, l.status, to) ? btn(verbs[to], 'stage', {id: c.id + '|' + l.id, cls: 'leve'}) : '';
    return '<li class="' + l.status + '" data-key="' + l.id + '">' + piece(l.status) + '<div><b>' + l.qty + '× ' + e(l.name) + '</b><small>' + stages[l.status] + (l.note ? ', ' + e(l.note) : '') + (l.reason ? ': ' + e(l.reason) : '') + '</small></div>' + '<div class="preco">' + money(l.qty * l.price) + step + '</div>' + (open && ctx.can('cancelLine') && l.status !== 'cancelado' ? btn('', 'cancelLine', {id: l.id, ic: 'lixo', cls: 'so-icone', aria: 'Cancelar ' + l.name}) : '') + '</li>';
  }).join('') + '</ul>' : empty(open ? 'Nenhum item lançado ainda.' : 'Comanda sem itens.');
  const payments = c.payments.map(p => '<div class="linha fina' + (p.voided ? ' riscado' : '') + '" data-key="' + p.id + '"><div>' + e(p.method) + ' <span class="fraco">' + time(p.at) + '</span></div><div class="acoes">' + money(p.amount) + (open && !p.voided && ctx.can('voidPay') ? btn('', 'voidPay', {id: p.id, ic: 'lixo', cls: 'so-icone', aria: 'Cancelar pagamento'}) : '') + '</div></div>').join('');
  const canClose = balance === 0 && liveLines(c).length > 0 && (!delivery || !!c.deliveredAt), blank = !liveLines(c).length && !paid(c);
  const conta = '<section class="conta-painel">' + draftBox(items) + '<div class="papel">' + (open ? whatsappRow(ctx, c) + requestsBox(ctx, c) : '') + (delivery ? deliveryPanel(ctx, c) : '') + (!delivery && ready > 1 && ctx.can('deliver') ? btn('Entregar os ' + ready + ' prontos', 'deliver', {id: c.id, cls: 'largo pronto'}) : '') + list
    + '<div class="soma">' + (delivery ? '<div class="linha fina"><div>Taxa de entrega</div>' + money(c.status === 'cancelada' ? 0 : c.fee || 0) + '</div>' : '') + '<div class="linha fina"><div>Total</div>' + money(total(c)) + '</div>' + payments + '<div class="linha saldo"><div>' + (open ? 'Falta pagar' : 'Pago') + '</div>' + money(open ? balance : paid(c)) + '</div></div>'
    + (open && ctx.can('pay') ? '<div class="botoes">' + (balance > 0 ? btn('Receber', 'pay', {id: c.id, cls: 'principal'}) : '') + (blank || (delivery && !c.deliveredAt) ? '' : btn(delivery ? 'Fechar pedido' : 'Fechar comanda', 'close', {id: c.id, cls: canClose ? 'principal' : ''})) + '</div>' : '')
    + '<div class="botoes extras">' + (open && !delivery && ctx.can('move') ? btn('Trocar de mesa', 'move', {id: c.id, ic: 'mover', cls: 'leve'}) : '') + (lines.length ? btn('Imprimir', 'print', {ic: 'imprimir', cls: 'leve'}) : '') + (open && !ctx.live ? btn('Ver como cliente', 'preview', {id: c.token, ic: 'link', cls: 'leve'}) : '') + (open && blank && ctx.can('discard') ? btn('Descartar', 'discard', {id: c.id, ic: 'lixo', cls: 'leve'}) : '') + (open && delivery && !blank && !c.deliveredAt && ctx.can('deliveryCancel') ? btn('Cancelar pedido', 'deliveryCancel', {id: c.id, ic: 'lixo', cls: 'leve'}) : '') + '</div></div></section>';
  const when = open ? ', há ' + ago(c.openedAt).replace('agora', 'instantes') : c.status === 'cancelada' ? ', cancelado em ' + dateTime(c.closedAt) : (delivery ? ', concluído em ' : ', fechada em ') + dateTime(c.closedAt);
  return head(tableName(s, c), '<span class="fraco">' + (delivery ? e(c.name || 'Cliente') : (c.name ? e(c.name) + ', ' : '') + 'nº ' + c.number) + when + '</span>', btn('', 'back', {ic: 'voltar', cls: 'so-icone', aria: delivery ? 'Voltar ao delivery' : 'Voltar ao salão'}))
    + (adding ? '<div class="so-celular">' + tabs([['conta', 'Comanda'], ['cardapio', 'Adicionar itens']], ctx.pane, 'pane') + '</div>' : '')
    + '<div class="comanda' + (adding ? ' ver-' + ctx.pane : ' so-conta') + '">' + menu + conta + '</div>' + receipt(s, c);
}
function receipt(s, c) {
  if (isDelivery(c)) return deliverySlip(s, c);
  return '<div class="recibo"><h2>' + e(s.name) + '</h2><p>' + e(tableName(s, c)) + ', comanda ' + c.number + '<br>' + dateTime(c.closedAt || Date.now()) + '</p>' + liveLines(c).map(l => '<div><span>' + l.qty + '× ' + e(l.name) + '</span><span>' + brl(l.qty * l.price) + '</span></div>').join('') + '<hr><div><b>Total</b><b>' + brl(total(c)) + '</b></div>' + c.payments.filter(p => !p.voided).map(p => '<div><span>' + e(p.method) + '</span><span>' + brl(p.amount) + '</span></div>').join('') + (due(c) ? '<div><b>Falta pagar</b><b>' + brl(due(c)) + '</b></div>' : '') + '<p>Conferência de mesa. Não é documento fiscal.</p></div>';
}

/** Pedido que o cliente mandou pelo link e espera a equipe aceitar. */
function requestsBox(ctx, c) {
  const list = waitingRequests(c); if (!list.length) return '';
  return '<div class="pedido-link">' + list.map(r => '<div class="pedido-link-item" data-key="' + r.id + '"><b>' + icon('link') + 'Pedido do cliente pelo link, às ' + time(r.at) + '</b><ul>' + r.lines.map(l => '<li><span>' + l.qty + '× ' + e(l.name) + (l.note ? ' <small>(' + e(l.note) + ')</small>' : '') + '</span>' + money(l.qty * l.price) + '</li>').join('') + '</ul>'
    + (ctx.can('requestAccept') ? '<div class="botoes">' + btn('Aceitar', 'requestAccept', {id: c.id + '|' + r.id, cls: 'principal'}) + btn('Recusar', 'requestReject', {id: c.id + '|' + r.id}) + '</div>' : '') + '</div>').join('') + '</div>';
}

/* ---------- Delivery ---------- */
const stepOrder = ['recebido', 'preparando', 'pronto', 'saiu', 'entregue'];
const mapsUrl = a => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([[a.street, a.number].filter(Boolean).join(', '), a.district].filter(Boolean).join(', '));
/** Como o cliente disse que vai pagar, e quanto de troco o entregador leva. */
function payText(c) {
  const h = c.payHint || {}, rest = due(c);
  if (!rest) return total(c) ? 'Já está pago' : '';
  if (!h.method) return 'Receber ' + brl(rest) + ' na entrega';
  if (h.method !== 'Dinheiro') return 'Receber ' + brl(rest) + (h.method === 'Pix' ? ' no Pix' : ' no cartão');
  return 'Receber ' + brl(rest) + ' em dinheiro' + (h.changeFor > rest ? ', troco para ' + brl(h.changeFor) + ' (levar ' + brl(h.changeFor - rest) + ')' : '');
}
function deliveryPanel(ctx, c) {
  const step = deliveryStep(c), a = c.address || {}, open = c.status === 'aberta', at = stepOrder.indexOf(step), editable = open && !c.deliveredAt;
  const track = step === 'cancelado' ? '<p class="selo ruim">Cancelado' + (c.reason ? ': ' + e(c.reason) : '') + '</p>'
    : '<ol class="etapas" aria-label="Etapa do pedido">' + stepOrder.map((k, i) => '<li class="' + (i < at ? 'feito' : i === at ? 'agora' : '') + '"' + (i === at ? ' aria-current="step"' : '') + '>' + e(deliveryStepNames[k]) + '</li>').join('') + '</ol>';
  const where = a.street ? '<div class="linha"><div><b>' + e([a.street, a.number].filter(Boolean).join(', ')) + '</b><small>' + e([a.district, a.complement, a.reference && 'Ref.: ' + a.reference].filter(Boolean).join(' · ')) + '</small></div><div class="acoes"><a class="btn leve" href="' + e(mapsUrl(a)) + '" target="_blank" rel="noopener noreferrer">' + icon('mapa') + '<span>Mapa</span></a></div></div>'
    : '<div class="linha"><div><b>' + e(a.district || 'Endereço não guardado') + '</b><small>O endereço completo sai do sistema quando o pedido é encerrado.</small></div></div>';
  const who = '<div class="linha"><div><b>Entregador</b><small>' + e(c.courierName || (step === 'saiu' ? 'Sem entregador' : 'Escolhido na saída')) + '</small></div><div class="acoes">' + (editable && ctx.can('courierSet') && ctx.shop.couriers.some(x => x.active !== false) ? btn(c.courierName ? 'Trocar' : 'Escolher', 'courierSet', {id: c.id, cls: 'leve'}) : '') + '</div></div>';
  const pay = payText(c), next = !open ? ''
    : step === 'pronto' && ctx.can('dispatch') ? btn('Saiu para entrega', 'dispatch', {id: c.id, cls: 'principal largo'})
    : step === 'saiu' && ctx.can('deliveryDone') ? '<div class="botoes">' + btn('Entregue ao cliente', 'deliveryDone', {id: c.id, cls: 'principal'}) + btn('Voltou para a loja', 'deliveryBack', {id: c.id}) + '</div>'
    : step === 'entregue' ? '<p class="fraco">Entregue às ' + time(c.deliveredAt) + '. Receba o valor para fechar o pedido.</p>'
    : '<p class="fraco">' + (liveLines(c).length ? 'Sai para entrega quando a cozinha marcar tudo como pronto.' : 'Lance os itens do pedido.') + '</p>';
  return '<div class="entrega">' + track + where + who + (pay ? '<div class="linha"><div><b>Pagamento</b><small>' + e(pay) + '</small></div></div>' : '') + next
    + (editable && ctx.can('deliveryEdit') ? btn('Editar cliente, endereço e taxa', 'deliveryEdit', {id: c.id, cls: 'leve largo'}) : '') + '</div>';
}
function deliverySlip(s, c) {
  const a = c.address || {}, rest = due(c);
  return '<div class="recibo"><h2>' + e(s.name) + '</h2><p><b>' + e(tableName(s, c)) + '</b><br>' + dateTime(c.openedAt) + '</p><p><b>' + e(c.name) + '</b>' + (c.phone ? '<br>' + e(formatPhone(c.phone)) : '') + '<br>' + e(addressText(a)) + (a.reference ? '<br>Ref.: ' + e(a.reference) : '') + '</p>'
    + liveLines(c).map(l => '<div><span>' + l.qty + '× ' + e(l.name) + '</span><span>' + brl(l.qty * l.price) + '</span></div>' + (l.note ? '<p>' + e(l.note) + '</p>' : '')).join('')
    + '<div><span>Taxa de entrega</span><span>' + brl(c.fee || 0) + '</span></div><hr><div><b>Total</b><b>' + brl(total(c)) + '</b></div>' + c.payments.filter(p => !p.voided).map(p => '<div><span>' + e(p.method) + '</span><span>' + brl(p.amount) + '</span></div>').join('')
    + (rest ? '<div><b>Receber na entrega</b><b>' + brl(rest) + '</b></div>' : '') + '<p>' + e(payText(c)) + (c.courierName ? '<br>Entregador: ' + e(c.courierName) : '') + '</p><p>Não é documento fiscal.</p></div>';
}
const lanes = [['cozinha', 'Na cozinha', ['recebido', 'preparando']], ['pronto', 'Pronto para sair', ['pronto']], ['saiu', 'Na rua', ['saiu']], ['entregue', 'Falta receber', ['entregue']]];
const laneEmpty = {cozinha: 'Nenhum pedido em preparo.', pronto: 'Nada esperando entregador.', saiu: 'Ninguém na rua agora.', entregue: 'Nenhum pagamento pendente.'};
const laneTone = {recebido: '', preparando: 'preparando', pronto: 'pronto', saiu: 'entregue', entregue: 'pronto'};
function deliveryCard(c) {
  const step = deliveryStep(c), late = !['saiu', 'entregue'].includes(step) && minutes(c.openedAt) >= 45;
  const text = waitingRequests(c).length ? 'Cliente pediu pelo link' : step === 'entregue' ? 'Entregue, falta receber ' + brl(due(c)) : deliveryStepNames[step] + (c.courierName && step === 'saiu' ? ' com ' + c.courierName : '') + (!due(c) && total(c) ? ', pago' : '');
  return '<button type="button" class="mesa' + (late ? ' atrasado' : '') + '" data-key="' + c.id + '" data-act="check" data-id="' + c.id + '"><span class="mesa-topo"><b>nº ' + c.number + '</b>' + money(total(c)) + '</span><span class="mesa-quem">' + e([c.name, c.address?.district].filter(Boolean).join(', ')) + '<time>' + ago(c.openedAt) + '</time></span>' + skewer(c.lines) + '<span class="mesa-estado ' + (waitingRequests(c).length ? 'pronto' : laneTone[step]) + '">' + e(text) + '</span></button>';
}
export function delivery(ctx) {
  const s = ctx.shop, owner = ctx.can('courier') && ctx.can('zone'), tab = owner ? ctx.deliveryTab : 'pedidos';
  const top = head('Delivery', ctx.can('deliveryOpen') ? btn('Novo pedido', 'deliveryOpen', {ic: 'mais', cls: 'principal'}) : '') + (owner ? tabs([['pedidos', 'Pedidos'], ['entregadores', 'Entregadores'], ['bairros', 'Bairros e taxas']], tab, 'deliveryTab') : '');
  if (tab === 'entregadores') {
    const busy = id => openDeliveries(s).filter(c => c.courier === id && c.outAt).length;
    return top + '<div class="estreito"><section class="bloco"><div class="linha"><h2>Quem entrega</h2>' + btn('Novo entregador', 'courierEdit', {ic: 'mais', cls: 'principal'}) + '</div>'
      + (s.couriers.length ? '<div class="lista">' + s.couriers.map(x => '<div class="linha' + (x.active === false ? ' pausado' : '') + '" data-key="' + x.id + '"><div><b>' + e(x.name) + '</b><small>' + e([x.phone && formatPhone(x.phone), x.active === false ? 'Inativo' : busy(x.id) ? plural(busy(x.id), 'pedido na rua', 'pedidos na rua') : 'Livre'].filter(Boolean).join(', ')) + '</small></div><div class="acoes">' + btn('Editar', 'courierEdit', {id: x.id, cls: 'leve'}) + '</div></div>').join('') + '</div>' : '<p class="fraco">Cadastre quem faz as entregas. Na saída de cada pedido você escolhe o entregador, e os relatórios mostram quanto cada um levou.</p>') + '</section></div>';
  }
  if (tab === 'bairros') return top + '<div class="estreito"><section class="bloco"><div class="linha"><h2>Bairros e taxas</h2>' + btn('Novo bairro', 'zoneEdit', {ic: 'mais', cls: 'principal'}) + '</div>'
    + (s.zones.length ? '<div class="lista">' + s.zones.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map(z => '<div class="linha' + (z.active === false ? ' pausado' : '') + '" data-key="' + z.id + '"><div><b>' + e(z.name) + '</b>' + (z.active === false ? '<small>Pausado: a taxa não entra sozinha</small>' : '') + '</div><div class="acoes">' + money(z.fee) + btn('Editar', 'zoneEdit', {id: z.id, cls: 'leve'}) + '</div></div>').join('') + '</div>' : '<p class="fraco">Cadastre os bairros que você atende. Ao digitar o bairro no pedido, a taxa entra sozinha, e dá para mudar na hora.</p>') + '</section></div>';
  const open = openDeliveries(s), lane = k => open.filter(c => lanes.find(x => x[0] === k)[2].includes(deliveryStep(c))).sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  const done = s.checks.filter(c => isDelivery(c) && ['fechada', 'cancelada'].includes(c.status)).sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 10);
  const tip = owner && !s.zones.length && !s.couriers.length ? '<p class="fraco dica">' + 'Dica: cadastre bairros e entregadores nas abas acima. A taxa entra sozinha no pedido e a saída já registra quem levou.' + '</p>' : '';
  return top + figures([['Em andamento', open.length], ['Prontos para sair', lane('pronto').length], ['Na rua', lane('saiu').length], ['A receber', brl(open.reduce((n, c) => n + due(c), 0))]]) + tip
    + (open.length ? '<div class="so-celular">' + tabs(lanes.map(([k, n]) => [k, n + ' (' + lane(k).length + ')']), ctx.deliveryLane, 'deliveryLane') + '</div><div class="rota ver-' + ctx.deliveryLane + '">' + lanes.map(([k, n]) => { const list = lane(k); return '<section class="coluna ' + k + '"><h2>' + e(n) + '<span>' + list.length + '</span></h2>' + (list.length ? list.map(deliveryCard).join('') : '<p class="fraco">' + laneEmpty[k] + '</p>') + '</section>'; }).join('') + '</div>'
      : empty('Nenhum pedido de delivery em andamento. Quando o cliente ligar ou mandar mensagem, toque em “Novo pedido”.'))
    + (done.length ? '<section><h2>Últimos concluídos</h2><div class="lista">' + done.map(c => row('nº ' + c.number + ' ' + e(c.name || ''), e([c.address?.district, dateTime(c.closedAt)].filter(Boolean).join(', ')), (c.status === 'cancelada' ? '<span class="selo ruim">Cancelado</span>' : money(total(c))) + btn('Ver', 'check', {id: c.id, cls: 'leve'}), c.id)).join('') + '</div></section>' : '');
}

/* ---------- Cozinha ---------- */
export function cozinha(ctx) {
  const all = openChecks(ctx.shop).flatMap(c => c.lines.filter(l => !l.direct).map(l => ({c, l}))), cols = ['pendente', 'preparando', 'pronto'].map(st => [st, all.filter(x => x.l.status === st).sort((a, b) => a.l.createdAt.localeCompare(b.l.createdAt))]);
  return head('Cozinha', btn(ctx.sound ? 'Som ligado' : 'Som desligado', 'sound', {ic: ctx.sound ? 'som' : 'mudo', cls: 'leve'}))
    + '<div class="so-celular">' + tabs(cols.map(([st, x]) => [st, stages[st] + ' (' + x.length + ')']), ctx.stage, 'kitchenTab') + '</div>'
    + '<div class="quadro ver-' + ctx.stage + '">' + cols.map(([st, x]) => '<section class="coluna ' + st + '"><h2>' + piece(st) + stages[st] + '<span>' + x.length + '</span></h2>' + (x.length ? x.map(({c, l}) => {
      const m = minutes(l.createdAt), late = st !== 'pronto' && m >= 15;
      return '<article class="ficha' + (late ? ' atrasado' : '') + '" data-key="' + l.id + '"><header><b>' + e(tableName(ctx.shop, c)) + '</b><time>' + ago(l.createdAt) + '</time></header><h3>' + l.qty + '× ' + e(l.name) + '</h3>' + (l.note ? '<p>' + e(l.note) + '</p>' : '') + (st === 'pronto' && isDelivery(c) ? '<span class="selo atento">Aguardando o entregador</span>' : btn({pendente: 'Iniciar preparo', preparando: 'Marcar pronto', pronto: 'Marcar entregue'}[st], 'stage', {id: c.id + '|' + l.id, cls: st === 'preparando' ? 'principal largo' : 'largo'})) + '</article>';
    }).join('') : '<p class="fraco">' + {pendente: 'Nenhum pedido esperando.', preparando: 'Nada na brasa agora.', pronto: 'Nada esperando para sair.'}[st] + '</p>') + '</section>').join('') + '</div>';
}

/* ---------- Caixa ---------- */
export function caixa(ctx) {
  const s = ctx.shop, k = s.cash;
  const history = '<section><h2>Turnos anteriores</h2>' + (s.shifts.length ? '<div class="lista">' + s.shifts.slice().reverse().map(x => { const d = x.counted - x.expected; return row(e(dateTime(x.openedAt)) + ' a ' + e(dateTime(x.closedAt)), 'Esperado ' + brl(x.expected) + ', contado ' + brl(x.counted) + (x.reason ? '. ' + e(x.reason) : ''), d ? '<span class="selo ' + (d < 0 ? 'ruim' : 'atento') + '">' + (d < 0 ? 'Faltou ' : 'Sobrou ') + brl(Math.abs(d)) + '</span>' : '<span class="selo bom">Conferido</span>', x.id); }).join('') + '</div>' : '<p class="fraco">Os turnos fechados aparecem aqui.</p>') + '</section>';
  if (!k) return head('Caixa') + empty('O caixa está fechado. Abra com o dinheiro que já está na gaveta para começar a receber.', btn('Abrir caixa', 'shiftOpen', {cls: 'principal'})) + history;
  const moves = [...k.payments.map(p => ({id: p.id, at: p.at, text: e(p.table) + ' <span class="fraco">nº ' + p.number + '</span>', sub: e(p.method) + ', ' + time(p.at) + (p.voided ? '. Cancelado: ' + e(p.reason) : ''), value: p.amount, voided: p.voided})), ...k.movements.map(m => ({id: m.id, at: m.at, text: m.type === 'sangria' ? 'Sangria' : 'Suprimento', sub: e(m.reason) + ', ' + time(m.at), value: m.type === 'sangria' ? -m.amount : m.amount}))].sort((a, b) => b.at.localeCompare(a.at));
  return head('Caixa', btn('Fechar caixa', 'shiftClose', {cls: 'principal'}))
    + '<section class="gaveta"><div><span>Dinheiro na gaveta</span><strong>' + brl(k.expected) + '</strong><small>Aberto às ' + time(k.openedAt) + ' com ' + brl(k.initial) + '</small></div><div class="acoes">' + btn('Suprimento', 'movement', {id: 'suprimento'}) + btn('Sangria', 'movement', {id: 'sangria'}) + '</div></section>'
    + figures([['Recebido no turno', brl(k.received)], ...methods.map(m => [m, brl(k.byMethod[m])])])
    + '<section><h2>Movimento do turno</h2>' + (moves.length ? '<div class="lista">' + moves.map(m => '<div class="linha' + (m.voided ? ' riscado' : '') + '" data-key="' + m.id + '"><div><b>' + m.text + '</b><small>' + m.sub + '</small></div>' + money(m.value) + '</div>').join('') + '</div>' : '<p class="fraco">Nenhum recebimento neste turno.</p>') + '</section>' + history;
}

/* ---------- Cardápio ---------- */
export function cardapio(ctx) {
  const groups = Map.groupBy ? Map.groupBy(ctx.shop.products, p => p.category) : ctx.shop.products.reduce((m, p) => m.set(p.category, [...m.get(p.category) || [], p]), new Map());
  return head('Cardápio', btn('Novo produto', 'product', {ic: 'mais', cls: 'principal'})) + [...groups].map(([cat, list]) => '<section data-key="' + e(cat) + '"><h2>' + e(cat) + '</h2><div class="lista">' + list.map(p => '<button type="button" class="linha toque' + (p.active ? '' : ' pausado') + '" data-key="' + p.id + '" data-act="product" data-id="' + p.id + '">' + figure(p) + '<div><b>' + e(p.name) + '</b><small>' + e([p.options?.length ? p.options.map(o => o.name + ' ' + brl(o.price) + (o.active ? '' : ' (acabou)')).join(' · ') : '', p.description, p.kitchen ? '' : 'Não passa pela cozinha'].filter(Boolean).join('. ')) + '</small></div>' + (p.active ? '' : '<span class="selo atento">Pausado</span>') + (p.options?.length ? '<span class="fraco">a partir de</span>' : '') + money(p.price) + '</button>').join('') + '</div></section>').join('');
}

/* ---------- Relatórios ---------- */
export const periods = [['hoje', 'Hoje'], ['7', '7 dias'], ['mes', 'Este mês'], ['30', '30 dias'], ['90', '90 dias']];
const compared = {hoje: 'mesmo dia da semana passada, até esta hora', mes: 'mês passado, até o mesmo dia', 7: '7 dias anteriores', 30: '30 dias de cinco semanas antes, nos mesmos dias da semana', 90: '90 dias anteriores, nos mesmos dias da semana'};
/** Variação contra o período anterior. `good` diz se subir é bom (1), ruim (-1) ou neutro (0). */
function delta([now, old], good = 1) {
  if (!old) return '<small>sem comparação</small>';
  const pct = Math.round((now / old - 1) * 100); if (!pct) return '<small>igual</small>';
  return '<small class="var ' + (!good ? '' : (pct > 0) === (good > 0) ? 'boa' : 'ruim') + '">' + (pct > 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '%</small>';
}
const plot = (name, cls = '') => '<div class="grafico ' + cls + '" data-chart="' + name + '"></div>';
const panel = (title, sub, body, cls = '', side = '') => '<section class="painel ' + cls + '"><header><div><h2>' + e(title) + '</h2>' + (sub ? '<p>' + e(sub) + '</p>' : '') + '</div>' + side + '</header>' + body + '</section>';
const legend = parts => '<ul class="legenda">' + parts.map(p => '<li><i style="background:' + p.color + '"></i><span>' + e(p.name) + '</span><b>' + p.share + '%</b></li>').join('') + '</ul>';
const shares = parts => { const sum = parts.reduce((n, p) => n + p.value, 0); return parts.map(p => ({...p, share: sum ? Math.round(p.value / sum * 100) : 0})); };
const bars = (list, value, label, sub) => { const max = Math.max(...list.map(value)); return '<ol class="ranking">' + list.map(x => '<li data-key="' + e(x.name) + '"><div><b>' + (x.photo ? figure(x) : x.icon ? '<span aria-hidden="true">' + e(x.icon) + '</span> ' : '') + e(x.name) + '</b><span>' + e(label(x)) + '</span></div><i style="width:' + Math.max(1, value(x) / max * 100) + '%"></i>' + (sub ? '<small>' + e(sub(x)) + '</small>' : '') + '</li>').join('') + '</ol>'; };
const none = text => '<p class="fraco">' + e(text) + '</p>';
export const orderOf = shop => [...new Set(shop.products.map(p => p.category))];

export function relatorios(ctx) {
  const r = ctx.report, top = head('Relatórios') + tabs(periods, ctx.period, 'period');
  if (!r) return top + '<p class="fraco">Somando…</p>';
  const k = r.kpis, order = orderOf(ctx.shop), sold = r.products.reduce((n, p) => n + p.value, 0), stay = m => m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m + ' min';
  const kpi = (name, value, d) => '<div><dt>' + name + '</dt><dd>' + value + '</dd>' + d + '</div>';
  const summary = '<div class="placar"><div class="principal-kpi"><span>Recebido</span><strong>' + brl(k.received[0]) + '</strong>' + delta(k.received) + spark(r.slots.map(s => s.received), 260, 46) + '</div><dl>'
    + kpi('Comandas', k.closed[0], delta(k.closed)) + kpi('Ticket médio', brl(k.ticket[0]), delta(k.ticket)) + kpi('Itens vendidos', k.items[0].toLocaleString('pt-BR'), delta(k.items)) + kpi('Tempo na mesa', k.closed[0] ? stay(k.stay[0]) : '0 min', delta(k.stay, 0)) + kpi('Cancelado', brl(k.cancelled[0]), delta(k.cancelled, -1)) + '</dl></div>'
    + '<p class="comparado">Comparado com: ' + compared[r.kind] + '.</p>' + (r.highlights.length ? '<ul class="destaques">' + r.highlights.map(x => '<li>' + e(x) + '</li>').join('') + '</ul>' : '');
  if (!r.received && !r.closed && !k.received[1]) return top + summary + empty('Nenhum movimento neste período. Escolha outro ou feche a primeira comanda.');
  const pay = shares(Object.entries(r.byMethod).map(([name, value], i) => ({name, value, color: palette[i]}))), cats = shares(categoryParts(r, order));
  const table = '<details class="painel tabela"><summary>Ver tudo em tabela</summary><div class="rolagem"><table><thead><tr><th>' + (r.hourly ? 'Hora' : 'Dia') + '</th><th>Recebido</th><th>Anterior</th><th>Comandas</th><th>Ticket médio</th></tr></thead><tbody>' + r.slots.map(s => '<tr><td>' + (r.hourly ? s.label : dayLabel(s.key)) + '</td><td>' + brl(s.received) + '</td><td>' + brl(s.prev) + '</td><td>' + s.closed + '</td><td>' + brl(s.closed ? Math.round(s.sold / s.closed) : 0) + '</td></tr>').join('') + '</tbody></table><table><thead><tr><th>Produto</th><th>Quantidade</th><th>Vendido</th></tr></thead><tbody>' + r.products.map(p => '<tr><td>' + e(p.name) + '</td><td>' + p.qty + '</td><td>' + brl(p.value) + '</td></tr>').join('') + '</tbody></table></div></details>';
  return top + '<div class="bi-corpo' + (ctx.reportBusy ? ' somando' : '') + '">' + summary + '<div class="malha">'
    + panel(r.hourly ? 'Movimento por hora' : 'Movimento por dia', '', plot('flow') + '<ul class="legenda deitada"><li><i class="traco"></i><span>Este período</span></li><li><i class="traco antes"></i><span>Período anterior</span></li></ul>', 'c8', '<div class="troca" role="group" aria-label="O que mostrar">' + Object.entries(metrics).map(([id, m]) => '<button type="button" data-act="metric" data-id="' + id + '" aria-pressed="' + (ctx.metric === id) + '">' + m.name + '</button>').join('') + '</div>')
    + panel('Formas de pagamento', 'Lançadas pela equipe', r.received ? '<div class="rosca">' + plot('methods') + legend(pay) + '</div>' : none('Nada recebido no período.'), 'c4 par-a')
    + panel('Candle do ticket', 'Corpo: do ticket médio do dia anterior ao do dia. Pavio: da menor à maior conta', r.candles.length ? plot('candles') + '<ul class="legenda deitada"><li><i class="alta"></i><span>Ticket subiu</span></li><li><i class="baixa"></i><span>Ticket caiu</span></li></ul>' : none('Aparece quando houver comandas fechadas.'), 'c7')
    + panel('Bolhas do cardápio', 'Quanto maior a bolha, mais dinheiro o produto trouxe', r.products.length ? plot('bubbles') : none('Nenhum produto vendido no período.'), 'c5')
    + panel('Mapa de calor', (r.hourly ? 'Últimas quatro semanas. ' : '') + 'Quando os pedidos entram, em média por dia. Mais aceso, mais venda', r.heat.some(d => d.some(Boolean)) ? plot('heat') : none('Aparece quando houver comandas fechadas.'), 'c7')
    + panel('Categorias', '', cats.length ? '<div class="rosca">' + plot('categories') + legend(cats) + '</div>' : none('Nada vendido no período.'), 'c5 par-a')
    + panel('Mais vendidos', '', r.products.length ? bars(r.products.slice(0, 8), p => p.value, p => brl(p.value), p => p.qty + ' un., ' + Math.round(p.value / sold * 100) + '% das vendas') : none('Nenhum produto vendido no período.'), 'c4')
    + '<div class="pilha c4">'
    + panel('Vendas por atendente', '', r.team.length ? bars(r.team.slice(0, 8), t => t.value, t => brl(t.value), t => plural(t.qty, 'item lançado', 'itens lançados')) : none('Começa a contar com os próximos pedidos lançados.'))
    + panel('Por que cancelam', '', r.reasons.length ? bars(r.reasons.slice(0, 6), x => x.value, x => brl(x.value), x => plural(x.qty, 'item', 'itens')) : none('Nenhum item cancelado no período.'))
    + '</div>'
    + panel('Tempo de cozinha', 'Do pedido até ficar pronto', r.kitchen.length ? bars(r.kitchen.slice(0, 8), x => x.minutes, x => String(x.minutes).replace('.', ',') + ' min', x => plural(x.n, 'pedido', 'pedidos')) : none('Começa a contar com os próximos itens marcados como prontos.'), 'c4 tempo')
    + panel('Mesas que mais vendem', '', r.tables.length ? bars(r.tables.slice(0, 6), t => t.value, t => brl(t.value), t => plural(t.closed, 'comanda', 'comandas') + ', ' + stay(t.stay) + ' em média') : none('Aparece quando houver comandas fechadas.'), 'largas')
    + deliveryReport(r.delivery, stay)
    + table + '</div></div>';
}
function deliveryReport(d, stay) {
  if (!d || (!d.orders && !d.cancelled)) return '';
  return panel('Delivery', 'Pedidos entregues e pagos no período', figures([['Pedidos', d.orders], ['Taxas de entrega', brl(d.fees)], ['Do pedido à entrega', d.orders ? stay(d.minutes) : '0 min'], ['Cancelados', d.cancelled]])
    + '<div class="duas">' + (d.districts.length ? '<div><h3>Bairros</h3>' + bars(d.districts.slice(0, 6), x => x.value, x => brl(x.value), x => plural(x.closed, 'pedido', 'pedidos') + ', ' + brl(x.fees) + ' em taxas') + '</div>' : '')
    + (d.couriers.length ? '<div><h3>Entregadores</h3>' + bars(d.couriers.slice(0, 6), x => x.closed, x => plural(x.closed, 'entrega', 'entregas'), x => brl(x.fees) + ' em taxas') + '</div>' : '') + '</div>', 'largas entregas-bi');
}

/* ---------- Ajustes ---------- */
const auditNames = {open: 'Abriu comanda', add: 'Lançou itens', stage: 'Mudou etapa', deliver: 'Entregou itens', cancelLine: 'Cancelou item', contact: 'Alterou cliente', move: 'Trocou de mesa', discard: 'Descartou comanda', pay: 'Recebeu', voidPay: 'Cancelou pagamento', close: 'Fechou comanda', product: 'Salvou produto', table: 'Criou mesa', tableEdit: 'Renomeou mesa', tableRemove: 'Removeu mesa', shiftOpen: 'Abriu o caixa', shiftClose: 'Fechou o caixa', movement: 'Movimentou o caixa', rename: 'Mudou o nome da loja', settings: 'Alterou o WhatsApp', deliveryOpen: 'Abriu delivery', deliveryEdit: 'Alterou delivery', dispatch: 'Saiu para entrega', courierSet: 'Trocou entregador', deliveryBack: 'Delivery voltou à loja', deliveryDone: 'Entregou delivery', deliveryCancel: 'Cancelou delivery', courier: 'Salvou entregador', zone: 'Salvou bairro', guestOrder: 'Cliente pediu pelo link', requestAccept: 'Aceitou pedido do link', requestReject: 'Recusou pedido do link', usuario_criado: 'Criou usuário', usuario_desativado: 'Desativou usuário', usuario_ativado: 'Reativou usuário', senha_redefinida: 'Redefiniu senha', super_criado: 'Criou Super Admin', super_desativado: 'Desativou Super Admin', super_ativado: 'Reativou Super Admin', super_senha: 'Redefiniu senha de Super Admin', empresa_criada: 'Empresa criada', empresa_suspensa: 'Empresa suspensa', empresa_ativada: 'Empresa ativada', entrada_suporte: 'Entrou como suporte', saida_suporte: 'Saiu do suporte', equipe_alterada: 'Alterou a equipe'};
export const auditName = t => auditNames[t] || t;
export function ajustes(ctx) {
  const owner = ctx.shop && ctx.role === 'owner', list = [...(owner ? [['whatsapp', 'WhatsApp'], ['equipe', 'Equipe'], ['mesas', 'Mesas e loja'], ['historico', 'Histórico']] : []), ['conta', 'Conta']], tab = list.some(([k]) => k === ctx.settingsTab) ? ctx.settingsTab : list[0][0], s = ctx.shop;
  const parts = {
    whatsapp() {
      const w = ctx.wa, on = w?.state === 'open';
      const conn = !ctx.live ? '<p>Na demonstração o envio é manual: ao abrir a comanda, o botão abre o seu WhatsApp com a mensagem pronta. No sistema instalado, o link sai sozinho pelo número da loja.</p>'
        : !ctx.whatsapp ? '<p>O envio automático precisa das variáveis EVOLUTION_API_URL e EVOLUTION_API_KEY no servidor. Enquanto isso, o botão “Enviar” abre o WhatsApp do aparelho com a mensagem pronta.</p>'
        : '<div class="linha"><div><b>' + (!w ? 'Verificando conexão…' : on ? 'Número conectado' : w.state === 'connecting' ? 'Aguardando leitura do QR code' : w.state === 'erro' ? 'Sem conexão com o servidor' : 'Nenhum número conectado') + '</b><small>' + e(on ? formatPhone(w.number) || 'Pronto para enviar' : w?.error || 'Conecte o WhatsApp da loja para o link sair sozinho') + '</small></div><div class="acoes">' + (on ? btn('Desconectar', 'waOff') : w ? btn('Conectar por QR code', 'waOn', {cls: 'principal'}) : '') + '</div></div>';
      return '<section class="bloco">' + conn + '</section><section class="bloco"><h2>Mensagem do link</h2><form data-form="settings">' + check('Enviar assim que abrir a comanda ou o pedido de delivery', 'waAuto', s.settings.waAuto, 'Só para quem informar o WhatsApp') + '<label class="campo"><span>Pedidos pelo link do cliente</span><select name="guestOrders">' + Object.entries(guestModes).map(([k, n]) => '<option value="' + k + '"' + (s.settings.guestOrders === k ? ' selected' : '') + '>' + e(n) + '</option>').join('') + '</select><small>No link, o cliente vê o cardápio com fotos e preços. Com o pedido ligado, ele pede por ali e o pedido entra na comanda dele.</small></label><label class="campo"><span>Texto da mesa</span><textarea name="waText" rows="8" maxlength="900" required>' + e(s.settings.waText) + '</textarea><small>Use {nome}, {loja}, {mesa} e {link}. O {link} é obrigatório.</small></label><label class="campo"><span>Texto do delivery</span><textarea name="waDeliveryText" rows="7" maxlength="900" required>' + e(s.settings.waDeliveryText) + '</textarea><small>No delivery, {mesa} vira o número do pedido, como “Delivery nº 12”.</small></label><button class="btn principal" type="submit"><span>Salvar mensagem</span></button></form></section>';
    },
    equipe: () => '<section class="bloco"><div class="linha"><h2>Quem tem acesso</h2>' + (ctx.live ? btn('Novo usuário', 'userAdd', {ic: 'mais', cls: 'principal'}) : '') + '</div><div class="lista">' + s.users.map(u => '<div class="linha' + (u.active === false ? ' pausado' : '') + '" data-key="' + u.id + '"><div><b>' + e(u.name) + '</b><small>' + e(roleNames[u.role]) + ', ' + e(u.email) + (u.active === false ? ', sem acesso' : '') + '</small></div><div class="acoes">' + (ctx.live && u.id !== ctx.me.id ? btn('Nova senha', 'userPassword', {id: u.id, cls: 'leve'}) + btn(u.active === false ? 'Reativar' : 'Desativar', 'userToggle', {id: u.id, cls: 'leve'}) : '') + '</div></div>').join('') + '</div></section><p class="fraco">Garçom abre comandas, lança e entrega. Cozinha controla o preparo. Caixa recebe e fecha. Administrador faz tudo.</p>',
    mesas: () => '<section class="bloco">' + row('Nome da loja', e(s.name), btn('Editar', 'rename', {cls: 'leve'})) + '</section><section class="bloco"><div class="linha"><h2>Mesas</h2>' + btn('Nova mesa', 'tableAdd', {ic: 'mais', cls: 'principal'}) + '</div><div class="lista">' + s.tables.map(t => row(e(t.name), '', btn('Renomear', 'tableEdit', {id: t.id, cls: 'leve'}) + btn('Remover', 'tableRemove', {id: t.id, cls: 'leve'}), t.id)).join('') + '</div></section>',
    historico: () => '<section class="bloco"><h2>Últimas operações</h2><div class="lista">' + (s.audit.length ? s.audit.map(x => row(e(auditName(x.type)), e(x.details), '<small class="fraco">' + e(x.actor) + '<br>' + e(dateTime(x.at)) + '</small>', x.id)).join('') : '<p class="fraco">Nada registrado ainda.</p>') + '</div></section>',
    conta: () => '<section class="bloco">' + row(e(ctx.me.name), e(roleNames[ctx.me.role]) + (ctx.me.email ? ', ' + e(ctx.me.email) : '')) + row('Aparência', 'Clara ou escura', btn('Alternar', 'theme', {ic: 'sol', cls: 'leve'})) + (ctx.live ? row('Senha', 'Mínimo de 12 caracteres', btn('Alterar senha', 'password', {cls: 'leve'})) + row('Sair', 'Encerra o acesso neste aparelho', btn('Sair', 'logout', {cls: 'leve'})) : (ctx.shop && !ctx.me.support ? row('Super Admin', 'Veja o painel de quem administra todas as lojas', btn('Abrir', 'super', {cls: 'leve'})) : '') + row('Reiniciar demonstração', 'Apaga o que foi feito neste navegador', btn('Reiniciar', 'reset', {cls: 'leve'}))) + '</section>'
  };
  return head('Ajustes') + (list.length > 1 ? tabs(list, tab, 'settingsTab') : '') + '<div class="estreito">' + parts[tab]() + '</div>';
}

/* ---------- Super Admin ---------- */
export function lojas(ctx) {
  const list = ctx.data.shops;
  return head('Estabelecimentos', btn('Novo estabelecimento', 'shopAdd', {ic: 'mais', cls: 'principal'})) + figures([['Ativos', list.filter(s => s.active).length], ['Suspensos', list.filter(s => !s.active).length], ['Usuários', list.reduce((n, s) => n + s.users, 0)]])
    + (list.length ? '<div class="lista">' + list.map(s => '<div class="linha' + (s.active ? '' : ' pausado') + '" data-key="' + s.id + '"><div><b>' + e(s.name) + '</b><small>' + plural(s.users, 'usuário', 'usuários') + (s.active ? '' : ', suspenso') + '</small></div><div class="acoes">' + (s.active ? btn('Entrar', 'shopEnter', {id: s.id}) : '') + btn(s.active ? 'Suspender' : 'Ativar', 'shopToggle', {id: s.id, cls: 'leve'}) + '</div></div>').join('') + '</div>' : empty('Crie o primeiro estabelecimento para começar.'));
}
export const admins = ctx => head('Super Admins', ctx.live ? btn('Adicionar', 'adminAdd', {ic: 'mais', cls: 'principal'}) : '')
  + '<p class="fraco">Super Admin cria e suspende estabelecimentos e pode entrar em qualquer loja como suporte.</p><div class="lista admins">' + ctx.data.admins.map(u => '<div class="linha' + (u.active ? '' : ' pausado') + '" data-key="' + u.id + '"><div><b>' + e(u.name) + (u.id === ctx.me.id ? ' (você)' : '') + '</b><small>' + e(u.email) + (u.active ? '' : ', sem acesso') + '</small></div><div class="acoes">' + (ctx.live && u.id !== ctx.me.id ? btn('Nova senha', 'adminPassword', {id: u.id, cls: 'leve'}) + btn(u.active ? 'Desativar' : 'Reativar', 'adminToggle', {id: u.id, cls: 'leve'}) : '') + '</div></div>').join('') + '</div>';
export const historico = ctx => head('Histórico interno') + '<div class="lista">' + (ctx.data.platformAudit.length ? ctx.data.platformAudit.map(x => row(e(auditName(x.action)), e(x.details || x.shop || ''), '<small class="fraco">' + (x.actor ? e(x.actor) + '<br>' : '') + e(dateTime(x.at)) + '</small>')).join('') : '<p class="fraco">Nada registrado ainda.</p>') + '</div>';

export const login = () => '<main class="entrada">' + logo + '<form data-form="login" class="bloco"><h1>Entrar</h1>' + field('E-mail', 'email', {type: 'email', attrs: 'required autocomplete="username" autocapitalize="none"'}) + field('Senha', 'password', {type: 'password', attrs: 'required autocomplete="current-password"'}) + '<p class="erro" role="alert" hidden></p><button class="btn principal largo" type="submit"><span>Entrar</span></button></form></main>';
