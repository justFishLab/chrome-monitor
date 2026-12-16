const fs = require('node:fs');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const cdp = require('./cdp');
const origin='http://127.0.0.1:6080';
async function main(){
  const cfg=await fetch(`${origin}/api/config`).then(r=>r.json());
  const post=async(route,data={})=>{const r=await fetch(`${origin}/api/${route}`,{method:'POST',headers:{'Content-Type':'application/json','X-Console-Token':cfg.csrf},body:JSON.stringify(data)});assert.equal(r.status,200);return r.json();};
  // Test one disposable tab; never navigate or close the user's Google/Arena tabs.
  const {targetId}=await post('tabs',{url:'https://example.com/'});
  try {
    await post(`tabs/${targetId}/activate`);
    const status=await fetch(`${origin}/api/status`).then(r=>r.json());
    assert.ok(status.connected);assert.ok(status.metrics.threads>0);assert.ok(status.metrics.ramTotal>0);
    assert.ok(status.tabs.some(t=>t.id===targetId && t.openedAt>0));
    assert.equal((await fetch(`${origin}/novnc/vnc.html`)).status,200);
    await new Promise((resolve,reject)=>{
      const ws=new WebSocket('ws://127.0.0.1:6080/novnc/websockify');
      const timer=setTimeout(()=>{ws.terminate();reject(new Error('VNC handshake timeout'));},10000);
      ws.on('error',reject);ws.on('message',data=>{clearTimeout(timer);try{assert.match(data.toString(),/^RFB /);ws.close();resolve();}catch(e){ws.close();reject(e);}});
    });
    // Arena hydrates after navigation; don't label an early blank DOM as logged out.
    let loginIndicators;
    for (let attempt=0;attempt<10;attempt++) {
      loginIndicators=await post('login-check');
      if (!Object.values(loginIndicators).some(value=>value.startsWith('Belum terkonfirmasi'))) break;
      await new Promise(resolve=>setTimeout(resolve,3000));
    }
    if(cfg.canSchedule) assert.equal((await fetch(`${origin}/api/schedule`)).status,200);
    const arenaPage=(await cdp.pages()).find(t=>{try{return new URL(t.url).hostname==='arena.ai';}catch{return false;}});
    let arenaView=null;
    if(arenaPage && loginIndicators.arena.startsWith('Belum terkonfirmasi')) {
      arenaView=await cdp.evaluate(arenaPage,`({title:document.title,loggedOut:!!document.querySelector('[data-testid="logged-out-homepage"]'),buttons:[...document.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')||b.innerText).filter(Boolean).slice(0,20)})`);
      const pageSession=await cdp.attach(arenaPage);
      try { const {data}=await pageSession.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/arena-login-check.png',Buffer.from(data,'base64')); } finally {pageSession.close();}
    }
    const report={verifiedAt:new Date().toISOString(),restored:cfg.profileRestored,metrics:true,createTab:true,activateTab:true,vncRfbHandshake:true,scheduleReadable:cfg.canSchedule,loginIndicators,arenaView};
    fs.writeFileSync('/tmp/console-readiness.json',JSON.stringify(report,null,2));
    console.log(JSON.stringify(report,null,2));
  } finally {
    const b=await cdp.browser();try{await b.send('Target.closeTarget',{targetId});const pages=await cdp.pages();const arena=pages.find(t=>t.url.includes('arena.ai'));if(arena)await b.send('Target.activateTarget',{targetId:arena.id});}finally{b.close();}
  }
}
main().catch(e=>{console.error(e);process.exit(1)});
