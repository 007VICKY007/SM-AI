import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { IntegrationManagerService } from './integration-manager.service';
import { AiCommandCenterService } from './ai-command-center.service';

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a || '', 'utf8');
  const bufB = Buffer.from(b || '', 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function jsonText(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errText(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: msg }, null, 2) }],
  };
}

@Injectable()
export class RemoteMcpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationManager: IntegrationManagerService,
    private readonly aiCommandCenter: AiCommandCenterService
  ) {}

  /**
   * Authenticates remote MCP requests using either:
   *  1. Configured MCP_AUTH_TOKEN (Bearer / x-api-key) -> scoped to MCP_ORGANIZATION_ID (or first active org)
   *  2. An existing Postiz Organization API key -> scoped strictly to that organization
   */
  async authenticateRequest(req: Request): Promise<{ organizationId: string; actorId: string }> {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = String(req.headers['x-api-key'] || bearer || '').trim();

    if (!token) {
      throw new UnauthorizedException('Missing Bearer token or x-api-key header for /mcp.');
    }

    const configuredHash = (process.env.MCP_AUTH_TOKEN_HASH || '').trim().toLowerCase();
    const configuredPlain = (process.env.MCP_AUTH_TOKEN || '').trim();
    const incomingHash = createHash('sha256').update(token, 'utf8').digest('hex');

    if (
      (configuredHash && safeCompare(incomingHash, configuredHash)) ||
      (configuredPlain && safeCompare(token, configuredPlain))
    ) {
      const envOrgId = (process.env.MCP_ORGANIZATION_ID || '').trim();
      const org = envOrgId
        ? await this.prisma.organization.findFirst({ where: { id: envOrgId, deletedAt: null } })
        : await this.prisma.organization.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } });
      if (!org) throw new UnauthorizedException('No active organization found for MCP API key.');
      return { organizationId: org.id, actorId: 'claude_web_mcp_key' };
    }

    const orgByKey = await this.prisma.organization.findFirst({
      where: { apiKey: token, deletedAt: null },
      select: { id: true },
    });
    if (orgByKey) {
      return { organizationId: orgByKey.id, actorId: 'org_api_key' };
    }

    throw new UnauthorizedException('Invalid MCP authentication token.');
  }

  private buildMcpServer(organizationId: string, actorId: string) {
    const server = new McpServer({
      name: 'smcc-ai-remote-mcp',
      version: '1.0.0',
    });

    const audit = (toolName: string, details: Record<string, unknown> = {}) =>
      this.integrationManager.writeAudit(organizationId, actorId, 'claude_mcp', `remote_mcp.${toolName}`, 'mcp_tool', toolName, details);

    // 1. list_social_accounts (Read-only, sanitized — never returns tokens/secrets)
    server.tool(
      'list_social_accounts',
      'List all connected social media accounts for the authorized organization (Read-only, no tokens exposed).',
      {
        provider: z.string().optional().describe('Optional platform filter e.g. facebook, instagram, linkedin, x, youtube'),
      },
      async ({ provider }) => {
        try {
          const accounts = await this.prisma.integration.findMany({
            where: { organizationId, deletedAt: null },
            select: {
              id: true,
              name: true,
              providerIdentifier: true,
              profile: true,
              disabled: true,
              refreshNeeded: true,
              inBetweenSteps: true,
            },
          });
          const filtered = provider
            ? accounts.filter((a) => a.providerIdentifier.toLowerCase().includes(provider.toLowerCase()))
            : accounts;
          await audit('list_social_accounts', { provider: provider || null, count: filtered.length });
          return jsonText({ totalAccounts: filtered.length, accounts: filtered });
        } catch (err) {
          return errText(err);
        }
      }
    );

    // 2. get_account_status (Read-only)
    server.tool(
      'get_account_status',
      'Check social account connection health (healthy, disconnected/needs reconnect, disabled).',
      {
        accountId: z.string().optional().describe('Optional specific integration ID to inspect'),
      },
      async ({ accountId }) => {
        try {
          const accounts = await this.prisma.integration.findMany({
            where: { organizationId, deletedAt: null, ...(accountId ? { id: accountId } : {}) },
            select: {
              id: true,
              name: true,
              providerIdentifier: true,
              disabled: true,
              refreshNeeded: true,
              inBetweenSteps: true,
            },
          });
          const disconnected = accounts.filter((a) => a.refreshNeeded || a.inBetweenSteps);
          const disabled = accounts.filter((a) => a.disabled && !a.refreshNeeded);
          const healthy = accounts.filter((a) => !a.disabled && !a.refreshNeeded && !a.inBetweenSteps);
          await audit('get_account_status', { accountId: accountId || null, total: accounts.length });
          return jsonText({
            summary: { total: accounts.length, healthy: healthy.length, disconnected: disconnected.length, disabled: disabled.length },
            disconnected,
            disabled,
            healthy,
          });
        } catch (err) {
          return errText(err);
        }
      }
    );

    // 3. get_scheduled_posts (Read-only)
    server.tool(
      'get_scheduled_posts',
      'Retrieve scheduled posts from Postiz and pending AI drafts for a date range (Read-only).',
      {
        startDate: z.string().optional().describe('ISO 8601 start date (defaults to 7 days ago)'),
        endDate: z.string().optional().describe('ISO 8601 end date (defaults to 30 days ahead)'),
      },
      async ({ startDate, endDate }) => {
        try {
          const start = startDate ? new Date(startDate) : new Date(Date.now() - 7 * 86400_000);
          const end = endDate ? new Date(endDate) : new Date(Date.now() + 30 * 86400_000);
          const [posts, drafts] = await Promise.all([
            this.prisma.post.findMany({
              where: { organizationId, deletedAt: null, publishDate: { gte: start, lte: end } },
              select: { id: true, content: true, publishDate: true, state: true, integrationId: true, releaseURL: true },
              orderBy: { publishDate: 'asc' },
              take: 100,
            }),
            this.prisma.aiDraft.findMany({
              where: { organizationId, status: { in: ['draft', 'pending_approval', 'approved'] } },
              orderBy: { updatedAt: 'desc' },
              take: 50,
            }),
          ]);
          await audit('get_scheduled_posts', { postsCount: posts.length, draftsCount: drafts.length });
          return jsonText({
            scheduledPostsCount: posts.length,
            scheduledPosts: posts,
            draftsCount: drafts.length,
            drafts: drafts.map((d) => ({
              id: d.id,
              title: d.title,
              status: d.status,
              scheduledAt: d.scheduledAt,
              targetIntegrationIds: JSON.parse(d.targetIntegrationIdsJson || '[]'),
            })),
          });
        } catch (err) {
          return errText(err);
        }
      }
    );

    // 4. get_workflow_executions (Read-only — reuses IntegrationManagerService)
    server.tool(
      'get_workflow_executions',
      'Retrieve n8n workflow execution history, node progress, and error messages (Read-only).',
      {
        status: z.enum(['running', 'succeeded', 'failed', 'retrying']).optional().describe('Optional status filter'),
        limit: z.number().int().min(1).max(100).optional().default(25),
      },
      async ({ status, limit }) => {
        try {
          const all = await this.integrationManager.listWorkflowExecutions(organizationId, limit);
          const filtered = status ? all.filter((e) => e.status === status) : all;
          await audit('get_workflow_executions', { status: status || 'all', count: filtered.length });
          return jsonText({ count: filtered.length, executions: filtered });
        } catch (err) {
          return errText(err);
        }
      }
    );

    // 5. create_post_draft (Draft-only — NEVER publishes)
    server.tool(
      'create_post_draft',
      'Create a new social media post draft without publishing it. Human approval is required before publishing.',
      {
        title: z.string().min(1).max(200).describe('Short campaign or post title'),
        content: z.string().min(1).max(63000).describe('Post caption / content'),
        mediaUrls: z.array(z.string().url()).optional().default([]).describe('Optional public media URLs'),
        targetAccountIds: z.array(z.string()).optional().default([]).describe('Target connected integration IDs'),
        scheduledAt: z.string().optional().describe('Optional ISO 8601 schedule timestamp'),
      },
      async ({ title, content, mediaUrls, targetAccountIds, scheduledAt }) => {
        try {
          const draft = await this.prisma.aiDraft.create({
            data: {
              organizationId,
              createdByUserId: actorId,
              title,
              content,
              mediaUrlsJson: JSON.stringify(mediaUrls),
              targetIntegrationIdsJson: JSON.stringify(targetAccountIds),
              scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
              status: 'draft',
            },
          });
          await audit('create_post_draft', { draftId: draft.id, targetCount: targetAccountIds.length });
          return jsonText({
            draft: {
              id: draft.id,
              title: draft.title,
              status: draft.status,
              scheduledAt: draft.scheduledAt,
              targetAccountIds,
            },
            notice: 'Draft created. Publishing requires human approval in the Approval Center.',
          });
        } catch (err) {
          return errText(err);
        }
      }
    );

    // 6. submit_post_for_approval (Controlled state change — NEVER approves or publishes)
    server.tool(
      'submit_post_for_approval',
      'Validate and submit an existing draft to the Human Approval Center after explicit user confirmation. Does NOT approve or publish.',
      {
        draftId: z.string().min(1).describe('Draft ID created via create_post_draft'),
        confirmed: z.boolean().describe('Must be true only after the user explicitly confirms submission'),
        note: z.string().max(500).optional().default('').describe('Optional note for the human reviewer'),
      },
      async ({ draftId, confirmed, note }) => {
        try {
          if (!confirmed) {
            await audit('submit_post_for_approval.rejected_unconfirmed', { draftId });
            return errText('Explicit confirmation (confirmed: true) is required before submitting for human approval.');
          }
          const existing = await this.prisma.aiDraft.findFirst({ where: { id: draftId, organizationId } });
          if (!existing) return errText(`Draft not found: ${draftId}`);
          if (existing.status !== 'draft') {
            return errText(`Draft ${draftId} is in status '${existing.status}' and cannot be submitted.`);
          }
          const validation = await this.aiCommandCenter.validateDraft(organizationId, draftId);
          if (!validation.valid) {
            return jsonText({ submitted: false, reason: 'Draft failed validation.', validation });
          }
          const updated = await this.prisma.aiDraft.update({
            where: { id: existing.id },
            data: { status: 'pending_approval', reviewNote: note || null },
          });
          await audit('submit_post_for_approval', { draftId: updated.id, status: updated.status });
          return jsonText({
            submitted: true,
            draft: { id: updated.id, title: updated.title, status: updated.status },
            validation,
            notice: 'Draft is now awaiting human approval in SMCC-AI Approval Center. Claude cannot approve or publish posts.',
          });
        } catch (err) {
          return errText(err);
        }
      }
    );

    // 7. get_analytics (Read-only)
    server.tool(
      'get_analytics',
      'Retrieve available post publishing analytics, state counts, and draft/workflow pipeline metrics (Read-only).',
      {},
      async () => {
        try {
          const [postsByState, draftsByStatus, wfByStatus, totalAccounts] = await Promise.all([
            this.prisma.post.groupBy({ by: ['state'], where: { organizationId, deletedAt: null }, _count: true }),
            this.prisma.aiDraft.groupBy({ by: ['status'], where: { organizationId }, _count: true }),
            this.prisma.workflowExecution.groupBy({ by: ['status'], where: { organizationId }, _count: true }),
            this.prisma.integration.count({ where: { organizationId, deletedAt: null } }),
          ]);
          const summary = {
            connectedAccounts: totalAccounts,
            postsByState: Object.fromEntries(postsByState.map((r) => [r.state, r._count])),
            draftsByStatus: Object.fromEntries(draftsByStatus.map((r) => [r.status, r._count])),
            workflowsByStatus: Object.fromEntries(wfByStatus.map((r) => [r.status, r._count])),
          };
          await audit('get_analytics', { connectedAccounts: totalAccounts });
          return jsonText(summary);
        } catch (err) {
          return errText(err);
        }
      }
    );

    return server;
  }

  async handleStreamableHttp(req: Request, res: Response) {
    const { organizationId, actorId } = await this.authenticateRequest(req);
    const server = this.buildMcpServer(organizationId, actorId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }
}
