#!/usr/bin/env bash
set -euo pipefail
Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp > /tmp/xvfb.log 2>&1 &
for i in $(seq 1 30); do
  if xdpyinfo -display :99 >/dev/null 2>&1; then break; fi
  sleep 1
done
xdpyinfo -display :99 >/dev/null
openbox > /tmp/openbox.log 2>&1 &
google-chrome --user-data-dir="$PROFILE" --password-store=basic \
  --remote-debugging-port=9222 --no-first-run --no-default-browser-check \
  --disable-dev-shm-usage --disable-background-timer-throttling \
  --disable-backgrounding-occluded-windows --disable-renderer-backgrounding \
  --start-maximized --window-size=1920,1080 \
  https://accounts.google.com/ https://arena.ai/ > /tmp/chrome.log 2>&1 &
echo $! > /tmp/chrome.pid
for i in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:9222/json/version >/dev/null; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:9222/json/version >/dev/null
node - <<'JS'
const { webUrl } = require('./server/control.cjs');
const cdp = require('./scripts/cdp');
(async () => {
  const urls=(process.env.EXTRA_URLS||'').split(/\s+/).filter(Boolean).map(webUrl);
  if(!urls.length)return;
  const b=await cdp.browser();
  try {for(const url of urls) await b.send('Target.createTarget',{url});} finally {b.close();}
})().catch(e=>{console.error(e.message);process.exit(1)});
JS
mkdir -p /home/runner/.vnc
x11vnc -storepasswd "$VNC_PASSWORD" /home/runner/.vnc/passwd
x11vnc -display :99 -forever -shared -bg -quiet -rfbauth /home/runner/.vnc/passwd -rfbport 5900 -localhost
websockify --web=/usr/share/novnc 127.0.0.1:6081 localhost:5900 > /tmp/websockify.log 2>&1 &
