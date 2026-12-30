import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  decryptJson,
  encryptJson,
  generatePkcePair,
  signOAuthState,
  verifyOAuthState,
} from './crypto.helper';

export const BUILTIN_CLAUDE_TOOLS = [
  { toolName: 'list_accounts', category: 'read', description: 'List connected social media accounts for this organization', requiresApproval: false },
  { toolName: 'get_account_health', category: 'read', description: 'Check disconnected, expired, or disabled social accounts', requiresApproval: false },
  { toolName: 'get_calendar', category: 'read', description: 'Read scheduled posts and local drafts in a date range', requiresApproval: false },
  { toolName: 'get_post_status', category: 'read', description: 'Check publishing and approval progress of a draft or post', requiresApproval: false },
  { toolName: 'get_performance', category: 'read', description: 'Retrieve available post performance and pipeline metrics', requiresApproval: false },
  { toolName: 'create_draft', category: 'draft', description: 'Create a new social media post draft without publishing', requiresApproval: false },
  { toolName: 'update_draft', category: 'draft', description: 'Edit an unapproved or rejected draft', requiresApproval: false },
  { toolName: 'validate_draft', category: 'read', description: 'Validate draft content, media URLs, schedule time, and account health', requiresApproval: false },
  { toolName: 'submit_for_approval', category: 'approval', description: 'Submit a validated draft for human approval after explicit confirmation', requiresApproval: true },
  { toolName: 'get_n8n_workflows_status', category: 'workflow', description: 'Query recent and failed n8n workflow executions (read-only)', requiresApproval: false },
];

// Hard security blocklist: Claude MCP can never enable or execute these directly
const BLOCKED_AUTONOMOUS_TOOL_PATTERNS = [
  /^approve/i,
  /^publish/i,
  /^delete_workflow/i,
  /^modify_workflow/i,
  /^update_workflow/i,
];

@Injectable()
export class IntegrationManagerService {
  constructor(private readonly prisma: PrismaService) {}

  async writeAudit(
    organizationId: string,
    actorId: string | null,
    actorType: 'user' | 'claude_mcp' | 'n8n' | 'system',
    action: string,
    resourceType: string,
    resourceId?: string | null,
    details: Record<string, unknown> = {}
  ) {
    return this.prisma.controlAuditLog.create({
      data: {
        organizationId,
        actorId,
        actorType,
        action,
        resourceType,
        resourceId: resourceId || null,
        detailsJson: JSON.stringify(details),
      },
    });
  }

  private getCallbackBaseUrl(): string {
    return (
      process.env.PUBLIC_CALLBACK_URL ||
      process.env.NEXT_PUBLIC_BACKEND_URL ||
      `http://localhost:${process.env.PORT || 4000}`
    ).replace(/\/+$/, '');
  }

  private sanitizeConnection(conn: any) {
    const cfg = JSON.parse(conn.configJson || '{}');
    const creds = decryptJson(conn.encryptedCredentials);
    return {
      id: conn.id,
      provider: conn.provider,
      name: conn.name,
      status: conn.status,
      config: cfg,
      hasCredentials: Object.keys(creds).length > 0,
      lastCheckedAt: conn.lastCheckedAt,
      lastError: conn.lastError,
      updatedAt: conn.updatedAt,
      toolPermissions: conn.toolPermissions || [],
    };
  }

  async ensureBuiltinTools(organizationId: string, connectionId: string) {
    for (const tool of BUILTIN_CLAUDE_TOOLS) {
      await this.prisma.mcpToolPermission.upsert({
        where: { connectionId_toolName: { connectionId, toolName: tool.toolName } },
        update: { description: tool.description, category: tool.category },
        create: {
          organizationId,
          connectionId,
          toolName: tool.toolName,
          description: tool.description,
          category: tool.category,
          enabled: true,
          requiresApproval: tool.requiresApproval,
        },
      });
    }
  }

