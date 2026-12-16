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

const { PROBE } = require("./probe");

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
