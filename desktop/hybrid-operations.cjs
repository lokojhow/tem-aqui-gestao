'use strict';
// Experimental commercial core. No connection to the production UI or cloud.
// All actor fields MUST be supplied by the authenticated server, not by a client.
const { createHash, randomUUID } = require('node:crypto');
const pricing=require('../hybrid/pricing.js');
const fail = (code,message) => { throw Object.assign(new Error(message),{code}); };
const check = (ok,code,message) => { if(!ok) fail(code,message); };
const str = (x,max=200) => { check(typeof x==='string'&&x.trim().length>0&&x.length<=max,'INVALID','Texto inválido'); return x.trim(); };
const opt = (x,max=200) => x==null||x===''?'':str(x,max);
const id = x => { check(typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x),'INVALID','Identificador inválido'); return x; };
const scaled = (x,s) => { check(typeof x==='number'&&Number.isFinite(x)&&x>=0,'INVALID','Valor inválido'); const n=Math.round(x*s); check(Number.isSafeInteger(n)&&n<=1000000000&&Math.abs(x*s-n)<0.00001,'INVALID','Precisão ou limite inválido'); return n; };
const money=x=>scaled(x,100), qty=x=>scaled(x,1000);
const add=(a,b)=>{const n=a+b;check(Number.isSafeInteger(n),'INVALID','Limite numérico excedido');return n;};
const clone=x=>JSON.parse(JSON.stringify(x));
function canonical(x) {
  if(x===null||typeof x!=='object') return JSON.stringify(x);
  if(Array.isArray(x)) return '['+x.map(canonical).join(',')+']';
  return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
}
const required={saveProduct:'products',adjustStock:'stock',saveCustomer:'customers',receivePayment:'credit',openCash:'cash',closeCash:'cash',finalizeSale:'sell',createCategory:'products',renameCategory:'products',savePromotion:'promotions',setPromotionActive:'promotions'};
function execute(store,actor,op) {
  check(actor&&actor.active===true,'DENIED','Acesso inativo');
  const storeId=id(actor.storeId), userId=id(actor.userId), deviceId=id(actor.deviceId);
  check(op&&op.storeId===storeId&&op.deviceId===deviceId&&op.userId===userId,'DENIED','Operação de outro usuário, dispositivo ou loja');
  const operationId=id(op.id), type=op.type;
  check(Object.hasOwn(required,type),'INVALID','Operação não suportada');
  check(actor.role==='owner'||actor.permissions?.[required[type]]===true,'DENIED','Sem permissão');
  const input=op.data;
  check(input&&typeof input==='object'&&!Array.isArray(input),'INVALID','Dados inválidos');
  const signature=createHash('sha256').update(canonical({type,input,userId,deviceId,createdAt:op.createdAt??null})).digest('hex');
  const receiptKey='op:'+operationId;
  for(let retry=0;retry<5;retry++){
    const receipt=store.read(storeId,receiptKey);
    if(receipt.revision){
      check(receipt.value.signature===signature,'ID_REUSED','Identificador reutilizado com dados diferentes');
      return {...receipt.value.result,replayed:true};
    }
    const row=store.read(storeId,'commercial-v1');
    const s=row.value?clone(row.value):{products:[],customers:[],sales:[],cash:[],movements:[],credit:[]};
    const receivedAt=new Date().toISOString();
    let now=receivedAt;
    if(op.createdAt!=null){check(typeof op.createdAt==='string'&&Number.isFinite(Date.parse(op.createdAt)),'INVALID','Data de operação inválida');now=new Date(op.createdAt).toISOString();check(Date.parse(now)<=Date.parse(receivedAt)+300000,'TIME_CONFLICT','Relógio do dispositivo adiantado');}
    const result={...apply(s,{type,input,userId,deviceId,now,operationId,storeId}),revision:row.revision+1,receivedAt,occurredAt:now};
    try{
      store.commit(storeId,[{kind:'commercial-v1',expectedRevision:row.revision,value:s},{kind:receiptKey,expectedRevision:0,value:{signature,result}}]);
      return result;
    }catch(e){if(e.code!=='REVISION_CONFLICT')throw e;}
  }
  fail('RETRY','Concorrência; tente novamente com o mesmo identificador');
}
function apply(s,{type,input:d,userId,deviceId,now,operationId,storeId}){
  const find=(rows,k)=>{const r=rows.find(x=>x.id===id(k));check(r,'NOT_FOUND','Registro não encontrado');return r;};
  const cash=()=>{const c=s.cash.find(x=>x.deviceId===deviceId&&x.userId===userId&&x.status==='open');check(c,'CASH_CLOSED','Abra o caixa deste operador e dispositivo');return c;};
  const movement=(p,before,kind,note)=>s.movements.push({id:randomUUID(),product_id:p.id,previous_stock:before/1000,new_stock:p.stockMilli/1000,quantity:Math.abs(p.stockMilli-before)/1000,movement_type:kind,note,user_id:userId,created_at:now});
  const result={operationId,status:'applied'};
  s.categories??=[...new Set(['Outros',...s.products.map(p=>p.category)])].map(name=>({id:randomUUID(),name,active:true}));
  s.promotions??=[];
  if(type==='savePromotion'){
    const prior=d.id?find(s.promotions,d.id):null;
    const campaign=pricing.campaign(d,s.products,prior?.id||operationId);
    if(prior)Object.assign(prior,campaign);else s.promotions.push(campaign);
    return {...result,id:campaign.id};
  }
  if(type==='setPromotionActive'){
    const prior=find(s.promotions,d.id);check(typeof d.active==='boolean','INVALID','Estado inválido');prior.active=d.active;return {...result,id:prior.id};
  }
  if(type==='createCategory'){
    const name=str(d.name,60);check(!s.categories.some(c=>c.name.toLowerCase()===name.toLowerCase()),'INVALID','Categoria já existe');
    s.categories.push({id:operationId,name,active:true});return {...result,id:operationId};
  }
  if(type==='renameCategory'){
    const old=str(d.oldName,60),name=str(d.name,60),cat=s.categories.find(c=>c.name===old);check(cat,'NOT_FOUND','Categoria não encontrada');check(!s.categories.some(c=>c.id!==cat.id&&c.name.toLowerCase()===name.toLowerCase()),'INVALID','Categoria já existe');cat.name=name;for(const p of s.products)if(p.category===old)p.category=name;return {...result,id:cat.id};
  }
  if(type==='saveProduct'){
    const p=d.id?find(s.products,d.id):{id:operationId,stockMilli:0};
    if(!d.id)check(!s.products.some(x=>x.id===p.id),'INVALID','Produto duplicado');
    const before=p.stockMilli, next=qty(d.stock??before/1000);
    if(d.id)check(d.expectedStock===before/1000,'STOCK_CONFLICT','Estoque mudou; recarregue antes de editar');
    const barcode=opt(d.barcode,100);
    check(!barcode||!s.products.some(x=>x.id!==p.id&&x.barcode===barcode),'INVALID','Código de barras duplicado');
    Object.assign(p,{name:str(d.name),category:opt(d.category)||'Outros',barcode,sku:opt(d.sku,100),priceCents:money(d.price),costCents:money(d.cost??0),stockMilli:next,minimumMilli:qty(d.minimumStock??0),unit:opt(d.unit,20)||'un.',active:d.active!==false,showcase:d.showcase!==false});
    if(!s.categories.some(c=>c.name===p.category))s.categories.push({id:randomUUID(),name:p.category,active:true});
    if(!d.id)s.products.push(p); if(before!==next)movement(p,before,'adjustment','Cadastro');
    return {...result,id:p.id};
  }
  if(type==='adjustStock'){
    const p=find(s.products,d.productId),n=qty(d.quantity),before=p.stockMilli;
    check(['entry','exit','adjustment'].includes(d.movementType),'INVALID','Movimento inválido');
    if(d.movementType==='adjustment')check(d.expectedStock===before/1000,'STOCK_CONFLICT','Estoque mudou');
    const next=d.movementType==='entry'?add(before,n):d.movementType==='exit'?before-n:n;
    check(next>=0,'STOCK_CONFLICT','Estoque insuficiente');p.stockMilli=next;
    movement(p,before,d.movementType,opt(d.note));return {...result,stock:next/1000};
  }
  if(type==='saveCustomer'){
    const c=d.id?find(s.customers,d.id):{id:operationId,debtCents:0,totalSpentCents:0};
    Object.assign(c,{customer_name:str(d.name),whatsapp:opt(d.whatsapp,40),limitCents:money(d.limit??0),notes:opt(d.notes,1000)});
    if(!d.id)s.customers.push(c);return {...result,id:c.id};
  }
  if(type==='openCash'){
    check(!s.cash.some(x=>x.deviceId===deviceId&&x.userId===userId&&x.status==='open'),'CASH_OPEN','Caixa já aberto');
    const opening=money(d.opening??0);s.cash.push({id:operationId,userId,deviceId,status:'open',openingCents:opening,cashSalesCents:0,receiptsCents:0,opened_at:now,notes:opt(d.note)});return {...result,id:operationId};
  }
  if(type==='closeCash'){
    const c=cash();check(c.id===d.cashId,'CASH_CONFLICT','Caixa diferente');
    c.status='closed';c.closed_at=now;c.countedCents=money(d.counted);c.expectedCents=add(add(c.openingCents,c.cashSalesCents),c.receiptsCents);c.differenceCents=c.countedCents-c.expectedCents;c.close_notes=opt(d.note);return {...result,id:c.id};
  }
  if(type==='receivePayment'){
    const c=find(s.customers,d.customerId),n=money(d.amount);check(n>0&&n<=c.debtCents,'CREDIT_CONFLICT','Pagamento excede saldo ou é inválido');
    const box=cash();check(['dinheiro','pix','cartao'].includes(d.payment),'INVALID','Informe a forma de recebimento');
    c.debtCents-=n;if(d.payment==='dinheiro')box.receiptsCents=add(box.receiptsCents,n);
    s.credit.push({id:operationId,customer_id:c.id,movement_type:'payment',amount:n/100,payment:d.payment,note:opt(d.note),created_at:now,userId,deviceId});return {...result,debt:c.debtCents/100};
  }
  if(type==='finalizeSale'){
    const box=cash();check(box.id===d.cashId,'CASH_CONFLICT','Caixa diferente');
    check(Array.isArray(d.items)&&d.items.length>0&&d.items.length<=500,'INVALID','Itens inválidos');
    check(['dinheiro','pix','cartao','ficha'].includes(d.payment),'INVALID','Pagamento inválido');
    let subtotal=0;
    const items=d.items.map(i=>{
      const n=qty(i.qty);check(n>0,'INVALID','Quantidade inválida');
      const price=money(i.price);let name,unit,productId=null;
      if(i.productId){
        const p=find(s.products,i.productId);check(p.active,'INVALID','Produto inativo');
        check(price===pricing.priceCents(p.priceCents,s.promotions,p.id,now),'PRICE_CONFLICT','Preço mudou ou promoção não homologada');
        check(p.stockMilli>=n,'STOCK_CONFLICT','Estoque insuficiente: '+p.name);
        const before=p.stockMilli;p.stockMilli-=n;movement(p,before,'sale',operationId);name=p.name;unit=p.unit;productId=p.id;
      }else{name=str(i.name);unit=opt(i.unit,20)||'un.';}
      const line=Number((BigInt(n)*BigInt(price)+500n)/1000n);check(Number.isSafeInteger(line),'INVALID','Total inválido');subtotal=add(subtotal,line);
      return {productId,name,unit,qty:n/1000,price:price/100,line:line/100};
    });
    const discount=money(d.discount??0),surcharge=money(d.surcharge??0);
    check(discount<=subtotal,'INVALID','Desconto excede subtotal');
    const total=add(subtotal-discount,surcharge);
    if(d.payment==='dinheiro'){check(money(d.cashReceived)>=total,'INVALID','Valor recebido insuficiente');box.cashSalesCents=add(box.cashSalesCents,total);}
    let customer=null;
    if(d.customerId)customer=find(s.customers,d.customerId);
    if(d.payment==='ficha'){
      check(customer,'INVALID','Cliente obrigatório');const debt=add(customer.debtCents,total);
      check(customer.limitCents===0||debt<=customer.limitCents,'CREDIT_CONFLICT','Limite de crédito excedido');customer.debtCents=debt;
      s.credit.push({id:operationId,customer_id:customer.id,movement_type:'purchase',amount:total/100,created_at:now,note:opt(d.note)});
    }
    if(customer){customer.totalSpentCents=add(customer.totalSpentCents,total);customer.last_purchase=now;}
    s.sales.push({id:operationId,store_id:storeId,deviceId,userId,cashId:box.id,items,subtotal:subtotal/100,total:total/100,discount:discount/100,surcharge:surcharge/100,payment_detail:d.payment,customer_id:customer?.id||null,due_date:opt(d.dueDate,30)||null,note:opt(d.note),status:'completed',created_at:now,received_at:new Date().toISOString(),item_count:items.reduce((n,i)=>n+i.qty,0),seller_name:userId,customer_name:customer?.customer_name||null,payment_method:{dinheiro:'cash',cartao:'card',pix:'pix',ficha:'credit'}[d.payment]});
    return {...result,id:operationId,total:total/100};
  }
  fail('INVALID','Operação desconhecida');
}
module.exports={execute};