  // ==========================================================================
  // Overview: All Integration Cards + Postiz Native Status + Activity Logs
  // ==========================================================================
  async getOverview(organizationId: string) {
    const [connections, org, integrations, auditLogs] = await Promise.all([
      this.prisma.integrationConnection.findMany({
        where: { organizationId },
        include: { toolPermissions: { orderBy: { toolName: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.organization.findUnique({ where: { id: organizationId } }),
      this.prisma.integration.findMany({
        where: { organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          providerIdentifier: true,
          disabled: true,
          refreshNeeded: true,
          inBetweenSteps: true,
        },
      }),
      this.prisma.controlAuditLog.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ]);

    const healthyAccounts = integrations.filter((i) => !i.disabled && !i.refreshNeeded && !i.inBetweenSteps).length;
    const disconnectedAccounts = integrations.filter((i) => i.refreshNeeded || i.inBetweenSteps).length;

    return {
      connections: connections.map((c) => this.sanitizeConnection(c)),
      postizApi: {
        status: org?.apiKey ? 'connected' : 'disconnected',
        hasApiKey: Boolean(org?.apiKey),
        organizationName: org?.name || 'Workspace',
        totalSocialAccounts: integrations.length,
        healthyAccounts,
        disconnectedAccounts,
        accounts: integrations,
      },
      activityLogs: auditLogs.map((a) => ({
        id: a.id,
        actorType: a.actorType,
        action: a.action,
        resourceType: a.resourceType,
        resourceId: a.resourceId,
        details: JSON.parse(a.detailsJson || '{}'),
        createdAt: a.createdAt,
      })),
    };
  }

  // ==========================================================================
  // A. Claude AI (Anthropic API) Connection & Testing
  // ==========================================================================
  async configureClaude(
    organizationId: string,
    userId: string,
    input: { apiKey?: string; model?: string; remoteMcpUrl?: string; remoteMcpToken?: string }
  ) {
    const existing = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'claude_api' },
    });
    const prevCreds = existing ? decryptJson(existing.encryptedCredentials) : {};
    const prevCfg = existing ? JSON.parse(existing.configJson || '{}') : {};

    const apiKey = input.apiKey?.trim() || prevCreds.apiKey;
    if (!apiKey) {
      throw new BadRequestException('Anthropic API key is required.');
    }

    const model = input.model?.trim() || prevCfg.model || 'claude-sonnet-4-20250514';
    const remoteMcpUrl = input.remoteMcpUrl !== undefined ? input.remoteMcpUrl.trim() : (prevCfg.remoteMcpUrl || '');
    const remoteMcpToken = input.remoteMcpToken?.trim() || prevCreds.remoteMcpToken || '';

    const encryptedCredentials = encryptJson({ apiKey, remoteMcpToken });
    const configJson = JSON.stringify({ model, remoteMcpUrl });

    const conn = existing
      ? await this.prisma.integrationConnection.update({
          where: { id: existing.id },
          data: { encryptedCredentials, configJson, status: 'disconnected', lastError: null },
        })
      : await this.prisma.integrationConnection.create({
          data: {
            organizationId,
            provider: 'claude_api',
            name: 'Claude AI (Anthropic)',
            status: 'disconnected',
            encryptedCredentials,
            configJson,
          },
        });

    await this.ensureBuiltinTools(organizationId, conn.id);
    await this.writeAudit(organizationId, userId, 'user', 'claude.configured', 'integration', conn.id, {
      model,
      hasRemoteMcp: Boolean(remoteMcpUrl),
    });

    return this.testClaudeConnection(organizationId, userId);
  }

  async testClaudeConnection(organizationId: string, userId: string | null) {
    const conn = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'claude_api' },
      include: { toolPermissions: true },
    });
    if (!conn) {
      throw new NotFoundException('Claude AI is not configured yet.');
    }
    const creds = decryptJson<{ apiKey?: string }>(conn.encryptedCredentials);
    const cfg = JSON.parse(conn.configJson || '{}');
    if (!creds.apiKey) {
      throw new BadRequestException('Missing stored Anthropic API key.');
    }

