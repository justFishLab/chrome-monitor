import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowUpRight, Camera, Clock3, Cpu, Database, ExternalLink, Globe, LayoutGrid, MemoryStick, Monitor, Plus, Radio, Server, Settings2, ShieldCheck, Terminal, X } from 'lucide-react';
import './style.css';

type Tab = { id:string; title:string; url:string; openedAt:number };
type Status = { connected:boolean; error:string; timestamp:number; tabs:Tab[]; metrics?:{ cpu:number; threads:number; cores:number; cpuModel:string; ramTotal:number; ramUsed:number; swapTotal:number; swapUsed:number; diskTotal:number; diskUsed:number; load:number[]; machineUptime:number; hostname:string; platform:string }; session?:{ start:number; minutes:number; endsAt:number; hardLimit:number; stop:boolean } };
type Config = { csrf:string; repo:string; runId?:string; canSchedule:boolean; profileRestored:boolean };
const bytes = (n:number) => `${(n / 1024 ** 3).toFixed(1)} GB`;
const duration = (ms:number) => { const s=Math.max(0,Math.floor(ms/1000)); return `${String(Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor(s/60)%60).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; };
// noVNC 1.6 resolves path relative to vnc.html when host is empty.
// Explicit empty host/port also override stale settings from older viewers.
const vncUrl='/novnc/vnc.html?autoconnect=1&resize=scale&host=&port=&path=%2Fnovnc%2Fwebsockify';

function App() {
  const [config,setConfig]=useState<Config>();
  const [status,setStatus]=useState<Status>({connected:false,error:'Menghubungkan…',tabs:[],timestamp:0});
  const [online,setOnline]=useState(false), [now,setNow]=useState(Date.now());
  const [url,setUrl]=useState(''), [search,setSearch]=useState(''), [notice,setNotice]=useState(''), [busy,setBusy]=useState(false);
  const [view,setView]=useState('tabs'), [selected,setSelected]=useState<Tab>(), [showVnc,setShowVnc]=useState(false);
  const [shotTab,setShotTab]=useState<Tab>(), [shotUrl,setShotUrl]=useState(''), [shotError,setShotError]=useState(''), [shotAt,setShotAt]=useState(0);
  const shotUrlRef=useRef(''), shotEtagRef=useRef('');
  const [minutes,setMinutes]=useState(360), [nextMinutes,setNextMinutes]=useState(360);
  const [hours,setHours]=useState<number[]>([]), [scheduleMinutes,setScheduleMinutes]=useState(360);
  const [logins,setLogins]=useState<Record<string,string>>({google:'Belum diperiksa',arena:'Belum diperiksa'});
  useEffect(() => {
    fetch('/api/config').then(r=>r.json()).then(setConfig).catch(()=>setNotice('Konfigurasi belum tersedia.'));
    const events=new EventSource('/api/events');
    events.onmessage=e=>{setStatus(JSON.parse(e.data));setOnline(true);}; events.onerror=()=>setOnline(false);
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>{events.close();clearInterval(timer);};
  },[]);
  useEffect(()=>{if(config?.canSchedule) fetch('/api/schedule').then(async r=>{const s=await r.json();if(!r.ok)throw new Error(s.error);setHours(s.hours);setScheduleMinutes(s.minutes);}).catch(e=>setNotice(e.message));},[config]);
  useEffect(()=>{
    if(!shotTab)return;
    let active=true, inFlight=false;
    const capture=async()=>{
      if(inFlight)return;
      inFlight=true;
      try{
        const headers:Record<string,string>={};
        if(shotEtagRef.current)headers['If-None-Match']=shotEtagRef.current;
        const response=await fetch(`/api/tabs/${encodeURIComponent(shotTab.id)}/screenshot`,{cache:'no-store',headers});
        if(response.status===304){if(active)setShotAt(Date.now());return;}
        if(!response.ok)throw new Error(response.status===404?'Tab sudah tertutup.':'Screenshot gagal; mencoba lagi sebentar.');
        const next=URL.createObjectURL(await response.blob());
        if(!active){URL.revokeObjectURL(next);return;}
        const previous=shotUrlRef.current;shotUrlRef.current=next;setShotUrl(next);if(previous)URL.revokeObjectURL(previous);
        shotEtagRef.current=response.headers.get('etag')||'';setShotAt(Date.now());setShotError('');
      }catch(e){if(active)setShotError((e as Error).message);}
      finally{inFlight=false;}
    };
    void capture();
    const timer=setInterval(()=>void capture(),5000);
    return ()=>{active=false;clearInterval(timer);if(shotUrlRef.current){URL.revokeObjectURL(shotUrlRef.current);shotUrlRef.current='';}shotEtagRef.current='';};
  },[shotTab?.id]);
  useEffect(()=>{if(shotTab&&!status.tabs.some(t=>t.id===shotTab.id)){setShotTab(undefined);setShotUrl('');}},[status.tabs,shotTab]);
  async function api(route:string,body:unknown={}) {
    const r=await fetch(`/api/${route}`,{method:'POST',headers:{'Content-Type':'application/json','X-Console-Token':config?.csrf||''},body:JSON.stringify(body)});
    const result=await r.json(); if(!r.ok)throw new Error(result.error||'Permintaan gagal'); return result;
  }
  async function action(fn:()=>Promise<void>) {setBusy(true);setNotice('');try{await fn();}catch(e){setNotice((e as Error).message);}finally{setBusy(false);}}
  async function activate(t:Tab) {await api(`tabs/${t.id}/activate`);setSelected(t);setShowVnc(true);}
  const m=status.metrics,s=status.session;
  const live=online && now-status.timestamp<10000;
  const tabs=status.tabs.filter(t=>`${t.title} ${t.url}`.toLowerCase().includes(search.toLowerCase()));
  const workflow=`https://github.com/${config?.repo||'mode2ru1-code/chrome-monitor'}/actions/workflows/vnc-session.yml`;
  return <div className="shell">
    <aside className="sidebar">
      <a href="/" className="brand"><span className="brand-icon"><Terminal size={21}/></span><span>justfish<span className="brand-sub">CHROME CONSOLE</span></span></a>
      <p className="nav-label">WORKSPACE</p>
      <button className={`nav-item ${view==='tabs'?'active':''}`} onClick={()=>setView('tabs')}><LayoutGrid size={18}/>Overview<span className="nav-count">{status.tabs.length}</span></button>
      <button className={`nav-item ${view==='runner'?'active':''}`} onClick={()=>setView('runner')}><Settings2 size={18}/>Runner & schedule</button>
      <button className={`nav-item ${view==='guide'?'active':''}`} onClick={()=>setView('guide')}><Terminal size={18}/>Cara menjalankan</button>
      <div className="sidebar-bottom"><div className="small-caps">CONNECTION</div><div className="connection"><span className={`dot ${live?'green':''}`}/>{live?'Console connected':'Reconnecting…'}</div><p>Cloudflare Tunnel<br/>GitHub-hosted runner</p><a href={workflow} target="_blank" rel="noreferrer">GitHub Actions <ArrowUpRight size={14}/></a></div>
    </aside>
    <main>
      <header><div className="breadcrumb">Workspace <span>/</span> {view==='tabs'?'Overview':view==='runner'?'Runner & schedule':'Getting started'}</div><div className="header-right"><span className={`live-pill ${live?'online':''}`}><Radio size={13}/>{live?'LIVE':'OFFLINE'}</span><span className="avatar">JF</span></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">YOUR BROWSER, ALWAYS IN VIEW</div><h1>{view==='tabs'?'Browser overview':view==='runner'?'Runner control':'Mulai dari GitHub'}</h1><p>Mesin, sesi, dan tab browser dalam satu tempat.</p></div><button className="btn secondary" onClick={()=>{setSelected(undefined);setShowVnc(true);}}><Monitor size={16}/>Open desktop<ArrowUpRight size={15}/></button></div>
        {notice && <div role="status" className="notice">{notice}<button onClick={()=>setNotice('')} aria-label="Tutup pesan"><X size={15}/></button></div>}
        {!live && <div className="notice">Koneksi sedang dibuat atau runner telah berhenti. Jika sesi berakhir, jalankan lagi lewat <a href={workflow} target="_blank" rel="noreferrer">GitHub Actions</a>.</div>}
        <section className="metrics">
          <Metric title="CPU USAGE" value={m?`${m.cpu.toFixed(1)}%`:'—'} sub={m?`${m.cores??'—'} cores · ${m.threads} threads`:'Menunggu mesin'} percent={m?.cpu||0} icon={<Cpu size={18}/>} color="purple"/>
          <Metric title="MEMORY" value={m?bytes(m.ramUsed):'—'} sub={m?`of ${bytes(m.ramTotal)} RAM · swap ${bytes(m.swapUsed)} / ${bytes(m.swapTotal)}`:'RAM sistem'} percent={m?m.ramUsed/m.ramTotal*100:0} icon={<MemoryStick size={18}/>} color="blue"/>
          <Metric title="STORAGE" value={m?bytes(m.diskUsed):'—'} sub={m?`${bytes(m.diskTotal-m.diskUsed)} free of ${bytes(m.diskTotal)}`:'Disk runner'} percent={m?m.diskUsed/m.diskTotal*100:0} icon={<Database size={18}/>} color="amber"/>
          <Metric title="SESSION REMAINING" value={s?duration(s.endsAt-now):'—'} sub={s?`Budget ${s.minutes} min · includes 8 min backup`:'Batas job 6 jam'} percent={s?Math.max(0,(s.endsAt-now)/(s.endsAt-s.start)*100):0} icon={<Clock3 size={18}/>} color="green"/>
        </section>
        {view==='tabs' && <>
          <section className="launch-box"><div className="launch-icon"><Globe size={21}/></div><div className="launch-label"><h3>Open a new tab</h3><p>Masukkan URL, lalu kendalikan langsung lewat VNC.</p></div><form onSubmit={e=>{e.preventDefault();void action(async()=>{await api('tabs',{url});setUrl('');setNotice('Tab baru dibuka. Pilih VNC pada kartunya untuk melihat.');});}}><input aria-label="URL tab baru" required placeholder="https://example.com" value={url} onChange={e=>setUrl(e.target.value)}/><button className="btn primary" disabled={busy||!status.connected}><Plus size={17}/>Open tab</button></form></section>
          <div className="section-heading"><div><h2>Browser tabs <span className="count">{status.tabs.length}</span></h2><p>Tab dipantau tanpa reload · runtime sejak tab terdeteksi</p></div><input className="search" aria-label="Cari tab" placeholder="Search tabs…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
          <section className="tab-grid">{tabs.map((t,i)=><article className="tab-card" key={t.id}><div className="card-top"><span className={`site-icon site-${i%4}`}>{t.url.includes('google.com')?'G':t.url.includes('arena.ai')?'A':<Globe size={22}/>}</span><span className="tab-live"><span className="dot green"/>OPEN</span></div><h3 title={t.title}>{t.title||'Untitled tab'}</h3><p className="tab-url" title={t.url}>{t.url}</p><div className="tab-runtime"><Clock3 size={14}/><span>{duration(now-t.openedAt)}</span><span className="tab-id">{t.id.slice(0,7)}</span></div><button disabled={busy||!live} className="btn tab-button" onClick={()=>void action(()=>activate(t))}><Monitor size={15}/>Open tab in VNC<ArrowUpRight size={15}/></button><button disabled={!live} className="btn tab-button screenshot-button" onClick={()=>{shotEtagRef.current='';setShotUrl('');setShotError('');setShotAt(0);setShotTab(t);}}><Camera size={15}/>Live screenshot</button></article>)}<button className="new-tab-card" onClick={()=>document.querySelector<HTMLInputElement>('input[aria-label="URL tab baru"]')?.focus()}><span><Plus size={24}/></span><strong>Another tab, another view</strong><small>Buka URL baru melalui console</small></button></section>
          <section className="session-strip"><ShieldCheck size={22}/><div><h3>Session continuity</h3><p>{config?.profileRestored?'Profil terenkripsi berhasil dipulihkan.':'Profil baru / belum ada cadangan.'} Status login diperiksa dari UI, tanpa membaca nilai cookie.</p><div className="login-status">Google: {logins.google}<span>·</span>Arena: {logins.arena}</div></div><button className="btn secondary" disabled={busy} onClick={()=>void action(async()=>setLogins(await api('login-check')))}>Periksa login</button></section>
        </>}
        {view==='runner' && <div className="settings-grid">
          <section className="panel"><h2><Server size={19}/>Runner saat ini</h2><p>{m?.hostname} · {m?.platform}</p><p>{m?.cpuModel}</p><dl><dt>Elapsed</dt><dd>{s?duration(now-s.start):'—'}</dd><dt>Load average</dt><dd>{m?.load.map(v=>v.toFixed(2)).join(' / ')}</dd><dt>Tab terbuka</dt><dd>{status.tabs.length}</dd></dl><label>Budget total job (15–360 menit)<input type="number" min="15" max="360" value={minutes} onChange={e=>setMinutes(+e.target.value)}/></label><button className="btn primary" disabled={busy} onClick={()=>void action(async()=>{await api('session',{minutes});setNotice('Durasi sesi diperbarui. Delapan menit terakhir disisihkan untuk backup.');})}>Terapkan durasi</button><p className="fine">Dihitung sejak job mulai, termasuk instalasi. Chrome berhenti sebelum batas untuk menyimpan profil.</p><button className="btn danger" disabled={busy} onClick={()=>{if(confirm('Akhiri sesi dan simpan profil? State tab dalam memori akan berakhir.'))void action(async()=>{await api('stop');setNotice('Sesi akan berhenti dan profil dicadangkan.');});}}>Simpan profil & akhiri sesi</button></section>
          <section className="panel"><h2><Clock3 size={19}/>Jadwal runner</h2><p>Pilih jam mulai dalam UTC. Scheduler memeriksa setiap jam pada menit :17, termasuk saat dashboard mati.</p><div className="hours">{Array.from({length:24},(_,n)=><button key={n} className={hours.includes(n)?'chosen':''} onClick={()=>setHours(hours.includes(n)?hours.filter(h=>h!==n):[...hours,n])}>{String(n).padStart(2,'0')}</button>)}</div><label>Durasi per runner<input type="number" min="15" max="360" value={scheduleMinutes} onChange={e=>setScheduleMinutes(+e.target.value)}/></label><button className="btn primary" disabled={busy||!config?.canSchedule} onClick={()=>void action(async()=>{await api('schedule',{hours,minutes:scheduleMinutes});setNotice(hours.length?'Jadwal tersimpan di GitHub.':'Jadwal dinonaktifkan.');})}>Simpan jadwal</button><p className="fine">Kosongkan semua jam untuk menonaktifkan. GitHub dapat menunda cron; jika masih ada sesi aktif/pending, jadwal dilewati. UTC +7 = WIB.</p></section>
          <section className="panel"><h2><Plus size={19}/>Runner berikutnya</h2><p>Antrekan satu sesi baru yang dimulai sesudah sesi sekarang selesai dan profil tersimpan.</p><label>Durasi runner baru<input type="number" min="15" max="360" value={nextMinutes} onChange={e=>setNextMinutes(+e.target.value)}/></label><button className="btn secondary" disabled={busy||!config?.canSchedule} onClick={()=>void action(async()=>setNotice((await api('queue',{minutes:nextMinutes})).message))}>Antrekan runner</button><p className="fine">Runner baru memakai mesin baru. Profil dipulihkan, tetapi percakapan/tab yang hanya ada di memori tidak dapat dipindahkan. Domain offline selama pergantian.</p></section>
        </div>}
        {view==='guide' && <section className="panel guide"><h2>Menjalankan dari website GitHub</h2><ol><li>Buka repository <a href={workflow} target="_blank" rel="noreferrer">{config?.repo||'mode2ru1-code/chrome-monitor'} → Actions <ExternalLink size={14}/></a>.</li><li>Pilih workflow <strong>chrome-vnc-session</strong>, klik <strong>Run workflow</strong>.</li><li>Pilih branch <strong>main</strong>, isi <strong>minutes</strong> (15–360; default 360), lalu klik tombol hijau <strong>Run workflow</strong>.</li><li>Tunggu langkah <strong>Start console and tunnel</strong> selesai. Buka domain ini dan login Cloudflare Access.</li><li>Gunakan <strong>Open tab</strong> untuk URL baru. Klik <strong>Open tab in VNC</strong> pada kartu untuk memfokuskan tab tersebut, lalu masukkan password VNC.</li><li>Untuk berhenti, gunakan <strong>Runner & schedule → Simpan profil & akhiri sesi</strong>. Tunggu langkah backup terverifikasi di GitHub.</li></ol><div className="guide-note">VNC menampilkan satu desktop Chrome bersama. Memilih kartu memfokuskan tab tanpa memuat ulang halaman. Menutup viewer hanya memutus tampilan VNC; Chrome tetap berjalan.</div><p>Jika muncul Error 1033, runner/tunnel sedang tidak aktif. Jalankan lewat GitHub; dashboard yang mati tidak bisa memulai dirinya sendiri. Jadwal yang telah disimpan tetap berjalan melalui scheduler GitHub.</p><a className="btn primary" href={workflow} target="_blank" rel="noreferrer">Buka GitHub Actions<ArrowUpRight size={16}/></a></section>}
        <footer><span><Activity size={13}/>Telemetry setiap 2 detik</span><span>GitHub Actions · {config?.runId?`run #${config.runId}`:'local preview'}</span></footer>
      </div>
    </main>
    {showVnc && <div className="viewer"><div className="viewer-bar"><Monitor size={18}/><strong>{selected?.title||'Chrome desktop'}</strong><span>Satu desktop bersama · klik kartu lain untuk pindah tab</span><a href={vncUrl} target="_blank" rel="noreferrer" aria-label="Buka VNC di jendela baru"><ExternalLink size={18}/></a><button onClick={()=>setShowVnc(false)} aria-label="Tutup viewer"><X size={20}/></button></div><iframe title="Chrome VNC" src={vncUrl} allow="clipboard-read; clipboard-write; fullscreen"/></div>}
    {shotTab && <div className="screenshot-overlay" role="dialog" aria-modal="true" aria-label="Live screenshot tab"><section className="screenshot-window"><div className="screenshot-bar"><Camera size={18}/><div className="screenshot-title"><strong>{shotTab.title||'Untitled tab'}</strong><span>{shotTab.url}</span></div><span className="screenshot-live"><i/>LIVE · 5s</span><button onClick={()=>{setShotTab(undefined);setShotUrl('');setShotError('');}} aria-label="Tutup screenshot"><X size={20}/></button></div><div className="screenshot-frame">{shotUrl?<img src={shotUrl} alt={`Live screenshot ${shotTab.title||shotTab.url}`}/>:<div className="screenshot-placeholder">{shotError||'Mengambil tampilan tab…'}</div>}{shotError&&shotUrl&&<div className="screenshot-warning">{shotError}</div>}</div><div className="screenshot-foot">Frame terbaru: {shotAt?new Date(shotAt).toLocaleTimeString():'menunggu'} · perubahan visual saja yang dikirim ulang · tidak disimpan sebagai file</div></section></div>}
  </div>;
}
function Metric({title,value,sub,percent,icon,color}:{title:string;value:string;sub:string;percent:number;icon:React.ReactNode;color:string}) {return <article className={`metric ${color}`}><div className="metric-label">{title}{icon}</div><strong>{value}</strong><p>{sub}</p><div className="meter"><span style={{width:`${Math.max(0,Math.min(100,percent))}%`}}/></div></article>;}
createRoot(document.getElementById('root')!).render(<App/>);
