'use strict';
// Experimental foundation; not loaded by the existing desktop application.
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function openStore(filename) {
  fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots (store_id TEXT NOT NULL, kind TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK(revision>0), payload TEXT NOT NULL,
      PRIMARY KEY(store_id,kind));`);
  db.prepare('INSERT OR IGNORE INTO metadata VALUES (?,?)').run('installation_id',randomUUID());
  const installationId = db.prepare('SELECT value FROM metadata WHERE key=?').get('installation_id').value;
  const select = db.prepare('SELECT revision,payload FROM snapshots WHERE store_id=? AND kind=?');
  const upsert = db.prepare(`INSERT INTO snapshots VALUES (?,?,?,?) ON CONFLICT(store_id,kind)
    DO UPDATE SET revision=excluded.revision,payload=excluded.payload`);
  function key(value) { if(typeof value!=='string'||!value.trim()||value.length>128) throw new TypeError('Invalid key'); return value; }
  function read(storeId, kind) {
    const row=select.get(key(storeId),key(kind));
    return row ? {revision:row.revision,value:JSON.parse(row.payload)} : {revision:0,value:null};
  }
  // Internal API only: callers must authorize the store and validate domain rules.
  // A stale revision rejects the entire batch, not just one snapshot.
  function commit(storeId, changes) {
    key(storeId);
    if(!Array.isArray(changes)||!changes.length||changes.length>100) throw new TypeError('Invalid batch');
    const seen=new Set();
    const batch=changes.map(c=>{
      const kind=key(c.kind);
      if(seen.has(kind)||!Number.isSafeInteger(c.expectedRevision)||c.expectedRevision<0||c.expectedRevision>=Number.MAX_SAFE_INTEGER) throw new TypeError('Invalid revision or duplicate kind');
      seen.add(kind);
      const payload=JSON.stringify(c.value);
      if(payload===undefined||Buffer.byteLength(payload)>16*1024*1024) throw new TypeError('Invalid payload');
      return {kind,expectedRevision:c.expectedRevision,payload};
    });
    db.exec('BEGIN IMMEDIATE');
    try {
      const revisions=batch.map(c=>{
        if(read(storeId,c.kind).revision!==c.expectedRevision) throw Object.assign(new Error('Stale revision'),{code:'REVISION_CONFLICT'});
        const revision=c.expectedRevision+1;
        upsert.run(storeId,c.kind,revision,c.payload);
        return {kind:c.kind,revision};
      });
      db.exec('COMMIT'); return revisions;
    } catch(error) { db.exec('ROLLBACK'); throw error; }
  }
  return {installationId,read,commit,close:()=>db.close()};
}

async function startServer({filename,port=0}) {
  const store=openStore(filename);
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    // Deliberately no data routes, CORS or LAN listener before authentication.
    const ok=req.method==='GET'&&req.url==='/health';
    res.statusCode=ok?200:404;
    res.end(JSON.stringify(ok?{ok:true,mode:'experimental-local'}:{error:'not_found'}));
  });
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  } catch(error) { store.close(); throw error; }
  return {store,address:server.address(),close:()=>new Promise((resolve,reject)=>server.close(error=>{try{store.close();}catch(e){reject(e);return;}error?reject(error):resolve();}))};
}

async function selfTest() {
  const assert=require('node:assert/strict');
  const os=require('node:os');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gestao-hybrid-'));
  const filename=path.join(dir,'test.sqlite');
  let service,second;
  try {
    service=await startServer({filename});
    const {store,address}=service;
    const id=store.installationId;
    assert.equal(address.address,'127.0.0.1');
    const base=`http://127.0.0.1:${address.port}`;
    assert.equal((await (await fetch(base+'/health')).json()).ok,true);
    assert.equal((await fetch(base+'/products')).status,404);
    store.commit('a',[{kind:'products',expectedRevision:0,value:[{id:'p',stock:2}]},{kind:'sales',expectedRevision:0,value:[]}]);
    second=openStore(filename);
    second.commit('a',[{kind:'products',expectedRevision:1,value:[{id:'p',stock:1}]}]);
    assert.throws(()=>store.commit('a',[{kind:'sales',expectedRevision:1,value:['invalid']},{kind:'products',expectedRevision:1,value:[]}]),{code:'REVISION_CONFLICT'});
    assert.deepEqual(store.read('a','sales'),{revision:1,value:[]});
    assert.deepEqual(store.read('a','products').value,[{id:'p',stock:1}]);
    assert.equal(store.read('b','products').revision,0);
    second.close();second=null;
    await service.close();service=null;
    service=await startServer({filename});
    assert.equal(service.store.installationId,id);
    assert.equal(service.store.read('a','products').revision,2);
    console.log('PASS: loopback health, closed data routes, atomic rollback, stale writer, store isolation, restart persistence');
  } finally {
    if(second)second.close();
    if(service)await service.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
module.exports={openStore,startServer};
if(require.main===module) {
  if(process.argv.includes('--self-test')) selfTest().catch(e=>{console.error(e);process.exitCode=1;});
  else { console.error('Experimental module: use --self-test; no production startup is enabled.'); process.exitCode=1; }
}
