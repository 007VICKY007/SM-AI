import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { decryptJson } from './crypto.helper';
import { IntegrationManagerService } from './integration-manager.service';

const CLAUDE_TOOL_DEFINITIONS = [
  {
    name: 'list_accounts',
    description: 'List all connected social media accounts for the current organization (read-only).',
    input_schema: {
      type: 'object',
      properties: {
        provider: { type: 'string', description: 'Optional platform filter e.g. instagram, facebook, linkedin, x, youtube' },
      },
    },
  },
  {
    name: 'get_account_health',
    description: 'Check connected social accounts for expired tokens, disconnected channels, or disabled status.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_calendar',
    description: 'Read scheduled posts from Postiz and local drafts in a date range.',
    input_schema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', description: 'ISO 8601 start date' },
        endDate: { type: 'string', description: 'ISO 8601 end date' },
      },
    },
  },
  {
    name: 'get_post_status',
    description: 'Check the approval or publishing status of a draft or Postiz post.',
    input_schema: {
      type: 'object',
      properties: {
        draftId: { type: 'string' },
        postizPostId: { type: 'string' },
      },
    },
  },
  {
    name: 'get_performance',
    description: 'Retrieve available post performance summary and pipeline counts.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'create_draft',
    description: 'Create a new social media post draft without publishing. Requires human approval before publishing.',
    input_schema: {
      type: 'object',
      required: ['title', 'content'],
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        mediaUrls: { type: 'array', items: { type: 'string' } },
        targetIntegrationIds: { type: 'array', items: { type: 'string' } },
        scheduledAt: { type: 'string', description: 'ISO 8601 schedule timestamp' },
      },
    },
  },
  {
    name: 'update_draft',
    description: 'Update an existing unapproved or rejected draft.',
    input_schema: {
      type: 'object',
      required: ['draftId'],
      properties: {
        draftId: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        mediaUrls: { type: 'array', items: { type: 'string' } },
        targetIntegrationIds: { type: 'array', items: { type: 'string' } },
        scheduledAt: { type: 'string' },
      },
    },
  },
  {
    name: 'validate_draft',
    description: 'Validate a draft against caption limits, target accounts, media URLs, and schedule time.',
    input_schema: {
      type: 'object',
      required: ['draftId'],
      properties: { draftId: { type: 'string' } },
    },
  },
  {
    name: 'submit_for_approval',
    description: 'Submit a validated draft to the Human Approval Center after explicit user confirmation. Cannot approve or publish.',
    input_schema: {
      type: 'object',
      required: ['draftId', 'confirmed'],
      properties: {
        draftId: { type: 'string' },
        confirmed: { type: 'boolean', description: 'Must be true only after user explicitly confirms submission' },
        note: { type: 'string' },
      },
    },
  },
  {
    name: 'get_n8n_workflows_status',
    description: 'Inspect recent and failed n8n workflow executions (read-only).',
    input_schema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Optional filter: running | succeeded | failed' },
      },
    },
  },
];

