/* Experimental offline outbox. Not loaded by the existing app.
 * Keep each operation immutable until the central server acknowledges it.
 */
(function(root){
'use strict';
const TERMINAL=new Set(['INVALID','DENIED','NOT_FOUND','ID_REUSED','STOCK_CONFLICT','PRICE_CONFLICT','TIME_CONFLICT','CREDIT_CONFLICT','CASH_CONFLICT','CASH_CLOSED','CASH_OPEN']);
function request(r){return new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});}
function completion(t){return new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error||new Error('Transaction aborted'));t.onerror=()=>no(t.error||new Error('Transaction failed'));});}
async function connect(name='tem-aqui-hybrid-experimental'){
 const r=indexedDB.open(name,1);
 r.onupgradeneeded=()=>{const s=r.result.createObjectStore('outbox',{keyPath:'sequence',autoIncrement:true});s.createIndex('operationId','operation.id',{unique:true});s.createIndex('scope','scope');};
 return request(r);
}
function validId(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);}
function scopeOf(identity){
 if(!identity||!['storeId','userId','deviceId'].every(k=>validId(identity[k])))throw Error('Identidade inválida');
 return JSON.stringify([identity.storeId,identity.userId,identity.deviceId]);
}
async function createOutbox({identity,send,dbName}){
 const scope=scopeOf(identity),who=Object.freeze({...identity});
 if(typeof send!=='function')throw Error('Transporte obrigatório');
 const db=await connect(dbName);let active=null;
 async function enqueue(type,data,operationId=crypto.randomUUID()){
  if(!validId(operationId)||typeof type!=='string'||!data||typeof data!=='object'||Array.isArray(data))throw Error('Operação inválida');
  const operation={id:operationId,storeId:who.storeId,userId:who.userId,deviceId:who.deviceId,type,data:JSON.parse(JSON.stringify(data)),createdAt:new Date().toISOString()};
  const t=db.transaction('outbox','readwrite'),done=completion(t);const s=t.objectStore('outbox');
  try{await request(s.add({scope,operation,state:'pending',attempts:0}));await done;}catch(e){await done.catch(()=>{});throw e;}
  return operation;
 }
 async function list(){const t=db.transaction('outbox','readonly');const rows=await request(t.objectStore('outbox').index('scope').getAll(scope));return rows.sort((a,b)=>a.sequence-b.sequence);}
 async function transition(sequence,operationId,patch){
  const t=db.transaction('outbox','readwrite'),done=completion(t);const s=t.objectStore('outbox');
  try{
   const row=await request(s.get(sequence));
   if(row&&row.scope===scope&&row.operation.id===operationId&&row.state==='pending')await request(s.put({...row,...patch}));
   await done;
  }catch(e){await done.catch(()=>{});throw e;}
 }
 async function run(){
  for(const row of await list()){
   if(row.state==='acknowledged')continue;
   if(row.state==='conflict')return {state:'conflict',operationId:row.operation.id,code:row.code};
   let reply;
   try{reply=await send(row.operation);}
   catch(e){return {state:e?.code==='AUTH_DENIED'?'unauthorized':'offline',operationId:row.operation.id};}
   if(reply?.operationId!==row.operation.id)return {state:'invalid_response',operationId:row.operation.id};
   if(reply.status==='applied'){
    await transition(row.sequence,row.operation.id,{state:'acknowledged',receipt:reply,acknowledgedAt:new Date().toISOString(),attempts:row.attempts+1});
    continue;
   }
   if(reply.status==='rejected'&&TERMINAL.has(reply.code)){
    await transition(row.sequence,row.operation.id,{state:'conflict',code:reply.code,attempts:row.attempts+1,conflictAt:new Date().toISOString()});
    return {state:'conflict',operationId:row.operation.id,code:reply.code};
   }
   return {state:'retry',operationId:row.operation.id};
  }
  return {state:'synced'};
 }
 async function retryConflict(operationId){
  if(active)throw Error('Sincronização em andamento');
  const t=db.transaction('outbox','readwrite'),done=completion(t),s=t.objectStore('outbox');
  try{const rows=(await request(s.index('scope').getAll(scope))).sort((a,b)=>a.sequence-b.sequence);const row=rows.find(r=>r.state!=='acknowledged');if(!row||row.state!=='conflict'||row.operation.id!==operationId)throw Error('Conflito não encontrado na primeira pendência');await request(s.put({...row,state:'pending',previousConflict:row.code,retryRequestedAt:new Date().toISOString()}));await done;}catch(e){try{t.abort();}catch{}await done.catch(()=>{});throw e;}
 }
 function sync(){if(!active)active=run().finally(()=>{active=null;});return active;}
 // No reliance on navigator.onLine: server availability differs from internet availability.
 function autoSync(interval=15000){if(!Number.isFinite(interval)||interval<1000)throw Error('Intervalo inválido');const tick=()=>sync().catch(()=>{});const timer=setInterval(tick,interval);root.addEventListener?.('online',tick);tick();return ()=>{clearInterval(timer);root.removeEventListener?.('online',tick);};}
 return {enqueue,list,sync,retryConflict,autoSync,close:()=>db.close()};
}
function httpsTransport(base,getToken){
 const url=new URL(base);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Servidor HTTPS obrigatório');
 return async operation=>{
  const token=await getToken();if(typeof token!=='string'||!token)throw Error('Credencial indisponível');
  const response=await fetch(new URL('/v1/operations',url),{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(operation),cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)});
  if(response.status===401)throw Object.assign(Error('Dispositivo não autorizado'),{code:'AUTH_DENIED'});
  if(!response.ok&&response.status!==409&&response.status!==422&&response.status!==403)throw Error('Servidor indisponível ou sessão expirada');
  return response.json();
 };
}
root.GestaoHybridOutbox={createOutbox,httpsTransport};
})(globalThis);
