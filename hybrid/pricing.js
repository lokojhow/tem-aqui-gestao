/* Shared deterministic commercial pricing for the local server and terminal. */
(function(root){
'use strict';
function fail(message){throw Object.assign(Error(message),{code:'INVALID'});}
function campaign(data,products,id){
 const title=typeof data.name==='string'?data.name.trim():'';
 const percent=data.discountPercent,bps=Math.round(percent*100);
 if(!title||title.length>80||typeof percent!=='number'||!Number.isFinite(percent)||bps<1||bps>9999||Math.abs(percent*100-bps)>0.00001)fail('Promoção inválida');
 const start=Date.parse(data.startAt),end=Date.parse(data.endAt);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)fail('Período inválido');
 if(!Array.isArray(data.productIds)||!data.productIds.length||data.productIds.length>500||new Set(data.productIds).size!==data.productIds.length||data.productIds.some(k=>!products.some(p=>p.id===k)))fail('Produtos da promoção inválidos');
 if(data.publish)fail('Publicação externa não habilitada no modo independente');
 return {id,campaign_key:id,title,discount_percent:bps/100,starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString(),product_ids:[...data.productIds],publish_to_storefront:false,active:data.active!==false};
}
function active(promotions,id,at){
 const t=typeof at==='number'?at:Date.parse(at);
 return (promotions||[]).filter(p=>p.active&&p.product_ids.includes(id)&&Date.parse(p.starts_at)<=t&&t<=Date.parse(p.ends_at)).sort((a,b)=>b.discount_percent-a.discount_percent||String(a.id).localeCompare(String(b.id)))[0]||null;
}
function priceCents(base,promotions,id,at){
 const p=active(promotions,id,at);if(!p)return base;
 return Number((BigInt(base)*BigInt(10000-Math.round(p.discount_percent*100))+5000n)/10000n);
}
const api={campaign,active,priceCents};
if(typeof module==='object'&&module.exports)module.exports=api;else root.GestaoHybridPricing=api;
})(globalThis);
