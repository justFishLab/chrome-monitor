const fs = require("fs");
const cdp = require("./cdp");

const STATE = "/tmp/poc-state.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForChrome(timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const v = await cdp.http("/json/version");
      if (v && v.webSocketDebuggerUrl) return v;
    } catch {}
    await sleep(500);
  }
  throw new Error("Chrome CDP never became reachable");
}

async function openTabs(count) {
  const version = await waitForChrome();
  console.log(`Chrome ready: ${version.Browser}`);

  const b = await cdp.browser();
  const created = [];
  for (let i = 1; i <= count; i++) {
    const { targetId } = await b.send("Target.createTarget", {
      url: `https://example.com/?tab=${i}`,
    });
    created.push(targetId);
  }
  b.close();
  console.log(`Created ${created.length} tabs`);

  // Give pages time to finish loading before stamping.
  await sleep(8000);

  const state = {};
  for (const target of await cdp.pages()) {
    const stamp = `${target.id}-${Math.random().toString(36).slice(2)}`;
    try {
      const info = await cdp.evaluate(
        target,
        `(() => {
           window.__poc = ${JSON.stringify(stamp)};
           return {
             stamp: window.__poc,
             timeOrigin: Math.round(performance.timeOrigin),
             url: location.href,
           };
         })()`,
      );
      state[target.id] = info;
    } catch (e) {
      console.log(`  ! could not stamp ${target.id}: ${e.message}`);
    }
  }

  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
  console.log(`Stamped ${Object.keys(state).length} tabs`);
}

async function verify(label) {
  const expected = JSON.parse(fs.readFileSync(STATE, "utf8"));
  const live = await cdp.pages();
  const byId = new Map(live.map((t) => [t.id, t]));

  let intact = 0;
  const problems = [];

  for (const [id, want] of Object.entries(expected)) {
    const target = byId.get(id);
    if (!target) {
      problems.push(`${want.url} -> TAB GONE`);
      continue;
    }
    try {
      const got = await cdp.evaluate(
        target,
        `({ stamp: window.__poc, timeOrigin: Math.round(performance.timeOrigin) })`,
      );
      if (got.stamp !== want.stamp) {
        problems.push(`${want.url} -> MARKER LOST (reloaded/discarded)`);
      } else if (got.timeOrigin !== want.timeOrigin) {
        problems.push(`${want.url} -> TIME ORIGIN CHANGED (reloaded)`);
      } else {
        intact++;
      }
    } catch (e) {
      problems.push(`${want.url} -> UNREACHABLE: ${e.message}`);
    }
  }

  const total = Object.keys(expected).length;
  console.log(`\n=== ${label} ===`);
  console.log(`Tabs intact: ${intact}/${total}`);
  for (const p of problems) console.log(`  FAIL ${p}`);

  if (intact !== total) {
    process.exitCode = 1;
  } else {
    console.log("All tabs survived with live JS state preserved.");
  }
}

async function readAll() {
  console.log("\n=== Reading tab content via CDP (no navigation) ===");
  for (const target of await cdp.pages()) {
    try {
      const data = await cdp.evaluate(
        target,
        `({ title: document.title, h1: document.querySelector('h1')?.textContent ?? null })`,
      );
      console.log(`  ${target.url} :: ${data.title} / ${data.h1}`);
    } catch (e) {
      console.log(`  ${target.url} :: ERROR ${e.message}`);
    }
  }
}

const [cmd, arg] = process.argv.slice(2);
const run = {
  open: () => openTabs(Number(arg || 20)),
  verify: () => verify(arg || "VERIFY"),
  read: () => readAll(),
}[cmd];

if (!run) {
  console.error("usage: poc.js open <n> | verify <label> | read");
  process.exit(2);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
