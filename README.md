# SM-AI (SMCC-AI) — Social Media Control Center

**SM-AI (SMCC-AI)** is a self-hosted, light-mode AI Social Media Automation Control Center. It combines multi-platform social scheduling, **Claude AI Command Center**, a secure **Remote MCP Server** for Claude Web, **n8n Cloud Workflow Monitoring**, **Meta Facebook Login for Business**, **3-Role Access Control (`OWNER`, `ADMIN`, `USER`)**, and **Human-in-the-Loop Approvals** in one unified application.

---

## Table of Contents
1. [What's Inside (Features Overview)](#1-whats-inside-features-overview)
2. [System Architecture](#2-system-architecture)
3. [User Roles & Permissions](#3-user-roles--permissions)
4. [Database & Schema Overview](#4-database--schema-overview)
5. [Quick Start — Run Locally (Step by Step)](#5-quick-start--run-locally-step-by-step)
6. [Connecting Claude AI (In-App Chat)](#6-connecting-claude-ai-in-app-chat)
7. [Connecting Claude Web via Remote MCP (`/mcp`)](#7-connecting-claude-web-via-remote-mcp-mcp)
8. [Connecting Meta / Facebook Login for Business](#8-connecting-meta--facebook-login-for-business)
9. [Connecting n8n Cloud & Workflow Monitor](#9-connecting-n8n-cloud--workflow-monitor)
10. [Production VPS Deployment (Docker + Caddy HTTPS)](#10-production-vps-deployment-docker--caddy-https)
11. [Running Automated Tests](#11-running-automated-tests)
12. [Project Structure](#12-project-structure)

---

## 1. What's Inside (Features Overview)

- **Light-Mode SaaS UI (Default):** Clean white & soft-grey surfaces, professional blue primary accents, dark navy typography, responsive desktop/tablet/mobile layout, and light-mode Sign-In / Registration screens.
- **Database-Backed Authentication:** Real email + password sign-in, user registration, bcrypt password hashing, JWT HTTP cookies, logout, forgot/reset password, and account activation.
- **Owner Master Control (`/owner-control`):** Platform-wide KPIs (users, workspaces, connected accounts, scheduled/published/failed posts), platform health monitor, publishing queue, security audit logs, and live user role/status management.
- **Simplified User Bulk Studio (`/bulk-studio`):** Bulk CSV/Excel post import, bulk image & video upload, caption editor, connected account multi-selector, date/time scheduler, and live post preview.
- **Calendar & Publishing Engine (`/launches`):** Visual weekly/monthly calendar, multi-platform social account connections, and Temporal-backed scheduled publishing.
- **AI Command Center (`/ai-command-center`):** Modern rounded Claude chat composer with `+` menu (`Upload Ctrl+U`, `Media Library`, `Connectors & MCP`), model switcher, rich Markdown tables, typing animation, live MCP tool badges, and the **Human Approval Center**.
- **Remote MCP Server (`/mcp`):** Official `@modelcontextprotocol/sdk` Streamable HTTP endpoint protected by SHA-256 hashed Bearer API keys (`MCP_AUTH_TOKEN_HASH`), exposing 7 strictly audited tools with **no** autonomous publish or approve access.
- **Workflow Monitor (`/workflows`):** Live n8n Cloud connection, discovered workflows list, execution history, node-by-node progress, error details, and permitted retry controls.
- **Integration Manager (`Settings → Integrations`):** Centralized configuration cards for Claude AI, n8n Cloud (API Key / MCP / OAuth 2.0 PKCE), Facebook Pages (Meta Login for Business), MCP tool toggles, and activity logs.

---

## 2. System Architecture

```text
Browser / Mobile / Claude Web
        │
        ▼
Reverse Proxy (Nginx / Caddy HTTPS)
  ├── /mcp    ──► NestJS Backend (/smcc-mcp — Streamable HTTP MCP)
  ├── /api/*  ──► NestJS Backend (:4100 — Auth, RBAC, Integrations, AI, Approvals)
  └── /*      ──► Next.js Frontend (:4200 — Light-Mode SaaS Dashboard)
                         │
        ┌────────────────┼────────────────┐
        ▼                ▼                ▼
  PostgreSQL 17       Redis 7.2        Temporal
 (Prisma ORM DB)   (Cache & State)  (Post Scheduler)
```

---

## 3. User Roles & Permissions

| Role | Access Scope |
| :--- | :--- |
| **`OWNER`** | Full platform access: Owner Master Control (`/owner-control`), user & role management, all workspaces, integrations, MCP settings, n8n workflows, audit logs, and system health. |
| **`ADMIN`** | Manage assigned workspace, permitted social accounts, approval center, and n8n workflow monitor. Cannot access Owner Master Control. |
| **`USER`** | Simplified workspace: Bulk Studio (`/bulk-studio`), media uploads, caption editor, post preview, calendar, and own scheduled posts. Blocked (`HTTP 403`) from Owner/Admin endpoints. |

---

## 4. Database & Schema Overview

- **Primary Database:** PostgreSQL 17 managed with **Prisma ORM (`v6.5.0`)** at `libraries/nestjs-libraries/src/database/prisma/schema.prisma`.
- **Core Tables:** `User`, `Organization`, `UserOrganization`, `Integration`, `Post`, `Media`, `Sets`, `Webhooks`, `Notifications`.
- **SMCC-AI Control Center Tables:**
  - `IntegrationConnection` — AES-256-GCM encrypted credentials & status for Claude AI, n8n Cloud, and Remote MCP.
  - `McpToolPermission` — Per-tool enable/disable switches and approval policy flags.
  - `AiDraft` — AI-prepared drafts with human approval workflow (`approvalVersion` increments and invalidates prior approval if edited after approval).
  - `AiConversation` & `AiMessage` — Persistent Claude chat history, attachments, and MCP tool call traces.
  - `WorkflowExecution` — Live n8n workflow runs, node progress, counts, and error details.
  - `ControlAuditLog` — Immutable audit trail of user actions, AI MCP tool calls, approvals, and workflow events.

Inspect the database visually anytime with Prisma Studio:
```bash
pnpm dlx prisma@6.5.0 studio --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma
```

---

## 5. Quick Start — Run Locally (Step by Step)

### Prerequisites
- **Node.js** `v22+` and **pnpm** `10.6.1` (`npm install -g pnpm@10.6.1`)
- **Docker Desktop** (for PostgreSQL 17, Redis 7.2, and Temporal)
- **Git**

### Step 1: Clone & Configure Environment
```bash
git clone https://github.com/007VICKY007/SM-AI.git
cd SM-AI
cp .env.example .env
```
Edit `.env` and fill in your local values (never commit `.env` to Git):
- `DATABASE_URL` — PostgreSQL connection string
- `REDIS_URL` — Redis connection string
- `JWT_SECRET` — Long random string (e.g. `openssl rand -hex 32`)
- `ENCRYPTION_KEY` — 32-byte base64 key (`openssl rand -base64 32`) for encrypting stored API keys/tokens
- `FRONTEND_URL` & `MAIN_URL` — Your app URL (e.g. `http://localhost:4007`)
- `NEXT_PUBLIC_BACKEND_URL` — Your API URL (e.g. `http://localhost:4007/api`)
- `BACKEND_INTERNAL_URL` — Internal backend URL (`http://127.0.0.1:4100`)

### Step 2: Install Dependencies & Push Database Schema
```bash
pnpm install
pnpm run prisma-generate
pnpm run prisma-db-push
```

### Step 3: Build & Start Services
For development:
```bash
pnpm --filter ./apps/backend run dev
pnpm --filter ./apps/frontend run dev
```
For production mode:
```bash
pnpm run build
pnpm --filter ./apps/backend run start
pnpm --filter ./apps/orchestrator run start
pnpm --filter ./apps/frontend run start
```

### Step 4: Create Your Owner Account
1. Open `/auth` and register your first account.
2. Promote your account to `OWNER` (`isSuperAdmin = true`, `role = 'SUPERADMIN'`) in PostgreSQL (or Prisma Studio).
3. Once your owner account is ready, set `DISABLE_REGISTRATION="true"` in `.env` if you want to close public sign-ups.

---

## 6. Connecting Claude AI (In-App Chat)
1. Sign in as **OWNER** and open **Settings → Integrations** (or click **+ → Connectors & MCP** inside **AI Center**).
2. Paste your **Anthropic API Key** (`sk-ant-...`) and choose a Claude model.
3. Click **Save & Test Claude** — the key is encrypted at rest with AES-256-GCM on the backend and verified live.
4. Toggle individual MCP tools on/off under **MCP Tool Permissions**.
5. Open **AI Center** (`/ai-command-center`) to chat, upload media (`Ctrl+U`), generate campaigns, and approve drafts in **Approval Center**.

---

## 7. Connecting Claude Web via Remote MCP (`/mcp`)

SMCC-AI exposes a Streamable HTTP MCP endpoint at `/mcp` with **7 audited tools**:
- **Read:** `list_social_accounts`, `get_account_status`, `get_scheduled_posts`, `get_workflow_executions`, `get_analytics`
- **Draft:** `create_post_draft`
- **Controlled State Change:** `submit_post_for_approval` *(requires `confirmed: true`; Claude can never approve or publish directly)*

### Setup Steps
1. Generate a strong random API key and compute its **SHA-256 hash**.
2. Set `MCP_AUTH_TOKEN_HASH="<sha256-hex>"` and `MCP_ORGANIZATION_ID="<org-uuid>"` in `.env` (only the hash is stored on disk) and restart the backend.
3. Expose `/mcp` over HTTPS (via Cloudflare Tunnel in dev or Caddy in production).
4. In **https://claude.ai → Settings → Connectors → Add custom connector**:
   - **Name:** `SMCC-AI Control Center`
   - **Server URL:** `https://<your-https-domain>/mcp`
   - **Sign-in method:** `API key`
   - **API key:** Paste your raw generated key *(without the word `Bearer`)*
   - **Send as:** `Authorization: Bearer`
5. Click **Add** — Claude Web discovers all 7 tools immediately.

See [REMOTE_MCP_SETUP.md](./REMOTE_MCP_SETUP.md) for full details.

---

## 8. Connecting Meta / Facebook Login for Business
1. In **Meta for Developers**, create/open your App and enable **Facebook Login for Business**.
2. Set these in `.env` (server-side only):
   ```env
   FACEBOOK_APP_ID="your-meta-app-id"
   FACEBOOK_APP_SECRET="your-meta-app-secret"
   FACEBOOK_LOGIN_CONFIG_ID="your-login-for-business-config-id"
   FACEBOOK_CALLBACK_URL="https://<your-domain>/integrations/social/facebook"
   ```
3. In Meta Developer Portal:
   - **App Settings → Basic → App Domains:** `<your-domain>`
   - **App Settings → Basic → Website → Site URL:** `https://<your-domain>/`
   - **Facebook Login for Business → Settings → Valid OAuth Redirect URIs:** `https://<your-domain>/integrations/social/facebook`
4. Open **Settings → Integrations** and click **Connect Facebook** to authorize and connect multiple company Pages independently.

---

## 9. Connecting n8n Cloud & Workflow Monitor
1. Open **Workflows** (`/workflows`) or **Settings → Integrations → n8n Cloud**.
2. Enter your **n8n Cloud Base URL** (`https://<workspace>.app.n8n.cloud`), **n8n API Key** *(from n8n Settings → n8n API)*, and optional **Approval Webhook URL** (or configure OAuth 2.0 + PKCE).
3. Click **Save & Connect n8n** to discover workflows and sync live executions.
4. To push real-time node progress from any n8n workflow, add an **HTTP Request** node calling:
   `POST https://<your-domain>/api/integration-manager/workflows/callback` with header `x-api-key: <your-org-api-key>`.

---

## 10. Production VPS Deployment (Docker + Caddy HTTPS)
Everything required for hosting on an Ubuntu VPS is in the `deploy/` folder:
- `deploy/docker-compose.prod.yaml` — PostgreSQL 17, Redis 7.2, SMCC-AI Backend & Frontend, and Caddy automatic HTTPS.
- `deploy/Caddyfile` — Automatic Let's Encrypt TLS, security headers, `/api/*`, and `/mcp` streaming proxy.
- `deploy/.env.production.example` — Production environment template.
- `deploy/backup-postgres.sh` — Automated daily compressed PostgreSQL backups with 14-day retention.
- `deploy/VPS_DEPLOYMENT.md` — Complete VPS setup, firewall, SSL, and backup/restore walkthrough.

---

## 11. Running Automated Tests
```bash
# 1. Encryption, OAuth PKCE, HMAC state, tool blocklist & approval invalidation tests
node apps/backend/src/services/control-center/control-center.security.test.ts

# 2. Live Auth & 3-Role RBAC (OWNER vs USER 403) + Light-Mode UI tests
node apps/backend/src/services/control-center/rbac-auth.test.mjs

# 3. Live Remote MCP (/mcp) 401 & 7-tool protocol tests
node apps/backend/src/services/control-center/remote-mcp.test.mjs
```

---

## 12. Project Structure

```text
SM-AI/
├── apps/
│   ├── backend/
│   │   └── src/
│   │       ├── api/routes/
│   │       │   ├── integration-manager.controller.ts
│   │       │   ├── integration-manager-callback.controller.ts
│   │       │   ├── owner-control.controller.ts
│   │       │   └── remote-mcp.controller.ts
│   │       └── services/control-center/
│   │           ├── crypto.helper.ts
│   │           ├── integration-manager.service.ts
│   │           ├── ai-command-center.service.ts
│   │           ├── owner-control.service.ts
│   │           ├── remote-mcp.service.ts
│   │           └── *.test.*
│   ├── frontend/
│   │   └── src/
│   │       ├── app/(app)/(site)/
│   │       │   ├── owner-control/page.tsx
│   │       │   ├── bulk-studio/page.tsx
│   │       │   ├── ai-command-center/page.tsx
│   │       │   ├── workflows/page.tsx
│   │       │   ├── launches/page.tsx
│   │       │   └── settings/page.tsx
│   │       └── components/control-center/
│   │           ├── owner-control.component.tsx
│   │           ├── bulk-studio.component.tsx
│   │           ├── ai-command-center.component.tsx
│   │           ├── workflow-monitor.component.tsx
│   │           └── integration-manager.component.tsx
│   └── orchestrator/               # Temporal publishing workers
├── libraries/
│   └── nestjs-libraries/src/
│       ├── database/prisma/schema.prisma
│       └── integrations/social/facebook.provider.ts
├── deploy/                         # Production Docker, Caddy HTTPS & DB backups
├── .env.example
├── INTEGRATION_MANAGER_SETUP.md
├── REMOTE_MCP_SETUP.md
└── README.md
```
