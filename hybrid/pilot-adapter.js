'use strict';
// Experimental adapter: not installed in GestaoBackend and never falls back to Supabase.
// The UI must persist operation IDs before submission and distinguish queued from confirmed.
function createPilotAdapter(terminal) {
  'use strict';
  if (!terminal || !terminal.identity || !['view','submit','sync'].every(k=>typeof terminal[k]==='function')) throw Error('Terminal híbrido obrigatório');
  const identity=Object.freeze({...terminal.identity});
  const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
  const checkStore=storeId=>{if(storeId!==identity.storeId)fail('STORE_MISMATCH','Estabelecimento diferente do terminal autorizado');};
  const checkId=id=>{if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id))fail('INVALID','Identificador persistente da operação obrigatório');};
  const snapshot=async storeId=>{
    checkStore(storeId);
    const v=await terminal.view();
    if(!v.snapshot||!['storeId','userId','deviceId'].every(k=>v.snapshot[k]===identity[k]))fail('IDENTITY_MISMATCH','Identidade do cache divergente');
    return v;
  };
  const read=async (storeId,key)=>(await snapshot(storeId)).snapshot[key];
  async function command(storeId,type,data,operationId) {
    checkStore(storeId);checkId(operationId);
    // Do not send to the cloud or automatically create a replacement ID.
    // A returned queued state is NOT confirmation of receipt by the server.
    return terminal.submit(type,data,operationId);
  }
  return Object.freeze({
    identity,
    status:async storeId=>{const v=await snapshot(storeId);return {network:v.network,pending:v.pending,awaitingSnapshot:v.awaitingSnapshot,blocked:v.blocked,officialRevision:v.officialRevision};},
    products:storeId=>read(storeId,'products'),
    customers:storeId=>read(storeId,'customers'),
    sales:storeId=>read(storeId,'sales'),
    openCashInfo:async storeId=>(await read(storeId,'cash')).find(c=>c.status==='open')||null,
    openCash:(storeId,opening,note,operationId)=>command(storeId,'openCash',{opening,note:note??''},operationId),
    closeCash:(storeId,cashId,counted,note,operationId)=>command(storeId,'closeCash',{cashId,counted,note:note??''},operationId),
    finalizeSale:(storeId,cashId,data,operationId)=>{
      checkStore(storeId);checkId(operationId);
      if(!data||!Array.isArray(data.items)||!data.items.length||typeof cashId!=='string'||!cashId)fail('INVALID','Venda ou caixa inválido');
      // Preserve the checkout payload and the cash session captured by the UI.
      const payload=JSON.parse(JSON.stringify({items:data.items,payment:data.payment,discount:data.discount??0,surcharge:data.surcharge??0,cashReceived:data.cashReceived??null,customerId:data.customerId??null,dueDate:data.dueDate??null,note:data.note??'',cashId}));
      return command(storeId,'finalizeSale',payload,operationId);
    },
    sync:async storeId=>{checkStore(storeId);return terminal.sync();}
  });
}
async function selfTest(create) {
  const equal=(actual,expected)=>{if(actual!==expected)throw Error(`Expected ${expected}; got ${actual}`);};
  const rejected=async(fn,code)=>{try{await fn();}catch(e){equal(e.code,code);return;}throw Error('Expected rejection '+code);};
  const identity={storeId:'loja1',userId:'u1',deviceId:'d1'}, calls=[];
  const terminal={identity,view:async()=>({snapshot:{...identity,products:[{id:'p1'}],customers:[],sales:[],cash:[{id:'c1',status:'open'}]},network:'offline',pending:1,awaitingSnapshot:0,officialRevision:2,blocked:null}),submit:async(...args)=>{calls.push(args);return {operationId:args[2],state:'queued'};},sync:async()=>({state:'synced'})};
  const a=create(terminal);
  equal((await a.products('loja1'))[0].id,'p1');
  equal((await a.openCashInfo('loja1')).id,'c1');
  equal((await a.status('loja1')).pending,1);
  await rejected(()=>a.products('loja2'),'STORE_MISMATCH');
  await rejected(()=>a.finalizeSale('loja2','c1',{},'v1'),'STORE_MISMATCH');
  await rejected(()=>a.openCash('loja1',0,'',undefined),'INVALID');
  equal(calls.length,0);
  const data={items:[{productId:'p1',qty:1,price:10}],payment:'ficha',customerId:'cl1',dueDate:'2027-01-01',note:'teste'};
  const r=await a.finalizeSale('loja1','c1',data,'v1');
  equal(r.state,'queued');equal(calls[0][2],'v1');equal(calls[0][1].cashId,'c1');equal(calls[0][1].dueDate,'2027-01-01');equal(calls[0][1].note,'teste');
  data.items[0].qty=5;equal(calls[0][1].items[0].qty,1);
  equal((await a.sync('loja1')).state,'synced');
  await rejected(()=>a.sync('loja2'),'STORE_MISMATCH');
  const mismatch=create({...terminal,view:async()=>({snapshot:{...identity,storeId:'loja2'}})});
  await rejected(()=>mismatch.products('loja1'),'IDENTITY_MISMATCH');
  return 'OK: adapter pilot contract';
}
if(typeof module==='object'&&module.exports){module.exports={createPilotAdapter};if(require.main===module)selfTest(createPilotAdapter).then(console.log,e=>{console.error(e);process.exitCode=1;});}else globalThis.GestaoHybridPilotAdapter={createPilotAdapter};
