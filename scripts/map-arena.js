const fs = require("fs");
const cdp = require("./cdp");

const OUT = "/tmp/arena-map";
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

// Runs inside the page. Collects enough structure to write real selectors
// against, without dumping the entire DOM.
const PROBE = `(() => {
  const sel = (el) => {
    if (!el || el.nodeType !== 1) return null;
    const parts = [];
    let node = el;
    for (let depth = 0; node && node.nodeType === 1 && depth < 6; depth++) {
      let part = node.tagName.toLowerCase();
      if (node.id) { parts.unshift(part + '#' + node.id); break; }
      const testid = node.getAttribute('data-testid');
      if (testid) { parts.unshift(part + '[data-testid="' + testid + '"]'); break; }
      const cls = (node.getAttribute('class') || '')
        .split(/\\s+/).filter(c => c && !/^(css-|sc-)/.test(c)).slice(0, 3);
      if (cls.length) part += '.' + cls.join('.');
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  };

  const describe = (el) => ({
    selector: sel(el),
    tag: el.tagName.toLowerCase(),
    id: el.id || null,
    testid: el.getAttribute('data-testid') || null,
    role: el.getAttribute('role') || null,
    ariaLabel: el.getAttribute('aria-label') || null,
    classes: (el.getAttribute('class') || '').slice(0, 160),
    textLength: (el.innerText || '').length,
    textHead: (el.innerText || '').trim().slice(0, 120),
    rect: (() => { const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y),
               w: Math.round(r.width), h: Math.round(r.height) }; })(),
  });

  const all = Array.from(document.querySelectorAll('*'));

  // Elements that literally mention Model A / Model B, shallowest first.
  const labelled = all
    .filter(el => {
      const t = (el.innerText || '').trim();
      return /^(Model\\s*[AB]|Assistant\\s*[AB]|[AB])$/i.test(t) && t.length < 20;
    })
    .map(describe);

  // Big side-by-side blocks: wide-ish, tall, lots of text, left vs right half.
  const mid = window.innerWidth / 2;
  const panels = all
    .map(el => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ el, r }) =>
      r.width > 150 && r.height > 150 &&
      (el.innerText || '').length > 40 &&
      el.children.length < 60)
    .map(({ el, r }) => ({ ...describe(el), side: r.x + r.width / 2 < mid ? 'LEFT' : 'RIGHT' }))
    .sort((a, b) => b.textLength - a.textLength)
    .slice(0, 25);

  return {
    url: location.href,
    title: document.title,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    bodyTextHead: (document.body.innerText || '').trim().slice(0, 600),
    loggedIn: !/Sign up for free/i.test(document.body.innerText || ''),
    links: Array.from(new Set(Array.from(document.querySelectorAll('a[href]'))
      .map(a => a.getAttribute('href'))
      .filter(h => h && !/^(https?:\\/\\/(?!arena\\.ai)|mailto:|#)/.test(h)))).slice(0, 60),
    buttons: Array.from(document.querySelectorAll('button'))
      .map(b => (b.innerText || b.getAttribute('aria-label') || '').trim())
      .filter(Boolean).slice(0, 40),
    inputs: Array.from(document.querySelectorAll('textarea,input[type=text]'))
      .map(el => ({ tag: el.tagName.toLowerCase(), id: el.id || null,
                    testid: el.getAttribute('data-testid') || null,
                    placeholder: el.getAttribute('placeholder') || null })),
    testids: Array.from(new Set(all.map(e => e.getAttribute('data-testid')).filter(Boolean))).slice(0, 60),
    roles: Array.from(new Set(all.map(e => e.getAttribute('role')).filter(Boolean))).slice(0, 40),
    headings: Array.from(document.querySelectorAll('h1,h2,h3'))
      .map(h => h.tagName + ': ' + h.innerText.trim().slice(0, 80)).slice(0, 25),
    labelled,
    panels,
  };
})()`;

async function shoot(target, name) {
  const s = await cdp.attach(target);
  try {
    const { data } = await s.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, "base64"));
    console.log(`  screenshot -> ${name}.png`);
  } catch (e) {
    console.log(`  screenshot failed: ${e.message}`);
  } finally {
    s.close();
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await waitForChrome();

  const urls = process.argv.slice(2);
  const report = [];

  for (const [i, url] of urls.entries()) {
    const name = `page${i + 1}`;
    console.log(`\n=== ${name}: ${url} ===`);

    const b = await cdp.browser();
    const { targetId } = await b.send("Target.createTarget", { url });
    b.close();

    await sleep(18000);

    const target = (await cdp.pages()).find((t) => t.id === targetId);
    if (!target) {
      console.log("  target vanished");
      continue;
    }

    let data;
    try {
      data = await cdp.evaluate(target, PROBE);
    } catch (e) {
      console.log(`  probe failed: ${e.message}`);
      continue;
    }

    console.log(`  final url : ${data.url}`);
    console.log(`  title     : ${data.title}`);
    console.log(`  LOGGED IN : ${data.loggedIn ? "YES" : "NO"}`);
    console.log(`  links     : ${data.links.join(" ")}`);
    console.log(`  buttons   : ${data.buttons.join(" | ")}`);
    console.log(`  inputs    : ${JSON.stringify(data.inputs)}`);
    console.log(`  data-testid found: ${data.testids.length}`);
    if (data.testids.length) console.log(`    ${data.testids.join(", ")}`);
    console.log(`  headings  : ${data.headings.length}`);
    data.headings.forEach((h) => console.log(`    ${h}`));
    console.log(`  elements labelled A/B: ${data.labelled.length}`);
    data.labelled.forEach((e) =>
      console.log(`    [${e.textHead}] ${e.selector}  rect=${JSON.stringify(e.rect)}`),
    );
    console.log(`  top candidate panels:`);
    data.panels.slice(0, 10).forEach((p) =>
      console.log(
        `    ${p.side.padEnd(5)} len=${String(p.textLength).padStart(6)} ${p.selector}`,
      ),
    );
    console.log(`  --- body text head ---`);
    console.log(
      data.bodyTextHead.split("\n").slice(0, 15).map((l) => "    " + l).join("\n"),
    );

    await shoot(target, name);
    report.push({ requested: url, ...data });
  }

  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
  console.log(`\nWrote ${OUT}/report.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
