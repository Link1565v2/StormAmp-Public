// Drives the test copy of the Windows app over CDP: evaluates expressions in its page and prints
// the results. Node 23 has WebSocket built in, so nothing to install.
const port = process.argv[2] || "9467";

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
if (!page) { console.error("no page target:", JSON.stringify(targets.map((t) => [t.type, t.url]))); process.exit(1); }
console.error("page:", page.url);

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });

let id = 0;
const waiting = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
};
const send = (method, params) => new Promise((ok) => {
  const n = ++id;
  waiting.set(n, ok);
  ws.send(JSON.stringify({ id: n, method, params }));
});

// the expression needs a `return`: it is wrapped in a function
async function evalJs(expr) {
  const r = await send("Runtime.evaluate", {
    expression: `(() => { ${expr} })()`,
    returnByValue: true, awaitPromise: true,
  });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text + " " + (r.result.exceptionDetails.exception?.description || "") };
  return { value: r.result?.result?.value };
}

const steps = JSON.parse(process.argv[3] || "[]");
for (const s of steps) {
  const out = await evalJs(s);
  console.log(JSON.stringify({ expr: s.slice(0, 70), ...out }));
}
ws.close();
