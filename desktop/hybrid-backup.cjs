'use strict';
// Backups for the isolated SQLite database only. No automatic overwrite or restore.
const {DatabaseSync,backup}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
function integrity(filename){
 const db=new DatabaseSync(filename,{readOnly:true});
 try{
  const rows=db.prepare('PRAGMA integrity_check').all();
  if(rows.length!==1||Object.values(rows[0])[0]!=='ok')throw Error('Banco inválido');
  const installation=db.prepare("SELECT value FROM metadata WHERE key='installation_id'").get()?.value;
  if(!installation)throw Error('Banco híbrido não identificado');
  return installation;
 }finally{db.close();}
}
async function createBackup(source,destination){
 const src=path.resolve(source),dst=path.resolve(destination);
 if(src===dst||!fs.existsSync(src)||fs.existsSync(dst))throw Error('Origem ou destino inválido; não sobrescreve arquivos');
 fs.mkdirSync(path.dirname(dst),{recursive:true});
 const temp=dst+'.tmp-'+randomUUID();
 let db;
 try{
  db=new DatabaseSync(src,{readOnly:true});
  await backup(db,temp);
  const installationId=integrity(temp);
  // hard link is exclusive: never replaces an existing backup.
  fs.linkSync(temp,dst);fs.unlinkSync(temp);
  return {file:dst,installationId};
 }finally{if(db)db.close();if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
async function restoreToNewFile(backupFile,newFile,expectedInstallationId){
 if(!expectedInstallationId||integrity(backupFile)!==expectedInstallationId)throw Error('Backup de outra instalação');
 return createBackup(backupFile,newFile);
}
module.exports={createBackup,restoreToNewFile,integrity};
