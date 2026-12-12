'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
globalThis.indexedDB=require('fake-indexeddb').indexedDB;
require('../hybrid/outbox.js');
const {createOutbox}=globalThis.GestaoHybridOutbox;
const identity={storeId:'loja',userId:'vendedor',deviceId:'celular'};
test('outbox survives restart and repeats exact IDs after missing acknowledgement',async()=>{
 const dbName='offline-test-'+crypto.randomUUID();
 const applied=new Map();let drop=true;
 const send=async op=>{
  if(!applied.has(op.id))applied.set(op.id,JSON.stringify(op));
  else assert.equal(JSON.stringify(op),applied.get(op.id));
  if(drop){drop=false;throw Error('connection lost after commit');}
  return {status:'applied',operationId:op.id};
 };
 let out=await createOutbox({identity,send,dbName});
 await out.enqueue('openCash',{opening:10},'cash-1');await out.enqueue('finalizeSale',{cashId:'cash-1',items:[{qty:1}]},'sale-1');
 assert.equal((await out.sync()).state,'offline');assert.equal(applied.size,1);out.close();
 out=await createOutbox({identity,send,dbName});
 assert.equal((await out.list()).length,2);
 assert.equal((await out.sync()).state,'synced');assert.equal(applied.size,2);
 assert.ok((await out.list()).every(r=>r.state==='acknowledged'));out.close();
 const other=await createOutbox({identity:{...identity,userId:'outro'},send,dbName});
 assert.deepEqual(await other.list(),[]);other.close();
});
test('conflicts are durable and block dependent operations',async()=>{
 const dbName='conflict-'+crypto.randomUUID();let sent=0;
 const send=async op=>{sent++;return {status:'rejected',code:'STOCK_CONFLICT',operationId:op.id};};
 let out=await createOutbox({identity,send,dbName});
 await out.enqueue('finalizeSale',{items:[{qty:1}]},'a');await out.enqueue('closeCash',{},'b');
 assert.equal((await out.sync()).state,'conflict');assert.equal(sent,1);out.close();
 out=await createOutbox({identity,send,dbName});
 assert.equal((await out.sync()).state,'conflict');assert.equal(sent,1);
 assert.deepEqual((await out.list()).map(r=>r.state),['conflict','pending']);out.close();
});

test('explicit conflict retry resends the identical operation before dependent commands',async()=>{
 const dbName='retry-conflict-'+crypto.randomUUID();let fail=true;const sent=[];
 const send=async op=>{sent.push(JSON.stringify(op));return fail?{status:'rejected',code:'STOCK_CONFLICT',operationId:op.id}:{status:'applied',operationId:op.id};};
 const out=await createOutbox({identity,send,dbName});
 try{
 await out.enqueue('finalizeSale',{items:[{qty:1}]},'sale-retry');await out.enqueue('closeCash',{},'close-retry');
 assert.equal((await out.sync()).state,'conflict');await assert.rejects(out.retryConflict('close-retry'));
 fail=false;await out.retryConflict('sale-retry');assert.equal((await out.sync()).state,'synced');
 assert.equal(sent[0],sent[1]);assert.equal((await out.list())[0].previousConflict,'STOCK_CONFLICT');
 assert.ok((await out.list()).every(r=>r.state==='acknowledged'));
 }finally{out.close();}
});
