'use strict';
// Signed offline license primitive. Never blocks data access or deletes records.
// Policy for expiry/grace and billing remains a product decision.
const {sign,verify,createPrivateKey,createPublicKey}=require('node:crypto');
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const SERVICES=['itaiba','tupanatinga','entregas'];
function validate(p){
 if(!p||p.version!==1||![p.licenseId,p.installationId,p.storeId].every(x=>typeof x==='string'&&ID.test(x)))throw Error('Licença inválida');
 if(!Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||p.expiresAt<=p.issuedAt)throw Error('Período inválido');
 if(!Array.isArray(p.integrations)||new Set(p.integrations).size!==p.integrations.length||p.integrations.some(x=>!SERVICES.includes(x)))throw Error('Integração inválida');
}
function issue(payload,privateKey){
 validate(payload);
 const key=createPrivateKey(privateKey);if(key.asymmetricKeyType!=='ed25519')throw Error('Chave Ed25519 obrigatória');
 const data=Buffer.from(JSON.stringify(payload));
 return data.toString('base64url')+'.'+sign(null,data,key).toString('base64url');
}
function inspect(token,publicKey,{installationId,storeId,now=Date.now()}){
 try{
  if(typeof token!=='string'||token.length>12000)throw Error('Licença inválida');
  const parts=token.split('.');if(parts.length!==2||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw Error('Licença inválida');
  const data=Buffer.from(parts[0],'base64url'),signature=Buffer.from(parts[1],'base64url');
  const key=createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519'||!verify(null,data,key,signature))throw Error('Assinatura inválida');
  const p=JSON.parse(data);validate(p);
  if(p.installationId!==installationId||p.storeId!==storeId)throw Error('Licença de outra instalação');
  if(now<p.issuedAt)return {status:'not_yet_valid',integrations:[]};
  if(now>=p.expiresAt)return {status:'expired',expiresAt:p.expiresAt,integrations:[]};
  return {status:'valid',expiresAt:p.expiresAt,integrations:[...p.integrations],licenseId:p.licenseId};
 }catch{return {status:'invalid',integrations:[]};}
}
module.exports={issue,inspect};
