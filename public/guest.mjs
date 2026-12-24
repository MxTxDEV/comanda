// Tela do cliente, aberta pelo link que chega no WhatsApp.
import {$, e, brl, figure, time, stages, piece, morph, logo} from './ui.mjs';

const order = ['pendente', 'preparando', 'pronto', 'entregue'];
const route = [['recebido', 'Recebido'], ['preparando', 'Em preparo'], ['pronto', 'Pronto'], ['saiu', 'Saiu para entrega'], ['entregue', 'Entregue']];
/** Linha do tempo do delivery: o cliente vê em que etapa o pedido está, sem dado de ninguém. */
const track = step => { const at = route.findIndex(([k]) => k === step); return '<ol class="etapas cliente-etapas">' + route.map(([k, n], i) => '<li class="' + (i < at ? 'feito' : i === at ? 'agora' : '') + '"' + (i === at ? ' aria-current="step"' : '') + '>' + e(n) + '</li>').join('') + '</ol>'; };
const message = (title, text) => '<div class="conta-fim"><h1>' + e(title) + '</h1><p>' + e(text) + '</p></div>';
const tabsHtml = (list, current) => '<div class="abas" role="tablist">' + list.map(([k, n]) => '<button type="button" role="tab" aria-selected="' + (k === current) + '" data-g="tab" data-id="' + e(k) + '">' + e(n) + '</button>').join('') + '</div>';
const cartCount = cart => [...cart.values()].reduce((n, i) => n + i.qty, 0);
const cartTotal = cart => [...cart.values()].reduce((n, i) => n + i.qty * i.price, 0);
const plain = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** A conta: valor, etapa de cada item e os pedidos que o cliente mandou pelo link. */
function contaHtml(g, token) {
  const coming = g.lines.filter(l => l.status !== 'entregue').sort((a, b) => order.indexOf(b.status) - order.indexOf(a.status)), done = g.lines.filter(l => l.status === 'entregue');
  const delivery = g.kind === 'delivery', words = delivery ? {pendente: 'A cozinha recebeu', preparando: 'Na brasa', pronto: 'Pronto, esperando o entregador', entregue: g.step === 'saiu' ? 'Com o entregador' : 'Entregue'} : {pendente: 'A cozinha recebeu', preparando: 'Na brasa', pronto: 'Saindo para a mesa', entregue: 'Entregue'};
  const item = l => '<li class="' + l.status + (l.photo ? ' com-foto' : '') + '">' + piece(l.status) + '<div><b>' + l.qty + '× ' + e(l.name) + '</b><small>' + words[l.status] + ', pedido às ' + time(l.createdAt) + '</small></div>' + (l.photo ? figure(l, '', token) : '') + '<span class="valor">' + brl(l.qty * l.price) + '</span></li>';
  const sent = (g.requests || []).filter(r => r.status === 'aguardando' || r.status === 'recusado').slice(-5).reverse();
  return '<section class="conta-valor"><span>' + (g.due || !g.total ? 'Falta pagar' : 'Conta paga') + '</span><strong>' + brl(g.due || !g.total ? g.due : g.total) + '</strong>' + (g.paid && g.due ? '<small>Total ' + brl(g.total) + ', já pago ' + brl(g.paid) + '</small>' : '') + (delivery && g.fee ? '<small>Inclui ' + brl(g.fee) + ' de taxa de entrega</small>' : '') + '</section>' + (delivery ? track(g.step) : '')
    + (sent.length ? '<section><h2>Pedidos que você mandou</h2><ul class="enviados">' + sent.map(r => '<li class="' + r.status + '"><b>' + (r.status === 'aguardando' ? 'Esperando a equipe confirmar' : 'A equipe não confirmou' + (r.reason ? ': ' + e(r.reason) : '')) + '</b><small>' + e(r.lines.map(l => l.qty + '× ' + l.name).join(', ')) + ', às ' + time(r.at) + '</small></li>').join('') + '</ul></section>' : '')
    + (g.lines.length ? (coming.length ? '<section><h2>' + (delivery ? 'Em preparo' : 'A caminho') + '</h2><ul class="itens haste">' + coming.map(item).join('') + '</ul></section>' : '') + (done.length ? '<section><h2>' + (delivery ? (g.step === 'saiu' ? 'Com o entregador' : 'Entregue') : 'Na mesa') + '</h2><ul class="itens haste">' + done.map(item).join('') + '</ul></section>' : '') : '<p class="vazio">Seus pedidos aparecem aqui assim que forem lançados.</p>');
}

