'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {startApi,resolveRegistry,tokenHash}=require('./hybrid-api.cjs');
test('API requires authentication, binds operations to a device, and safely retries',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hybrid-api-'));
 const token=randomBytes(32).toString('hex'),token2=randomBytes(32).toString('hex');
 const entries=[{tokenHash:tokenHash(token),storeId:'shop',userId:'owner',deviceId:'pc',role:'owner',active:true},{tokenHash:tokenHash(token2),storeId:'shop',userId:'seller',deviceId:'phone',role:'employee',permissions:{sell:true},active:true}];
 let api;
 try{
  await assert.rejects(startApi({filename:path.join(dir,'x'),resolveActor:()=>null,host:'0.0.0.0',testOnlyHttp:true}),/TLS/);
  api=await startApi({filename:path.join(dir,'db'),resolveActor:t=>resolveRegistry(entries,t),testOnlyHttp:true});
  const base='http://127.0.0.1:'+api.address.port;
  const get=t=>fetch(base+'/v1/bootstrap',{headers:{Authorization:'Bearer '+t}});
  const post=(op,t=token)=>fetch(base+'/v1/operations',{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify(op)});
  assert.equal((await get('invalid')).status,401);
  const op={id:'p1',type:'saveProduct',storeId:'shop',userId:'owner',deviceId:'pc',data:{name:'Produto',price:2.5,cost:1,stock:4}};
  assert.equal((await post(op,token2)).status,403);
  assert.equal((await post(op)).status,200);
  assert.equal((await (await post(op)).json()).replayed,true);
  const seller=await (await get(token2)).json();
  assert.equal(seller.products.length,1);assert.equal(seller.products[0].cost,undefined);assert.deepEqual(seller.customers,[]);
  assert.equal((await post({...op,id:'p2',userId:'seller',deviceId:'phone'},token2)).status,403);
  entries[1].active=false;assert.equal((await get(token2)).status,401);
  assert.equal((await fetch(base+'/unknown')).status,404);
 }finally{if(api)await api.close();fs.rmSync(dir,{recursive:true,force:true});}
});
