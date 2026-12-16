const WebSocket = require("ws");

const HOST = process.env.CDP_HOST || "127.0.0.1:9222";

async function http(path, method = "GET") {
  const res = await fetch(`http://${HOST}${path}`, { method });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      const slot = this.pending.get(msg.id);
      if (!slot) return;
      this.pending.delete(msg.id);
      if (msg.error) slot.reject(new Error(JSON.stringify(msg.error)));
      else slot.resolve(msg.result);
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`timeout: ${method}`));
      }, 20000);
    });
  }

  close() {
    this.ws.close();
  }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { maxPayload: 256 * 1024 * 1024 });
    ws.on("open", () => resolve(new Session(ws)));
    ws.on("error", reject);
  });
}

async function browser() {
  const info = await http("/json/version");
  return connect(info.webSocketDebuggerUrl);
}

async function pages() {
  const targets = await http("/json/list");
  return targets.filter((t) => t.type === "page");
}

async function attach(target) {
  return connect(target.webSocketDebuggerUrl);
}

async function evaluate(target, expression) {
  const s = await attach(target);
  try {
    const r = await s.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || "eval failed");
    }
    return r.result.value;
  } finally {
    s.close();
  }
}

module.exports = { http, connect, browser, pages, attach, evaluate };
