'use strict';
// Administration pilot, accessible only on the administrator's own computer.
// The commercial database is never opened by this service.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {openAdmin,provisionAdmin,verifyAdmin}=require('./admin-registry.cjs');
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(data));};
async function body(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw Error('JSON obrigatório');
 let total=0;const chunks=[];for await(const c of req){total+=c.length;if(total>16384)throw Error('Limite excedido');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function startAdmin({directory,port=0}){
 const dir=path.resolve(directory);
 if(!fs.existsSync(path.join(dir,'admin-token.sha256')))throw Error('Execute init antes de iniciar o painel');
 const assets=new Map([['/',{type:'text/html; charset=utf-8',body:fs.readFileSync(path.join(__dirname,'admin.html'))}],['/admin.js',{type:'text/javascript; charset=utf-8',body:fs.readFileSync(path.join(__dirname,'admin.js'))}]]);
 const admin=openAdmin(dir);
 const server=http.createServer(async(req,res)=>{
 try{
  if(req.headers.host!=='127.0.0.1:'+server.address().port)return send(res,403,{error:'Host não autorizado'});
  const asset=req.method==='GET'&&assets.get(req.url);
  if(asset){res.writeHead(200,{'Content-Type':asset.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'X-Frame-Options':'DENY'});res.end(asset.body);return;}
  const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1];
  if(!verifyAdmin(dir,token))return send(res,401,{error:'Não autorizado'});
  if(req.method==='GET'&&req.url==='/api/clients')return send(res,200,admin.clients());
  if(req.method==='GET'&&req.url==='/api/public-key')return send(res,200,{publicKey:admin.publicKey});
  if(req.method!=='POST')return send(res,404,{error:'Não encontrado'});
  const d=await body(req);if(!d||typeof d!=='object'||Array.isArray(d))throw Error('Dados inválidos');
  const result= req.url==='/api/clients'?admin.addClient(d):req.url==='/api/grants'?admin.setGrants(d.clientId,d.integrations):req.url==='/api/active'?admin.setActive(d.clientId,d.active):req.url==='/api/payments'?admin.recordPayment(d):req.url==='/api/payment-history'?admin.payments(d.clientId):req.url==='/api/license-history'?admin.licenses(d.clientId):req.url==='/api/licenses'?admin.issueLicense(d.clientId,d.expiresAt):null;
  if(result===null)return send(res,404,{error:'Não encontrado'});return send(res,200,result);
 }catch(e){if(!res.headersSent&&!res.destroyed)send(res,400,{error:e.code?.startsWith('ERR_SQLITE')?'Não foi possível gravar; verifique dados duplicados ou inválidos.':String(e.message||'Erro').slice(0,200)});}
 });
 try{await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok);});}catch(e){admin.close();throw e;}
 return {address:server.address(),close:()=>new Promise((ok,no)=>server.close(e=>{try{admin.close();}catch(err){return no(err);}e?no(e):ok();}))};
}
async function cli(){
 const [cmd,directory,rawPort]=process.argv.slice(2);
 if(!directory)throw Error('Use init DIRETORIO ou serve DIRETORIO [PORTA]');
 if(cmd==='init'){const db=openAdmin(directory);db.close();console.log('Token do administrador (guarde em local seguro): '+provisionAdmin(directory));return;}
 if(cmd!=='serve')throw Error('Comando inválido');
 const port=rawPort?Number(rawPort):8766;if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Porta inválida');
 const s=await startAdmin({directory,port});console.log('Painel Click: http://127.0.0.1:'+s.address.port);
}
module.exports={startAdmin};
if(require.main===module)cli().catch(e=>{console.error(e.message);process.exitCode=1;});