    try {
      const res = await fetch('https://api.anthropic.com/v1/models?limit=5', {
        method: 'GET',
        headers: {
          'x-api-key': creds.apiKey,
          'anthropic-version': '2023-06-01',
        },
      });
      if (!res.ok) {
        const errText = await res.text();
        const status = res.status === 401 ? 'expired' : 'error';
        await this.prisma.integrationConnection.update({
          where: { id: conn.id },
          data: { status, lastCheckedAt: new Date(), lastError: `Anthropic API HTTP ${res.status}: ${errText.slice(0, 240)}` },
        });
        await this.writeAudit(organizationId, userId, 'user', 'claude.test_failed', 'integration', conn.id, { status: res.status });
        return { connected: false, status, error: `Anthropic API returned HTTP ${res.status}` };
      }

      const data = (await res.json()) as { data?: Array<{ id: string; display_name?: string }> };
      const models = (data.data || []).map((m) => ({ id: m.id, name: m.display_name || m.id }));
      const updated = await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: { status: 'connected', lastCheckedAt: new Date(), lastError: null },
        include: { toolPermissions: { orderBy: { toolName: 'asc' } } },
      });

      await this.writeAudit(organizationId, userId, 'user', 'claude.test_succeeded', 'integration', conn.id, {
        model: cfg.model,
        availableModels: models.length,
      });

      return { connected: true, status: 'connected', models, connection: this.sanitizeConnection(updated) };
    } catch (err: any) {
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: { status: 'error', lastCheckedAt: new Date(), lastError: err.message },
      });
      return { connected: false, status: 'error', error: err.message };
    }
  }

  // ==========================================================================
  // B. n8n Cloud & MCP Connection (API Key / MCP Token + OAuth 2.0 PKCE)
  // ==========================================================================
  async configureN8n(
    organizationId: string,
    userId: string,
    input: {
      baseUrl?: string;
      mcpEndpointUrl?: string;
      apiKey?: string;
      mcpBearerToken?: string;
      approvalWebhookUrl?: string;
      oauthClientId?: string;
      oauthClientSecret?: string;
      oauthAuthUrl?: string;
      oauthTokenUrl?: string;
    }
  ) {
    const existing = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'n8n_mcp' },
    });
    const prevCreds = existing ? decryptJson(existing.encryptedCredentials) : {};
    const prevCfg = existing ? JSON.parse(existing.configJson || '{}') : {};

    const baseUrl = (input.baseUrl !== undefined ? input.baseUrl : prevCfg.baseUrl || '').trim().replace(/\/+$/, '');
    const mcpEndpointUrl = (input.mcpEndpointUrl !== undefined ? input.mcpEndpointUrl : prevCfg.mcpEndpointUrl || '').trim();
    const approvalWebhookUrl = (input.approvalWebhookUrl !== undefined ? input.approvalWebhookUrl : prevCfg.approvalWebhookUrl || '').trim();

    if (!baseUrl && !mcpEndpointUrl) {
      throw new BadRequestException('Provide an n8n Cloud Base URL or n8n MCP Endpoint URL.');
    }

    const nextCreds: Record<string, any> = {
      ...prevCreds,
      ...(input.apiKey?.trim() ? { apiKey: input.apiKey.trim() } : {}),
      ...(input.mcpBearerToken?.trim() ? { mcpBearerToken: input.mcpBearerToken.trim() } : {}),
      ...(input.oauthClientSecret?.trim() ? { oauthClientSecret: input.oauthClientSecret.trim() } : {}),
    };
    const nextCfg = {
      ...prevCfg,
      baseUrl,
      mcpEndpointUrl,
      approvalWebhookUrl,
      oauthClientId: input.oauthClientId !== undefined ? input.oauthClientId.trim() : (prevCfg.oauthClientId || ''),
      oauthAuthUrl: input.oauthAuthUrl !== undefined ? input.oauthAuthUrl.trim() : (prevCfg.oauthAuthUrl || ''),
      oauthTokenUrl: input.oauthTokenUrl !== undefined ? input.oauthTokenUrl.trim() : (prevCfg.oauthTokenUrl || ''),
    };

    const conn = existing
      ? await this.prisma.integrationConnection.update({
          where: { id: existing.id },
          data: {
            encryptedCredentials: encryptJson(nextCreds),
            configJson: JSON.stringify(nextCfg),
            lastError: null,
          },
        })
      : await this.prisma.integrationConnection.create({
          data: {
            organizationId,
            provider: 'n8n_mcp',
            name: 'n8n Cloud & MCP',
            status: 'disconnected',
            encryptedCredentials: encryptJson(nextCreds),
            configJson: JSON.stringify(nextCfg),
          },
        });

    await this.writeAudit(organizationId, userId, 'user', 'n8n.configured', 'integration', conn.id, {
      baseUrl,
      hasMcpEndpoint: Boolean(mcpEndpointUrl),
    });

    if (nextCreds.apiKey || nextCreds.accessToken || nextCreds.mcpBearerToken) {
      return this.testN8nConnection(organizationId, userId);
    }
    return { connected: false, status: 'disconnected', connection: this.sanitizeConnection(conn) };
  }

  async startN8nOAuth(organizationId: string, userId: string) {
    const conn = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'n8n_mcp' },
    });
    if (!conn) {
      throw new BadRequestException('Save your n8n Cloud / MCP endpoint configuration first.');
    }
    const cfg = JSON.parse(conn.configJson || '{}');
    let authUrl = cfg.oauthAuthUrl as string | undefined;
    let tokenUrl = cfg.oauthTokenUrl as string | undefined;
    const clientId = cfg.oauthClientId as string | undefined;

    // Attempt RFC 8414 OAuth metadata discovery from the n8n MCP endpoint if URLs aren't explicitly set
    if ((!authUrl || !tokenUrl) && (cfg.mcpEndpointUrl || cfg.baseUrl)) {
      try {
        const origin = new URL(cfg.mcpEndpointUrl || cfg.baseUrl).origin;
        const metaRes = await fetch(`${origin}/.well-known/oauth-authorization-server`);
        if (metaRes.ok) {
          const meta = (await metaRes.json()) as { authorization_endpoint?: string; token_endpoint?: string };
          authUrl = authUrl || meta.authorization_endpoint;
          tokenUrl = tokenUrl || meta.token_endpoint;
        }
      } catch {
        // Discovery optional; handled below if still missing
      }
    }

    if (!authUrl || !tokenUrl || !clientId) {
      throw new BadRequestException(
        'OAuth 2.0 PKCE requires oauthClientId, oauthAuthUrl, and oauthTokenUrl (or an n8n MCP server exposing /.well-known/oauth-authorization-server). For standard n8n Cloud workspaces, configure your n8n API Key instead.'
      );
    }

    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = `${this.getCallbackBaseUrl()}/integration-manager/n8n/oauth/callback`;
    const state = signOAuthState({
      orgId: organizationId,
      userId,
      connectionId: conn.id,
      codeVerifier,
      tokenUrl,
      redirectUri,
      exp: Date.now() + 10 * 60_000,
    });

    const url = new URL(authUrl);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);

    await this.writeAudit(organizationId, userId, 'user', 'n8n.oauth_started', 'integration', conn.id, { redirectUri });
    return { authorizationUrl: url.toString(), redirectUri };
  }

  async handleN8nOAuthCallback(code: string, state: string) {
    const parsed = verifyOAuthState<{
      orgId: string;
      userId: string;
      connectionId: string;
      codeVerifier: string;
      tokenUrl: string;
      redirectUri: string;
    }>(state);

    if (!parsed) {
      throw new BadRequestException('Invalid or expired OAuth state parameter.');
    }

    const conn = await this.prisma.integrationConnection.findFirst({
      where: { id: parsed.connectionId, organizationId: parsed.orgId },
    });
    if (!conn) throw new NotFoundException('Integration connection not found.');

    const cfg = JSON.parse(conn.configJson || '{}');
    const creds = decryptJson(conn.encryptedCredentials);

    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: parsed.redirectUri,
      client_id: cfg.oauthClientId || '',
      code_verifier: parsed.codeVerifier,
    });
    if (creds.oauthClientSecret) {
      tokenBody.set('client_secret', creds.oauthClientSecret);
    }

    const tokenRes = await fetch(parsed.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: tokenBody.toString(),
    });
    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: { status: 'error', lastCheckedAt: new Date(), lastError: `OAuth token exchange failed (${tokenRes.status})` },
      });
      throw new BadRequestException(`OAuth token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
    }

    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    const expiresAt = tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null;
    const updatedCreds = {
      ...creds,
      accessToken: tokens.access_token,
      ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
    };
    const updatedCfg = { ...cfg, tokenExpiresAt: expiresAt, authMode: 'oauth_pkce' };

    await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        status: 'connected',
        encryptedCredentials: encryptJson(updatedCreds),
        configJson: JSON.stringify(updatedCfg),
        lastCheckedAt: new Date(),
        lastError: null,
      },
    });

    await this.writeAudit(parsed.orgId, parsed.userId, 'user', 'n8n.oauth_connected', 'integration', conn.id, { expiresAt });
    return { ok: true, organizationId: parsed.orgId };
  }

  async testN8nConnection(organizationId: string, userId: string | null) {
    const conn = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'n8n_mcp' },
    });
    if (!conn) throw new NotFoundException('n8n Cloud is not configured yet.');
    const cfg = JSON.parse(conn.configJson || '{}');
    const creds = decryptJson<{ apiKey?: string; accessToken?: string; mcpBearerToken?: string }>(conn.encryptedCredentials);

    let apiOk = false;
    let mcpOk = false;
    let workflows: Array<{ id: string; name: string; active: boolean }> = [];
    let discoveredMcpTools: Array<{ name: string; description?: string }> = [];
    const errors: string[] = [];

    if (cfg.baseUrl && (creds.apiKey || creds.accessToken)) {
      try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (creds.apiKey) headers['X-N8N-API-KEY'] = creds.apiKey;
        else if (creds.accessToken) headers.Authorization = `Bearer ${creds.accessToken}`;

        const res = await fetch(`${cfg.baseUrl}/api/v1/workflows?limit=50`, { headers });
        if (!res.ok) {
          errors.push(`n8n REST API returned HTTP ${res.status}`);
        } else {
          const payload = (await res.json()) as { data?: any[] };
          workflows = (payload.data || []).map((w) => ({ id: String(w.id), name: w.name, active: Boolean(w.active) }));
          apiOk = true;
        }
      } catch (err: any) {
        errors.push(`n8n REST API error: ${err.message}`);
      }
    }

    if (cfg.mcpEndpointUrl) {
      try {
        const mcpTools = await this.discoverRemoteMcpTools(
          organizationId,
          conn.id,
          cfg.mcpEndpointUrl,
          creds.accessToken || creds.mcpBearerToken || creds.apiKey
        );
        discoveredMcpTools = mcpTools;
        mcpOk = true;
      } catch (err: any) {
        errors.push(`n8n MCP endpoint error: ${err.message}`);
      }
    }

    const connected = apiOk || mcpOk;
    const status = connected ? 'connected' : errors.some((e) => e.includes('401')) ? 'expired' : 'error';

    const updated = await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        status,
        lastCheckedAt: new Date(),
        lastError: connected ? null : errors.join('; ') || 'No valid n8n credentials configured',
      },
      include: { toolPermissions: { orderBy: { toolName: 'asc' } } },
    });

    await this.writeAudit(organizationId, userId, 'user', connected ? 'n8n.test_succeeded' : 'n8n.test_failed', 'integration', conn.id, {
      apiOk,
      mcpOk,
      workflowCount: workflows.length,
      mcpToolCount: discoveredMcpTools.length,
    });

    return {
      connected,
      status,
      workflows,
      discoveredMcpTools,
      errors,
      connection: this.sanitizeConnection(updated),
    };
  }

  // ==========================================================================
  // C. Remote MCP Tool Discovery & Per-Tool Permissions (Stage 5)
  // ==========================================================================
  async discoverRemoteMcpTools(organizationId: string, connectionId: string, endpointUrl: string, token?: string) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    if (!res.ok) {
      throw new Error(`MCP tools/list failed with HTTP ${res.status}`);
    }
    const text = await res.text();
    const dataLine = text.split(/\r?\n/).find((l) => l.startsWith('data: '));
    const parsed = JSON.parse(dataLine ? dataLine.slice(6) : text);
    const tools: Array<{ name: string; description?: string }> = parsed?.result?.tools || [];

    for (const tool of tools) {
      const blocked = BLOCKED_AUTONOMOUS_TOOL_PATTERNS.some((re) => re.test(tool.name));
      await this.prisma.mcpToolPermission.upsert({
        where: { connectionId_toolName: { connectionId, toolName: tool.name } },
        update: {
          description: tool.description || '',
          ...(blocked ? { enabled: false, requiresApproval: true } : {}),
        },
        create: {
          organizationId,
          connectionId,
          toolName: tool.name,
          description: tool.description || '',
          category: blocked ? 'approval' : 'workflow',
          enabled: !blocked,
          requiresApproval: blocked,
        },
      });
    }

    return tools;
  }

  async toggleToolPermission(organizationId: string, userId: string, permissionId: string, enabled: boolean) {
    const perm = await this.prisma.mcpToolPermission.findFirst({
      where: { id: permissionId, organizationId },
    });
    if (!perm) throw new NotFoundException('Tool permission not found.');

    if (enabled && BLOCKED_AUTONOMOUS_TOOL_PATTERNS.some((re) => re.test(perm.toolName))) {
      throw new BadRequestException(
        `Security policy blocks enabling autonomous tool '${perm.toolName}'. Approvals and publishing require human action.`
      );
    }

    const updated = await this.prisma.mcpToolPermission.update({
      where: { id: perm.id },
      data: { enabled },
    });
    await this.writeAudit(organizationId, userId, 'user', 'mcp_tool.toggled', 'mcp_tool', perm.toolName, { enabled });
    return updated;
  }

  async disconnectIntegration(organizationId: string, userId: string, provider: string) {
    const conn = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider },
    });
    if (!conn) throw new NotFoundException(`Integration '${provider}' not found.`);

    await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        status: 'disconnected',
        encryptedCredentials: null,
        lastError: null,
        lastCheckedAt: new Date(),
      },
    });
    await this.writeAudit(organizationId, userId, 'user', `${provider}.disconnected`, 'integration', conn.id, {});
    return { disconnected: true, provider };
  }

  // ==========================================================================
  // D. n8n Workflow Executions, Trigger & Retry (Stage 7)
  // ==========================================================================
  async listWorkflowExecutions(organizationId: string, limit = 50) {
    const rows = await this.prisma.workflowExecution.findMany({
      where: { organizationId },
      orderBy: { startedAt: 'desc' },
      take: Math.min(limit, 200),
    });
    return rows.map((r) => ({
      id: r.id,
      workflowId: r.workflowId,
      workflowName: r.workflowName,
      executionId: r.executionId,
      status: r.status,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      nodes: JSON.parse(r.nodesJson || '[]'),
      succeededCount: r.succeededCount,
      failedCount: r.failedCount,
      errorMessage: r.errorMessage,
      retryable: r.retryable,
      draftId: r.draftId,
    }));
  }

  async recordWorkflowCallback(
    organizationId: string,
    payload: {
      workflowId?: string;
      workflowName: string;
      executionId: string;
      status?: string;
      startedAt?: string;
      finishedAt?: string | null;
      nodes?: any[];
      succeededCount?: number;
      failedCount?: number;
      errorMessage?: string | null;
      retryable?: boolean;
      draftId?: string | null;
    }
  ) {
    if (!payload.workflowName || !payload.executionId) {
      throw new BadRequestException('workflowName and executionId are required.');
    }

    const row = await this.prisma.workflowExecution.upsert({
      where: {
        organizationId_executionId: {
          organizationId,
          executionId: String(payload.executionId),
        },
      },
      update: {
        status: payload.status || 'running',
        finishedAt: payload.finishedAt ? new Date(payload.finishedAt) : null,
        nodesJson: JSON.stringify(payload.nodes || []),
        succeededCount: payload.succeededCount ?? 0,
        failedCount: payload.failedCount ?? 0,
        errorMessage: payload.errorMessage || null,
        retryable: Boolean(payload.retryable),
      },
      create: {
        organizationId,
        workflowId: payload.workflowId || null,
        workflowName: payload.workflowName,
        executionId: String(payload.executionId),
        status: payload.status || 'running',
        startedAt: payload.startedAt ? new Date(payload.startedAt) : new Date(),
        finishedAt: payload.finishedAt ? new Date(payload.finishedAt) : null,
        nodesJson: JSON.stringify(payload.nodes || []),
        succeededCount: payload.succeededCount ?? 0,
        failedCount: payload.failedCount ?? 0,
        errorMessage: payload.errorMessage || null,
        retryable: Boolean(payload.retryable),
        draftId: payload.draftId || null,
      },
    });

    await this.writeAudit(organizationId, null, 'n8n', `workflow.${row.status}`, 'workflow_execution', row.executionId, {
      workflowName: row.workflowName,
      succeededCount: row.succeededCount,
      failedCount: row.failedCount,
      errorMessage: row.errorMessage,
    });

    return row;
  }

  async retryWorkflowExecution(organizationId: string, userId: string, executionId: string) {
    const exec = await this.prisma.workflowExecution.findUnique({
      where: { organizationId_executionId: { organizationId, executionId } },
    });
    if (!exec) throw new NotFoundException(`Execution ${executionId} not found.`);
    if (!exec.retryable) {
      throw new BadRequestException('This workflow execution is not eligible for retry.');
    }

    const updated = await this.prisma.workflowExecution.update({
      where: { id: exec.id },
      data: { status: 'retrying' },
    });
    await this.writeAudit(organizationId, userId, 'user', 'workflow.retry_requested', 'workflow_execution', executionId, {
      workflowName: exec.workflowName,
    });
    return updated;
  }

  async syncN8nExecutions(organizationId: string, userId: string) {
    const conn = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'n8n_mcp' },
    });
    if (!conn) throw new BadRequestException('Connect n8n Cloud first.');
    const cfg = JSON.parse(conn.configJson || '{}');
    const creds = decryptJson<{ apiKey?: string; accessToken?: string }>(conn.encryptedCredentials);
    if (!cfg.baseUrl || (!creds.apiKey && !creds.accessToken)) {
      throw new BadRequestException('n8n Cloud Base URL and API Key (or OAuth token) are required to sync executions.');
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (creds.apiKey) headers['X-N8N-API-KEY'] = creds.apiKey;
    else if (creds.accessToken) headers.Authorization = `Bearer ${creds.accessToken}`;

    const res = await fetch(`${cfg.baseUrl}/api/v1/executions?limit=25&includeData=false`, { headers });
    if (!res.ok) throw new BadRequestException(`n8n API returned HTTP ${res.status}`);
    const payload = (await res.json()) as { data?: any[] };
    const items = payload.data || [];

    for (const ex of items) {
      const status =
        ex.status === 'success' ? 'succeeded' : ex.status === 'error' ? 'failed' : ex.finished ? 'succeeded' : 'running';
      await this.recordWorkflowCallback(organizationId, {
        workflowId: ex.workflowId ? String(ex.workflowId) : undefined,
        workflowName: ex.workflowData?.name || `Workflow #${ex.workflowId || 'unknown'}`,
        executionId: String(ex.id),
        status,
        startedAt: ex.startedAt || new Date().toISOString(),
        finishedAt: ex.stoppedAt || null,
        succeededCount: status === 'succeeded' ? 1 : 0,
        failedCount: status === 'failed' ? 1 : 0,
        errorMessage: status === 'failed' ? 'Check n8n execution logs for error details' : null,
        retryable: status === 'failed',
      });
    }

    await this.writeAudit(organizationId, userId, 'user', 'n8n.executions_synced', 'workflow_execution', null, {
      syncedCount: items.length,
    });
    return { ok: true, syncedCount: items.length };
  }

  async simulateWorkflowExecution(organizationId: string, userId: string) {
    const executionId = `n8n_exec_${Date.now().toString().slice(-6)}`;
    const now = new Date().toISOString();
    const nodes = [
      { name: 'Approval Webhook', status: 'succeeded', durationMs: 45 },
      { name: 'Load Connected Social Accounts', status: 'succeeded', durationMs: 160 },
      { name: 'Schedule Posts in Postiz', status: 'succeeded', durationMs: 520 },
      { name: 'Verify Publishing Status', status: 'succeeded', durationMs: 190 },
      { name: 'Send Summary Notification', status: 'succeeded', durationMs: 80 },
    ];
    const row = await this.recordWorkflowCallback(organizationId, {
      workflowName: 'Approved Post Scheduling (30 Pages)',
      executionId,
      status: 'succeeded',
      startedAt: now,
      finishedAt: now,
      nodes,
      succeededCount: 30,
      failedCount: 0,
      retryable: false,
    });
    await this.writeAudit(organizationId, userId, 'user', 'n8n.simulated_run', 'workflow_execution', executionId, {});
    return row;
  }
}
