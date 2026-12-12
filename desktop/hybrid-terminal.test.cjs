'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomBytes}=require('node:crypto');
globalThis.indexedDB=require('fake-indexeddb').indexedDB;
require('../hybrid/outbox.js');require('../hybrid/terminal.js');
const {startApi,resolveRegistry,tokenHash}=require('./hybrid-api.cjs');
const {openTerminal}=globalThis.GestaoHybridTerminal;
test('terminal sells offline, restarts, recovers lost response and reconciles with actual SQLite server',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hybrid-e2e-'));let api,terminal;
 const token=randomBytes(32).toString('hex');
 const actor={tokenHash:tokenHash(token),storeId:'loja',userId:'owner',deviceId:'phone',active:true,role:'owner'};
 const entries=[actor];let online=true,dropSale=false;
 try{
  api=await startApi({filename:path.join(dir,'db'),resolveActor:t=>resolveRegistry(entries,t),testOnlyHttp:true});
  const origin='http://127.0.0.1:'+api.address.port;
  async function send(op){
   if(!online)throw Error('offline');
   const res=await fetch(origin+'/v1/operations',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(op)});
   if(res.status===401)throw Object.assign(Error('revoked'),{code:'AUTH_DENIED'});
   const reply=await res.json();
   if(dropSale&&op.type==='finalizeSale'){dropSale=false;throw Error('response lost');}
   return reply;
  }
  async function fetchSnapshot(){
   if(!online)throw Error('offline');
   const res=await fetch(origin+'/v1/bootstrap',{headers:{Authorization:'Bearer '+token}});
   if(res.status===401)throw Object.assign(Error('revoked'),{code:'AUTH_DENIED'});
   return res.json();
  }
  const opts={token,baseURL:'https://example.invalid',dbName:'terminal-'+crypto.randomUUID(),send,fetchSnapshot};
  await send({id:'p1',type:'saveProduct',data:{name:'Arroz',stock:5,price:2.5},storeId:'loja',userId:'owner',deviceId:'phone'});
  terminal=await openTerminal(opts);
  online=false;
  await terminal.submit('openCash',{opening:10},'cash1');
  await terminal.submit('finalizeSale',{cashId:'cash1',items:[{productId:'p1',qty:2,price:2.5}],payment:'dinheiro',cashReceived:10},'sale1');
  await terminal.submit('closeCash',{cashId:'cash1',counted:15},'close1');
  let view=await terminal.view();assert.equal(view.pending,3);assert.equal(view.snapshot.products[0].stock,3);assert.equal(view.snapshot.sales[0].total,5);
  await terminal.close();terminal=null;
  terminal=await openTerminal(opts);
  view=await terminal.view();assert.equal(view.pending,3);assert.equal(view.snapshot.products[0].stock,3);
  online=true;dropSale=true;
  assert.equal((await terminal.sync()).state,'offline');
  assert.equal((await fetchSnapshot()).sales.length,1);
  assert.equal((await terminal.sync()).state,'synced');
  view=await terminal.view();assert.equal(view.pending,0);assert.equal(view.awaitingSnapshot,0);
  assert.equal(view.snapshot.products[0].stock,3);assert.equal(view.snapshot.sales.length,1);assert.equal(view.snapshot.sales[0].total,5);
  assert.equal(view.snapshot.sales[0].status,'completed');assert.equal(view.snapshot.cash[0].status,'closed');
  await terminal.close();terminal=null;
  actor.active=false;await assert.rejects(openTerminal(opts),{code:'AUTH_DENIED'});
 }finally{if(terminal)await terminal.close();if(api)await api.close();fs.rmSync(dir,{recursive:true,force:true});}
});
