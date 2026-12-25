// Shipping, Carrier Tracking, Postal Code, Dimensional Weight & Customs — Remote MCP Server
// Streamable HTTP (JSON-RPC 2.0). Calls the live shipping-logistics-api Worker through a service binding:
//   SHIPPING_API -> shipping-logistics-api
//     GET  /v1/carrier/detect        GET /v1/postal/validate      POST /v1/shipping/dim-weight
//     GET  /v1/customs/de-minimis    GET /v1/customs/hs-chapter   GET  /v1/incoterms

export const SERVICE_NAME = "shipping-logistics-mcp";
export const SERVICE_VERSION = "1.0.0";
export const SERVICE_TITLE = "Shipping, Tracking, Postal Codes & Customs";
export const REGISTRY_NAME = "dev.workers.minjae-nova.shipping-logistics-mcp/shipping-logistics";
export const PUBLIC_BASE = "https://shipping-logistics-mcp.minjae-nova.workers.dev";
export const GITHUB_URL = "https://github.com/matkang/shipping-logistics-mcp";
export const RAPIDAPI_PROVIDER_URL = "https://rapidapi.com/user/minjaenova";
export const GUMROAD_KIT_URL = "https://vortex4844.gumroad.com";

// Public key proof record for Official MCP Registry HTTP authentication (public key only).
export const MCP_REGISTRY_AUTH_RECORD = "v=MCPv1; k=ed25519; p=8d/RRhzCNnBCcQCTHkc9OGlrx4t2WPIIEPxlRbUJRYM=\n";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Accept",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

export function upgradeLinks() {
  return {
    message:
      "This MCP server is for interactive shipping, tracking and customs checks by AI agents. For bulk offline datasets (VAT/GST, IBAN, holidays, currencies) see the Global Commerce & Fintech Compliance Data Kit; for high-volume production REST access see the RapidAPI listings.",
    upgrade_url: GUMROAD_KIT_URL,
    commerce_data_kit: GUMROAD_KIT_URL,
    provider_profile: RAPIDAPI_PROVIDER_URL,
    rapidapi_provider_profile: RAPIDAPI_PROVIDER_URL,
  };
}

function withUpgrade(tool, data) {
  return { tool, ...data, upgrade_url: GUMROAD_KIT_URL, upgrade: upgradeLinks() };
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS_HEADERS, ...extraHeaders },
  });
}

function rpcError(id, code, message, status = 200) {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, status);
}

