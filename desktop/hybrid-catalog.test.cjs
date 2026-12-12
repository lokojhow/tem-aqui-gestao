'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openStore}=require('./hybrid-local-server.cjs'),{execute}=require('./hybrid-operations.cjs');
const pricing=require('../hybrid/pricing.js');globalThis.GestaoHybridPricing=pricing;require('../hybrid/terminal.js');
test('categories persist while empty, rename updates products; promotion uses exact sale cents',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hybrid-category-'));let db;
 const a={storeId:'loja',userId:'owner',deviceId:'pc',role:'owner',active:true};
 const run=(id,type,data)=>execute(db,a,{...a,id,type,data});
 try{
 db=openStore(path.join(dir,'db'));run('cat1','createCategory',{name:'Alimentos'});
 run('p1','saveProduct',{name:'Arroz',category:'Alimentos',price:5.25,stock:5});
 run('rename1','renameCategory',{oldName:'Alimentos',name:'Mercearia'});
 const state=()=>db.read('loja','commercial-v1').value;
 assert.equal(state().products[0].category,'Mercearia');
 assert.ok(state().categories.some(c=>c.id==='cat1'&&c.name==='Mercearia'));
 assert.throws(()=>run('cat2','createCategory',{name:'mercearia'}),{code:'INVALID'});
 const startAt=new Date(Date.now()-60000).toISOString(),endAt=new Date(Date.now()+60000).toISOString();
 run('promo1','savePromotion',{name:'Oferta',discountPercent:10,startAt,endAt,productIds:['p1']});
 assert.equal(pricing.priceCents(525,state().promotions,'p1',Date.now()),473);
 run('cash1','openCash',{opening:0});
 assert.throws(()=>run('bad','finalizeSale',{cashId:'cash1',items:[{productId:'p1',qty:1,price:5.25}],payment:'pix'}),{code:'PRICE_CONFLICT'});
 run('sale1','finalizeSale',{cashId:'cash1',items:[{productId:'p1',qty:1,price:4.73}],payment:'pix'});
 assert.equal(state().sales[0].total,4.73);
 run('pause1','setPromotionActive',{id:'promo1',active:false});
 assert.equal(pricing.priceCents(525,state().promotions,'p1',Date.now()),525);
 assert.throws(()=>run('pub1','savePromotion',{name:'External',discountPercent:10,startAt,endAt,productIds:['p1'],publish:true}),{code:'INVALID'});
 const base={...a,categories:[{id:'cat1',name:'Mercearia'}],products:[{id:'p1',category:'Mercearia',name:'Arroz',price:5.25,stock:4}],promotions:[],cash:[],sales:[],customers:[],inventory:[],credit:[]};
 const proj=globalThis.GestaoHybridTerminal.projectOne(base,{...a,id:'promo2',type:'savePromotion',createdAt:new Date().toISOString(),data:{name:'Oferta local',discountPercent:10,startAt,endAt,productIds:['p1']}});
 assert.equal(pricing.priceCents(525,proj.promotions,'p1',Date.now()),473);
 }finally{if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
