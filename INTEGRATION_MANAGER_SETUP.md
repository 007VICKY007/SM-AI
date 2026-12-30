# SocialAI Control Center — Integration Manager, Claude MCP & n8n Setup

## 1. Architecture Overview (Inside `gitroomhq/postiz-app`)
- **Database (`libraries/nestjs-libraries/src/database/prisma/schema.prisma`):**
  Added 7 organization-scoped models (`IntegrationConnection`, `McpToolPermission`, `AiDraft`, `AiConversation`, `AiMessage`, `WorkflowExecution`, `ControlAuditLog`).
- **Backend (`apps/backend/src/services/control-center/` & `apps/backend/src/api/routes/`):**
  - `IntegrationManagerController` (JWT-authenticated via `AuthMiddleware`, org-isolated via `@GetOrgFromRequest()`)
  - `IntegrationManagerCallbackController` (OAuth 2.0 PKCE callback `/integration-manager/n8n/oauth/callback` + API-key-authenticated n8n execution callback `/integration-manager/workflows/callback`)
  - `crypto.helper.ts` (AES-256-GCM encryption at rest for Anthropic API keys, n8n tokens, and remote MCP tokens; HMAC-signed OAuth state + PKCE S256)
  - `AiCommandCenterService` (Anthropic `/v1/messages` tool-calling loop with strict backend tool permission enforcement + Human Approval Center with edit-invalidates-approval protection)
- **Frontend (`apps/frontend/src/components/control-center/`):**
  - **Settings → Integrations** (`settings.component.tsx`): `IntegrationManagerComponent` (Claude AI, n8n Cloud + OAuth PKCE, Postiz API, MCP Tool Toggles, Activity Logs)
  - **AI Command Center** (`/ai-command-center`, added to `top.menu.tsx`): Claude chat, conversation history, media attachments, MCP tool execution chips, and Approval Center
  - **Workflow Monitor** (`/workflows`, added to `top.menu.tsx`): live n8n execution history, node progress, errors, and permitted retry actions

## 2. Environment Variables (Development vs Production)
Copy `.env.example` to `.env` in `D:\Postiz App\postiz-app` and configure:
- `DATABASE_URL` — PostgreSQL connection string
- `REDIS_URL` — Redis connection string
- `JWT_SECRET` — Long random secret
- `ENCRYPTION_KEY` — 32-byte key (`openssl rand -base64 32`) for AES-256-GCM token encryption
- `FRONTEND_URL="http://localhost:3000"` (dev) or your HTTPS domain (prod)
- `NEXT_PUBLIC_BACKEND_URL="http://localhost:4000"` (dev) or your HTTPS API URL (prod)
- `PUBLIC_CALLBACK_URL="https://your-tunnel.trycloudflare.com"` (for external OAuth / n8n Cloud callbacks during local development via Cloudflare Tunnel or ngrok)

## 3. Running Locally from Source
```powershell
Set-Location "D:\Postiz App\postiz-app"
pnpm install
pnpm run prisma-generate
pnpm run prisma-db-push
pnpm run dev-backend
```

## 4. Connecting Services in the Browser
1. Open **Settings → Integrations**.
2. **Claude AI:** Enter your Anthropic API key (`sk-ant-...`), select a model, and click **Save & Test Claude**. Toggle individual MCP tools on/off below the card.
3. **n8n Cloud:** Enter your n8n Cloud Base URL and API Key (or configure OAuth 2.0 PKCE client credentials and click **Connect via Browser OAuth (PKCE)**), then click **Test & Discover Workflows**.
4. **n8n Execution Callbacks:** In n8n Cloud, add an HTTP Request node posting execution updates to:
   `POST <PUBLIC_CALLBACK_URL>/integration-manager/workflows/callback`
   with header `x-api-key: <your Postiz Organization API Key>`.
5. Open **AI Command Center** in the sidebar to chat with Claude, inspect accounts/schedules, prepare drafts, and review/approve posts in the **Approval Center**.
