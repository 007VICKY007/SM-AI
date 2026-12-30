import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { IntegrationManagerService } from '@gitroom/backend/services/control-center/integration-manager.service';
import { AiCommandCenterService } from '@gitroom/backend/services/control-center/ai-command-center.service';

@ApiTags('Integration Manager & AI Command Center')
@Controller('integration-manager')
export class IntegrationManagerController {
  constructor(
    private readonly integrationManager: IntegrationManagerService,
    private readonly aiCommandCenter: AiCommandCenterService
  ) {}

  @Get('/overview')
  getOverview(@GetOrgFromRequest() org: Organization) {
    return this.integrationManager.getOverview(org.id);
  }

  // --- Claude AI ---
  @Post('/claude/configure')
  configureClaude(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: { apiKey?: string; model?: string; remoteMcpUrl?: string; remoteMcpToken?: string }
  ) {
    return this.integrationManager.configureClaude(org.id, user.id, body);
  }

  @Post('/claude/test')
  testClaude(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this.integrationManager.testClaudeConnection(org.id, user.id);
  }

  // --- n8n Cloud & MCP ---
  @Post('/n8n/configure')
  configureN8n(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: Record<string, any>
  ) {
    return this.integrationManager.configureN8n(org.id, user.id, body);
  }

  @Post('/n8n/oauth/start')
  startN8nOAuth(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this.integrationManager.startN8nOAuth(org.id, user.id);
  }

  @Post('/n8n/test')
  testN8n(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this.integrationManager.testN8nConnection(org.id, user.id);
  }

  // --- Disconnect & Tool Permissions ---
  @Delete('/:provider')
  disconnect(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('provider') provider: string
  ) {
    return this.integrationManager.disconnectIntegration(org.id, user.id, provider);
  }

  @Patch('/tools/:permissionId')
  toggleTool(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('permissionId') permissionId: string,
    @Body() body: { enabled: boolean }
  ) {
    return this.integrationManager.toggleToolPermission(org.id, user.id, permissionId, Boolean(body?.enabled));
  }

  // --- AI Command Center Chat ---
  @Get('/chat/conversations')
  listConversations(@GetOrgFromRequest() org: Organization) {
    return this.aiCommandCenter.listConversations(org.id);
  }

  @Post('/chat/conversations')
  createConversation(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: { title?: string }
  ) {
    return this.aiCommandCenter.createConversation(org.id, user.id, body?.title);
  }

  @Get('/chat/conversations/:id')
  getConversation(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this.aiCommandCenter.getConversationMessages(org.id, id);
  }

  @Post('/chat/message')
  sendMessage(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: { conversationId?: string; message: string; attachments?: Array<{ url: string; type: string; name?: string }> }
  ) {
    return this.aiCommandCenter.sendMessage(org.id, user.id, body);
  }

  // --- Human Approval Center ---
  @Get('/drafts')
  listDrafts(@GetOrgFromRequest() org: Organization, @Query('status') status?: string) {
    return this.aiCommandCenter.listDrafts(org.id, status);
  }

  @Patch('/drafts/:id')
  editDraft(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: any
  ) {
    return this.aiCommandCenter.editDraftHuman(org.id, user.id, id, body);
  }

  @Post('/drafts/:id/approve')
  approveDraft(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: { reviewNote?: string }
  ) {
    return this.aiCommandCenter.approveDraftHuman(org.id, user.id, id, body?.reviewNote);
  }

  @Post('/drafts/:id/reject')
  rejectDraft(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: { reviewNote?: string }
  ) {
    return this.aiCommandCenter.rejectDraftHuman(org.id, user.id, id, body?.reviewNote);
  }

  // --- Workflow Monitor ---
  @Get('/workflows/executions')
  listExecutions(@GetOrgFromRequest() org: Organization, @Query('limit') limit?: string) {
    return this.integrationManager.listWorkflowExecutions(org.id, limit ? Number(limit) : 50);
  }

  @Post('/workflows/executions/:executionId/retry')
  retryExecution(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('executionId') executionId: string
  ) {
    return this.integrationManager.retryWorkflowExecution(org.id, user.id, executionId);
  }

  @Post('/workflows/sync')
  syncExecutions(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this.integrationManager.syncN8nExecutions(org.id, user.id);
  }

  @Post('/workflows/simulate')
  simulateExecution(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this.integrationManager.simulateWorkflowExecution(org.id, user.id);
  }
}
