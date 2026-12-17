const { test }=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const { spawn }=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const { WebSocketServer }=require('ws');

test('console API handles telemetry, CSRF, tab selection without navigation, and runtime limits',async(t)=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'console-test-'));
  const tabs=new Map(); const methods=[];
  const mock=http.createServer((req,res)=>{
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(req.url==='/json/list'?[...tabs.values()]:{webSocketDebuggerUrl:`ws://127.0.0.1:${mock.address().port}`}));
  });
  const wss=new WebSocketServer({server:mock});
  wss.on('connection',ws=>ws.on('message',data=>{
    const {id,method,params}=JSON.parse(data);methods.push(method);
    let result={};
    if(method==='Target.createTarget'){
      const targetId=String(tabs.size+1);tabs.set(targetId,{id:targetId,title:'Example',url:params.url,type:'page',webSocketDebuggerUrl:`ws://127.0.0.1:${mock.address().port}`});result={targetId};
    }
    if(method==='Page.captureScreenshot') result={data:Buffer.from('mock-jpeg-frame').toString('base64')};
    ws.send(JSON.stringify({id,result}));
  }));
  await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
  const reservation=http.createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));
  const port=reservation.address().port;await new Promise(r=>reservation.close(r));
  const child=spawn(process.execPath,[path.join(__dirname,'index.cjs')],{env:{...process.env,PORT:String(port),CDP_HOST:`127.0.0.1:${mock.address().port}`,SESSION_STATE:path.join(dir,'state.json'),SESSION_STARTED:String(Date.now()),SESSION_MINUTES:'360',CONTROL_TOKEN:''},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{
    child.kill('SIGTERM');
    for(const c of wss.clients)c.terminate();
    wss.close();await new Promise(r=>mock.close(r));fs.rmSync(dir,{recursive:true,force:true});
  });
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Server startup timeout')),10000);
    child.once('exit',code=>{clearTimeout(timer);reject(new Error(`Server exited ${code}`));});
    child.stdout.on('data',data=>{if(data.toString().includes('Console listening')){clearTimeout(timer);resolve();}});
  });
  const base=`http://127.0.0.1:${port}`;
  const cfg=await fetch(`${base}/api/config`).then(r=>r.json());
  assert.equal(cfg.canSchedule,false);assert.ok(cfg.csrf);
  const send=(route,body,token=cfg.csrf)=>fetch(`${base}/api/${route}`,{method:'POST',headers:{'Content-Type':'application/json','X-Console-Token':token},body:JSON.stringify(body)});
  assert.equal((await send('tabs',{url:'https://example.com'},'invalid')).status,403);
  assert.equal((await send('tabs',{url:'file:///etc/passwd'})).status,400);
  const create=await send('tabs',{url:'https://example.com/?a=1&b=2'});
  assert.equal(create.status,200);const {targetId}=await create.json();
  assert.equal((await send(`tabs/${targetId}/activate`,{})).status,200);
  assert.ok(methods.includes('Target.activateTarget'));
  const screenshot=await fetch(`${base}/api/tabs/${targetId}/screenshot`);
  assert.equal(screenshot.status,200);
  assert.match(screenshot.headers.get('content-type'),/image\/jpeg/);
  assert.equal(Buffer.from(await screenshot.arrayBuffer()).toString(),'mock-jpeg-frame');
  assert.ok(methods.includes('Page.captureScreenshot'));
  assert.equal((await fetch(`${base}/api/tabs/${targetId}/screenshot`,{headers:{'If-None-Match':screenshot.headers.get('etag')}})).status,304);
  assert.ok(!methods.includes('Page.navigate')&&!methods.includes('Page.reload'));
  const status=await fetch(`${base}/api/status`).then(r=>r.json());
  assert.equal(status.tabs[0].url,'https://example.com/?a=1&b=2');assert.ok(status.tabs[0].openedAt);
  assert.ok(status.metrics.ramTotal>0);assert.ok(status.metrics.threads>0);
  assert.equal((await send('session',{minutes:361})).status,400);
  assert.equal((await send('session',{minutes:60})).status,200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'state.json'))).minutes,60);
  assert.equal((await send('stop',{})).status,200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'state.json'))).stop,true);
});
