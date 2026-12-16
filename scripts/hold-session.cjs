const fs = require('node:fs');
const { deadline } = require('../server/control.cjs');
const stateFile=process.env.SESSION_STATE||'/tmp/chrome-console-state.json';
const tick=()=>{
  const state=JSON.parse(fs.readFileSync(stateFile,'utf8'));
  if(state.stop || Date.now()>=deadline(state.start,state.minutes)) {console.log('Session ended; saving profile.');process.exit(0);}
  process.kill(Number(fs.readFileSync('/tmp/chrome.pid','utf8')),0);
  process.kill(Number(fs.readFileSync('/tmp/console.pid','utf8')),0);
};
tick();
setInterval(()=>{try{tick();}catch(e){console.error(e.message);process.exit(1);}},5000);
