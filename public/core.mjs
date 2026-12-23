export const uid=()=>globalThis.crypto.randomUUID();
export const money=n=>Number.isSafeInteger(n)&&n>=0;
export const methods=['Dinheiro','Pix','Cartão'];
export const total=c=>c.lines.reduce((s,l)=>s+(l.status==='cancelado'?0:l.qty*l.price),0);
export const paid=c=>c.payments.reduce((s,p)=>s+p.amount,0);
export const due=c=>total(c)-paid(c);
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const fail=m=>{throw Error(m)};
const str=(x,n=100)=>typeof x==='string'?x.trim().slice(0,n):'';
const val=(x,m)=>{if(!x)fail(m);return x};
export const baseProducts=[['Espetinho de boi','Espetinhos',1200,'🥩'],['Espetinho de frango','Espetinhos',1000,'🍢'],['Espetinho de porco','Espetinhos',1100,'🍖'],['Queijo coalho','Espetinhos',900,'🧀'],['Jantinha de boi','Jantinhas',2800,'🍛'],['Jantinha de frango','Jantinhas',2600,'🍽️'],['Cerveja 600 ml','Bebidas',1400,'🍺'],['Cerveja lata','Bebidas',700,'🍺'],['Refrigerante','Bebidas',600,'🥤'],['Água mineral','Bebidas',350,'💧'],['Farofa extra','Acompanhamentos',400,'🥣']];
export function newShop(name='Espetaria',example=false){
 const s={id:uid(),name,active:true,products:baseProducts.map(([name,category,price,icon])=>({id:uid(),name,category,price,icon,active:true,description:category==='Jantinhas'?'Arroz, vinagrete, farofa e carne':''})),tables:Array.from({length:10},(_,i)=>({id:uid(),name:'Mesa '+String(i+1).padStart(2,'0')})),checks:[],shifts:[],audit:[],users:[],version:0};
 if(example){for(let i=0;i<3;i++){const c={id:uid(),token:uid(),table:s.tables[i].id,name:'',openedAt:new Date().toISOString(),status:'aberta',lines:[{id:uid(),productId:s.products[i].id,name:s.products[i].name,price:s.products[i].price,qty:i+1,note:'',status:i===1?'preparando':'pendente',createdAt:new Date().toISOString()}],payments:[]};s.checks.push(c)} const shift={id:uid(),initial:5000,openedAt:new Date().toISOString(),movements:[]};s.shifts.push(shift);for(let i=0;i<7;i++){const at=new Date(Date.now()-i*86400000).toISOString(),p=s.products[(i+4)%s.products.length],amount=p.price*(i+2);s.checks.push({id:uid(),token:uid(),table:s.tables[8].id,name:'',openedAt:at,closedAt:at,status:'fechada',lines:[{id:uid(),productId:p.id,name:p.name,price:p.price,qty:i+2,note:'',status:'entregue',createdAt:at}],payments:[{id:uid(),method:methods[i%3],amount,shift:i===0?shift.id:'historico-'+i,at}]})}}return s;
}
export const openShift=s=>s.shifts.find(x=>!x.closedAt);
export const cashExpected=(s,shift)=>shift.initial+s.checks.flatMap(c=>c.payments).filter(p=>p.shift===shift.id&&p.method==='Dinheiro').reduce((a,p)=>a+p.amount,0)+shift.movements.reduce((a,m)=>a+(m.type==='suprimento'?m.amount:-m.amount),0);
const roles={owner:['open','add','stage','cancelLine','pay','close','product','table','shiftOpen','movement','shiftClose','rename'],attendant:['open','add'],kitchen:['stage'],cashier:['pay','close','shiftOpen','movement','shiftClose']};
export function apply(s,a,role='owner',actor='Demonstração'){
 if(!roles[role]?.includes(a.type))fail('Sem permissão para esta operação.');
 if(!s.active)fail('Estabelecimento suspenso.');
 const now=new Date().toISOString();
 const getCheck=()=>val(s.checks.find(c=>c.id===a.check&&c.status==='aberta'),'Comanda indisponível.');
 switch(a.type){
 case 'open':{const table=val(s.tables.find(t=>t.id===a.table),'Mesa inválida.');if(s.checks.some(c=>c.table===table.id&&c.status==='aberta'))fail('Esta mesa já possui comanda aberta.');s.checks.push({id:uid(),token:uid(),table:table.id,name:str(a.name),openedAt:now,status:'aberta',lines:[],payments:[]});break;}
 case 'add':{const c=getCheck(),p=val(s.products.find(p=>p.id===a.product&&p.active),'Produto indisponível.');if(!Number.isInteger(a.qty)||a.qty<1||a.qty>99)fail('Quantidade inválida.');c.lines.push({id:uid(),productId:p.id,name:p.name,price:p.price,qty:a.qty,note:str(a.note,250),status:'pendente',createdAt:now});break;}
 case 'stage':{const c=getCheck(),l=val(c.lines.find(l=>l.id===a.line),'Item inexistente.');const next={pendente:'preparando',preparando:'pronto',pronto:'entregue'}[l.status];if(!next||a.status!==next)fail('Etapa inválida.');l.status=next;break;}
 case 'cancelLine':{const c=getCheck(),l=val(c.lines.find(l=>l.id===a.line&&l.status!=='cancelado'),'Item inexistente.');if(!str(a.reason))fail('Informe o motivo.');if(total(c)-l.price*l.qty<paid(c))fail('O cancelamento deixaria saldo pago excedente.');l.status='cancelado';l.reason=str(a.reason);break;}
 case 'pay':{const c=getCheck(),shift=val(openShift(s),'Abra o caixa primeiro.');if(!methods.includes(a.method)||!money(a.amount)||a.amount===0||a.amount>due(c))fail('Valor ou forma de pagamento inválido.');c.payments.push({id:uid(),method:a.method,amount:a.amount,shift:shift.id,at:now});break;}
 case 'close':{const c=getCheck();if(due(c)!==0)fail('Ainda há saldo a receber.');if(c.lines.some(l=>!['entregue','cancelado'].includes(l.status)))fail('Finalize a entrega dos itens antes de fechar.');c.status='fechada';c.closedAt=now;break;}
 case 'product':{const name=str(a.name),category=str(a.category,50);if(!name||!category||!money(a.price)||a.price===0||a.price>100000000)fail('Nome, categoria e preço válido são obrigatórios.');const p=a.id?val(s.products.find(p=>p.id===a.id),'Produto inexistente.'):null;const data={name,category,price:a.price,description:str(a.description,250),icon:str(a.icon,8)||'🍽️',active:a.active!==false};if(p)Object.assign(p,data);else s.products.push({id:uid(),...data});break;}
 case 'table':{const name=str(a.name,40);if(!name||s.tables.some(t=>t.name.toLowerCase()===name.toLowerCase()))fail('Nome da mesa inválido ou repetido.');s.tables.push({id:uid(),name});break;}
 case 'shiftOpen':if(openShift(s)||!money(a.initial))fail('Caixa já aberto ou valor inválido.');s.shifts.push({id:uid(),initial:a.initial,openedAt:now,movements:[]});break;
 case 'movement':{const shift=val(openShift(s),'Abra o caixa.');if(!['suprimento','sangria'].includes(a.kind)||!money(a.amount)||!a.amount||!str(a.reason))fail('Informe valor e motivo.');if(a.kind==='sangria'&&a.amount>cashExpected(s,shift))fail('Saldo em espécie insuficiente.');shift.movements.push({id:uid(),type:a.kind,amount:a.amount,reason:str(a.reason),at:now});break;}
 case 'shiftClose':{const shift=val(openShift(s),'Caixa não está aberto.');if(!money(a.counted))fail('Valor inválido.');const expected=cashExpected(s,shift);if(expected!==a.counted&&!str(a.reason))fail('Informe o motivo da diferença.');Object.assign(shift,{closedAt:now,counted:a.counted,expected,reason:str(a.reason)});break;}
 case 'rename':if(!str(a.name))fail('Informe o nome');s.name=str(a.name);break;
 default:fail('Operação inválida.');
 }
 s.audit.unshift({id:uid(),at:now,actor,type:a.type,details:str(a.reason||a.name||a.method||a.status||'',150)});s.version++;return s;
}
export function guestView(s,token){const c=s.checks.find(x=>x.token===token&&x.status==='aberta');if(!c||!s.active)return null;return {shop:s.name,table:s.tables.find(t=>t.id===c.table)?.name,lines:c.lines.filter(l=>l.status!=='cancelado').map(({name,qty,price,status})=>({name,qty,price,status})),total:total(c),paid:paid(c),due:due(c)};}
