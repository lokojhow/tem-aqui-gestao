(()=>{'use strict';
const bar=document.createElement('div');bar.setAttribute('role','status');bar.style.cssText='padding:9px 14px;background:#fff4d6;color:#513b00;font-weight:700;text-align:center;position:sticky;top:0;z-index:100';bar.textContent='MODO EXPERIMENTAL — não utilize dados reais. Entre no servidor.';document.body.prepend(bar);
window.addEventListener('hybrid-status',e=>{const s=e.detail;bar.textContent='EXPERIMENTAL · '+(s.network==='online'?'Servidor conectado':s.network==='locked'?'Acesso bloqueado':'Servidor indisponível')+' · '+(s.pending==null?'Pendências não verificadas':s.pending+' pendência(s)')+(s.awaitingSnapshot?' · '+s.awaitingSnapshot+' aguardando atualização':'')+(s.blocked?' · BLOQUEADO: '+s.blocked.code:'');});
window.addEventListener('hybrid-locked',()=>{alert('Acesso revogado ou servidor inconsistente. Entre novamente.');location.reload();});
for(const id of ['stockPromotionButton','newPromotionButton','newStaffButton','saveSettingsButton','openStaffFromSettings']){const e=document.getElementById(id);if(e)e.hidden=true;}
for(const e of document.querySelectorAll('[data-route="promotions"],[data-route="staff"]'))e.hidden=true;
const login=document.getElementById('centralLoginDialog');login?.addEventListener('cancel',e=>e.preventDefault());document.getElementById('centralLoginForm')?.querySelector('[value="cancel"]')?.remove();
})();