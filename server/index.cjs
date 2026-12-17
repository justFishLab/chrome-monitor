const express = require('express');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const proxy = require('http-proxy').createProxyServer({ target: 'http://127.0.0.1:6081', ws: true });
const cdp = require('../scripts/cdp');
const control = require('./control.cjs');
const app = express();
const server = http.createServer(app);
const csrf = crypto.randomBytes(32).toString('hex');
const stateFile = process.env.SESSION_STATE || '/tmp/chrome-console-state.json';
const repo = process.env.GITHUB_REPOSITORY || 'mode2ru1-code/chrome-monitor';
const token = process.env.CONTROL_TOKEN;
let session = { start: Number(process.env.SESSION_STARTED || Date.now()), minutes: control.minutes(process.env.SESSION_MINUTES || 360), stop: false };
control.atomicJson(stateFile, session);
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.headers['x-console-token'] !== csrf) return res.status(403).json({ error: 'Muat ulang dashboard untuk memperbarui token kontrol.' });
  next();
});
async function github(route, method = 'GET', body) {
  if (!token) throw new Error('CONTROL_TOKEN belum tersedia pada runner.');
  const response = await fetch(`https://api.github.com/repos/${repo}/${route}`, {
    method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) { const e = new Error(`GitHub API ${response.status}`); e.status = response.status; throw e; }
  return response.status === 204 ? null : response.json();
}
async function loadSchedule() {
  try { return control.schedule(JSON.parse((await github('actions/variables/CHROME_SCHEDULE')).value)); }
  catch (e) { if (e.status === 404) return { hours: [], minutes: 360 }; throw e; }
}
app.get('/api/config', (req,res) => res.json({ csrf, repo, runId: process.env.GITHUB_RUN_ID, canSchedule: !!token, profileRestored: process.env.PROFILE_RESTORED === 'true' }));
let previousCpu = os.cpus();
const seen = new Map();
let snapshot = { connected: false, tabs: [], error: 'Menghubungkan Chrome…' };
let busy = false;
let screenshotBusy = false;
const screenshotEtags = new Map();
async function collect() {
  if (busy) return;
  busy = true;
  try {
    const cpus = os.cpus();
    let idle = 0, total = 0;
    cpus.forEach((cpu,i) => {
      const old = previousCpu[i]?.times || cpu.times;
      idle += cpu.times.idle - old.idle;
      total += Object.keys(cpu.times).reduce((sum,k) => sum + cpu.times[k] - old[k], 0);
    });
    previousCpu = cpus;
    const disk = fs.statfsSync('/');
    let coreCount = null;
    try { coreCount = new Set(fs.readFileSync('/proc/cpuinfo','utf8').trim().split('\n\n').map(block => `${block.match(/physical id\s*:\s*(\d+)/)?.[1]}:${block.match(/core id\s*:\s*(\d+)/)?.[1]}`)).size; } catch {}
    const meminfo = fs.readFileSync('/proc/meminfo','utf8');
    const memKb = name => Number(meminfo.match(new RegExp(`^${name}:\\s+(\\d+) kB$`,'m'))?.[1] || 0);
    const swapTotal = memKb('SwapTotal') * 1024;
    const swapFree = memKb('SwapFree') * 1024;
    const metrics = { cpu: total ? (1-idle/total)*100 : 0, threads: cpus.length, cores: coreCount, cpuModel: cpus[0]?.model, ramTotal: os.totalmem(), ramUsed: os.totalmem()-os.freemem(), swapTotal, swapUsed: Math.max(0,swapTotal-swapFree), diskTotal: disk.blocks*disk.bsize, diskUsed: (disk.blocks-disk.bfree)*disk.bsize, load: os.loadavg(), machineUptime: os.uptime(), hostname: os.hostname(), platform: `${os.type()} ${os.release()}` };
    let tabs = [], connected = true, error = '';
    try {
      const pages = await cdp.pages();
      for (const t of pages) if (!seen.has(t.id)) seen.set(t.id, Date.now());
      for (const id of seen.keys()) if (!pages.some(t => t.id === id)) seen.delete(id);
      tabs = pages.map(t => ({ id: t.id, title: t.title, url: t.url, openedAt: seen.get(t.id) }));
      for (const id of screenshotEtags.keys()) if (!pages.some(t => t.id === id)) screenshotEtags.delete(id);
    } catch { connected = false; error = 'Chrome/CDP tidak tersambung.'; }
    snapshot = { connected, tabs, error, metrics, session: { ...session, endsAt: control.deadline(session.start,session.minutes), hardLimit: session.start+360*60000 }, timestamp: Date.now() };
    for (const client of clients) client.write(`data: ${JSON.stringify(snapshot)}\n\n`);
  } finally { busy = false; }
}
const clients = new Set();
app.get('/api/events', (req,res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders(); clients.add(res); res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
  req.on('close', () => clients.delete(res));
});
app.get('/api/status', (req,res) => res.json(snapshot));
async function command(method, params) { const b = await cdp.browser(); try { return await b.send(method,params); } finally { b.close(); } }
app.post('/api/tabs', async (req,res) => {
  const url = control.webUrl(req.body.url);
  const result = await command('Target.createTarget', { url });
  seen.set(result.targetId,Date.now()); await collect(); res.json(result);
});
app.post('/api/tabs/:id/activate', async (req,res) => {
  if (!(await cdp.pages()).some(t => t.id === req.params.id)) throw new Error('Tab sudah tidak ada.');
  await command('Target.activateTarget',{ targetId:req.params.id });
  res.json({ ok: true });
});
app.get('/api/tabs/:id/screenshot', async (req,res) => {
  if (screenshotBusy) return res.status(429).json({ error: 'Screenshot sebelumnya masih diproses.' });
  screenshotBusy = true;
  let pageSession;
  try {
    const target = (await cdp.pages()).find(t => t.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Tab sudah tidak ada.' });
    pageSession = await cdp.attach(target);
    const result = await pageSession.send('Page.captureScreenshot', { format:'jpeg', quality:58, fromSurface:true, captureBeyondViewport:false });
    const image = Buffer.from(result.data,'base64');
    const etag = `"${crypto.createHash('sha256').update(image).digest('hex')}"`;
    const previous = screenshotEtags.get(target.id);
    screenshotEtags.set(target.id,etag);
    res.set({ 'Content-Type':'image/jpeg', 'Cache-Control':'no-store, no-cache, must-revalidate', 'X-Content-Type-Options':'nosniff', ETag:etag });
    if (previous === etag && req.headers['if-none-match'] === etag) return res.status(304).end();
    return res.status(200).end(image);
  } finally {
    pageSession?.close();
    screenshotBusy = false;
  }
});
app.post('/api/session', (req,res) => {
  const minutes = control.minutes(req.body.minutes);
  if (control.deadline(session.start,minutes) < Date.now()+60000) throw new Error('Durasi dihitung sejak job mulai; pilih waktu yang masih tersisa.');
  session.minutes = minutes; control.atomicJson(stateFile,session); res.json(session);
});
app.post('/api/stop', (req,res) => { session.stop = true; control.atomicJson(stateFile,session); res.json({ ok: true }); });
app.get('/api/schedule', async (req,res) => res.json(await loadSchedule()));
app.post('/api/schedule', async (req,res) => {
  const value = control.schedule(req.body);
  const body = { name:'CHROME_SCHEDULE', value:JSON.stringify(value) };
  try { await github('actions/variables/CHROME_SCHEDULE','PATCH',body); }
  catch (e) { if(e.status!==404) throw e; await github('actions/variables','POST',body); }
  res.json(value);
});
app.post('/api/queue', async (req,res) => {
  const minutes = control.minutes(req.body.minutes);
  await github('actions/workflows/vnc-session.yml/dispatches','POST', { ref:'main', inputs:{ minutes:String(minutes) } });
  res.json({ ok:true, message:'Runner berikutnya masuk antrean. GitHub hanya mempertahankan satu run pending per concurrency group.' });
});
// Return only visible UI indicators; never send cookie values or account details.
app.post('/api/login-check', async (req,res) => {
  const pages = await cdp.pages();
  const results = {};
  for (const [site,match] of [['google', /(^|\.)google\.com$/],['arena', /(^|\.)arena\.ai$/]]) {
    const target = pages.find(t => { try { return match.test(new URL(t.url).hostname); } catch { return false; } });
    if (!target) { results[site] = 'Tab belum dibuka'; continue; }
    results[site] = await cdp.evaluate(target, `(() => {
      const text = document.body?.innerText || '';
      const signout = !!document.querySelector('a[href*="Logout"],a[href*="SignOut"],[aria-label*="Google Account"],[aria-label*="Akun Google"]');
      if (signout) return 'Indikasi login aktif';
      if (/Sign up for free|Sign in to continue|Masuk ke Akun Google/.test(text) || document.querySelector('input[type="email"],input[type="password"]')) return 'Perlu login / konfirmasi';
      if (${JSON.stringify(site)} === 'arena') {
        const workspace=[...document.querySelectorAll('h1')].some(h=>h.innerText.trim()==='What would you like to do?');
        const loggedOut=document.querySelector('[data-testid="logged-out-homepage"]');
        if (!loggedOut && (document.querySelector('[data-testid="inbox-menu-dot"]') || workspace)) return 'Indikasi login aktif';
      }
      return 'Belum terkonfirmasi — periksa lewat VNC';
    })()`);
  }
  res.json(results);
});
app.get('/healthz',(req,res) => res.json({ ok:true }));
app.use('/novnc', (req,res) => { req.url = req.originalUrl.replace(/^\/novnc/,'') || '/'; proxy.web(req,res); });
app.get('/vnc.html',(req,res) => res.redirect('/novnc/vnc.html?autoconnect=1&resize=scale&host=&port=&path=%2Fnovnc%2Fwebsockify'));
proxy.on('error', (_err,_req,res) => { if(res?.writeHead) { res.writeHead(502); res.end('VNC belum tersedia.'); } else res?.destroy(); });
server.on('upgrade',(req,socket,head) => {
  // Accept the old relative URL too, for existing cached dashboard builds.
  if (!['/novnc/websockify','/novnc/novnc/websockify'].includes(req.url.split('?')[0])) return socket.destroy();
  req.url = '/websockify'; proxy.ws(req,socket,head);
});
app.use(express.static(path.join(__dirname,'../dist')));
app.use((err,req,res,next) => { console.error(err.message); if(!res.headersSent) res.status(400).json({ error:err.message }); });
const interval = setInterval(() => collect().catch(e => console.error(e.message)),2000);
collect().catch(console.error);
server.listen(Number(process.env.PORT || 6080),'127.0.0.1', () => console.log('Console listening on 127.0.0.1:6080'));
process.on('SIGTERM',() => { clearInterval(interval); for(const c of clients) c.end(); server.close(); });
