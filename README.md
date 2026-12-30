# SM-AI — SocialAI Control Center

AI-powered Social Media Automation Control Center combining a unified social publishing calendar, **Claude AI Command Center & MCP**, **n8n Cloud Workflow Monitor**, **Meta Facebook Login for Business**, and **Human-in-the-Loop Approval Controls**.

## Key Features
- **Unified Dashboard & Calendar:** Schedule, manage, and publish content across multiple connected social accounts.
- **Integration Manager (`Settings → Integrations`):**
  - **Claude AI (Anthropic API & MCP):** Encrypted API key storage (AES-256-GCM), model selector, remote MCP server discovery, and per-tool permission toggles.
  - **n8n Cloud & MCP:** API Key, MCP Bearer token, and Browser OAuth 2.0 + PKCE support with workflow discovery.
  - **Facebook Pages (Meta Login for Business):** `config_id` OAuth flow, multi-Page selection, token refresh/reconnection, and direct publishing.
- **AI Command Center (`/ai-command-center`):** Persistent Claude chat, media attachments, live MCP tool execution indicators, and a **Human Approval Center** (Claude can draft and submit for approval, never independently approve or publish; editing an approved draft invalidates prior approval).
- **Workflow Monitor (`/workflows`):** Real-time n8n execution tracking, node-by-node status, error reporting, and permitted admin retries.

## Tech Stack
- **Frontend:** Next.js App Router, React, Tailwind CSS
- **Backend:** NestJS, Prisma ORM (`v6.5.0`), PostgreSQL 17, Redis 7, Temporal
- **AI & Automation:** Anthropic Claude API, Model Context Protocol (MCP), n8n Cloud

## Quick Start (Local Development)
1. Copy `.env.example` to `.env` and configure `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`, and your Meta / n8n / Claude credentials.
2. Install dependencies and sync database schema:
   ```bash
   pnpm install
   pnpm run prisma-generate
   pnpm run prisma-db-push
   ```
3. Run backend and frontend:
   ```bash
   pnpm --filter ./apps/backend run dev
   pnpm --filter ./apps/frontend run dev
   ```

See [INTEGRATION_MANAGER_SETUP.md](./INTEGRATION_MANAGER_SETUP.md) for full configuration, OAuth callback setup, and tunnel instructions.