export class ToolError extends Error {
  constructor(message) {
    super(message);
    this.name = "ToolError";
  }
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

export const MCP_TOOLS = [
  {
    name: "detect_carrier_tracking",
    title: "Detect carrier from a tracking number",
    description:
      "Identify the likely parcel carrier (UPS 1Z, UPU S10 international postal, FedEx, USPS, DHL and Korean domestic carriers) from a tracking number's format and check digits. Returns ranked candidates with confidence, checksum validity, service hints, decoded details and the carrier's tracking URL. Format-based only: it does not confirm that a shipment exists.",
    inputSchema: {
      type: "object",
      properties: {
        tracking_number: { type: "string", minLength: 1, maxLength: 64, description: "Tracking number, e.g. 1Z5R89390357567127 or RR123456789KR. Spaces are ignored. Aliases: tracking, number." },
      },
      required: ["tracking_number"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "validate_postal_code",
    title: "Validate a postal / ZIP code",
    description:
      "Validate and normalize a postal code against the official format of 180+ countries (e.g. US ZIP/ZIP+4, UK postcodes, Canadian A1A 1A1, Korean 5-digit codes, Japanese 123-4567). Returns validity, the normalized form, format examples and region hints where known (US state, Korean region, Japanese prefecture, etc.).",
    inputSchema: {
      type: "object",
      properties: {
        postal_code: { type: "string", minLength: 1, maxLength: 20, description: "Postal / ZIP code to validate, e.g. 06236, SW1A 1AA, 90210-1234. Aliases: code, zip." },
        country: { type: "string", minLength: 2, maxLength: 3, description: "ISO 3166-1 alpha-2 country code, e.g. KR, US, GB. 'UK' is accepted for GB. Aliases: country_code." },
      },
      required: ["postal_code", "country"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "calculate_dim_weight",
    title: "Calculate dimensional (volumetric) and billable weight",
    description:
      "Calculate dimensional weight, billable weight, volume, girth and oversize flags for a parcel across UPS, FedEx, DHL Express, USPS and EMS (divisors: 5000 cm³/kg for UPS/FedEx/DHL, 6000 for USPS/EMS). Accepts cm or in dimensions and kg or lb weight. Use it to estimate which weight a carrier will charge before quoting shipping.",
    inputSchema: {
      type: "object",
      properties: {
        length: { type: "number", exclusiveMinimum: 0, maximum: 100000, description: "Longest or first side of the parcel." },
        width: { type: "number", exclusiveMinimum: 0, maximum: 100000, description: "Second side of the parcel." },
        height: { type: "number", exclusiveMinimum: 0, maximum: 100000, description: "Third side of the parcel." },
        dimension_unit: { type: "string", enum: ["cm", "in"], default: "cm", description: "Unit of length, width and height. Default cm." },
        weight: { type: "number", exclusiveMinimum: 0, maximum: 100000, description: "Actual (scale) weight, optional. Alias: actual_weight." },
        weight_unit: { type: "string", enum: ["kg", "lb"], default: "kg", description: "Unit of weight. Default kg." },
        carrier: {
          description: "Carrier code (ups, fedex, dhl, usps, ems), 'all', a comma-separated list, or an array of codes. Default all.",
          anyOf: [{ type: "string" }, { type: "array", items: { type: "string", enum: ["ups", "fedex", "dhl", "usps", "ems"] } }],
        },
      },
      required: ["length", "width", "height"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "lookup_customs_de_minimis",
    title: "Look up customs duty / tax de minimis thresholds",
    description:
      "Look up the customs duty and import-tax de minimis thresholds for a destination country (57 countries incl. all EU members), with currency, the rule text, sources and the 2026 status (e.g. EU €150 duty threshold and the new €3 per-item rule, US $800 de minimis suspension, Korea USD 150 list clearance). Set list_all to true to get every supported country. Thresholds change often; confirm with the destination customs authority.",
    inputSchema: {
      type: "object",
      properties: {
        country: { type: "string", minLength: 2, maxLength: 3, description: "Destination ISO 3166-1 alpha-2 country code, e.g. KR, DE, US. Required unless list_all is true. Aliases: country_code, destination." },
        list_all: { type: "boolean", default: false, description: "If true, return the summary table of all supported countries. Alias: list." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "lookup_hs_chapter",
    title: "Look up Harmonized System (HS) chapters",
    description:
      "Look up HS (WCO Harmonized System 2022) chapters 01-97 for customs declarations: pass a 2-digit chapter or a longer HS code (first two digits are used) to get the chapter title and its HS section, search by keyword (e.g. 'footwear', 'electrical'), or omit both to list all chapters. Chapters 98-99 are reserved for national use.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", minLength: 1, maxLength: 20, description: "HS chapter (e.g. 85 or 8) or full HS code (e.g. 8517.12). Alias: chapter." },
        search: { type: "string", minLength: 1, maxLength: 80, description: "Keyword search across chapter and section titles, e.g. footwear. Alias: q." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "lookup_incoterm",
    title: "Look up Incoterms 2020 rules",
    description:
      "Explain an Incoterms 2020 rule (EXW, FCA, CPT, CIP, DAP, DPU, DDP, FAS, FOB, CFR, CIF): where risk transfers, who handles export and import clearance, who pays main carriage, insurance obligations, and seller/buyer obligations. Omit the code to list all 11 rules, optionally filtered by transport mode. DAT (Incoterms 2010) is flagged as replaced by DPU.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", minLength: 3, maxLength: 3, description: "3-letter Incoterms rule, e.g. DAP. Omit or use ALL to list rules. Alias: incoterm." },
        mode: { type: "string", enum: ["any", "sea_inland_waterway", "sea"], description: "Filter listed rules by transport mode (only used when listing)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

// ---------------------------------------------------------------------------
// Argument helpers
// ---------------------------------------------------------------------------

function asObject(args) {
  if (args == null) return {};
  if (typeof args !== "object" || Array.isArray(args)) throw new ToolError("Invalid arguments: expected an object.");
  return args;
}

function pick(args, keys) {
  for (const k of keys) {
    if (args[k] != null && args[k] !== "") return args[k];
  }
  return undefined;
}

function optString(args, keys, label, maxLen = 300) {
  const v = pick(args, keys);
  if (v === undefined) return undefined;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") throw new ToolError("Invalid arguments: '" + label + "' must be a string.");
  const s = v.trim();
  if (!s) return undefined;
  if (s.length > maxLen) throw new ToolError("Invalid arguments: '" + label + "' is too long (max " + maxLen + " characters).");
  return s;
}

function reqString(args, keys, label, maxLen = 300) {
  const s = optString(args, keys, label, maxLen);
  if (s === undefined) throw new ToolError("Invalid arguments: '" + label + "' is required and must be a non-empty string.");
  return s;
}

function optBool(args, keys, fallback) {
  const v = pick(args, keys);
  if (v === undefined) return fallback;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "true" || s === "1") return true;
    if (s === "false" || s === "0") return false;
  }
  throw new ToolError("Invalid arguments: '" + keys[0] + "' must be a boolean.");
}

function reqNumber(args, keys, label) {
  const v = pick(args, keys);
  if (v === undefined) throw new ToolError("Invalid arguments: '" + label + "' is required and must be a positive number.");
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new ToolError("Invalid arguments: '" + label + "' must be a number.");
  if (n <= 0 || n > 100000) throw new ToolError("Invalid arguments: '" + label + "' must be greater than 0 and no greater than 100000.");
  return n;
}

function optNumber(args, keys, label) {
  const v = pick(args, keys);
  if (v === undefined) return undefined;
  return reqNumber(args, keys, label);
}

function optEnum(args, keys, label, allowed) {
  const v = optString(args, keys, label, 40);
  if (v === undefined) return undefined;
  const s = v.toLowerCase();
  if (!allowed.includes(s)) throw new ToolError("Invalid arguments: '" + label + "' must be one of " + allowed.join(", ") + ".");
  return s;
}

function qs(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? "?" + s : "";
}

// ---------------------------------------------------------------------------
// Upstream calls
// ---------------------------------------------------------------------------

const UPSTREAM = { binding: "SHIPPING_API", host: "shipping-logistics-api", label: "Shipping logistics API" };

function upstreamDetail(body, status) {
  if (!body || typeof body !== "object") return "HTTP " + status;
  if (body.error && typeof body.error === "object") return body.error.message || body.error.code || "HTTP " + status;
  if (typeof body.error === "string") return body.message || body.error;
  if (typeof body.message === "string") return body.message;
  return "HTTP " + status;
}

async function callUpstream(env, path, jsonBody) {
  const svc = env && env[UPSTREAM.binding];
  if (!svc || typeof svc.fetch !== "function") {
    throw new ToolError(UPSTREAM.label + " is not bound. Expected service binding " + UPSTREAM.binding + ".");
  }
  let response;
  try {
    const init = {
      method: jsonBody ? "POST" : "GET",
      headers: { Accept: "application/json", "User-Agent": "shipping-logistics-mcp/1.0" },
    };
    if (jsonBody) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(jsonBody);
    }
    response = await svc.fetch(new Request("https://" + UPSTREAM.host + path, init));
  } catch {
    throw new ToolError(UPSTREAM.label + " request failed: upstream unavailable.");
  }
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok || (body && body.success === false)) {
    throw new ToolError(UPSTREAM.label + " request failed: " + upstreamDetail(body, response.status));
  }
  if (!body || typeof body !== "object") throw new ToolError(UPSTREAM.label + " returned an empty or invalid response.");
  if (!body.data || typeof body.data !== "object") throw new ToolError(UPSTREAM.label + " returned an unexpected response shape.");
  return body.data;
}

// ---------------------------------------------------------------------------
// Tool implementations
// ---------------------------------------------------------------------------

async function detectCarrierTracking(env, args) {
  const tracking = reqString(args, ["tracking_number", "tracking", "number"], "tracking_number", 64);
  if (!/[A-Za-z0-9]/.test(tracking)) throw new ToolError("Invalid arguments: 'tracking_number' must contain letters or digits.");
  const data = await callUpstream(env, "/v1/carrier/detect" + qs({ tracking }));
  return withUpgrade("detect_carrier_tracking", data);
}

async function validatePostalCode(env, args) {
  const code = reqString(args, ["postal_code", "code", "zip"], "postal_code", 20);
  let country = reqString(args, ["country", "country_code"], "country", 3).toUpperCase();
  if (country === "UK") country = "GB";
  if (!/^[A-Z]{2}$/.test(country)) throw new ToolError("Invalid arguments: 'country' must be an ISO 3166-1 alpha-2 code, e.g. US, KR, GB.");
  const data = await callUpstream(env, "/v1/postal/validate" + qs({ code, country }));
  return withUpgrade("validate_postal_code", data);
}

const DIM_CARRIERS = ["ups", "fedex", "dhl", "usps", "ems"];

function normalizeDimCarrier(v) {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    if (!v.length) return undefined;
    const list = v.map((c) => {
      if (typeof c !== "string") throw new ToolError("Invalid arguments: 'carrier' array items must be strings.");
      return c.trim().toLowerCase();
    });
    for (const c of list) if (!DIM_CARRIERS.includes(c)) throw new ToolError("Invalid arguments: unknown carrier '" + c + "'. Use ups, fedex, dhl, usps, ems, or all.");
    return list;
  }
  if (typeof v !== "string") throw new ToolError("Invalid arguments: 'carrier' must be a string or an array of strings.");
  const list = v.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (!list.length || (list.length === 1 && list[0] === "all")) return "all";
  for (const c of list) if (!DIM_CARRIERS.includes(c)) throw new ToolError("Invalid arguments: unknown carrier '" + c + "'. Use ups, fedex, dhl, usps, ems, or all.");
  return list.join(",");
}

async function calculateDimWeight(env, args) {
  const body = {
    length: reqNumber(args, ["length"], "length"),
    width: reqNumber(args, ["width"], "width"),
    height: reqNumber(args, ["height"], "height"),
  };
  const du = optEnum(args, ["dimension_unit", "dim_unit"], "dimension_unit", ["cm", "in"]);
  if (du) body.dimension_unit = du;
  const w = optNumber(args, ["weight", "actual_weight"], "weight");
  if (w !== undefined) body.weight = w;
  const wu = optEnum(args, ["weight_unit"], "weight_unit", ["kg", "lb"]);
  if (wu) body.weight_unit = wu;
  const carrier = normalizeDimCarrier(pick(args, ["carrier", "carriers"]));
  if (carrier !== undefined) body.carrier = carrier;
  const data = await callUpstream(env, "/v1/shipping/dim-weight", body);
  return withUpgrade("calculate_dim_weight", data);
}

async function lookupCustomsDeMinimis(env, args) {
  const listAll = optBool(args, ["list_all", "list"], false);
  let country = optString(args, ["country", "country_code", "destination"], "country", 3);
  if (!listAll && country === undefined) throw new ToolError("Invalid arguments: 'country' is required (ISO 3166-1 alpha-2), or set list_all to true.");
  if (country !== undefined) {
    country = country.toUpperCase();
    if (country === "UK") country = "GB";
    if (!/^[A-Z]{2}$/.test(country)) throw new ToolError("Invalid arguments: 'country' must be an ISO 3166-1 alpha-2 code, e.g. KR, DE, US.");
  }
  const data = await callUpstream(env, "/v1/customs/de-minimis" + (listAll ? qs({ list: "true" }) : qs({ country })));
  return withUpgrade("lookup_customs_de_minimis", data);
}

async function lookupHsChapter(env, args) {
  const code = optString(args, ["code", "chapter"], "code", 20);
  const search = optString(args, ["search", "q"], "search", 80);
  if (code !== undefined && !/^[\d\s.]+$/.test(code)) throw new ToolError("Invalid arguments: 'code' must be an HS chapter or HS code made of digits, e.g. 85 or 8517.12.");
  const data = await callUpstream(env, "/v1/customs/hs-chapter" + qs({ code, search: code === undefined ? search : undefined }));
  return withUpgrade("lookup_hs_chapter", data);
}

async function lookupIncoterm(env, args) {
  const code = optString(args, ["code", "incoterm"], "code", 3);
  if (code !== undefined && !/^[A-Za-z]{3}$/.test(code)) throw new ToolError("Invalid arguments: 'code' must be a 3-letter Incoterms rule, e.g. DAP.");
  const mode = optEnum(args, ["mode"], "mode", ["any", "sea_inland_waterway", "sea"]);
  const data = await callUpstream(env, "/v1/incoterms" + qs({ code: code ? code.toUpperCase() : undefined, mode }));
  return withUpgrade("lookup_incoterm", data);
}

export async function handleToolCall(env, name, rawArgs) {
  const args = asObject(rawArgs);
  if (name === "detect_carrier_tracking") return detectCarrierTracking(env, args);
  if (name === "validate_postal_code") return validatePostalCode(env, args);
  if (name === "calculate_dim_weight") return calculateDimWeight(env, args);
  if (name === "lookup_customs_de_minimis") return lookupCustomsDeMinimis(env, args);
  if (name === "lookup_hs_chapter") return lookupHsChapter(env, args);
  if (name === "lookup_incoterm") return lookupIncoterm(env, args);
  throw new ToolError("Unknown tool: " + (name || "(missing name)"));
}

// ---------------------------------------------------------------------------
// HTTP + JSON-RPC
// ---------------------------------------------------------------------------

function landingBody() {
  return {
    name: "Shipping, Carrier Tracking, Postal Code, Dimensional Weight & Customs MCP",
    registry_name: REGISTRY_NAME,
    version: SERVICE_VERSION,
    transport: "streamable-http",
    protocol: "JSON-RPC 2.0",
    description:
      "Remote MCP server for e-commerce, 3PL and supply-chain AI agents. Detect parcel carriers from tracking numbers, validate postal codes in 180+ countries, calculate dimensional and billable weight, and look up customs de minimis thresholds, HS chapters and Incoterms 2020 rules.",
    endpoints: {
      mcp: PUBLIC_BASE + "/mcp",
      health: PUBLIC_BASE + "/health",
      server_card: PUBLIC_BASE + "/.well-known/mcp/server-card.json",
      registry_auth: PUBLIC_BASE + "/.well-known/mcp-registry-auth",
    },
    methods: ["initialize", "notifications/initialized", "ping", "tools/list", "tools/call"],
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    related: { upgrade_url: GUMROAD_KIT_URL, commerce_data_kit: GUMROAD_KIT_URL, rapidapi_provider_profile: RAPIDAPI_PROVIDER_URL },
    repository: GITHUB_URL,
    client_config: {
      cursor: { mcpServers: { "shipping-logistics": { url: PUBLIC_BASE + "/mcp" } } },
      note: "Point any Streamable HTTP MCP client at " + PUBLIC_BASE + "/mcp",
    },
  };
}

function serverCard() {
  return {
    name: REGISTRY_NAME,
    title: SERVICE_TITLE,
    description:
      "Shipping tools for e-commerce, 3PL and supply-chain AI agents: carrier detection from tracking numbers, postal code validation, dimensional/billable weight, customs de minimis thresholds, HS chapters and Incoterms 2020.",
    version: SERVICE_VERSION,
    websiteUrl: RAPIDAPI_PROVIDER_URL,
    repository: { url: GITHUB_URL, source: "github" },
    remotes: [{ type: "streamable-http", url: PUBLIC_BASE + "/mcp" }],
    tools: MCP_TOOLS.map((t) => t.name),
  };
}

async function upstreamHealth(env) {
  const svc = env && env[UPSTREAM.binding];
  if (!svc || typeof svc.fetch !== "function") return "unbound";
  try {
    const res = await svc.fetch(new Request("https://" + UPSTREAM.host + "/health", { method: "GET" }));
    return res.ok ? "ok" : "error";
  } catch {
    return "error";
  }
}

const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

async function handleOneRpc(body, env) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { status: 400, payload: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } } };
  }
  const id = body.id ?? null;
  const method = typeof body.method === "string" ? body.method : "";

  if (method.startsWith("notifications/")) return { status: 202, payload: null };

  if (body.jsonrpc && body.jsonrpc !== "2.0") {
    return { status: 200, payload: { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request: jsonrpc must be 2.0" } } };
  }

  if (method === "initialize") {
    const requested = body.params && typeof body.params.protocolVersion === "string" ? body.params.protocolVersion : "2025-03-26";
    const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0];
    return {
      status: 200,
      payload: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVICE_NAME, version: SERVICE_VERSION, title: SERVICE_TITLE },
          instructions:
            "Use detect_carrier_tracking to identify a parcel carrier, validate_postal_code to check addresses, calculate_dim_weight for billable weight, lookup_customs_de_minimis for duty/tax thresholds, lookup_hs_chapter for HS classification chapters, and lookup_incoterm for Incoterms 2020 responsibilities. Bulk datasets: " +
            GUMROAD_KIT_URL +
            ". Production REST APIs: " +
            RAPIDAPI_PROVIDER_URL,
        },
      },
    };
  }

  if (method === "ping") return { status: 200, payload: { jsonrpc: "2.0", id, result: {} } };
  if (method === "tools/list") return { status: 200, payload: { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } } };

  if (method === "tools/call") {
    const params = body.params && typeof body.params === "object" ? body.params : {};
    const toolName = typeof params.name === "string" ? params.name : "";
    try {
      const output = await handleToolCall(env, toolName, params.arguments);
      return {
        status: 200,
        payload: {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(output, null, 2) }], structuredContent: output, isError: false },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { status: 200, payload: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: msg }], isError: true } } };
    }
  }

  return { status: 200, payload: { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found: " + method } } };
}

async function handleMcpRequest(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON", 400);
  }

  if (Array.isArray(body)) {
    if (body.length === 0) return rpcError(null, -32600, "Invalid Request", 400);
    const responses = [];
    let sawNotificationOnly = true;
    for (const item of body) {
      const one = await handleOneRpc(item, env);
      if (one.payload != null) {
        sawNotificationOnly = false;
        responses.push(one.payload);
      }
    }
    if (sawNotificationOnly) return new Response(null, { status: 202, headers: CORS_HEADERS });
    return jsonResponse(responses);
  }

  const one = await handleOneRpc(body, env);
  if (one.payload == null) return new Response(null, { status: 202, headers: CORS_HEADERS });
  return jsonResponse(one.payload, one.status);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/.well-known/mcp-registry-auth") {
      return new Response(MCP_REGISTRY_AUTH_RECORD, {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...CORS_HEADERS },
      });
    }

    if (pathname === "/.well-known/mcp/server-card.json" || pathname === "/.well-known/mcp.json") return jsonResponse(serverCard());

    if (pathname === "/health") {
      const ship = await upstreamHealth(env);
      return jsonResponse({
        status: ship === "ok" ? "ok" : "degraded",
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        transport: "streamable-http",
        registry_name: REGISTRY_NAME,
        tools: MCP_TOOLS.map((t) => t.name),
        upstreams: { shipping_logistics_api: ship },
      });
    }

    if (pathname === "/mcp") {
      if (request.method === "POST") return handleMcpRequest(request, env);
      return jsonResponse(
        {
          service: SERVICE_NAME,
          transport: "streamable-http",
          message: "Send JSON-RPC 2.0 POST requests to /mcp (methods: initialize, tools/list, tools/call, ping).",
        },
        405,
        { Allow: "POST, OPTIONS" }
      );
    }

    if (pathname === "/") return jsonResponse(landingBody());
    return jsonResponse({ error: "Not found", path: pathname }, 404);
  },
};