/** Cardápio do link. Com pedido ligado, tocar no produto põe no carrinho; com opções (Brahma, Heineken...), abre a escolha. */
function menuHtml(g, st) {
  const can = g.ordering !== 'off', cats = ['Todos', ...new Set(g.menu.map(p => p.category))], cat = cats.includes(st.category) ? st.category : 'Todos';
  const list = g.menu.filter(p => (cat === 'Todos' || p.category === cat) && plain(p.name).includes(plain(st.query)));
  const inCart = id => [...st.cart.values()].filter(i => i.product === id).reduce((n, i) => n + i.qty, 0);
  const product = p => {
    const q = inCart(p.id), open = st.pick === p.id && p.options.length;
    return '<li class="prato' + (q ? ' marcado' : '') + '" data-key="' + p.id + '">' + figure(p, '', st.token) + '<div><b>' + e(p.name) + '</b>' + (p.description ? '<small>' + e(p.description) + '</small>' : '') + '<span class="valor">' + (p.options.length ? 'a partir de ' : '') + brl(p.price) + '</span>' + (q ? '<span class="no-pedido">' + q + ' no pedido</span>' : '') + '</div>'
      + (can ? '<button type="button" class="btn ' + (open ? '' : 'principal') + '" data-g="' + (p.options.length ? 'pick' : 'add') + '" data-id="' + p.id + '" aria-label="' + e((p.options.length ? 'Escolher ' : 'Adicionar ') + p.name) + '"><span>' + (open ? 'Fechar' : p.options.length ? 'Escolher' : 'Adicionar') + '</span></button>' : '')
      + (open ? '<div class="escolha">' + p.options.map(o => '<button type="button" class="btn" data-g="add" data-id="' + e(p.id + '|' + o.id) + '"><span>' + e(o.name) + '</span><b>' + brl(o.price) + '</b></button>').join('') + '</div>' : '') + '</li>';
  };
  return (can ? '' : '<p class="aviso-link">Para pedir, chame alguém da equipe. Aqui você vê o cardápio e os preços.</p>')
    + '<label class="busca">' + '<input data-g-search type="search" value="' + e(st.query) + '" placeholder="Buscar no cardápio" aria-label="Buscar no cardápio"></label>'
    + tabsHtml(cats.map(x => [x, x]), cat).replaceAll('data-g="tab"', 'data-g="cat"')
    + (list.length ? '<ul class="pratos">' + list.map(product).join('') + '</ul>' : '<p class="vazio">Nenhum produto com esse nome.</p>')
    + (can && st.cart.size ? '<button type="button" class="btn principal barra-cliente" data-g="tab" data-id="pedido"><span>Ver pedido, ' + cartCount(st.cart) + (cartCount(st.cart) === 1 ? ' item' : ' itens') + '</span><b>' + brl(cartTotal(st.cart)) + '</b></button>' : '');
}

/** Revisão do pedido antes de mandar. */
function cartHtml(g, st) {
  if (!st.cart.size) return '<p class="vazio">Seu pedido está vazio. Escolha no cardápio.</p>' + '<button type="button" class="btn largo" data-g="tab" data-id="cardapio"><span>Ver cardápio</span></button>';
  return '<section><h2>Seu pedido</h2><ul class="carrinho">' + [...st.cart.values()].map(i => '<li data-key="' + e(i.key) + '"><div class="linha"><div><b>' + e(i.name) + '</b><small>' + brl(i.price * i.qty) + '</small></div><div class="passo"><button type="button" class="btn so-icone" data-g="less" data-id="' + e(i.key) + '" aria-label="Tirar um ' + e(i.name) + '">−</button><output>' + i.qty + '</output><button type="button" class="btn so-icone" data-g="more" data-id="' + e(i.key) + '" aria-label="Mais um ' + e(i.name) + '">+</button></div></div><input data-g-note="' + e(i.key) + '" value="' + e(i.note) + '" maxlength="120" placeholder="Observação, ex.: sem gelo" aria-label="Observação de ' + e(i.name) + '"></li>').join('') + '</ul></section>'
    + '<div class="linha total-pedido"><b>Total do pedido</b><b>' + brl(cartTotal(st.cart)) + '</b></div>'
    + (st.error ? '<p class="erro" role="alert">' + e(st.error) + '</p>' : '')
    + '<button type="button" class="btn principal largo" data-g="send"' + (st.busy ? ' disabled' : '') + '><span>' + (st.busy ? 'Enviando…' : 'Enviar pedido') + '</span></button>'
    + '<p class="fraco">' + (g.ordering === 'direct' ? 'O pedido vai direto para a cozinha e entra na sua conta.' : 'A equipe confirma e manda para a cozinha. O valor entra na sua conta.') + '</p>';
}

