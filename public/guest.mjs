// Tela do cliente, aberta pelo link que chega no WhatsApp.
import {$, e, brl, figure, time, stages, piece, morph, logo} from './ui.mjs';

const order = ['pendente', 'preparando', 'pronto', 'entregue'];
const route = [['recebido', 'Recebido'], ['preparando', 'Em preparo'], ['pronto', 'Pronto'], ['saiu', 'Saiu para entrega'], ['entregue', 'Entregue']];
/** Linha do tempo do delivery: o cliente vê em que etapa o pedido está, sem dado de ninguém. */
const track = step => { const at = route.findIndex(([k]) => k === step); return '<ol class="etapas cliente-etapas">' + route.map(([k, n], i) => '<li class="' + (i < at ? 'feito' : i === at ? 'agora' : '') + '"' + (i === at ? ' aria-current="step"' : '') + '>' + e(n) + '</li>').join('') + '</ol>'; };
const message = (title, text) => '<div class="conta-fim"><h1>' + e(title) + '</h1><p>' + e(text) + '</p></div>';
export function guestHtml(g, {offline = false, updated = Date.now()} = {}) {
  const coming = g.lines.filter(l => l.status !== 'entregue').sort((a, b) => order.indexOf(b.status) - order.indexOf(a.status)), done = g.lines.filter(l => l.status === 'entregue');
  const delivery = g.kind === 'delivery', words = delivery ? {pendente: 'A cozinha recebeu', preparando: 'Na brasa', pronto: 'Pronto, esperando o entregador', entregue: g.step === 'saiu' ? 'Com o entregador' : 'Entregue'} : {pendente: 'A cozinha recebeu', preparando: 'Na brasa', pronto: 'Saindo para a mesa', entregue: 'Entregue'};
  const item = l => '<li class="' + l.status + (l.photo ? ' com-foto' : '') + '">' + piece(l.status) + '<div><b>' + l.qty + '× ' + e(l.name) + '</b><small>' + words[l.status] + ', pedido às ' + time(l.createdAt) + '</small></div>' + (l.photo ? figure(l) : '') + '<span class="valor">' + brl(l.qty * l.price) + '</span></li>';
  return '<header><p>' + e(g.shop) + '</p><h1>' + e(g.table) + '</h1><p class="ao-vivo' + (offline ? ' caiu' : '') + '"><i></i>' + (offline ? 'Sem conexão. Valores das ' + time(updated) : 'Atualiza sozinha') + '</p></header>'
    + '<section class="conta-valor"><span>' + (g.due || !g.total ? 'Falta pagar' : 'Conta paga') + '</span><strong>' + brl(g.due || !g.total ? g.due : g.total) + '</strong>' + (g.paid && g.due ? '<small>Total ' + brl(g.total) + ', já pago ' + brl(g.paid) + '</small>' : '') + (delivery && g.fee ? '<small>Inclui ' + brl(g.fee) + ' de taxa de entrega</small>' : '') + '</section>' + (delivery ? track(g.step) : '')
    + (g.lines.length ? (coming.length ? '<section><h2>' + (delivery ? 'Em preparo' : 'A caminho') + '</h2><ul class="itens haste">' + coming.map(item).join('') + '</ul></section>' : '') + (done.length ? '<section><h2>' + (delivery ? (g.step === 'saiu' ? 'Com o entregador' : 'Entregue') : 'Na mesa') + '</h2><ul class="itens haste">' + done.map(item).join('') + '</ul></section>' : '') : '<p class="vazio">Seus pedidos aparecem aqui assim que forem lançados.</p>')
    + '<footer><p>' + (delivery ? 'Dúvidas sobre o pedido? Responda a mensagem no WhatsApp. Este link para de funcionar quando o pedido for concluído.' : 'Para pedir ou pagar, chame alguém da equipe. Este link para de funcionar quando a conta for fechada.') + '</p>' + logo + '</footer>';
}
/** `load` devolve a comanda, ou lança erro com `status` 404/410 quando o link não vale mais. */
export function startGuest(root, load, streamUrl) {
  let last = null, updated = 0, ended = false, stream, timer;
  document.title = 'Sua comanda';
  const show = html => morph(root, '<main class="cliente">' + html + '</main>');
  const end = status => { ended = true; stream?.close(); clearInterval(timer); show(status === 404 ? message('Link inválido', 'Peça um link novo para a equipe.') : message('Conta encerrada', 'Obrigado pela visita! O link desta comanda não está mais ativo.')); };
  async function update() {
    if (ended) return;
    if (!root.isConnected) { ended = true; stream?.close(); clearInterval(timer); return; }
    try { last = await load(); updated = Date.now(); if (!ended) show(guestHtml(last)); }
    catch (err) { if (err.status === 404 || err.status === 410) end(err.status === 404 && last ? 410 : err.status); else if (last) show(guestHtml(last, {offline: true, updated})); else show(message('Sem conexão', 'Confira sua internet. A comanda abre assim que voltar.')); }
  }
  if (streamUrl && globalThis.EventSource) { stream = new EventSource(streamUrl); stream.addEventListener('mudou', update); stream.addEventListener('encerrada', update); stream.onopen = update; }
  timer = setInterval(update, 15000);
  addEventListener('online', update); document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  return update();
}
