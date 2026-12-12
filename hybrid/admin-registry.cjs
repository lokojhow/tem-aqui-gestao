'use strict';
// Click administration: isolated registry, manual billing ledger, signed offline licenses.
// Contains no sales, products or customer data from the establishments.
const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite');
const {generateKeyPairSync,randomUUID,randomBytes,createHash,timingSafeEqual}=require('node:crypto');
const {issue}=require('../desktop/hybrid-license.cjs');
const ID=/^[A-Za-z0-9_-]{1,80}$/,SERVICES=['itaiba','tupanatinga','entregas'];
const check=(v,msg)=>{if(!v)throw Error(msg);};
const id=x=>{check(typeof x==='string'&&ID.test(x),'Identificador inválido');return x;};
const name=x=>{check(typeof x==='string'&&x.trim()&&x.length<=200,'Nome inválido');return x.trim();};
const cents=x=>{check(Number.isSafeInteger(x)&&x>=0&&x<=1000000000,'Valor inválido em centavos');return x;};
const date=x=>{check(typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x,'Data inválida');return x;};
const grants=x=>{check(Array.isArray(x)&&new Set(x).size===x.length&&x.every(s=>SERVICES.includes(s)),'Integração inválida');return [...x].sort();};
function openAdmin(directory){
 const dir=path.resolve(directory);fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const privatePath=path.join(dir,'issuer-private.pem'),publicPath=path.join(dir,'issuer-public.pem');
 if(!fs.existsSync(privatePath)&&!fs.existsSync(publicPath)){
  const kp=generateKeyPairSync('ed25519');
  fs.writeFileSync(privatePath,kp.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'});
  fs.writeFileSync(publicPath,kp.publicKey.export({type:'spki',format:'pem'}),{mode:0o644,flag:'wx'});
 }
 check(fs.existsSync(privatePath)&&fs.existsSync(publicPath),'Chaves incompletas; recuperar backup, não gerar outra chave.');
 const privateKey=fs.readFileSync(privatePath),publicKey=fs.readFileSync(publicPath,'utf8');
 const db=new DatabaseSync(path.join(dir,'admin.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY,store_id TEXT NOT NULL UNIQUE,installation_id TEXT NOT NULL UNIQUE,name TEXT NOT NULL,monthly_cents INTEGER NOT NULL CHECK(monthly_cents>=0),grants TEXT NOT NULL DEFAULT '[]',active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,client_id TEXT NOT NULL REFERENCES clients(id),period TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),paid_on TEXT NOT NULL,reference TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS licenses(id TEXT PRIMARY KEY,client_id TEXT NOT NULL REFERENCES clients(id),issued_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,grants TEXT NOT NULL,token TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,action TEXT NOT NULL,client_id TEXT,at TEXT NOT NULL,detail TEXT NOT NULL);
 `);
 const now=()=>new Date().toISOString();
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}};
 const audit=(action,clientId,detail)=>db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(randomUUID(),action,clientId,now(),JSON.stringify(detail));
 const get=clientId=>{const row=db.prepare('SELECT * FROM clients WHERE id=?').get(id(clientId));check(row,'Cliente não encontrado');return row;};
 const view=r=>({...r,active:!!r.active,grants:JSON.parse(r.grants)});
 return {
  publicKey,
  clients:()=>db.prepare('SELECT * FROM clients ORDER BY name').all().map(view),
  addClient:d=>tx(()=>{const row={id:randomUUID(),store_id:id(d.storeId),installation_id:id(d.installationId),name:name(d.name),monthly_cents:cents(d.monthlyCents),grants:'[]',active:1,created_at:now()};db.prepare('INSERT INTO clients VALUES(?,?,?,?,?,?,?,?)').run(...Object.values(row));audit('client.add',row.id,{storeId:row.store_id});return view(row);}),
  setGrants:(clientId,services)=>tx(()=>{const r=get(clientId),g=grants(services);db.prepare('UPDATE clients SET grants=? WHERE id=?').run(JSON.stringify(g),r.id);audit('client.grants',r.id,g);return view(get(r.id));}),
  setActive:(clientId,active)=>tx(()=>{check(typeof active==='boolean','Estado inválido');const r=get(clientId);db.prepare('UPDATE clients SET active=? WHERE id=?').run(active?1:0,r.id);audit('client.active',r.id,{active});return view(get(r.id));}),
  recordPayment:d=>tx(()=>{const r=get(d.clientId),amount=cents(d.amountCents);check(amount>0,'Pagamento deve ser positivo');check(typeof d.period==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(d.period),'Competência inválida');const paid=date(d.paidOn),reference=name(d.reference);const payment={id:randomUUID(),client_id:r.id,period:d.period,amount_cents:amount,paid_on:paid,reference,created_at:now()};db.prepare('INSERT INTO payments VALUES(?,?,?,?,?,?,?)').run(...Object.values(payment));audit('payment.record',r.id,{id:payment.id,amount,period:d.period});return payment;}),
  payments:clientId=>{get(clientId);return db.prepare('SELECT * FROM payments WHERE client_id=? ORDER BY paid_on DESC,created_at DESC').all(clientId);},
  issueLicense:(clientId,expiresAt)=>tx(()=>{const r=get(clientId),issuedAt=Date.now();check(r.active,'Cliente inativo');check(Number.isSafeInteger(expiresAt)&&expiresAt>issuedAt,'Vencimento inválido');const payload={version:1,licenseId:randomUUID(),installationId:r.installation_id,storeId:r.store_id,issuedAt,expiresAt,integrations:JSON.parse(r.grants)};const token=issue(payload,privateKey);db.prepare('INSERT INTO licenses VALUES(?,?,?,?,?,?)').run(payload.licenseId,r.id,issuedAt,expiresAt,JSON.stringify(payload.integrations),token);audit('license.issue',r.id,{licenseId:payload.licenseId,expiresAt});return {token,publicKey,licenseId:payload.licenseId,expiresAt};}),
  licenses:clientId=>{get(clientId);return db.prepare('SELECT id,client_id,issued_at,expires_at,grants FROM licenses WHERE client_id=? ORDER BY issued_at DESC').all(clientId).map(r=>({...r,grants:JSON.parse(r.grants)}));},
  close:()=>db.close()
 };
}
function provisionAdmin(directory){
 const dir=path.resolve(directory);fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const token=randomBytes(32).toString('hex');fs.writeFileSync(path.join(dir,'admin-token.sha256'),createHash('sha256').update(token).digest('hex'),{flag:'wx',mode:0o600});return token;
}
function verifyAdmin(directory,token){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return false;
 const h=fs.readFileSync(path.join(directory,'admin-token.sha256'),'utf8').trim();if(!/^[a-f0-9]{64}$/.test(h))return false;
 return timingSafeEqual(Buffer.from(h,'hex'),createHash('sha256').update(token).digest());
}
module.exports={openAdmin,provisionAdmin,verifyAdmin};
