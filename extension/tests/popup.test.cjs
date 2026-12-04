const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../popup/popup.js"), "utf8");

async function runPopup(url, options = {}) {
  const status = { textContent: "" };
  let click;
  const calls = [];
  const sent = [];
  const payload = { retailer: "target", items: [{ name: "Product" }] };
  const chrome = {
    tabs: { query: async () => [{ id: 1, url }] },
    scripting: {
      executeScript: async (args) => {
        calls.push(args);
        if (args.files) {
          if (options.injectError) throw new Error("Injection failed");
          return [];
        }
        return [{ result: options.result === undefined ? payload : options.result }];
      },
    },
    storage: { sync: { get: async () => options.settings ?? { serverUrl: "http://127.0.0.1:4000", sharedSecret: "test" } } },
  };
  const document = {
    getElementById: (id) => id === "status" ? status : {
      addEventListener: (_event, handler) => { click = handler; },
    },
  };
  const fetch = async (target, request) => {
    sent.push({ target, request });
    return { ok: true };
  };
  vm.runInNewContext(source, { chrome, document, fetch, URL });
  await click();
  return { status: status.textContent, calls, sent };
}

test("loads the current Target extractor before extracting and sending", async () => {
  const result = await runPopup("https://www.target.com/orders/123/invoices/456");
  assert.deepEqual(Array.from(result.calls[0].files), ["content/common.js", "content/target.js"]);
  assert.equal(typeof result.calls[1].func, "function");
  assert.equal(JSON.parse(result.sent[0].request.body).items[0].name, "Product");
  assert.match(result.status, /^Sent!/);
});

test("loads the Amazon extractor for supported Amazon pages", async () => {
  const result = await runPopup("https://www.amazon.com/gp/css/summary/print.html?orderID=123");
  assert.deepEqual(Array.from(result.calls[0].files), ["content/common.js", "content/amazon.js"]);
  assert.equal(result.sent.length, 1);
});

test("does not inject or send on unsupported pages", async () => {
  const result = await runPopup("https://example.com/orders/123");
  assert.equal(result.calls.length, 0);
  assert.equal(result.sent.length, 0);
  assert.match(result.status, /Couldn't find an order/);
});

test("does not send if injection fails or extraction returns no order", async () => {
  const failed = await runPopup("https://www.target.com/orders/123", { injectError: true });
  assert.match(failed.status, /Injection failed/);
  assert.equal(failed.sent.length, 0);
  const empty = await runPopup("https://www.target.com/orders/123", { result: null });
  assert.match(empty.status, /Couldn't find an order/);
  assert.equal(empty.sent.length, 0);
});
