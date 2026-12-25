# Shipping, Carrier Tracking, Postal Code, Dimensional Weight & Customs MCP Server

Remote [Model Context Protocol](https://modelcontextprotocol.io) server for e-commerce, 3PL, fulfillment and supply-chain AI agents: detect the carrier behind a tracking number, validate postal codes in 180+ countries, calculate dimensional and billable weight, and look up customs de minimis thresholds, Harmonized System (HS) chapters and Incoterms 2020 rules.

- **Live MCP endpoint:** https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp
- **Health:** https://shipping-logistics-mcp.minjae-nova.workers.dev/health
- **Official MCP Registry:** `dev.workers.minjae-nova.shipping-logistics-mcp/shipping-logistics`
- **Transport:** Streamable HTTP, JSON-RPC 2.0

The Worker calls one backend Worker through a Cloudflare service binding:

| Binding | Service | Used for |
| --- | --- | --- |
| `SHIPPING_API` | `shipping-logistics-api` | `GET /v1/carrier/detect`, `GET /v1/postal/validate`, `POST /v1/shipping/dim-weight`, `GET /v1/customs/de-minimis`, `GET /v1/customs/hs-chapter`, `GET /v1/incoterms` |

## Tools

| Tool | What it does |
| --- | --- |
| `detect_carrier_tracking` | Identify the likely carrier (UPS 1Z, UPU S10, FedEx, USPS, DHL, Korean domestic carriers) from a tracking number's format and check digits, with confidence, checksum validity and the carrier tracking URL. Format-based only; it does not confirm a shipment exists. |
| `validate_postal_code` | Validate and normalize a postal / ZIP code for 180+ countries, with format examples and region hints where known. |
| `calculate_dim_weight` | Dimensional weight, billable weight, volume, girth and oversize flags for UPS, FedEx, DHL Express, USPS and EMS. Accepts cm/in and kg/lb. |
| `lookup_customs_de_minimis` | Duty and import-tax de minimis thresholds for 57 destination countries (incl. all EU members), with rules, sources and 2026 status. `list_all` returns the full table. |
| `lookup_hs_chapter` | HS 2022 chapters 01-97: look up by chapter or full HS code, search by keyword, or list all chapters with their sections. |
| `lookup_incoterm` | Incoterms 2020 rules (EXW ... DDP, FAS ... CIF): risk transfer, export/import clearance, carriage, insurance and party obligations. |

Every tool result includes structured JSON (`structuredContent`) plus a subtle `upgrade_url` pointing to the [Global Commerce & Fintech Compliance Data Kit](https://vortex4844.gumroad.com) and the [RapidAPI provider profile](https://rapidapi.com/user/minjaenova).

Thresholds, carrier rules and customs data are informational and change frequently; confirm with the carrier or destination customs authority before shipping.

## Client setup

### Cursor

```json
{
  "mcpServers": {
    "shipping-logistics": {
      "url": "https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp"
    }
  }
}
```

### Claude Desktop

Claude Desktop can reach a remote Streamable HTTP server through `mcp-remote`:

```json
{
  "mcpServers": {
    "shipping-logistics": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp"]
    }
  }
}
```

### Windsurf

```json
{
  "mcpServers": {
    "shipping-logistics": {
      "serverUrl": "https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp"
    }
  }
}
```

### VS Code

Add to `.vscode/mcp.json` (or run **MCP: Add Server** and choose HTTP):

```json
{
  "servers": {
    "shipping-logistics": {
      "type": "http",
      "url": "https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp"
    }
  }
}
```

### Cline

```json
{
  "mcpServers": {
    "shipping-logistics": {
      "url": "https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp",
      "type": "streamableHttp"
    }
  }
}
```

## Examples

```bash
curl -sS https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"detect_carrier_tracking","arguments":{"tracking_number":"1Z5R89390357567127"}}}'
```

```bash
curl -sS https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"calculate_dim_weight","arguments":{"length":50,"width":40,"height":30,"weight":5}}}'
```

```bash
curl -sS https://shipping-logistics-mcp.minjae-nova.workers.dev/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lookup_customs_de_minimis","arguments":{"country":"KR"}}}'
```

## Related products

| Product | Where |
| --- | --- |
| Global Commerce & Fintech Compliance Data Kit (Gumroad) | [vortex4844.gumroad.com](https://vortex4844.gumroad.com) |
| RapidAPI provider profile | [rapidapi.com/user/minjaenova](https://rapidapi.com/user/minjaenova) |

## Protocol

JSON-RPC 2.0 over Streamable HTTP on `POST /mcp`.

Supported methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call` (single or batch).

Other endpoints:

- `GET /health` (reports the backend binding)
- `GET /` landing JSON
- `GET /.well-known/mcp/server-card.json`
- `GET /.well-known/mcp-registry-auth`

## Development

```bash
npm test
```

The unit tests replay recorded responses from the real `shipping-logistics-api` handler (`tests/upstream-fixtures.json`) through a mocked service binding.

## License

MIT
