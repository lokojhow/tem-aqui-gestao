/* Experimental terminal state. Does not replace GestaoBackend yet.
 * A cached snapshot is never the official database. Pending commands are
 * replayed locally for display and transmitted unchanged when possible.
 */
(function(root){
'use strict';
const copy=x=>JSON.parse(JSON.stringify(x));
const error=(code,message)=>{throw Object.assign(Error(message),{code});};
const check=(v,code,msg)=>{if(!v)error(code,msg);};
const scale=(v,s)=>{const n=Math.round(v*s);check(typeof v==='number'&&Number.isFinite(v)&&v>=0&&Number.isSafeInteger(n)&&n<=1000000000&&Math.abs(v*s-n)<0.00001,'INVALID','Valor inválido');return n;};
const cents=x=>scale(x,100),milli=x=>scale(x,1000);
const required={openCash:'cash',closeCash:'cash',finalizeSale:'sell',saveProduct:'products',adjustStock:'stock',saveCustomer:'customers',receivePayment:'credit',createCategory:'products',renameCategory:'products',savePromotion:'promotions',setPromotionActive:'promotions'};
function projectOne(base,op){
 const d=op.data,s=copy(base),now=op.createdAt;
 s.categories??=[...new Set(['Outros',...s.products.map(p=>p.category)])].map(name=>({id:name,name,active:true}));
 check(s.role==='owner'||s.permissions?.[required[op.type]]===true,'DENIED','Sem permissão');
 const find=(rows,id)=>{const r=rows.find(x=>x.id===id);check(r,'NOT_FOUND','Registro não disponível no aparelho');return r;};
 const cash=()=>{const r=s.cash.find(x=>x.status==='open');check(r,'CASH_CLOSED','Abra o caixa');return r;};
 const change=(p,n)=>{check(n>=0,'STOCK_CONFLICT','Estoque insuficiente: '+p.name);p.stock=n/1000;};
 const name=x=>{check(typeof x==='string'&&x.trim(),'INVALID','Informe o nome');return x.trim();};
 s.promotions??=[];
 if(op.type==='savePromotion'){
  const old=d.id?find(s.promotions,d.id):null, p=root.GestaoHybridPricing.campaign(d,s.products,old?.id||op.id);if(old)Object.assign(old,p);else s.promotions.push(p);
 }else if(op.type==='setPromotionActive'){
  check(typeof d.active==='boolean','INVALID','Estado inválido');find(s.promotions,d.id).active=d.active;
 }else if(op.type==='createCategory'){
  const n=name(d.name);check(n.length<=60&&!s.categories.some(c=>c.name.toLowerCase()===n.toLowerCase()),'INVALID','Categoria inválida ou duplicada');s.categories.push({id:op.id,name:n,active:true,pending_sync:true});
 }else if(op.type==='renameCategory'){
  const n=name(d.name),cat=s.categories.find(c=>c.name===d.oldName);check(cat,'NOT_FOUND','Categoria não encontrada');check(n.length<=60&&!s.categories.some(c=>c.id!==cat.id&&c.name.toLowerCase()===n.toLowerCase()),'INVALID','Categoria inválida ou duplicada');cat.name=n;for(const p of s.products)if(p.category===d.oldName)p.category=n;
 }else if(op.type==='openCash'){
  check(!s.cash.some(x=>x.status==='open'),'CASH_OPEN','Caixa já aberto');
  const opening=cents(d.opening??0)/100;s.cash.push({id:op.id,cash_session_id:op.id,status:'open',opened_at:now,opening_amount:opening,cash_sales:0,expected_amount:opening,pending_sync:true});
 }else if(op.type==='closeCash'){
  const c=cash();check(c.id===d.cashId,'CASH_CONFLICT','Caixa diferente');c.status='closed';c.counted_amount=cents(d.counted)/100;c.closed_at=now;c.pending_sync=true;
 }else if(op.type==='finalizeSale'){
  const c=cash();check(c.id===d.cashId,'CASH_CONFLICT','Caixa diferente');
  check(Array.isArray(d.items)&&d.items.length>0&&d.items.length<=500,'INVALID','Itens inválidos');
  check(['dinheiro','pix','cartao','ficha'].includes(d.payment),'INVALID','Pagamento inválido');
  let subtotal=0;
  for(const i of d.items){
   const n=milli(i.qty),price=cents(i.price);check(n>0,'INVALID','Quantidade inválida');
   if(i.productId){const p=find(s.products,i.productId);check(p.active!==false,'INVALID','Produto inativo');check((root.GestaoHybridPricing?root.GestaoHybridPricing.priceCents(cents(p.price),s.promotions,p.id,now):cents(p.price))===price,'PRICE_CONFLICT','Preço mudou');change(p,milli(p.stock)-n);}
   else name(i.name);
   subtotal+=Number((BigInt(n)*BigInt(price)+500n)/1000n);check(Number.isSafeInteger(subtotal),'INVALID','Total inválido');
  }
  const discount=cents(d.discount??0),surcharge=cents(d.surcharge??0);
  check(discount<=subtotal,'INVALID','Desconto excede subtotal');const total=subtotal-discount+surcharge;check(Number.isSafeInteger(total),'INVALID','Total inválido');
  const customer=d.customerId?find(s.customers,d.customerId):null;
  if(d.payment==='ficha'){check(customer,'INVALID','Cliente obrigatório');const debt=cents(customer.current_debt||0)+total,limit=cents(customer.credit_limit||0);check(!limit||debt<=limit,'CREDIT_CONFLICT','Limite excedido');customer.current_debt=debt/100;s.credit.push({id:op.id,customer_id:customer.id,movement_type:'purchase',amount:total/100,created_at:now,pending_sync:true});}
  if(customer){customer.total_spent=(cents(customer.total_spent||0)+total)/100;customer.last_purchase=now;}
  if(d.payment==='dinheiro'){check(cents(d.cashReceived)>=total,'INVALID','Valor recebido insuficiente');c.cash_sales=(cents(c.cash_sales||0)+total)/100;c.expected_amount=(cents(c.expected_amount||0)+total)/100;}
  s.sales.push({id:op.id,store_id:op.storeId,created_at:now,customer_id:customer?.id||null,customer_name:customer?.customer_name||null,seller_name:op.userId,payment_detail:d.payment,payment_method:{dinheiro:'cash',pix:'pix',cartao:'card',ficha:'credit'}[d.payment],items:copy(d.items),item_count:d.items.reduce((n,i)=>n+i.qty,0),total:total/100,subtotal:subtotal/100,status:'pending_sync',pending_sync:true});
 }else if(op.type==='saveProduct'){
  const p=d.id?find(s.products,d.id):{id:op.id,stock:0};
  if(d.id)check(d.expectedStock===p.stock,'STOCK_CONFLICT','Estoque mudou');
  check(!d.barcode||!s.products.some(x=>x.id!==p.id&&x.barcode===d.barcode),'INVALID','Código de barras duplicado');
  Object.assign(p,{name:name(d.name),category:d.category||'Outros',barcode:d.barcode||'',sku:d.sku||'',price:cents(d.price)/100,cost:cents(d.cost??0)/100,stock:milli(d.stock??p.stock)/1000,minimumStock:milli(d.minimumStock??0)/1000,unit:d.unit||'un.',active:d.active!==false,showcase:d.showcase!==false,pending_sync:true});if(!d.id)s.products.push(p);if(!s.categories.some(c=>c.name===p.category))s.categories.push({id:p.category,name:p.category,active:true,pending_sync:true});
 }else if(op.type==='adjustStock'){
  const p=find(s.products,d.productId),n=milli(d.quantity),before=milli(p.stock);
  check(['entry','exit','adjustment'].includes(d.movementType),'INVALID','Movimento inválido');
  if(d.movementType==='adjustment')check(d.expectedStock===p.stock,'STOCK_CONFLICT','Estoque mudou');
  change(p,d.movementType==='entry'?before+n:d.movementType==='exit'?before-n:n);p.pending_sync=true;
  s.inventory.push({id:op.id,product_id:p.id,previous_stock:before/1000,new_stock:p.stock,movement_type:d.movementType,created_at:now,pending_sync:true});
 }else if(op.type==='saveCustomer'){
  const c=d.id?find(s.customers,d.id):{id:op.id,current_debt:0,total_spent:0};
  Object.assign(c,{customer_name:name(d.name),whatsapp:d.whatsapp||'',credit_limit:cents(d.limit??0)/100,notes:d.notes||'',pending_sync:true});if(!d.id)s.customers.push(c);
 }else if(op.type==='receivePayment'){
  const c=find(s.customers,d.customerId),n=cents(d.amount),debt=cents(c.current_debt||0),box=cash();
  check(n>0&&n<=debt,'CREDIT_CONFLICT','Pagamento inválido');check(['dinheiro','pix','cartao'].includes(d.payment),'INVALID','Informe a forma de recebimento');
  c.current_debt=(debt-n)/100;if(d.payment==='dinheiro')box.expected_amount=(cents(box.expected_amount||0)+n)/100;
  s.credit.push({id:op.id,customer_id:c.id,movement_type:'payment',amount:n/100,payment:d.payment,created_at:now,pending_sync:true});
 }else error('INVALID','Operação não suportada');
 return s;
}
function projection(base,rows){
 let snapshot=copy(base),blocked=null;
 const outstanding=rows.filter(r=>r.state!=='acknowledged'||Number(r.receipt?.revision)>base.revision);
 for(const r of outstanding){
  if(r.state==='conflict'){blocked={id:r.operation.id,code:r.code};break;}
  try{snapshot=projectOne(snapshot,r.operation);}catch(e){blocked={id:r.operation.id,code:e.code||'PROJECTION_FAILED'};break;}
 }
 return {snapshot,officialRevision:base.revision,pending:outstanding.filter(r=>r.state!=='acknowledged').length,awaitingSnapshot:outstanding.filter(r=>r.state==='acknowledged').length,blocked};
}
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
const done=t=>new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error||Error('Transaction aborted'));t.onerror=()=>no(t.error||Error('Transaction failed'));});
async function cacheDb(name){
 const r=indexedDB.open(name+'-snapshots',1);r.onupgradeneeded=()=>r.result.createObjectStore('snapshots');
 const db=await req(r);return {
  get:key=>req(db.transaction('snapshots').objectStore('snapshots').get(key)),
  async set(key,value){const t=db.transaction('snapshots','readwrite'),end=done(t);try{await req(t.objectStore('snapshots').put(value,key));await end;}catch(e){await end.catch(()=>{});throw e;}},
  close:()=>db.close()
 };
}
function validSnapshot(b){return b&&Number.isSafeInteger(b.revision)&&b.revision>=0&&['storeId','userId','deviceId'].every(k=>typeof b[k]==='string')&&['products','customers','cash','sales','inventory','credit'].every(k=>Array.isArray(b[k]));}
async function openTerminal({token,baseURL,dbName='tem-aqui-hybrid-terminal',send,fetchSnapshot}){
 check(typeof token==='string'&&/^[a-f0-9]{64}$/.test(token),'DENIED','Token inválido');
 const url=new URL(baseURL);check(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash,'INVALID','Servidor HTTPS obrigatório');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url.origin+'|'+token));
 const fingerprint=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
 const cache=await cacheDb(dbName);let base=await cache.get(fingerprint),outbox,chain=Promise.resolve(),network='offline';
 const read=fetchSnapshot||async function(){
  const r=await fetch(new URL('/v1/bootstrap',url),{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(r.status===401||r.status===403)error('AUTH_DENIED','Dispositivo não autorizado');
  if(!r.ok)error('UNAVAILABLE','Servidor indisponível');
  return r.json();
 };
 try{
  if(!base){base=await read();check(validSnapshot(base),'INVALID','Resposta inválida');await cache.set(fingerprint,base);network='online';}
  check(validSnapshot(base),'INVALID','Cache inválido');
  const identity={storeId:base.storeId,userId:base.userId,deviceId:base.deviceId};
  outbox=await root.GestaoHybridOutbox.createOutbox({identity,send:send||root.GestaoHybridOutbox.httpsTransport(url,()=>token),dbName:dbName+'-'+fingerprint});
  const serial=fn=>{const p=chain.then(fn,fn);chain=p.catch(()=>{});return p;};
  async function synchronize(){
   const result=await outbox.sync();network=result.state==='synced'?'online':result.state;
   if(result.state==='unauthorized')error('AUTH_DENIED','Dispositivo revogado');
   if(result.state==='synced'){
    try{
     const next=await read();check(validSnapshot(next)&&Object.keys(identity).every(k=>next[k]===identity[k]),'INVALID','Identidade divergente');
     check(next.revision>=base.revision,'INVALID','Servidor regressou de versão; verifique restauração');
     await cache.set(fingerprint,next);base=next;
    }catch(e){if(['AUTH_DENIED','INVALID'].includes(e.code))throw e;network='offline';}
   }
   return {...result,network};
  }
  const view=async()=>({...projection(base,await outbox.list()),network});
  async function submit(type,data,operationId=crypto.randomUUID()){
   return serial(async()=>{
    const current=await view();check(!current.blocked,'QUEUE_BLOCKED','Há operações em conflito');
    const existing=(await outbox.list()).find(r=>r.operation.id===operationId);
    if(existing){check(existing.operation.type===type&&JSON.stringify(existing.operation.data)===JSON.stringify(data),'ID_REUSED','Identificador já utilizado');return {operationId,state:existing.state,view:current};}
    projectOne(current.snapshot,{...identity,id:operationId,type,data,createdAt:new Date().toISOString()});
    await outbox.enqueue(type,data,operationId);
    return {operationId,state:'queued',view:await view()};
   });
  }
  await serial(synchronize);
  return {identity,view:()=>serial(view),submit,sync:()=>serial(synchronize),retryConflict:operationId=>serial(async()=>{await outbox.retryConflict(operationId);return synchronize();}),list:()=>serial(()=>outbox.list()),close:()=>serial(()=>{outbox.close();cache.close();})};
 }catch(e){if(outbox)outbox.close();cache.close();throw e;}
}
root.GestaoHybridTerminal={openTerminal,projection,projectOne};
})(globalThis);
