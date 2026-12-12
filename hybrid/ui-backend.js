/* Local browser shell for the experimental server. No cloud fallback. */
(function(root){
'use strict';
let terminal=null,identity=null,locked=false,writing=false,timer=null;
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
const requireTerminal=()=>{if(!terminal||locked)fail('DENIED','Entre novamente no servidor local.');return terminal;};
const checkStore=id=>{requireTerminal();if(id!==identity.storeId)fail('DENIED','Loja não autorizada');};
const view=()=>requireTerminal().view();
const snap=async id=>{checkStore(id);return (await view()).snapshot;};
const byId=(rows,id)=>{const p=rows.find(x=>x.id===id);if(!p)fail('NOT_FOUND','Registro não encontrado');return p;};
const unsupported=async()=>fail('UNSUPPORTED','Função ainda não homologada neste modo experimental.');
const session=()=>terminal&&!locked?{user:{id:identity.userId,email:identity.userId},local:true}:null;
const store=()=>({id:identity.storeId,name:identity.storeId});
const status=async()=>{const v=await view();return {network:v.network,pending:v.pending,awaitingSnapshot:v.awaitingSnapshot,blocked:v.blocked};};
function report(v){root.dispatchEvent(new CustomEvent('hybrid-status',{detail:v}));}
async function sync(){
 if(!terminal||locked)return;
 try{await terminal.sync();report(await status());}
 catch(e){if(['AUTH_DENIED','INVALID'].includes(e.code)){locked=true;report({network:'locked',pending:null,blocked:{code:e.code}});root.dispatchEvent(new Event('hybrid-locked'));}else report({network:'offline',pending:null});}
}
async function signIn(user,token){
 if(terminal)await terminal.close();terminal=null;identity=null;locked=false;
 const t=await root.GestaoHybridTerminal.openTerminal({token,baseURL:location.origin});
 if(t.identity.userId!==user){await t.close();fail('DENIED','Usuário não corresponde à credencial.');}
 terminal=t;identity=t.identity;clearInterval(timer);timer=setInterval(sync,15000);report(await status());return session();
}
async function signOut(){clearInterval(timer);const t=terminal;terminal=null;identity=null;locked=true;if(t)await t.close();}
async function command(id,type,data,operationId){
 checkStore(id);if(writing)fail('BUSY','Aguarde a gravação anterior.');
 writing=true;try{
 const t=requireTerminal();const r=await t.submit(type,data,operationId||crypto.randomUUID());
 report(await status());return r;
 }finally{writing=false;}
}
const api={
 init:()=>true,isConfigured:()=>true,getSession:async()=>session(),signIn,signOut,
 context:async()=>{if(!session())return {session:null,stores:[],store:null};const s=(await view()).snapshot;const permissions={...s.permissions,staff:false};return {session:session(),stores:[store()],store:store(),membership:{isOwner:false,isAdmin:false,role:s.role,permissions:s.role==='owner'?{sell:true,products:true,stock:true,customers:true,credit:true,reports:true,cash:true,settings:true,promotions:true,staff:false}:permissions}};},
 myStores:async()=>session()?[store()]:[],
 products:async id=>(await snap(id)).products,
 categories:async id=>{const s=await snap(id);return s.categories||[...new Set(['Outros',...s.products.map(p=>p.category)])].map(name=>({id:name,name,active:true}));},
 customers:async(id,search='')=>(await snap(id)).customers.filter(c=>!search||String(c.customer_name+' '+c.whatsapp).toLowerCase().includes(search.toLowerCase())),
 sales:async(id,limit=500)=>(await snap(id)).sales.slice().reverse().slice(0,limit),
 inventory:async(id,limit=300)=>{const s=await snap(id);return s.inventory.slice().reverse().slice(0,limit).map(m=>({...m,products:{name:s.products.find(p=>p.id===m.product_id)?.name||'Produto'}}));},
 customerCredit:async(id,cid)=>(await snap(id)).credit.filter(c=>c.customer_id===cid).reverse(),
 openCashInfo:async id=>(await snap(id)).cash.find(c=>c.status==='open')||null,
 saveProduct:async(id,p)=>{const s=await snap(id);if(p.image)fail('UNSUPPORTED','Imagem externa ainda não homologada no modo local.');const old=p.id?byId(s.products,p.id):null;const r=await command(id,'saveProduct',{...p,expectedStock:p.expectedStock??old?.stock});return byId((await snap(id)).products,p.id||r.operationId);},
 adjustStock:async(pid,quantity,movementType,note)=>{const id=identity?.storeId,p=byId((await snap(id)).products,pid);await command(id,'adjustStock',{productId:pid,quantity,movementType,note,expectedStock:p.stock});return byId((await snap(id)).products,pid).stock;},
 saveCustomer:async(id,c)=>{const r=await command(id,'saveCustomer',c);return c.id||r.operationId;},
 receivePayment:async(id,customerId,amount,note,payment)=>{if(!['dinheiro','pix','cartao'].includes(payment))fail('INVALID','Informe a forma de recebimento.');await command(id,'receivePayment',{customerId,amount,note,payment});return byId((await snap(id)).customers,customerId).current_debt;},
 openCash:async(id,opening=0,note='')=>(await command(id,'openCash',{opening,note})).operationId,
 closeCash:async(cashId,counted,note)=>{const id=identity?.storeId,c=byId((await snap(id)).cash,cashId);await command(id,'closeCash',{cashId,counted,note});return {difference_amount:Math.round((counted-c.expected_amount)*100)/100,pending_sync:true};},
 finalizeSale:async(id,data,operationId)=>{const c=await api.openCashInfo(id);if(!c)fail('CASH_CLOSED','Abra o caixa.');const r=await command(id,'finalizeSale',{...data,cashId:c.id},operationId);return r.operationId;},
 saleItems:async saleId=>{const s=byId((await snap(identity?.storeId)).sales,saleId);return s.items.map((x,i)=>({id:saleId+'-'+i,product_id:x.productId,product_name:x.name,quantity:x.qty,unit_price:x.price,subtotal:x.line??Math.round(x.qty*x.price*100)/100}));},
 cashReport:async(id,start,end)=>(await snap(id)).cash.filter(c=>(!start||c.opened_at>=start)&&(!end||c.opened_at<=end)),
 promotions:async id=>(await snap(id)).promotions||[],members:async()=>[],createCategory:async(id,name)=>{await command(id,'createCategory',{name});return (await api.categories(id)).find(c=>c.name===name);},renameCategory:async(id,oldName,name)=>{await command(id,'renameCategory',{oldName,name});return (await api.categories(id)).find(c=>c.name===name);},savePromotion:async(id,p)=>{const r=await command(id,'savePromotion',p);return p.id||r.operationId;},setPromotionActive:async(id,pid,active)=>{await command(id,'setPromotionActive',{id:pid,active});return true;},saveMember:unsupported,setMemberActive:unsupported,invalidateStore:()=>{},syncOfflineQueue:sync,hybridStatus:status,retryHybridConflict:async()=>{const t=requireTerminal();const blocked=(await t.view()).blocked;if(!blocked)fail('INVALID','Nenhum conflito disponível');await t.retryConflict(blocked.id);report(await status());}
};
root.addEventListener('online',sync);
root.GestaoBackend=Object.freeze(api);
})(globalThis);
