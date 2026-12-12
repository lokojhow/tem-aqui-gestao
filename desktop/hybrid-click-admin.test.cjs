'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openAdmin,provisionAdmin}=require('../hybrid/admin-registry.cjs');
const {startAdmin}=require('../hybrid/admin-server.cjs');
const {inspect}=require('./hybrid-license.cjs');
test('Click admin isolates clients, records manual payments and issues scoped licenses',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'click-admin-'));let api;
 try{
 const token=provisionAdmin(dir);const db=openAdmin(dir);db.close();api=await startAdmin({directory:dir});
 const origin='http://127.0.0.1:'+api.address.port;
 const request=(route,data,t=token)=>fetch(origin+'/api/'+route,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
 const post=async(route,data)=>{const r=await request(route,data);const v=await r.json();assert.equal(r.status,200,JSON.stringify(v));return v;};
 assert.equal((await request('clients',undefined,'invalid')).status,401);
 const a=await post('clients',{storeId:'loja1',installationId:'inst1',name:'Loja de teste',monthlyCents:12345});
 const b=await post('clients',{storeId:'loja2',installationId:'inst2',name:'Outro comércio',monthlyCents:23456});
 assert.deepEqual(a.grants,[]);assert.equal((await request('clients',{storeId:'loja1',installationId:'inst3',name:'Duplicate',monthlyCents:0})).status,400);
 await post('grants',{clientId:a.id,integrations:['itaiba','entregas']});
 const p=await post('payments',{clientId:a.id,period:'2026-12',paidOn:'2026-12-12',reference:'test-1',amountCents:12345});
 assert.equal(p.amount_cents,12345);assert.equal((await post('payment-history',{clientId:b.id})).length,0);
 assert.equal((await request('payments',{clientId:a.id,period:'2026-12',paidOn:'2026-12-12',reference:'test-1',amountCents:12345})).status,400);
 const l=await post('licenses',{clientId:a.id,expiresAt:Date.now()+86400000});
 const v=inspect(l.token,l.publicKey,{storeId:'loja1',installationId:'inst1'});
 assert.deepEqual(v.integrations,['entregas','itaiba']);
 assert.equal(inspect(l.token,l.publicKey,{storeId:'loja2',installationId:'inst2'}).status,'invalid');
 await post('active',{clientId:a.id,active:false});
 assert.equal((await request('licenses',{clientId:a.id,expiresAt:Date.now()+86400000})).status,400);
 assert.equal((await request('grants',{clientId:b.id,integrations:['unknown']})).status,400);
 const html=await(await fetch(origin+'/')).text();assert.match(html,/Click Tecnologia/);assert.doesNotMatch(html,/issuer-private/);
 assert.equal((await fetch(origin+'/issuer-private.pem')).status,401);
 }finally{if(api)await api.close();fs.rmSync(dir,{recursive:true,force:true});}
});
