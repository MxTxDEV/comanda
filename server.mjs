import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import {dirname,resolve,extname} from 'node:path';
import {newShop,apply,guestView,uid} from './public/core.mjs';
const path=process.env.DB_PATH||'data/comanda.sqlite';
await mkdir(dirname(path),{recursive:true});
const db=new DatabaseSync(path);
db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS shops(id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, shop TEXT REFERENCES shops(id)); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL,support TEXT); CREATE TABLE IF NOT EXISTS platform_audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,shop TEXT,at TEXT NOT NULL);");
const hash=s=>createHash('sha256').update(s).digest('hex');
const pw=p=>{const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex')};
const verify=(p,h)=>{try{const [salt,val]=h.split(':');return timingSafeEqual(scryptSync(p,salt,64),Buffer.from(val,'hex'))}catch{return false}};
const email=x=>String(x||'').trim().toLowerCase().slice(0,200);
function validateUser(a){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email(a.email))||typeof a.password!=='string'||a.password.length<12||a.password.length>200||!String(a.name||'').trim())throw Error('Informe nome, e-mail e senha de pelo menos 12 caracteres.')}
const userAdd=(a,role,shop)=>{validateUser(a);if(db.prepare('SELECT 1 FROM users WHERE email=?').get(email(a.email)))throw Error('E-mail já cadastrado.');const id=uid();db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(id,email(a.email),String(a.name).trim().slice(0,100),pw(a.password),role,shop);return id};
if(!db.prepare("SELECT 1 FROM users WHERE role='super'").get()){
 if(!process.env.ROOT_EMAIL||!process.env.ROOT_PASSWORD)throw Error('Configure ROOT_EMAIL e ROOT_PASSWORD antes de iniciar.');
 userAdd({email:process.env.ROOT_EMAIL,password:process.env.ROOT_PASSWORD,name:'ID System'},'super',null);
}
const getShop=id=>{const r=db.prepare('SELECT data FROM shops WHERE id=?').get(id);if(!r)throw Error('Estabelecimento inexistente.');return JSON.parse(r.data)};
const save=s=>db.prepare('UPDATE shops SET data=? WHERE id=?').run(JSON.stringify(s),s.id);
const audit=(u,action,shop)=>db.prepare('INSERT INTO platform_audit VALUES(?,?,?,?,?)').run(uid(),u.id,action,shop||null,new Date().toISOString());
const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{let r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
const cookie=(res,value,max)=>res.setHeader('Set-Cookie','sid='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+max+(process.env.SECURE_COOKIE==='false'?'':'; Secure'));
const session=req=>{const raw=req.headers.cookie?.match(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/)?.[1];if(!raw)return null;return db.prepare('SELECT u.id,u.email,u.name,u.role,u.shop,s.token,s.support,s.expires FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>?').get(hash(raw),Date.now())};
const isRoot=u=>u.role==='super';
const activeShop=u=>u.role==='super'?u.support:u.shop;
function state(u){
 const id=activeShop(u);
 const me={id:u.id,name:u.name,email:u.email,role:u.role,support:u.support};
 if(isRoot(u)&&!id)return {me,shops:db.prepare('SELECT data FROM shops').all().map(r=>{const {id,name,active}=JSON.parse(r.data);return {id,name,active,users:db.prepare('SELECT count(*) AS n FROM users WHERE shop=?').get(id).n}}),platformAudit:db.prepare('SELECT action,shop,at FROM platform_audit ORDER BY at DESC LIMIT 100').all()};
 const s=getShop(id);if(!s.active&&!isRoot(u))throw Error('Estabelecimento suspenso.');
 if(isRoot(u)||u.role==='owner')s.users=db.prepare('SELECT id,name,email,role FROM users WHERE shop=?').all(id);
 else {s.users=[];s.audit=[];if(u.role!=='cashier')s.shifts=[];if(u.role==='kitchen'){s.checks=s.checks.filter(c=>c.status==='aberta').map(c=>({...c,name:'',token:'',payments:[],lines:c.lines.map(l=>({...l,price:0}))}));s.products=[];}}
 return {me,shop:s};
}
const reply=(res,status,obj)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj))};
const read=async req=>{let chunks=[],len=0;for await(const c of req){len+=c.length;if(len>65536)throw Error('Requisição grande demais.');chunks.push(c)}return JSON.parse(Buffer.concat(chunks).toString()||'{}')};
const attempts=new Map();
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
 try{
 const url=new URL(req.url,'http://localhost'),p=url.pathname;
 if(!p.startsWith('/api/')){
 if(!['GET','HEAD'].includes(req.method))return reply(res,405,{error:'Método inválido'});
 const file=p==='/'?'index.html':p.slice(1);if(!['index.html','style.css','app.mjs','core.mjs','manifest.webmanifest','icon.svg'].includes(file))return reply(res,404,{error:'Não encontrado'});
 const b=await readFile(resolve('public',file));res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/manifest+json','Cache-Control':'no-cache'});return res.end(req.method==='HEAD'?undefined:b);
 }
 if(p==='/api/mode'&&req.method==='GET')return reply(res,200,{mode:'production'});
 if(p==='/api/guest'&&req.method==='GET'){const token=url.searchParams.get('token');if(!token||!/^[-a-f0-9]{36}$/.test(token))return reply(res,404,{error:'Comanda não encontrada'});for(const row of db.prepare('SELECT data FROM shops').all()){const result=guestView(JSON.parse(row.data),token);if(result)return reply(res,200,result)}return reply(res,404,{error:'Comanda encerrada ou inválida'});}
 if(req.method==='POST'){
 const origin=req.headers.origin;const expected=process.env.PUBLIC_ORIGIN||((process.env.SECURE_COOKIE==='false'?'http':'https')+'://'+req.headers.host);
 if(origin!==expected)return reply(res,403,{error:'Origem não autorizada.'});
 if(!String(req.headers['content-type']).startsWith('application/json'))return reply(res,415,{error:'Use JSON'});
 }
 if(p==='/api/login'&&req.method==='POST'){
 const a=await read(req),key=req.socket.remoteAddress||'unknown',now=Date.now();for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
 const count=attempts.get(key)||{n:0,until:now+600000};if(count.n>=15)return reply(res,429,{error:'Muitas tentativas. Aguarde 10 minutos.'});count.n++;attempts.set(key,count);
 const u=db.prepare('SELECT * FROM users WHERE email=?').get(email(a.email));if(!u||typeof a.password!=='string'||a.password.length>200||!verify(a.password,u.password))return reply(res,401,{error:'E-mail ou senha incorretos.'});
 if(u.shop&&!getShop(u.shop).active)return reply(res,403,{error:'Estabelecimento suspenso.'});
 attempts.delete(key);const token=randomBytes(32).toString('hex');db.prepare('DELETE FROM sessions WHERE expires<?').run(now);db.prepare('INSERT INTO sessions VALUES(?,?,?,NULL)').run(hash(token),u.id,now+12*3600000);cookie(res,token,43200);return reply(res,200,{ok:true});
 }
 const u=session(req);if(!u)return reply(res,401,{error:'Entre na sua conta.'});
 if(p==='/api/state'&&req.method==='GET')return reply(res,200,state(u));
 if(req.method!=='POST')return reply(res,405,{error:'Método inválido'});
 const a=await read(req);
 if(p==='/api/logout'){tx(()=>{if(u.support)audit(u,'saida_suporte',u.support);db.prepare('DELETE FROM sessions WHERE token=?').run(u.token)});cookie(res,'',0);return reply(res,200,{ok:true})}
 if(p==='/api/password'){if(typeof a.old!=='string'||a.old.length>200||!verify(a.old,db.prepare('SELECT password FROM users WHERE id=?').get(u.id).password))throw Error('Senha atual incorreta.');if(typeof a.password!=='string'||a.password.length<12||a.password.length>200)throw Error('Use pelo menos 12 caracteres.');tx(()=>{db.prepare('UPDATE users SET password=? WHERE id=?').run(pw(a.password),u.id);db.prepare('DELETE FROM sessions WHERE user=? AND token<>?').run(u.id,u.token)});return reply(res,200,{ok:true})}
 if(p==='/api/platform'){
 if(!isRoot(u))return reply(res,403,{error:'Sem permissão.'});
 tx(()=>{switch(a.type){
 case 'create':{if(!String(a.shop||'').trim())throw Error('Informe o nome da empresa.');const s=newShop(String(a.shop).trim().slice(0,100));db.prepare('INSERT INTO shops VALUES(?,?)').run(s.id,JSON.stringify(s));userAdd(a,'owner',s.id);audit(u,'empresa_criada',s.id);break;}
 case 'toggle':{const s=getShop(a.shop);s.active=!s.active;save(s);if(!s.active)db.prepare('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE shop=?)').run(s.id);audit(u,s.active?'empresa_ativada':'empresa_suspensa',s.id);break;}
 case 'enter':{const s=getShop(a.shop);if(!s.active)throw Error('Ative a empresa antes de entrar.');if(u.support)audit(u,'saida_suporte',u.support);db.prepare('UPDATE sessions SET support=? WHERE token=?').run(s.id,u.token);audit(u,'entrada_suporte',s.id);break;}
 case 'exit':if(u.support)audit(u,'saida_suporte',u.support);db.prepare('UPDATE sessions SET support=NULL WHERE token=?').run(u.token);break;
 default:throw Error('Operação inválida.');}});return reply(res,200,{ok:true});}
 if(p==='/api/team'){
 const id=activeShop(u);if(!id||(!isRoot(u)&&u.role!=='owner'))return reply(res,403,{error:'Sem permissão.'});
 tx(()=>{const s=getShop(id);if(!s.active)throw Error('Estabelecimento suspenso.');if(!['attendant','kitchen','cashier','owner'].includes(a.role))throw Error('Perfil inválido.');userAdd(a,a.role,id);s.audit.unshift({id:uid(),at:new Date().toISOString(),actor:u.name,type:'usuario_criado',details:a.role});save(s);if(isRoot(u))audit(u,'usuario_criado',id)});return reply(res,200,{ok:true});}
 if(p==='/api/action'){const id=activeShop(u);if(!id)return reply(res,403,{error:'Selecione um estabelecimento.'});tx(()=>{const s=getShop(id);if(s.version!==a.version)throw Error('Dados atualizados por outra pessoa. Recarregue e tente novamente.');apply(s,a,isRoot(u)?'owner':u.role,isRoot(u)?'ID System · suporte':u.name);save(s);if(isRoot(u))audit(u,a.type,id)});return reply(res,200,{ok:true});}
 return reply(res,404,{error:'Não encontrado'});
 }catch(e){console.error('Falha de operação:',e.message);if(res.headersSent)return res.end();reply(res,400,{error:e.code?.startsWith('SQLITE')?'Não foi possível salvar a operação.':String(e.message).slice(0,250)})}
}).listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('ID Comanda iniciado'));
