// Snapshots every open tab of the live session: structure, A/B pane
// candidates and a screenshot. Read-only, never navigates, so a battle in
// progress is not disturbed.
const fs = require("fs");
const cdp = require("./cdp");
const { PROBE } = require("./probe");

const OUT = process.env.SNAP_DIR || "/tmp/snapshots";

async function shoot(target, file) {
  const s = await cdp.attach(target);
  try {
    const { data } = await s.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  } catch {
    /* a backgrounded tab can refuse to paint; the DOM data still matters */
  } finally {
    s.close();
  }
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dir = `${OUT}/${stamp}`;
  fs.mkdirSync(dir, { recursive: true });

  const pages = await cdp.pages();
  const summary = [];

  for (const [i, target] of pages.entries()) {
    const name = `tab${String(i + 1).padStart(2, "0")}`;
    let data;
    try {
      data = await cdp.evaluate(target, PROBE);
    } catch (e) {
      summary.push(`${name}  UNREADABLE  ${target.url}  (${e.message})`);
      continue;
    }

    const left = data.panels.filter((p) => p.side === "LEFT");
    const right = data.panels.filter((p) => p.side === "RIGHT");
    summary.push(
      `${name}  ${data.loggedIn ? "auth" : "anon"}  ` +
        `A/B-labels=${data.labelled.length}  ` +
        `left=${left.length} right=${right.length}  ${data.url}`,
    );

    fs.writeFileSync(`${dir}/${name}.json`, JSON.stringify(data, null, 2));
    await shoot(target, `${dir}/${name}.png`);
  }

  fs.writeFileSync(`${dir}/summary.txt`, summary.join("\n"));
  console.log(`--- snapshot ${stamp} (${pages.length} tabs) ---`);
  summary.forEach((l) => console.log("  " + l));

  // Surface any tab that actually shows A/B content, that is the one we
  // need selectors for.
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const d = JSON.parse(fs.readFileSync(`${dir}/${file}`, "utf8"));
    if (d.labelled.length === 0) continue;
    console.log(`  >>> ${file} has A/B markers:`);
    d.labelled.forEach((e) =>
      console.log(`      "${e.textHead}"  ${e.selector}  ${JSON.stringify(e.rect)}`),
    );
    d.panels.slice(0, 6).forEach((p) =>
      console.log(`      ${p.side.padEnd(5)} len=${String(p.textLength).padStart(5)} ${p.selector}`),
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
