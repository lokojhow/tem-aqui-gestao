'use strict';
// Experimental HTTPS transport. No public endpoint, no cloud dependency.
const https=require('node:https'),http=require('node:http');
const {createHash,timingSafeEqual}=require('node:crypto');
const {openStore}=require('./hybrid-local-server.cjs');
const {execute}=require('./hybrid-operations.cjs');
const MAX_BODY=1024*1024;
const allowedCodes=new Set(['INVALID','DENIED','NOT_FOUND','ID_REUSED','STOCK_CONFLICT','PRICE_CONFLICT','TIME_CONFLICT','CREDIT_CONFLICT','CASH_CONFLICT','CASH_CLOSED','CASH_OPEN','RETRY']);
function tokenHash(token){return createHash('sha256').update(token).digest('hex');}
function resolveRegistry(entries,token){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;
 const hash=Buffer.from(tokenHash(token),'hex');
 let found=null;
 for(const e of entries){
  if(typeof e.tokenHash!=='string'||!/^[a-f0-9]{64}$/.test(e.tokenHash))continue;
  if(timingSafeEqual(hash,Buffer.from(e.tokenHash,'hex')))found=e;
 }
 if(!found||found.active!==true)return null;
 return {storeId:found.storeId,userId:found.userId,deviceId:found.deviceId,role:found.role,permissions:found.permissions,active:true};
}
function send(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
 res.end(JSON.stringify(data));
}
async function readBody(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw Object.assign(Error('JSON obrigatório'),{status:415});
 const length=Number(req.headers['content-length']||0);
 if(length>MAX_BODY)throw Object.assign(Error('Limite de dados excedido'),{status:413});
 let total=0;const chunks=[];
 for await(const part of req){total+=part.length;if(total>MAX_BODY)throw Object.assign(Error('Limite de dados excedido'),{status:413});chunks.push(part);}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Object.assign(Error('JSON inválido'),{status:400});}
}
const can=(actor,key)=>actor.role==='owner'||actor.permissions?.[key]===true;
function bootstrap(store,actor){
 const row=store.read(actor.storeId,'commercial-v1'),s=row.value||{products:[],customers:[],sales:[],cash:[],credit:[],movements:[]};
 const products=(can(actor,'sell')||can(actor,'products')||can(actor,'stock'))?s.products.map(p=>({id:p.id,name:p.name,category:p.category,barcode:p.barcode,sku:p.sku,price:p.priceCents/100,stock:p.stockMilli/1000,minimumStock:p.minimumMilli/1000,unit:p.unit,active:p.active,showcase:p.showcase,...(can(actor,'products')?{cost:p.costCents/100}:{})})):[];
 return {storeId:actor.storeId,userId:actor.userId,deviceId:actor.deviceId,role:actor.role,permissions:actor.permissions||{},revision:row.revision,products,promotions:(can(actor,'sell')||can(actor,'promotions'))?(s.promotions||[]):[],categories:(can(actor,'sell')||can(actor,'products')||can(actor,'stock'))?(s.categories||[...new Set(['Outros',...s.products.map(p=>p.category)])].map(name=>({id:name,name,active:true}))):[],
 customers:can(actor,'customers')?s.customers.map(c=>({id:c.id,customer_name:c.customer_name,whatsapp:c.whatsapp,credit_limit:c.limitCents/100,current_debt:c.debtCents/100,total_spent:c.totalSpentCents/100,last_purchase:c.last_purchase,notes:c.notes})):[],
 cash:can(actor,'cash')||can(actor,'sell')?s.cash.filter(c=>c.userId===actor.userId&&c.deviceId===actor.deviceId).map(c=>({id:c.id,cash_session_id:c.id,status:c.status,opened_at:c.opened_at,opening_amount:c.openingCents/100,cash_sales:c.cashSalesCents/100,expected_amount:(c.openingCents+c.cashSalesCents+c.receiptsCents)/100})):[],
 sales:can(actor,'reports')?s.sales:[],inventory:can(actor,'stock')?s.movements:[],credit:can(actor,'credit')?s.credit:[]};
}
function handler({store,resolveActor,web,getLicenseStatus}){
 return async(req,res)=>{
  let op;
  try{
   if(web&&web(req,res))return;
   if(req.url==='/health'&&req.method==='GET')return send(res,200,{ok:true,mode:'experimental-hybrid'});
   if(!((req.method==='GET'&&['/v1/bootstrap','/v1/license'].includes(req.url))||(req.method==='POST'&&req.url==='/v1/operations')))return send(res,404,{error:'not_found'});
   const auth=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'');
   const actor=auth&&await resolveActor(auth[1]);
   if(!actor||actor.active!==true)return send(res,401,{error:'unauthorized'});
   if(req.method==='GET'&&req.url==='/v1/license')return send(res,200,getLicenseStatus?await getLicenseStatus(actor):{status:'not_configured',integrations:[],connectorStatus:'not_installed'});
   if(req.method==='GET')return send(res,200,bootstrap(store,actor));
   op=await readBody(req);
   if(!op||typeof op!=='object'||Array.isArray(op))return send(res,400,{error:'invalid_body'});
   try{return send(res,200,execute(store,actor,op));}
   catch(e){
    if(!allowedCodes.has(e.code))throw e;
    const status=e.code==='DENIED'?403:e.code==='RETRY'?503:e.code==='INVALID'?422:409;
    return send(res,status,{operationId:typeof op.id==='string'?op.id:null,status:'rejected',code:e.code});
   }
  }catch(e){if(!res.headersSent&&!res.destroyed)send(res,e.status||500,{error:e.status?'invalid_request':'internal_error'});}
 };
}
async function startApi({filename,tls,resolveActor,host='127.0.0.1',port=0,testOnlyHttp=false,web=null,getLicenseStatus=null}){
 if(typeof resolveActor!=='function')throw Error('Registro de dispositivos obrigatório');
 if(!tls&&(!testOnlyHttp||host!=='127.0.0.1'))throw Error('TLS obrigatório; HTTP permitido apenas em teste local');
 const store=openStore(filename);
 let server;
 try{
  server=tls?https.createServer({...tls,minVersion:'TLSv1.2'},handler({store,resolveActor,web,getLicenseStatus})):http.createServer(handler({store,resolveActor,web,getLicenseStatus}));
  server.requestTimeout=20000;server.headersTimeout=10000;server.maxHeadersCount=64;
  await new Promise((ok,no)=>{server.once('error',no);server.listen(port,host,ok);});
 }catch(e){store.close();throw e;}
 return {address:server.address(),close:()=>new Promise((ok,no)=>server.close(e=>{try{store.close();}catch(err){return no(err);}e?no(e):ok();}))};
}
module.exports={startApi,resolveRegistry,tokenHash};