@Injectable()
export class AiCommandCenterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationManager: IntegrationManagerService
  ) {}

  // ==========================================================================
  // Conversations
  // ==========================================================================
  async listConversations(organizationId: string) {
    return this.prisma.aiConversation.findMany({
      where: { organizationId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
  }

  async createConversation(organizationId: string, userId: string, title = 'New Conversation') {
    return this.prisma.aiConversation.create({
      data: { organizationId, userId, title },
    });
  }

  async getConversationMessages(organizationId: string, conversationId: string) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, organizationId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conv) throw new NotFoundException('Conversation not found.');
    return {
      ...conv,
      messages: conv.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        attachments: JSON.parse(m.attachmentsJson || '[]'),
        toolCalls: JSON.parse(m.toolCallsJson || '[]'),
        createdAt: m.createdAt,
      })),
    };
  }

  // ==========================================================================
  // Authorized Tool Execution (Strict Org Isolation + Permission Checks)
  // ==========================================================================
  async executeAuthorizedTool(
    organizationId: string,
    userId: string,
    connectionId: string,
    toolName: string,
    input: Record<string, any>
  ) {
    // Hard block autonomous approve/publish regardless of prompt injection
    if (/^(approve|publish|delete_workflow|modify_workflow)/i.test(toolName)) {
      await this.integrationManager.writeAudit(organizationId, userId, 'claude_mcp', 'tool.blocked', 'mcp_tool', toolName, {
        reason: 'Autonomous approve/publish is forbidden by security policy',
      });
      throw new ForbiddenException(`Tool '${toolName}' is forbidden. Human approval is required.`);
    }

    const perm = await this.prisma.mcpToolPermission.findUnique({
      where: { connectionId_toolName: { connectionId, toolName } },
    });
    if (perm && !perm.enabled) {
      await this.integrationManager.writeAudit(organizationId, userId, 'claude_mcp', 'tool.denied_disabled', 'mcp_tool', toolName, {});
      return { error: `Tool '${toolName}' is currently disabled in Settings -> Integrations.` };
    }

    let result: unknown;
    switch (toolName) {
      case 'list_accounts': {
        const accounts = await this.prisma.integration.findMany({
          where: { organizationId, deletedAt: null },
          select: { id: true, name: true, providerIdentifier: true, disabled: true, refreshNeeded: true, inBetweenSteps: true },
        });
        const filtered = input.provider
          ? accounts.filter((a) => a.providerIdentifier.toLowerCase().includes(String(input.provider).toLowerCase()))
          : accounts;
        result = { totalAccounts: filtered.length, accounts: filtered };
        break;
      }

      case 'get_account_health': {
        const accounts = await this.prisma.integration.findMany({
          where: { organizationId, deletedAt: null },
          select: { id: true, name: true, providerIdentifier: true, disabled: true, refreshNeeded: true, inBetweenSteps: true },
        });
        const disconnected = accounts.filter((a) => a.refreshNeeded || a.inBetweenSteps);
        const disabled = accounts.filter((a) => a.disabled && !a.refreshNeeded);
        result = {
          total: accounts.length,
          healthy: accounts.length - disconnected.length - disabled.length,
          disconnected,
          disabled,
        };
        break;
      }

      case 'get_calendar': {
        const start = input.startDate ? new Date(input.startDate) : new Date(Date.now() - 7 * 86400_000);
        const end = input.endDate ? new Date(input.endDate) : new Date(Date.now() + 30 * 86400_000);
        const [posts, drafts] = await Promise.all([
          this.prisma.post.findMany({
            where: { organizationId, deletedAt: null, publishDate: { gte: start, lte: end } },
            select: { id: true, content: true, publishDate: true, state: true, integrationId: true },
            orderBy: { publishDate: 'asc' },
            take: 100,
          }),
          this.prisma.aiDraft.findMany({
            where: { organizationId, status: { in: ['draft', 'pending_approval', 'approved'] } },
            orderBy: { createdAt: 'desc' },
            take: 50,
          }),
        ]);
        result = { scheduledPostsCount: posts.length, scheduledPosts: posts, localDraftsCount: drafts.length, localDrafts: drafts };
        break;
      }

      case 'get_post_status': {
        const draft = input.draftId
          ? await this.prisma.aiDraft.findFirst({ where: { id: input.draftId, organizationId } })
          : null;
        const post = input.postizPostId
          ? await this.prisma.post.findFirst({
              where: { id: input.postizPostId, organizationId },
              select: { id: true, state: true, publishDate: true, releaseURL: true, error: true },
            })
          : null;
        result = { draft, post };
        break;
      }

      case 'get_performance': {
        const [postsByState, draftsByStatus] = await Promise.all([
          this.prisma.post.groupBy({ by: ['state'], where: { organizationId, deletedAt: null }, _count: true }),
          this.prisma.aiDraft.groupBy({ by: ['status'], where: { organizationId }, _count: true }),
        ]);
        result = {
          postsByState: Object.fromEntries(postsByState.map((r) => [r.state, r._count])),
          draftsByStatus: Object.fromEntries(draftsByStatus.map((r) => [r.status, r._count])),
        };
        break;
      }

      case 'create_draft': {
        const draft = await this.prisma.aiDraft.create({
          data: {
            organizationId,
            createdByUserId: userId,
            title: String(input.title || 'Untitled Draft'),
            content: String(input.content || ''),
            mediaUrlsJson: JSON.stringify(input.mediaUrls || []),
            targetIntegrationIdsJson: JSON.stringify(input.targetIntegrationIds || []),
            scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
            status: 'draft',
          },
        });
        result = { draft, notice: 'Draft created. Must be validated and approved by a human before publishing.' };
        break;
      }

      case 'update_draft': {
        const existing = await this.prisma.aiDraft.findFirst({ where: { id: input.draftId, organizationId } });
        if (!existing) {
          result = { error: `Draft ${input.draftId} not found.` };
          break;
        }
        if (!['draft', 'rejected'].includes(existing.status)) {
          result = { error: `Claude cannot edit draft in status '${existing.status}'. Only unapproved or rejected drafts can be edited by AI.` };
          break;
        }
        const updated = await this.prisma.aiDraft.update({
          where: { id: existing.id },
          data: {
            title: input.title ?? existing.title,
            content: input.content ?? existing.content,
            mediaUrlsJson: input.mediaUrls ? JSON.stringify(input.mediaUrls) : existing.mediaUrlsJson,
            targetIntegrationIdsJson: input.targetIntegrationIds
              ? JSON.stringify(input.targetIntegrationIds)
              : existing.targetIntegrationIdsJson,
            scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : existing.scheduledAt,
            status: 'draft',
          },
        });
        result = { draft: updated };
        break;
      }

      case 'validate_draft': {
        result = await this.validateDraft(organizationId, String(input.draftId));
        break;
      }

      case 'submit_for_approval': {
        if (!input.confirmed) {
          result = { submitted: false, error: 'Explicit confirmation (confirmed: true) is required before submitting for approval.' };
          break;
        }
        const existing = await this.prisma.aiDraft.findFirst({ where: { id: input.draftId, organizationId } });
        if (!existing) {
          result = { submitted: false, error: `Draft ${input.draftId} not found.` };
          break;
        }
        const validation = await this.validateDraft(organizationId, existing.id);
        if (!validation.valid) {
          result = { submitted: false, reason: 'Draft failed validation.', validation };
          break;
        }
        const updated = await this.prisma.aiDraft.update({
          where: { id: existing.id },
          data: { status: 'pending_approval', reviewNote: input.note || null },
        });
        result = {
          submitted: true,
          draft: updated,
          notice: 'Submitted to Human Approval Center. Claude cannot approve or publish posts.',
        };
        break;
      }

      case 'get_n8n_workflows_status': {
        const rows = await this.prisma.workflowExecution.findMany({
          where: { organizationId, ...(input.status ? { status: input.status } : {}) },
          orderBy: { startedAt: 'desc' },
          take: 25,
        });
        result = { count: rows.length, executions: rows };
        break;
      }

      default:
        result = { error: `Unknown or unauthorized tool: ${toolName}` };
    }

    await this.integrationManager.writeAudit(organizationId, userId, 'claude_mcp', `tool.${toolName}`, 'mcp_tool', toolName, {
      inputKeys: Object.keys(input || {}),
    });

    return result;
  }

  async validateDraft(organizationId: string, draftId: string) {
    const draft = await this.prisma.aiDraft.findFirst({ where: { id: draftId, organizationId } });
    if (!draft) throw new NotFoundException(`Draft ${draftId} not found.`);

    const errors: string[] = [];
    const warnings: string[] = [];
    const targetIds: string[] = JSON.parse(draft.targetIntegrationIdsJson || '[]');
    const mediaUrls: string[] = JSON.parse(draft.mediaUrlsJson || '[]');

    if (!draft.content.trim()) errors.push('Draft content cannot be empty.');
    if (draft.content.length > 2200) warnings.push('Caption exceeds Instagram 2,200-character limit.');

    if (targetIds.length === 0) {
      warnings.push('No social accounts selected yet.');
    } else {
      const accounts = await this.prisma.integration.findMany({
        where: { organizationId, id: { in: targetIds }, deletedAt: null },
      });
      const map = new Map(accounts.map((a) => [a.id, a]));
      for (const id of targetIds) {
        const acc = map.get(id);
        if (!acc) errors.push(`Account '${id}' does not belong to this organization or is disconnected.`);
        else if (acc.refreshNeeded || acc.disabled) errors.push(`Account '${acc.name}' needs reconnection or is disabled.`);
      }
    }

    if (draft.scheduledAt && draft.scheduledAt.getTime() < Date.now() - 60_000) {
      errors.push('Scheduled publish time is in the past.');
    }

    for (const url of mediaUrls) {
      if (!/^https?:\/\//i.test(url)) errors.push(`Invalid media URL: ${url}`);
    }

    const validation = { draftId, valid: errors.length === 0, errors, warnings, checkedAt: new Date().toISOString() };
    await this.prisma.aiDraft.update({
      where: { id: draft.id },
      data: { validationJson: JSON.stringify(validation) },
    });
    return validation;
  }

  // ==========================================================================
  // Claude Chat with Live Tool Execution Loop
  // ==========================================================================
  async sendMessage(
    organizationId: string,
    userId: string,
    input: { conversationId?: string; message: string; attachments?: Array<{ url: string; type: string; name?: string }> }
  ) {
    if (!input.message?.trim()) throw new BadRequestException('Message cannot be empty.');

    const claudeConn = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'claude_api' },
      include: { toolPermissions: true },
    });
    if (!claudeConn || claudeConn.status !== 'connected') {
      throw new BadRequestException('Claude AI is not connected. Configure and test Claude AI in Settings -> Integrations first.');
    }

    const creds = decryptJson<{ apiKey?: string }>(claudeConn.encryptedCredentials);
    const cfg = JSON.parse(claudeConn.configJson || '{}');
    if (!creds.apiKey) throw new BadRequestException('Missing Anthropic API key.');

    const conv = input.conversationId
      ? await this.prisma.aiConversation.findFirst({ where: { id: input.conversationId, organizationId } })
      : await this.prisma.aiConversation.create({
          data: { organizationId, userId, title: input.message.slice(0, 60) },
        });
    if (!conv) throw new NotFoundException('Conversation not found.');

    const attachments = input.attachments || [];
    await this.prisma.aiMessage.create({
      data: {
        conversationId: conv.id,
        role: 'user',
        content: input.message,
        attachmentsJson: JSON.stringify(attachments),
      },
    });

    const history = await this.prisma.aiMessage.findMany({
      where: { conversationId: conv.id },
      orderBy: { createdAt: 'asc' },
      take: 24,
    });

    const enabledSet = new Set(
      claudeConn.toolPermissions.filter((p) => p.enabled).map((p) => p.toolName)
    );
    const activeTools = CLAUDE_TOOL_DEFINITIONS.filter((t) => enabledSet.size === 0 || enabledSet.has(t.name));

    const anthropicMessages: any[] = history.map((m) => {
      const att = JSON.parse(m.attachmentsJson || '[]');
      const attText = att.length ? `\n[Attached Media: ${att.map((a: any) => a.url).join(', ')}]` : '';
      return { role: m.role, content: `${m.content}${attText}` };
    });

    const systemPrompt = [
      'You are the SocialAI Control Center assistant powered by Claude.',
      'You help users inspect connected social accounts, check scheduled posts, monitor n8n workflows, generate captions/hashtags/campaigns, and prepare drafts.',
      'STRICT SECURITY RULE: You can NEVER approve or directly publish posts. You may only create/update/validate drafts and call submit_for_approval after explicit user confirmation.',
      'Always explain clearly what tools you called and summarize the results.',
    ].join(' ');

    const toolTraces: Array<{ name: string; input: any; result: any }> = [];
    let finalText = '';

    for (let step = 0; step < 5; step++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': creds.apiKey,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: cfg.model || 'claude-sonnet-4-20250514',
          max_tokens: 1600,
          system: systemPrompt,
          tools: activeTools,
          messages: anthropicMessages,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new BadRequestException(`Anthropic API error (${res.status}): ${errText.slice(0, 260)}`);
      }

      const data = (await res.json()) as { content: any[]; stop_reason: string };
      const textBlocks = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text);
      const toolUseBlocks = (data.content || []).filter((b) => b.type === 'tool_use');

      if (toolUseBlocks.length === 0) {
        finalText = textBlocks.join('\n').trim();
        break;
      }

      anthropicMessages.push({ role: 'assistant', content: data.content });
      const toolResults: any[] = [];

      for (const tu of toolUseBlocks) {
        const output = await this.executeAuthorizedTool(organizationId, userId, claudeConn.id, tu.name, tu.input || {});
        toolTraces.push({ name: tu.name, input: tu.input || {}, result: output });
        toolResults.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: JSON.stringify(output),
        });
      }

      anthropicMessages.push({ role: 'user', content: toolResults });
      if (step === 4) {
        finalText = textBlocks.join('\n').trim() || 'Completed tool execution. See tool traces above.';
      }
    }

    const assistantMsg = await this.prisma.aiMessage.create({
      data: {
        conversationId: conv.id,
        role: 'assistant',
        content: finalText || 'Done.',
        toolCallsJson: JSON.stringify(toolTraces),
      },
    });

    await this.prisma.aiConversation.update({
      where: { id: conv.id },
      data: { updatedAt: new Date() },
    });

    return {
      conversationId: conv.id,
      message: {
        id: assistantMsg.id,
        role: 'assistant',
        content: assistantMsg.content,
        toolCalls: toolTraces,
        createdAt: assistantMsg.createdAt,
      },
    };
  }

  // ==========================================================================
  // Human Approval Center (Human-Only Actions + Edit Invalidates Approval)
  // ==========================================================================
  async listDrafts(organizationId: string, status?: string) {
    const rows = await this.prisma.aiDraft.findMany({
      where: { organizationId, ...(status ? { status } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return rows.map((d) => ({
      ...d,
      mediaUrls: JSON.parse(d.mediaUrlsJson || '[]'),
      targetIntegrationIds: JSON.parse(d.targetIntegrationIdsJson || '[]'),
      postizPostIds: JSON.parse(d.postizPostIdsJson || '[]'),
      validation: d.validationJson ? JSON.parse(d.validationJson) : null,
    }));
  }

  async editDraftHuman(
    organizationId: string,
    userId: string,
    draftId: string,
    patch: { title?: string; content?: string; mediaUrls?: string[]; targetIntegrationIds?: string[]; scheduledAt?: string | null }
  ) {
    const existing = await this.prisma.aiDraft.findFirst({ where: { id: draftId, organizationId } });
    if (!existing) throw new NotFoundException('Draft not found.');

    const wasApproved = existing.status === 'approved';
    const updated = await this.prisma.aiDraft.update({
      where: { id: existing.id },
      data: {
        title: patch.title ?? existing.title,
        content: patch.content ?? existing.content,
        mediaUrlsJson: patch.mediaUrls ? JSON.stringify(patch.mediaUrls) : existing.mediaUrlsJson,
        targetIntegrationIdsJson: patch.targetIntegrationIds
          ? JSON.stringify(patch.targetIntegrationIds)
          : existing.targetIntegrationIdsJson,
        scheduledAt: patch.scheduledAt !== undefined ? (patch.scheduledAt ? new Date(patch.scheduledAt) : null) : existing.scheduledAt,
        // Security invariant: editing after approval invalidates prior approval
        ...(wasApproved
          ? {
              status: 'draft',
              approvedByUserId: null,
              approvedAt: null,
              approvalVersion: existing.approvalVersion + 1,
            }
          : {}),
      },
    });

    await this.integrationManager.writeAudit(
      organizationId,
      userId,
      'user',
      wasApproved ? 'draft.approval_invalidated_by_edit' : 'draft.edited',
      'draft',
      existing.id,
      { wasApproved, approvalVersion: updated.approvalVersion }
    );

    return { draft: updated, approvalInvalidated: wasApproved };
  }

  async approveDraftHuman(organizationId: string, userId: string, draftId: string, reviewNote = '') {
    const draft = await this.prisma.aiDraft.findFirst({ where: { id: draftId, organizationId } });
    if (!draft) throw new NotFoundException('Draft not found.');
    if (!['pending_approval', 'draft'].includes(draft.status)) {
      throw new BadRequestException(`Draft cannot be approved from status '${draft.status}'.`);
    }

    const validation = await this.validateDraft(organizationId, draft.id);
    if (!validation.valid) {
      throw new BadRequestException(`Draft failed validation: ${validation.errors.join('; ')}`);
    }

    const n8nConn = await this.prisma.integrationConnection.findFirst({
      where: { organizationId, provider: 'n8n_mcp' },
    });
    const n8nCfg = n8nConn ? JSON.parse(n8nConn.configJson || '{}') : {};
    let webhookDispatched = false;

    if (n8nCfg.approvalWebhookUrl) {
      try {
        const res = await fetch(n8nCfg.approvalWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'draft.approved',
            organizationId,
            approvedByUserId: userId,
            draft: {
              id: draft.id,
              title: draft.title,
              content: draft.content,
              mediaUrls: JSON.parse(draft.mediaUrlsJson || '[]'),
              targetIntegrationIds: JSON.parse(draft.targetIntegrationIdsJson || '[]'),
              scheduledAt: draft.scheduledAt,
            },
          }),
        });
        webhookDispatched = res.ok;
      } catch {
        webhookDispatched = false;
      }
    }

    const updated = await this.prisma.aiDraft.update({
      where: { id: draft.id },
      data: {
        status: 'approved',
        approvedByUserId: userId,
        approvedAt: new Date(),
        reviewNote: reviewNote || null,
      },
    });

    await this.integrationManager.writeAudit(organizationId, userId, 'user', 'draft.approved', 'draft', draft.id, {
      reviewNote,
      webhookDispatched,
    });

    return { draft: updated, webhookDispatched };
  }

  async rejectDraftHuman(organizationId: string, userId: string, draftId: string, reviewNote = '') {
    const draft = await this.prisma.aiDraft.findFirst({ where: { id: draftId, organizationId } });
    if (!draft) throw new NotFoundException('Draft not found.');

    const updated = await this.prisma.aiDraft.update({
      where: { id: draft.id },
      data: {
        status: 'rejected',
        approvedByUserId: null,
        approvedAt: null,
        reviewNote: reviewNote || 'Rejected by reviewer',
      },
    });

    await this.integrationManager.writeAudit(organizationId, userId, 'user', 'draft.rejected', 'draft', draft.id, {
      reviewNote,
    });

    return { draft: updated };
  }
}
