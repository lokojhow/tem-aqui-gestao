'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {startApi}=require('./hybrid-api.cjs');
const {createWeb}=require('./hybrid-web.cjs');
test('original UI is served locally with no cloud scripts and every declared asset available',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gestao-web-'));let api;
 try{
 api=await startApi({filename:path.join(dir,'db'),resolveActor:()=>null,testOnlyHttp:true,web:createWeb()});
 const base='http://127.0.0.1:'+api.address.port;
 const res=await fetch(base+'/'),html=await res.text();
 assert.equal(res.status,200);assert.match(res.headers.get('content-security-policy'),/connect-src 'self'/);
 assert.match(html,/id="productGrid"/);assert.match(html,/id="hybridReceiptMethod"/);
 assert.doesNotMatch(html,/<script[^>]+(?:supabase|offline-sync|autonomous-desktop)/i);
 const paths=[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(x=>x[1]);
 for(const p of paths){const r=await fetch(new URL(p,base));assert.equal(r.status,200,p);if(p.endsWith('.js'))new vm.Script(await r.text(),{filename:p});}
 const sw=await (await fetch(base+'/hybrid-sw.js')).text();new vm.Script(sw);
 const assets=JSON.parse(sw.match(/const ASSETS=(\[[^\n]+\]);/)[1].replace(/'/g,'"'));
 for(const p of assets)assert.equal((await fetch(base+p)).status,200,p);
 assert.equal((await fetch(base+'/v1/bootstrap')).status,401);
 for(const p of ['/desktop/hybrid-server-cli.cjs','/package.json','/.git/config','/supabase-config.js','/db','/config.json'])assert.equal((await fetch(base+p)).status,404,p);
 }finally{if(api)await api.close();fs.rmSync(dir,{recursive:true,force:true});}
});
