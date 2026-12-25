import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { MCP_TOOLS, MCP_REGISTRY_AUTH_RECORD, GUMROAD_KIT_URL, RAPIDAPI_PROVIDER_URL, REGISTRY_NAME } from "../src/worker.js";
import { readFileSync } from "node:fs";

// Recorded responses from the real shipping-logistics-api handler (see upstream-fixtures.json).
const FIXTURES = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL("./upstream-fixtures.json", import.meta.url), "utf8"))).map(([k, v]) => [decodeURIComponent(k.replace(/\+/g, "%20")), v]));

async function handleRequest(req) {
  const url = new URL(req.url);
  const norm = (x) => decodeURIComponent(x.replace(/\+/g, "%20"));
  let key = norm(req.method + " " + url.pathname + url.search);
  if (req.method === "POST") key += " " + JSON.stringify(await req.clone().json());
  const hit = FIXTURES[key];
  if (!hit) return new Response(JSON.stringify({ success: false, error: { code: "NO_FIXTURE", message: "No fixture for " + key } }), { status: 500 });
  return new Response(JSON.stringify(hit.body), { status: hit.status, headers: { "Content-Type": "application/json" } });
}

const BASE = "https://shipping-logistics-mcp.minjae-nova.workers.dev";

// Mocked service binding backed by the real shipping-logistics-api handler (in-process).
function makeEnv(opts = {}) {
  const calls = [];
  const env = { calls };
  if (opts.unbound) return env;
  env.SHIPPING_API = {
    async fetch(req) {
      let body = null;
      if (req.method === "POST") body = await req.clone().json();
      const url = new URL(req.url);
      calls.push({ method: req.method, host: url.host, path: url.pathname, query: Object.fromEntries(url.searchParams), body });
      if (opts.handler) {
        const r = await opts.handler(req);
        if (r) return r;
      }
      return handleRequest(req);
    },
  };
  return env;
}

async function rpc(env, payload) {
  const res = await worker.fetch(
    new Request(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof payload === "string" ? payload : JSON.stringify(payload) }),
    env
  );
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

async function call(env, name, args, id = 1) {
  const r = await rpc(env, { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  return { http: r.status, rpc: r.body, result: r.body && r.body.result, out: r.body && r.body.result && r.body.result.structuredContent };
}

function get(path, method = "GET", env = makeEnv()) {
  return worker.fetch(new Request(BASE + path, { method }), env);
}

function assertToolError(r, re) {
  assert.equal(r.http, 200);
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, re);
}

// ---------------- Protocol ----------------

test("initialize returns protocol version, tools capability and server info", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  assert.equal(r.status, 200);
  assert.equal(r.body.jsonrpc, "2.0");
  assert.equal(r.body.id, 1);
  assert.equal(r.body.result.protocolVersion, "2025-06-18");
  assert.deepEqual(r.body.result.capabilities, { tools: { listChanged: false } });
  assert.equal(r.body.result.serverInfo.name, "shipping-logistics-mcp");
  assert.equal(r.body.result.serverInfo.version, "1.0.0");
});

test("initialize negotiates latest supported protocol for unknown versions", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } });
  assert.equal(r.body.result.protocolVersion, "2025-11-25");
});

test("initialize defaults protocol version when none supplied", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(r.body.result.protocolVersion, "2025-03-26");
});

test("initialize instructions mention both upgrade destinations", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.ok(r.body.result.instructions.includes(GUMROAD_KIT_URL));
  assert.ok(r.body.result.instructions.includes(RAPIDAPI_PROVIDER_URL));
});

test("ping returns empty result", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 7, method: "ping" });
  assert.deepEqual(r.body, { jsonrpc: "2.0", id: 7, result: {} });
});

test("notifications/initialized returns 202 with no body", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(r.status, 202);
  assert.equal(r.body, null);
});

test("invalid JSON returns parse error -32700 with HTTP 400", async () => {
  const r = await rpc(makeEnv(), "{not json");
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, -32700);
});

test("non-object JSON-RPC body is rejected as invalid request", async () => {
  const r = await rpc(makeEnv(), 42);
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, -32600);
});

test("wrong jsonrpc version is rejected", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "1.0", id: 3, method: "ping" });
  assert.equal(r.body.error.code, -32600);
  assert.equal(r.body.id, 3);
});

test("unknown method returns -32601", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 4, method: "resources/list" });
  assert.equal(r.body.error.code, -32601);
});