export function guestHtml(g, {offline = false, updated = Date.now(), tab = 'conta', cart = new Map(), category = 'Todos', query = '', pick = '', busy = false, error = '', notice = '', token = ''} = {}) {
  const delivery = g.kind === 'delivery', menu = g.menu?.length > 0, can = menu && g.ordering && g.ordering !== 'off', st = {cart, category, query, pick, busy, error, token};
  const current = !menu ? 'conta' : tab === 'pedido' && !can ? 'cardapio' : tab, list = [['conta', delivery ? 'Meu pedido' : 'Minha conta'], ['cardapio', 'Cardápio'], ...(can ? [['pedido', 'Pedir' + (cart.size ? ' (' + cartCount(cart) + ')' : '')]] : [])];
  return '<header><p>' + e(g.shop) + '</p><h1>' + e(g.table) + '</h1><p class="ao-vivo' + (offline ? ' caiu' : '') + '"><i></i>' + (offline ? 'Sem conexão. Valores das ' + time(updated) : 'Atualiza sozinha') + '</p></header>'
    + (notice ? '<p class="aviso-link ok" role="status">' + e(notice) + '</p>' : '')
    + (menu ? tabsHtml(list, current) : '')
    + (current === 'cardapio' ? menuHtml(g, st) : current === 'pedido' ? cartHtml(g, st) : contaHtml(g, token))
    + '<footer><p>' + (delivery ? 'Dúvidas sobre o pedido? Responda a mensagem no WhatsApp. Este link para de funcionar quando o pedido for concluído.' : can ? 'Para pagar, chame alguém da equipe. Este link para de funcionar quando a conta for fechada.' : 'Para pedir ou pagar, chame alguém da equipe. Este link para de funcionar quando a conta for fechada.') + '</p>' + logo + '</footer>';
}

/** `load` devolve a comanda, ou lança erro com `status` 404/410 quando o link não vale mais. `order` manda o pedido do cliente. */
export function startGuest(root, load, streamUrl, order, token = '') {
  let last = null, updated = 0, ended = false, stream, timer, noticeTimer;
  const st = {tab: 'conta', cart: new Map(), category: 'Todos', query: '', pick: '', busy: false, error: '', notice: ''};
  document.title = 'Sua comanda';
  const show = html => morph(root, '<main class="cliente">' + html + '</main>');
  const draw = (offline = false) => { if (last && !ended) show(guestHtml(last, {...st, offline, updated, token})); };
  const end = status => { ended = true; stream?.close(); clearInterval(timer); show(status === 404 ? message('Link inválido', 'Peça um link novo para a equipe.') : message('Conta encerrada', 'Obrigado pela visita! O link desta comanda não está mais ativo.')); };
  async function update() {
    if (ended) return;
    if (!root.isConnected) { ended = true; stream?.close(); clearInterval(timer); return; }
    try {
      last = await load(); updated = Date.now();
      // Produto ou opção que saiu do cardápio sai também do carrinho.
      for (const [key, i] of st.cart) { const p = last.menu?.find(p => p.id === i.product); if (!p || (i.option && !p.options.some(o => o.id === i.option))) st.cart.delete(key); }
      draw();
    }
    catch (err) { if (err.status === 404 || err.status === 410) end(err.status === 404 && last ? 410 : err.status); else if (last) draw(true); else show(message('Sem conexão', 'Confira sua internet. A comanda abre assim que voltar.')); }
  }
  const add = key => {
    const [product, option] = key.split('|'), p = last.menu.find(p => p.id === product), o = option && p?.options.find(o => o.id === option); if (!p || (p.options.length && !o)) return;
    const i = st.cart.get(key); if (i) i.qty = Math.min(20, i.qty + 1); else st.cart.set(key, {key, product, option: o?.id || '', name: o ? p.name + ' ' + o.name : p.name, price: o ? o.price : p.price, qty: 1, note: ''});
  };
  async function send() {
    if (st.busy || !st.cart.size) return;
    st.busy = true; st.error = ''; draw();
    try {
      await order([...st.cart.values()].map(({product, option, qty, note}) => ({product, option, qty, note})), st.op ??= globalThis.crypto.randomUUID());
      const mode = last.ordering; st.cart.clear(); st.op = null; st.tab = 'conta';
      st.notice = mode === 'direct' ? 'Pedido enviado para a cozinha.' : 'Pedido enviado. A equipe confirma em instantes.';
      clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { st.notice = ''; draw(); }, 6000);
      await update();
    } catch (err) { st.error = err.message || 'Não foi possível enviar. Tente de novo.'; if (err.status === 410) end(410); }
    st.busy = false; draw(); scrollTo(0, 0);
  }
  root.addEventListener('click', ev => {
    const b = ev.target.closest('[data-g]'); if (!b || !last || ended) return;
    const {g: kind, id} = b.dataset;
    if (kind === 'tab') { st.tab = id; st.error = ''; scrollTo(0, 0); }
    else if (kind === 'cat') st.category = id;
    else if (kind === 'pick') st.pick = st.pick === id ? '' : id;
    else if (kind === 'add') { add(id); st.pick = ''; }
    else if (kind === 'more') add(id);
    else if (kind === 'less') { const i = st.cart.get(id); if (i && --i.qty < 1) st.cart.delete(id); }
    else if (kind === 'send') return send();
    draw();
  });
  root.addEventListener('input', ev => {
    if (ev.target.matches('[data-g-search]')) { st.query = ev.target.value; draw(); }
    const key = ev.target.dataset?.gNote; if (key && st.cart.get(key)) st.cart.get(key).note = ev.target.value;
  });
  if (streamUrl && globalThis.EventSource) { stream = new EventSource(streamUrl); stream.addEventListener('mudou', update); stream.addEventListener('encerrada', update); stream.onopen = update; }
  timer = setInterval(update, 15000);
  addEventListener('online', update); document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  return update();
}
