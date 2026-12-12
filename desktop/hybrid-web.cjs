'use strict';
// Serve only explicitly approved UI assets, not the repository or database.
const fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'..');
const assets={
 '/styles.css':'styles.css','/product-form.css':'product-form.css','/responsive.css':'responsive.css',
 '/logo-tem-aqui-gestao.png':'logo-tem-aqui-gestao.png','/icon-192.png':'icon-192.png','/icon-512.png':'icon-512.png',
 '/hybrid/pricing.js':'hybrid/pricing.js','/hybrid/outbox.js':'hybrid/outbox.js','/hybrid/terminal.js':'hybrid/terminal.js','/hybrid/ui-backend.js':'hybrid/ui-backend.js','/hybrid/ui-status.js':'hybrid/ui-status.js',
 '/hybrid/pwa.js':'hybrid/pwa.js','/hybrid-sw.js':'hybrid/service-worker.js','/hybrid-manifest.json':'hybrid/manifest.json','/pos-hid-scanner.js':'pos-hid-scanner.js','/barcode-scanner.js':'barcode-scanner.js','/barcode-scanner.css':'barcode-scanner.css'
};
const mime={'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.json':'application/json; charset=utf-8'};
function replaceOne(s,from,to){if(s.split(from).length!==2)throw Error('Contrato da interface alterado: '+from.slice(0,80));return s.replace(from,to);}
function html(source){
 let s=source;
 s=replaceOne(s,'href="manifest.json"','href="/hybrid-manifest.json"');
 s=replaceOne(s,'<link rel="stylesheet" href="product-form.css?v=1">','<link rel="stylesheet" href="product-form.css?v=1"><link rel="stylesheet" href="/responsive.css"><link rel="stylesheet" href="/barcode-scanner.css">');
 const start=s.indexOf('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>');
 if(start<0||!s.slice(start).includes('</body>'))throw Error('Scripts originais não encontrados');
 s=s.slice(0,start)+['/hybrid/pricing.js','/hybrid/outbox.js','/hybrid/terminal.js','/hybrid/ui-backend.js','/hybrid-ui.js','/hybrid/ui-status.js','/pos-hid-scanner.js','/barcode-scanner.js','/hybrid/pwa.js'].map(src=>'<script src="'+src+'"></script>').join('\n')+'\n</body>\n</html>';
 s=replaceOne(s,'Use a mesma conta cadastrada no Tem Aqui.','Modo local experimental. Use o identificador do operador e o token do dispositivo.');
 s=replaceOne(s,'E-mail<input id="centralEmail" type="email" required autocomplete="username">','Operador<input id="centralEmail" type="text" required autocomplete="off">');
 s=replaceOne(s,'Senha<input id="centralPassword" type="password" required autocomplete="current-password">','Token do dispositivo<input id="centralPassword" type="password" required autocomplete="off" minlength="64" maxlength="64">');
 s=replaceOne(s,'<h2>Banco Central Tem Aqui</h2>','<h2>Servidor do estabelecimento</h2>');
 s=replaceOne(s,'Quando o Supabase do Tem Aqui for conectado, produtos, lojas e equipe passam a vir do banco central. Os dados locais continuam como segurança até a migração ser conferida.','Modo independente experimental. As operações pendentes ficam neste aparelho até a confirmação pelo servidor. Não usar dados reais.');
 s=replaceOne(s,'<button id="openStaffFromSettings" class="light-button full">👥 Configurar funcionários e permissões</button>','');
 s=replaceOne(s,'<input id="promotionPublish" type="checkbox">','<input id="promotionPublish" type="checkbox" disabled>');
 s=replaceOne(s,'<label>Observação<input id="paymentNote"','<label>Forma de recebimento<select id="hybridReceiptMethod" required><option value="">Selecione</option><option value="dinheiro">Dinheiro</option><option value="pix">Pix</option><option value="cartao">Cartão</option></select></label><label>Observação<input id="paymentNote"');
 return s;
}
function transformApp(source){
 let s=source;
 const r=(a,b)=>{s=replaceOne(s,a,b);};
 r("const APP_VERSION='0.9.4';","const APP_VERSION='0.9.4-hybrid-pilot';");
 r("async function finishSale(){if(!state.store)return;","let hybridSaleBusy=false;\nasync function finishSale(){if(hybridSaleBusy)return;if(!state.store)return;");
 r("try{const id=await B().finalizeSale(state.store.id,{items:state.cart","hybridSaleBusy=true;$('confirmSaleButton').disabled=true;try{const id=await B().finalizeSale(state.store.id,{items:state.cart");
 r("toast(`Venda concluída: ${money(t)}\\nCódigo: ${id}`);}catch(e){console.error(e);toast(e.message||String(e));}}","toast(`Venda registrada neste aparelho: ${money(t)}\\nCódigo: ${id}\\nConsulte o estado da sincronização.`);}catch(e){console.error(e);toast(e.message||String(e));}finally{hybridSaleBusy=false;$('confirmSaleButton').disabled=false;}}");
 r("const p={id:old?.id||null,name:","const p={id:old?.id||null,expectedStock:old?.stock,name:");
 r("state.store.id,id,Number($('paymentAmount').value),$('paymentNote').value.trim())","state.store.id,id,Number($('paymentAmount').value),$('paymentNote').value.trim(),$('hybridReceiptMethod').value)");
 r("if('serviceWorker'in navigator)navigator.serviceWorker.register('./service-worker.js?v=0.9.4').catch(console.warn);","");
 r("toast('Produto salvo no banco central.');","toast('Produto registrado neste aparelho; consulte a sincronização.');");
 r("toast('Caixa aberto.');","toast('Abertura registrada neste aparelho.');");
 r("Caixa fechado. Diferença:","Fechamento registrado. Diferença provisória:");
 r("logged?'CENTRAL':'LOGIN'","logged?'LOCAL':'LOGIN'");
 r("Entre com a conta do Tem Aqui.","Entre com o operador e token do dispositivo.");
 r("Entre com a mesma conta usada no Tem Aqui.","Entre com o operador e token do dispositivo.");
 r("$('centralSyncButton')?.addEventListener('click',()=>sync(state.store?.id||''));","$('centralSyncButton')?.addEventListener('click',async()=>{await B().syncOfflineQueue();await sync(state.store?.id||'');});");
 r("await B().signOut();state.session=null;","await B().signOut();location.reload();return;state.session=null;");
 r("state.cart.reduce((a,i)=>a+Number(i.qty||0)*Number(i.price||0),0)","state.cart.reduce((a,i)=>a+Number((BigInt(Math.round(Number(i.qty||0)*1000))*BigInt(Math.round(Number(i.price||0)*100))+500n)/1000n),0)/100");
 r("money(i.price*i.qty)","money(Number((BigInt(Math.round(i.qty*1000))*BigInt(Math.round(i.price*100))+500n)/1000n)/100)");
 r("can('promotions')?B().promotions(sid)","(can('promotions')||can('sell'))?B().promotions(sid)");
 r("return pr?Math.max(0,Number(p.price)*(1-Number(pr.discount_percent||0)/100)):Number(p.price||0);","return window.GestaoHybridPricing.priceCents(Math.round(Number(p.price||0)*100),state.promotions,p.id,Date.now())/100;");
 return s;
}
function createWeb(root=ROOT){
 const routes=new Map();
 const put=(url,file,data)=>routes.set(url,{body:data??fs.readFileSync(path.join(root,file)),type:mime[path.extname(file)]});
 put('/','index.html',html(fs.readFileSync(path.join(root,'index.html'),'utf8')));
 put('/hybrid-ui.js','app-v094.js',transformApp(fs.readFileSync(path.join(root,'app-v094.js'),'utf8')));
 for(const [url,file] of Object.entries(assets))put(url,file);
 return function(req,res){
  if(req.method!=='GET'&&req.method!=='HEAD')return false;
  const url=req.url.split('?')[0],entry=routes.get(url);if(!entry)return false;
  res.writeHead(200,{'Content-Type':entry.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
  res.end(req.method==='HEAD'?undefined:entry.body);return true;
 };
}
module.exports={createWeb,transformApp,html};