test("batch requests return an array of responses and drop notifications", async () => {
  const r = await rpc(makeEnv(), [
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
  ]);
  assert.equal(r.status, 200);
  assert.equal(r.body.length, 2);
  assert.deepEqual(r.body.map((x) => x.id), [1, 2]);
});

test("batch of only notifications returns 202", async () => {
  const r = await rpc(makeEnv(), [{ jsonrpc: "2.0", method: "notifications/initialized" }]);
  assert.equal(r.status, 202);
});

test("empty batch returns invalid request", async () => {
  const r = await rpc(makeEnv(), []);
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, -32600);
});

// ---------------- tools/list ----------------

const EXPECTED = ["detect_carrier_tracking", "validate_postal_code", "calculate_dim_weight", "lookup_customs_de_minimis", "lookup_hs_chapter", "lookup_incoterm"];

test("tools/list exposes exactly the 6 tools", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.deepEqual(r.body.result.tools.map((t) => t.name), EXPECTED);
});

test("every tool has a description, object inputSchema and read-only annotation", async () => {
  for (const t of MCP_TOOLS) {
    assert.ok(t.description.length > 40, t.name);
    assert.equal(t.inputSchema.type, "object", t.name);
    assert.equal(t.inputSchema.additionalProperties, false, t.name);
    assert.equal(t.annotations.readOnlyHint, true, t.name);
  }
});

test("required fields are declared for carrier, postal and dim-weight tools", async () => {
  const by = Object.fromEntries(MCP_TOOLS.map((t) => [t.name, t.inputSchema]));
  assert.deepEqual(by.detect_carrier_tracking.required, ["tracking_number"]);
  assert.deepEqual(by.validate_postal_code.required, ["postal_code", "country"]);
  assert.deepEqual(by.calculate_dim_weight.required, ["length", "width", "height"]);
});

// ---------------- detect_carrier_tracking ----------------

