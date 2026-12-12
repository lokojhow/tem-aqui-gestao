'use strict';
// Local-only administration; run on the server under a restricted OS account.
// Configuration, private TLS keys and database must NEVER be committed.
const fs=require('node:fs'),path=require('node:path'),{randomBytes,randomUUID}=require('node:crypto');
const {startApi,resolveRegistry,tokenHash}=require('./hybrid-api.cjs');
const {createWeb}=require('./hybrid-web.cjs');
const {createBackup,restoreToNewFile,integrity}=require('./hybrid-backup.cjs');
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const KEYS=['sell','products','stock','customers','credit','reports','cash','settings','promotions'];
const safeId=x=>{if(typeof x!=='string'||!ID.test(x))throw Error('Identificador inválido');return x;};
const configPath=x=>{if(!x)throw Error('Informe o caminho da configuração');return path.resolve(x);};
function read(file){
 const c=JSON.parse(fs.readFileSync(file,'utf8'));
 if(c.version!==1||!Array.isArray(c.devices)||!ID.test(c.storeId)||typeof c.database!=='string')throw Error('Configuração inválida');
 return c;
}
function save(file,c,initial=false){
 const value=JSON.stringify(c,null,2)+'\n';
 if(initial){fs.writeFileSync(file,value,{flag:'wx',mode:0o600});return;}
 const tmp=file+'.'+randomUUID()+'.tmp';
 try{fs.writeFileSync(tmp,value,{flag:'wx',mode:0o600});fs.renameSync(tmp,file);}
 finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function addDevice(c,{userId,deviceId,role,permissions}){
 safeId(userId);safeId(deviceId);
 if(!['owner','employee','manager'].includes(role))throw Error('Perfil inválido');
 if(c.devices.some(d=>d.deviceId===deviceId&&d.userId===userId&&d.active))throw Error('Dispositivo já ativo para o usuário');
 if(!Array.isArray(permissions)||permissions.some(k=>!KEYS.includes(k)))throw Error('Permissão inválida');
 const token=randomBytes(32).toString('hex');
 c.devices.push({storeId:c.storeId,userId,deviceId,role,permissions:Object.fromEntries(permissions.map(k=>[k,true])),active:true,tokenHash:tokenHash(token)});
 return token;
}
function abs(file,relative){return path.resolve(path.dirname(file),relative);}
async function main(args){
 const [cmd,raw,...rest]=args,file=configPath(raw);
 if(cmd==='init'){
  const [storeId,userId,deviceId]=rest;safeId(storeId);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const c={version:1,storeId,database:'gestao-hybrid.sqlite',host:'127.0.0.1',port:8765,tls:{key:'server-key.pem',cert:'server-cert.pem'},devices:[]};
  if(fs.existsSync(abs(file,c.database)))throw Error('Já existe banco no diretório; use outra instalação');
  const token=addDevice(c,{userId,deviceId,role:'owner',permissions:[]});
  save(file,c,true);console.log('Token do proprietário (guarde com segurança): '+token);return;
 }
 const c=read(file);
 if(cmd==='device-add'){
  const [userId,deviceId,role,permissionList='']=rest;
  const token=addDevice(c,{userId,deviceId,role,permissions:permissionList?permissionList.split(','):[]});
  save(file,c);console.log('Token do dispositivo (guarde com segurança): '+token);return;
 }
 if(cmd==='device-disable'){
  const [userId,deviceId]=rest;safeId(userId);safeId(deviceId);
  const matches=c.devices.filter(d=>d.userId===userId&&d.deviceId===deviceId&&d.active);
  if(!matches.length)throw Error('Dispositivo ativo não encontrado');
  for(const d of matches)d.active=false;save(file,c);console.log('Acesso revogado no servidor');return;
 }
 if(cmd==='serve'){
  const key=fs.readFileSync(abs(file,c.tls.key)),cert=fs.readFileSync(abs(file,c.tls.cert));
  if(!Number.isInteger(c.port)||c.port<1||c.port>65535||typeof c.host!=='string')throw Error('Endereço inválido');
  const api=await startApi({filename:abs(file,c.database),host:c.host,port:c.port,tls:{key,cert},web:createWeb(),resolveActor:token=>resolveRegistry(read(file).devices,token)});
  console.log('API experimental HTTPS na porta '+api.address.port);
  const stop=()=>api.close().catch(e=>{console.error(e.message);process.exitCode=1;});
  process.once('SIGINT',stop);process.once('SIGTERM',stop);return;
 }
 if(cmd==='backup'){
  const [destination]=rest;if(!destination)throw Error('Informe o destino');
  console.log(await createBackup(abs(file,c.database),destination));return;
 }
 if(cmd==='restore-copy'){
  const [backupFile,destination,installationId]=rest;
  if(!backupFile||!destination||!installationId)throw Error('Informe arquivo, novo destino e ID da instalação');
  if(path.resolve(destination)===abs(file,c.database))throw Error('Não substitui banco ativo');
  console.log(await restoreToNewFile(backupFile,destination,installationId));return;
 }
 if(cmd==='identify'){console.log(integrity(abs(file,c.database)));return;}
 throw Error('Comandos: init, device-add, device-disable, serve, backup, restore-copy, identify');
}
module.exports={addDevice,read,save};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
