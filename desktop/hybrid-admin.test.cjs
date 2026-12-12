'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {generateKeyPairSync}=require('node:crypto');
const {openStore}=require('./hybrid-local-server.cjs');
const {createBackup,restoreToNewFile,integrity}=require('./hybrid-backup.cjs');
const {issue,inspect}=require('./hybrid-license.cjs');
const {addDevice}=require('./hybrid-server-cli.cjs');
const {resolveRegistry}=require('./hybrid-api.cjs');
test('online SQLite backup includes committed WAL state and restores only to a fresh file',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hybrid-backup-'));let source,restored;
 try{
  const file=path.join(dir,'live.sqlite'),copy=path.join(dir,'backup.sqlite'),target=path.join(dir,'restored.sqlite');
  source=openStore(file);const installationId=source.installationId;
  source.commit('loja',[{kind:'products',expectedRevision:0,value:[{id:'p',stock:5}]}]);
  await createBackup(file,copy);assert.equal(integrity(copy),installationId);
  source.commit('loja',[{kind:'products',expectedRevision:1,value:[{id:'p',stock:2}]}]);
  await assert.rejects(createBackup(file,copy));
  await assert.rejects(restoreToNewFile(copy,target,'wrong'));
  await restoreToNewFile(copy,target,installationId);
  restored=openStore(target);assert.equal(restored.read('loja','products').value[0].stock,5);
  assert.equal(source.read('loja','products').value[0].stock,2);
 }finally{if(restored)restored.close();if(source)source.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('signed licenses are scoped, expire and cannot enable unauthorized integrations',()=>{
 const kp=generateKeyPairSync('ed25519');
 const privateKey=kp.privateKey.export({type:'pkcs8',format:'pem'}),publicKey=kp.publicKey.export({type:'spki',format:'pem'});
 const payload={version:1,licenseId:'lic1',installationId:'inst1',storeId:'loja1',issuedAt:1000,expiresAt:2000,integrations:['itaiba']};
 const token=issue(payload,privateKey),scope={installationId:'inst1',storeId:'loja1',now:1500};
 assert.deepEqual(inspect(token,publicKey,scope).integrations,['itaiba']);
 assert.equal(inspect(token,publicKey,{...scope,now:2000}).status,'expired');
 assert.equal(inspect(token,publicKey,{...scope,storeId:'outra'}).status,'invalid');
 const parts=token.split('.');parts[1]=(parts[1][0]==='a'?'b':'a')+parts[1].slice(1);
 assert.equal(inspect(parts.join('.'),publicKey,scope).status,'invalid');
 assert.throws(()=>issue({...payload,integrations:['unknown']},privateKey));
});
test('local device registration stores only a hash and revocation prevents authentication',()=>{
 const c={storeId:'loja',devices:[]};
 const token=addDevice(c,{userId:'owner',deviceId:'desktop',role:'owner',permissions:[]});
 assert.equal(token.length,64);assert.ok(!JSON.stringify(c).includes(token));
 assert.equal(resolveRegistry(c.devices,token).storeId,'loja');
 assert.throws(()=>addDevice(c,{userId:'owner',deviceId:'desktop',role:'owner',permissions:[]}));
 c.devices[0].active=false;assert.equal(resolveRegistry(c.devices,token),null);
});

test('configured automatic backup preserves installation and license is scoped to local database',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hybrid-auto-backup-'));let db,stop;
 try{
 const filename=path.join(dir,'store.sqlite'),config=path.join(dir,'config.json'),backupDir=path.join(dir,'backups');
 db=openStore(filename);
 const {licenseStatus,startBackupSchedule}=require('./hybrid-server-cli.cjs');
 const kp=generateKeyPairSync('ed25519');
 const privateKey=kp.privateKey.export({type:'pkcs8',format:'pem'}),publicKey=kp.publicKey.export({type:'spki',format:'pem'});
 const c={version:1,storeId:'loja',database:'store.sqlite',devices:[],backupDirectory:backupDir,issuerPublicKey:publicKey};
 const now=Date.now();
 c.licenseToken=issue({version:1,licenseId:'lic1',installationId:db.installationId,storeId:'loja',issuedAt:now-1000,expiresAt:now+86400000,integrations:['itaiba']},privateKey);
 fs.writeFileSync(config,JSON.stringify(c));
 assert.equal(licenseStatus(config,c).status,'valid');
 assert.equal(licenseStatus(config,{...c,storeId:'outra'}).status,'invalid');
 const messages=[];stop=startBackupSchedule(config,{interval:1000,log:x=>messages.push(x)});
 for(let i=0;i<100&&!messages.some(x=>x.startsWith('Backup verificado:'));i++)await new Promise(r=>setTimeout(r,25));
 assert.ok(messages.some(x=>x.startsWith('Backup verificado:')),messages.join('\n'));
 const files=fs.readdirSync(backupDir).filter(x=>x.endsWith('.sqlite'));assert.ok(files.length>=1);
 assert.equal(integrity(path.join(backupDir,files[0])),db.installationId);
 }finally{if(stop)stop();if(db)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
