# SM-AI — SocialAI Control Center Setup Guide

## 1. Architecture Overview
- **Database (`libraries/nestjs-libraries/src/database/prisma/schema.prisma`):**
  PostgreSQL 17 managed via Prisma (`IntegrationConnection`, `McpToolPermission`, `AiDraft`, `AiConversation`, `AiMessage`, `WorkflowExecution`, `ControlAuditLog`, plus core social publishing tables).
- **Backend (`apps/backend/src/services/control-center/` & `apps/backend/src/api/routes/`):**
  - `IntegrationManagerController` (JWT-authenticated, organization-isolated)
  - `IntegrationManagerCallbackController` (OAuth 2.0 PKCE callback `/integration-manager/n8n/oauth/callback` + API-key-authenticated n8n callback `/integration-manager/workflows/callback`)
  - `crypto.helper.ts` (AES-256-GCM encryption at rest, PKCE S256, HMAC-signed OAuth state)
  - `AiCommandCenterService` (Claude tool-calling loop with strict backend tool permission checks + Human Approval Center with edit-invalidates-approval enforcement)
- **Frontend (`apps/frontend/src/components/control-center/`):**
  - **Settings → Integrations:** Claude AI, n8n Cloud + OAuth PKCE, Facebook Login for Business, Publishing Engine status, MCP Tool Toggles, Activity Logs
  - **AI Command Center (`/ai-command-center`):** Claude chat, history, media attachments, MCP tool traces, Approval Center
  - **Workflow Monitor (`/workflows`):** Live n8n execution history, node progress, errors, retry actions

## 2. Environment Variables
Copy `.env.example` to `.env` and configure:
- `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`
- `FRONTEND_URL`, `NEXT_PUBLIC_BACKEND_URL`, `BACKEND_INTERNAL_URL`
- `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `FACEBOOK_LOGIN_CONFIG_ID`, `FACEBOOK_CALLBACK_URL`
- `PUBLIC_CALLBACK_URL` (optional HTTPS Cloudflare Tunnel / ngrok URL for external OAuth & n8n callbacks during local dev)

## 3. Running Locally
```powershell
pnpm install
pnpm run prisma-generate
pnpm run prisma-db-push
pnpm --filter ./apps/backend run dev
pnpm --filter ./apps/frontend run dev
```

## 4. Security Verification
```powershell
node apps/backend/src/services/control-center/control-center.security.test.ts
```
