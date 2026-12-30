# SMCC-AI Remote MCP Server — Claude Web Custom Connector Guide

## 1. Endpoint & Transport
- **Local Streamable HTTP Endpoint:** `http://localhost:4007/mcp`
- **Public HTTPS Endpoint (Development Tunnel):** `https://<your-tunnel-domain>.trycloudflare.com/mcp`
- **Protocol:** Model Context Protocol (MCP) — **Streamable HTTP** (`@modelcontextprotocol/sdk` `1.32.2`)
- **Authentication:** `Authorization: Bearer <MCP_AUTH_TOKEN>` (or `x-api-key: <MCP_AUTH_TOKEN>`), configured in `.env`.

## 2. Exposed Tools (Strict Human-Approval Boundary)
| Tool | Permission | Description |
| :--- | :--- | :--- |
| `list_social_accounts` | Read | Lists connected social channels (sanitized; never returns tokens) |
| `get_account_status` | Read | Checks healthy, disconnected, and disabled accounts |
| `get_scheduled_posts` | Read | Returns scheduled posts and pending AI drafts |
| `get_workflow_executions` | Read | Returns live n8n workflow runs, node progress, and error messages |
| `create_post_draft` | Draft | Creates a new draft in `AiDraft` (never publishes) |
| `submit_post_for_approval` | Controlled | Validates and submits a draft for human approval (requires `confirmed: true`) |
| `get_analytics` | Read | Returns publishing counts and pipeline metrics |

> **Security:** Direct publishing and approval tools are intentionally excluded. Every call is authenticated, organization-scoped, Zod-validated, and logged in PostgreSQL (`ControlAuditLog`).

## 3. Starting the Public HTTPS Development Tunnel
```powershell
cloudflared tunnel --url http://localhost:4007 --no-autoupdate
```
Copy the `https://<random>.trycloudflare.com` URL printed by `cloudflared` and append `/mcp`.

## 4. Connecting to Claude Web (`claude.ai`) as a Custom Connector
1. Open **https://claude.ai** → click your profile icon → **Settings** → **Connectors** *(or **Integrations**)*.
2. Click **Add custom connector**.
3. Enter:
   - **Name:** `SMCC-AI Control Center`
   - **Remote MCP server URL:** `https://<your-tunnel-domain>.trycloudflare.com/mcp`
   - **Authentication / Headers:** Add header `Authorization: Bearer <MCP_AUTH_TOKEN>` *(copy `MCP_AUTH_TOKEN` from `D:\Postiz App\postiz-app\.env`)*.
4. Click **Add** and verify Claude discovers the **7 tools**.
5. Start a new chat in Claude Web and try:
   - *"List my connected social accounts and check their health."*
   - *"Show recent n8n workflow executions."*
   - *"Create a draft post for our new jewellery collection and ask me before submitting it for approval."*

## 5. Running the Automated MCP Connection Test
```powershell
node "D:\Postiz App\postiz-app\apps\backend\src\services\control-center\remote-mcp.test.mjs"
```
To test through your public HTTPS tunnel URL:
```powershell
$env:MCP_TEST_URL = "https://<your-tunnel-domain>.trycloudflare.com/mcp"
node "D:\Postiz App\postiz-app\apps\backend\src\services\control-center\remote-mcp.test.mjs"
```