test("detect_carrier_tracking identifies UPS 1Z with valid checksum", async () => {
  const env = makeEnv();
  const r = await call(env, "detect_carrier_tracking", { tracking_number: "1Z5R89390357567127" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.tool, "detect_carrier_tracking");
  assert.equal(r.out.best_match.carrier, "UPS");
  assert.equal(r.out.best_match.checksum_valid, true);
  assert.equal(env.calls[0].path, "/v1/carrier/detect");
  assert.equal(env.calls[0].host, "shipping-logistics-api");
  assert.equal(env.calls[0].query.tracking, "1Z5R89390357567127");
});

test("detect_carrier_tracking identifies UPU S10 number", async () => {
  const r = await call(makeEnv(), "detect_carrier_tracking", { tracking_number: "RR123456789KR" });
  assert.equal(r.result.isError, false);
  assert.ok(r.out.candidates.some((c) => /S10/i.test(c.format || "") || /postal/i.test(c.carrier)));
});

test("detect_carrier_tracking accepts 'tracking' alias and content mirrors structuredContent", async () => {
  const r = await call(makeEnv(), "detect_carrier_tracking", { tracking: "1Z5R89390357567127" });
  assert.equal(r.result.isError, false);
  assert.deepEqual(JSON.parse(r.result.content[0].text), r.out);
});

test("detect_carrier_tracking requires tracking_number", async () => {
  assertToolError(await call(makeEnv(), "detect_carrier_tracking", {}), /'tracking_number' is required/);
});

test("detect_carrier_tracking rejects overlong input before calling upstream", async () => {
  const env = makeEnv();
  assertToolError(await call(env, "detect_carrier_tracking", { tracking_number: "1".repeat(65) }), /too long/);
  assert.equal(env.calls.length, 0);
});

test("detect_carrier_tracking surfaces upstream validation error", async () => {
  assertToolError(await call(makeEnv(), "detect_carrier_tracking", { tracking_number: "---" }), /must contain letters or digits/);
});

// ---------------- validate_postal_code ----------------

test("validate_postal_code validates Korean postal code with region", async () => {
  const env = makeEnv();
  const r = await call(env, "validate_postal_code", { postal_code: "06236", country: "kr" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.valid, true);
  assert.equal(r.out.country_code, "KR");
  assert.equal(r.out.geographic.region, "Seoul");
  assert.equal(env.calls[0].path, "/v1/postal/validate");
  assert.deepEqual(env.calls[0].query, { code: "06236", country: "KR" });
});

test("validate_postal_code reports invalid format as valid:false", async () => {
  const r = await call(makeEnv(), "validate_postal_code", { postal_code: "ABCDE", country: "US" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.valid, false);
});

test("validate_postal_code accepts UK alias and zip alias", async () => {
  const env = makeEnv();
  const r = await call(env, "validate_postal_code", { zip: "SW1A 1AA", country: "UK" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.valid, true);
  assert.equal(env.calls[0].query.country, "GB");
});

test("validate_postal_code requires country", async () => {
  assertToolError(await call(makeEnv(), "validate_postal_code", { postal_code: "06236" }), /'country' is required/);
});

test("validate_postal_code rejects malformed country code", async () => {
  assertToolError(await call(makeEnv(), "validate_postal_code", { postal_code: "06236", country: "K1" }), /alpha-2/);
});

test("validate_postal_code surfaces unsupported country from upstream", async () => {
  assertToolError(await call(makeEnv(), "validate_postal_code", { postal_code: "1234", country: "ZZ" }), /Shipping logistics API request failed: No postal-code format/);
});

// ---------------- calculate_dim_weight ----------------

test("calculate_dim_weight posts JSON body and returns per-carrier results", async () => {
  const env = makeEnv();
  const r = await call(env, "calculate_dim_weight", { length: 50, width: 40, height: 30, weight: 5 });
  assert.equal(r.result.isError, false);
  assert.equal(env.calls[0].method, "POST");
  assert.equal(env.calls[0].path, "/v1/shipping/dim-weight");
  assert.deepEqual(env.calls[0].body, { length: 50, width: 40, height: 30, weight: 5 });
  assert.equal(r.out.results.length, 5);
  const ups = r.out.results.find((x) => x.carrier_code === "ups");
  assert.equal(ups.dimensional_weight_kg, 12);
  assert.equal(ups.billable_weight_kg, 12);
  assert.equal(ups.rated_on, "dimensional_weight");
});

test("calculate_dim_weight forwards units and carrier selection", async () => {
  const env = makeEnv();
  const r = await call(env, "calculate_dim_weight", { length: 20, width: 16, height: 12, dimension_unit: "IN", weight: 10, weight_unit: "lb", carrier: ["ups", "usps"] });
  assert.equal(r.result.isError, false);
  assert.deepEqual(env.calls[0].body, { length: 20, width: 16, height: 12, dimension_unit: "in", weight: 10, weight_unit: "lb", carrier: ["ups", "usps"] });
  assert.deepEqual(r.out.results.map((x) => x.carrier_code).sort(), ["ups", "usps"]);
});

test("calculate_dim_weight accepts numeric strings and comma-separated carriers", async () => {
  const env = makeEnv();
  const r = await call(env, "calculate_dim_weight", { length: "50", width: "40", height: "30", carrier: "dhl, ems" });
  assert.equal(r.result.isError, false);
  assert.equal(env.calls[0].body.carrier, "dhl,ems");
  assert.equal(r.out.results.length, 2);
});

test("calculate_dim_weight requires all three dimensions", async () => {
  assertToolError(await call(makeEnv(), "calculate_dim_weight", { length: 10, width: 10 }), /'height' is required/);
});

test("calculate_dim_weight rejects non-positive or non-numeric dimensions", async () => {
  assertToolError(await call(makeEnv(), "calculate_dim_weight", { length: -1, width: 10, height: 10 }), /greater than 0/);
  assertToolError(await call(makeEnv(), "calculate_dim_weight", { length: "big", width: 10, height: 10 }), /must be a number/);
});

test("calculate_dim_weight rejects unknown units and carriers", async () => {
  assertToolError(await call(makeEnv(), "calculate_dim_weight", { length: 1, width: 1, height: 1, dimension_unit: "mm" }), /dimension_unit/);
  assertToolError(await call(makeEnv(), "calculate_dim_weight", { length: 1, width: 1, height: 1, weight_unit: "oz" }), /weight_unit/);
  assertToolError(await call(makeEnv(), "calculate_dim_weight", { length: 1, width: 1, height: 1, carrier: "amazon" }), /unknown carrier/);
});

// ---------------- lookup_customs_de_minimis ----------------

test("lookup_customs_de_minimis returns Korea thresholds", async () => {
  const env = makeEnv();
  const r = await call(env, "lookup_customs_de_minimis", { country: "KR" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.country_code, "KR");
  assert.equal(r.out.duty_de_minimis, 150);
  assert.equal(env.calls[0].path, "/v1/customs/de-minimis");
  assert.deepEqual(env.calls[0].query, { country: "KR" });
});

test("lookup_customs_de_minimis works for an EU member", async () => {
  const r = await call(makeEnv(), "lookup_customs_de_minimis", { destination: "de" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.country_code, "DE");
});

test("lookup_customs_de_minimis lists all countries with list_all", async () => {
  const env = makeEnv();
  const r = await call(env, "lookup_customs_de_minimis", { list_all: true });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.count, 57);
  assert.equal(env.calls[0].query.list, "true");
});

test("lookup_customs_de_minimis requires country unless listing", async () => {
  assertToolError(await call(makeEnv(), "lookup_customs_de_minimis", {}), /'country' is required/);
});

test("lookup_customs_de_minimis rejects non-boolean list_all", async () => {
  assertToolError(await call(makeEnv(), "lookup_customs_de_minimis", { list_all: "maybe" }), /must be a boolean/);
});

test("lookup_customs_de_minimis surfaces unknown country", async () => {
  assertToolError(await call(makeEnv(), "lookup_customs_de_minimis", { country: "ZZ" }), /No verified de minimis data/);
});

// ---------------- lookup_hs_chapter ----------------

test("lookup_hs_chapter returns chapter 85 with section", async () => {
  const env = makeEnv();
  const r = await call(env, "lookup_hs_chapter", { code: "85" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.chapter, "85");
  assert.equal(r.out.section, "XVI");
  assert.equal(env.calls[0].path, "/v1/customs/hs-chapter");
});

test("lookup_hs_chapter accepts a full HS code", async () => {
  const r = await call(makeEnv(), "lookup_hs_chapter", { code: "8517.12" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.chapter, "85");
});

test("lookup_hs_chapter searches by keyword", async () => {
  const env = makeEnv();
  const r = await call(env, "lookup_hs_chapter", { search: "footwear" });
  assert.equal(r.result.isError, false);
  assert.ok(r.out.count >= 1);
  assert.equal(r.out.chapters[0].chapter, "64");
  assert.equal(env.calls[0].query.search, "footwear");
});

test("lookup_hs_chapter lists all chapters when no args", async () => {
  const r = await call(makeEnv(), "lookup_hs_chapter", {});
  assert.equal(r.result.isError, false);
  assert.equal(r.out.count, 97);
});

test("lookup_hs_chapter rejects non-numeric code locally", async () => {
  const env = makeEnv();
  assertToolError(await call(env, "lookup_hs_chapter", { code: "electronics" }), /made of digits/);
  assert.equal(env.calls.length, 0);
});

test("lookup_hs_chapter surfaces reserved chapters 98/99", async () => {
  assertToolError(await call(makeEnv(), "lookup_hs_chapter", { code: "98" }), /reserved for national use/);
});

// ---------------- lookup_incoterm ----------------

test("lookup_incoterm returns DAP details", async () => {
  const env = makeEnv();
  const r = await call(env, "lookup_incoterm", { code: "dap" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.code, "DAP");
  assert.equal(r.out.name, "Delivered at Place");
  assert.equal(r.out.import_clearance, "buyer");
  assert.equal(env.calls[0].path, "/v1/incoterms");
  assert.equal(env.calls[0].query.code, "DAP");
});

test("lookup_incoterm lists all 11 rules", async () => {
  const r = await call(makeEnv(), "lookup_incoterm", {});
  assert.equal(r.result.isError, false);
  assert.equal(r.out.count, 11);
});

test("lookup_incoterm filters by sea mode", async () => {
  const r = await call(makeEnv(), "lookup_incoterm", { mode: "sea" });
  assert.equal(r.result.isError, false);
  assert.equal(r.out.count, 4);
});

test("lookup_incoterm rejects bad mode and bad code format", async () => {
  assertToolError(await call(makeEnv(), "lookup_incoterm", { mode: "air" }), /mode/);
  assertToolError(await call(makeEnv(), "lookup_incoterm", { code: "D1P" }), /3-letter/);
});

test("lookup_incoterm explains DAT replacement", async () => {
  assertToolError(await call(makeEnv(), "lookup_incoterm", { code: "DAT" }), /replaced by DPU/);
});

// ---------------- errors, upgrades, HTTP routes ----------------

test("unknown tool returns isError", async () => {
  assertToolError(await call(makeEnv(), "ship_everything", {}), /Unknown tool: ship_everything/);
});

test("missing tool name returns isError", async () => {
  const r = await rpc(makeEnv(), { jsonrpc: "2.0", id: 9, method: "tools/call", params: {} });
  assert.equal(r.body.result.isError, true);
  assert.match(r.body.result.content[0].text, /missing name/);
});

test("non-object arguments are rejected", async () => {
  assertToolError(await call(makeEnv(), "lookup_incoterm", ["DAP"]), /expected an object/);
});

test("unbound SHIPPING_API binding yields a clear tool error", async () => {
  assertToolError(await call(makeEnv({ unbound: true }), "lookup_incoterm", { code: "FOB" }), /not bound.*SHIPPING_API/);
});

test("upstream network failure is reported without leaking details", async () => {
  const env = makeEnv({ handler: () => { throw new Error("secret internal detail"); } });
  const r = await call(env, "lookup_incoterm", { code: "FOB" });
  assertToolError(r, /upstream unavailable/);
  assert.doesNotMatch(r.result.content[0].text, /secret internal detail/);
});

test("upstream non-JSON 500 is reported as tool error", async () => {
  const env = makeEnv({ handler: () => new Response("oops", { status: 500 }) });
  assertToolError(await call(env, "validate_postal_code", { postal_code: "06236", country: "KR" }), /HTTP 500/);
});

test("every successful tool result carries upgrade links to Gumroad kit and RapidAPI profile", async () => {
  const cases = [
    ["detect_carrier_tracking", { tracking_number: "1Z5R89390357567127" }],
    ["validate_postal_code", { postal_code: "06236", country: "KR" }],
    ["calculate_dim_weight", { length: 50, width: 40, height: 30 }],
    ["lookup_customs_de_minimis", { country: "KR" }],
    ["lookup_hs_chapter", { code: "85" }],
    ["lookup_incoterm", { code: "DAP" }],
  ];
  for (const [name, args] of cases) {
    const r = await call(makeEnv(), name, args);
    assert.equal(r.result.isError, false, name);
    assert.equal(r.out.upgrade_url, GUMROAD_KIT_URL, name);
    assert.equal(r.out.upgrade.rapidapi_provider_profile, RAPIDAPI_PROVIDER_URL, name);
  }
});

test("health reports ok when upstream is healthy", async () => {
  const res = await get("/health");
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.upstreams.shipping_logistics_api, "ok");
  assert.deepEqual(body.tools, EXPECTED);
  assert.equal(body.registry_name, REGISTRY_NAME);
});

test("health reports degraded when binding is missing", async () => {
  const body = await (await get("/health", "GET", makeEnv({ unbound: true }))).json();
  assert.equal(body.status, "degraded");
  assert.equal(body.upstreams.shipping_logistics_api, "unbound");
});

test("registry auth proof record is served as plain text", async () => {
  const res = await get("/.well-known/mcp-registry-auth");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/plain/);
  assert.equal(await res.text(), MCP_REGISTRY_AUTH_RECORD);
  assert.match(MCP_REGISTRY_AUTH_RECORD, /^v=MCPv1; k=ed25519; p=[A-Za-z0-9+/=]+\n$/);
});

test("server card advertises streamable-http remote and 6 tools", async () => {
  const body = await (await get("/.well-known/mcp/server-card.json")).json();
  assert.equal(body.name, REGISTRY_NAME);
  assert.deepEqual(body.remotes, [{ type: "streamable-http", url: BASE + "/mcp" }]);
  assert.deepEqual(body.tools, EXPECTED);
});

test("GET /mcp returns 405 with Allow header", async () => {
  const res = await get("/mcp");
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("Allow"), "POST, OPTIONS");
});

test("OPTIONS preflight returns 204 with CORS", async () => {
  const res = await get("/mcp", "OPTIONS");
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
});

test("landing page lists tools and trailing slash is normalized", async () => {
  const body = await (await get("/")).json();
  assert.equal(body.tools.length, 6);
  assert.equal(body.endpoints.mcp, BASE + "/mcp");
  const h = await get("/health/");
  assert.equal(h.status, 200);
});

test("unknown path returns 404", async () => {
  const res = await get("/nope");
  assert.equal(res.status, 404);
});
