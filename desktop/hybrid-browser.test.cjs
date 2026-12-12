'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
const {execFileSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {chromium}=require('playwright');
const {startApi,resolveRegistry,tokenHash}=require('./hybrid-api.cjs');
const {createWeb}=require('./hybrid-web.cjs');
test('real Chromium: original UI, local PDV, offline reload and one server sale', {timeout:90000}, async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hybrid-browser-'));let server,browser;
 const token=randomBytes(32).toString('hex');
 const entry={storeId:'loja-piloto',userId:'dono',deviceId:'pc1',role:'owner',active:true,tokenHash:tokenHash(token)};
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',path.join(dir,'key.pem'),'-out',path.join(dir,'cert.pem'),'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1'],{stdio:'ignore'});
  const tls={key:fs.readFileSync(path.join(dir,'key.pem')),cert:fs.readFileSync(path.join(dir,'cert.pem'))};
  server=await startApi({filename:path.join(dir,'store.sqlite'),resolveActor:t=>resolveRegistry([entry],t),tls,web:createWeb()});
  const url='https://127.0.0.1:'+server.address.port;
  const request=(route,body)=>new Promise((resolve,reject)=>{const r=https.request(url+route,{method:body?'POST':'GET',ca:tls.cert,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}},res=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>{try{resolve(JSON.parse(b));}catch(e){reject(e);}});});r.on('error',reject);r.end(body?JSON.stringify(body):undefined);});
  const product=await request('/v1/operations',{id:'p1',type:'saveProduct',storeId:entry.storeId,userId:entry.userId,deviceId:entry.deviceId,data:{name:'Arroz Teste',price:5.25,stock:5,barcode:'7890000000001'}});
  assert.equal(product.status,'applied');
  // The generated certificate is trusted only by this test process; no production bypass.
  browser=await chromium.launch({args:['--ignore-certificate-errors']});
  const context=await browser.newContext({viewport:{width:1440,height:900},ignoreHTTPSErrors:true});
  const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const waitText=async(selector,expected)=>{for(let i=0;i<100;i++){if((await page.locator(selector).textContent())===expected)return;await new Promise(r=>setTimeout(r,100));}assert.equal(await page.locator(selector).textContent(),expected);};
  const login=async()=>{await page.locator('#centralEmail').fill('dono');await page.locator('#centralPassword').fill(token);await page.locator('#centralLoginSubmit').click();await waitText('#storeName','loja-piloto');};
  await page.goto(url);await login();await page.locator('[data-add-product="p1"]').waitFor();
  await page.locator('.side-nav [data-route="cash"]').click();await page.locator('#cashOpening').fill('10');await page.locator('#openCashButton').click();await waitText('#cashStatus','Caixa aberto');
  await page.locator('.side-nav [data-route="pos"]').first().click();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  for(let i=0;i<100;i++){if(await page.evaluate(()=>!!navigator.serviceWorker.controller))break;await new Promise(r=>setTimeout(r,100));}assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),true);
  await context.setOffline(true);
  await page.locator('[data-add-product="p1"]').click();await page.locator('[data-payment="dinheiro"]').click();await page.locator('#cashReceivedInput').fill('10');await page.locator('#confirmSaleButton').click();
  await waitText('#cartCount','0');
  assert.equal((await request('/v1/bootstrap')).sales.length,0);
  await page.reload();await login();
  await page.locator('.side-nav [data-route="history"]').click();await page.locator('#historyTable').getByText('5,25',{exact:false}).waitFor();
  await context.setOffline(false);
  await page.locator('.side-nav [data-route="settings"]').click();
  await page.locator('#centralSyncButton').click();
  for(let i=0;i<40;i++){if((await request('/v1/bootstrap')).sales.length===1)break;await new Promise(r=>setTimeout(r,500));}
  const final=await request('/v1/bootstrap');assert.equal(final.sales.length,1);assert.equal(final.sales[0].total,5.25);assert.equal(final.products[0].stock,4);assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();if(server)await server.close();fs.rmSync(dir,{recursive:true,force:true});}
});
