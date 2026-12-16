const cdp = require("./cdp");

const COOKIE = "poc_portability";
const DOMAIN = ".example.com";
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

async function setCookie(value) {
  await waitForChrome();
  const b = await cdp.browser();

  await b.send("Storage.setCookies", {
    cookies: [
      {
        name: COOKIE,
        value,
        domain: DOMAIN,
        path: "/",
        secure: true,
        httpOnly: false,
        // Persistent cookie: session cookies are never written to disk.
        expires: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30,
      },
    ],
  });

  const { cookies } = await b.send("Storage.getCookies");
  b.close();

  const found = cookies.find((c) => c.name === COOKIE);
  if (!found) throw new Error("cookie was not stored in the live session");
  if (found.value !== value) {
    throw new Error(`stored value mismatch: ${found.value} != ${value}`);
  }
  console.log(`Cookie set in live session: ${COOKIE}=${found.value}`);
  console.log(`Expires: ${new Date(found.expires * 1000).toISOString()}`);
}

async function checkCookie(expected) {
  await waitForChrome();

  // Chrome loads the persistent cookie store lazily. Asking immediately after
  // startup returns an empty list even when the data is on disk, so force a
  // real request to the cookie's domain and then poll before judging.
  {
    const b = await cdp.browser();
    await b.send("Target.createTarget", { url: "https://example.com/" });
    b.close();
  }

  let cookies = [];
  for (let attempt = 1; attempt <= 15; attempt++) {
    const b = await cdp.browser();
    ({ cookies } = await b.send("Storage.getCookies"));
    b.close();
    if (cookies.some((c) => c.name === COOKIE)) break;
    console.log(`  attempt ${attempt}: cookie store still empty, waiting...`);
    await sleep(2000);
  }

  const found = cookies.find((c) => c.name === COOKIE);

  console.log(`Total cookies in restored profile: ${cookies.length}`);
  if (!found) {
    console.log(`RESULT: FAIL - cookie "${COOKIE}" is gone after restore`);
    process.exit(1);
  }
  if (found.value !== expected) {
    console.log(`RESULT: FAIL - value corrupted`);
    console.log(`  expected: ${expected}`);
    console.log(`  actual:   ${found.value}`);
    process.exit(1);
  }
  console.log(`RESULT: PASS - cookie survived the job boundary intact`);
  console.log(`  ${COOKIE}=${found.value}`);
}

const [cmd, value] = process.argv.slice(2);
if (!value) {
  console.error("usage: cookie-test.js set|check <value>");
  process.exit(2);
}

const run = { set: () => setCookie(value), check: () => checkCookie(value) }[cmd];
if (!run) {
  console.error("usage: cookie-test.js set|check <value>");
  process.exit(2);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
