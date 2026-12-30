import { Body, Controller, Get, Headers, Post, Query, Res, UnauthorizedException } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { IntegrationManagerService } from '@gitroom/backend/services/control-center/integration-manager.service';

@ApiTags('Integration Manager Callbacks')
@Controller('integration-manager')
export class IntegrationManagerCallbackController {
  constructor(
    private readonly integrationManager: IntegrationManagerService,
    private readonly prisma: PrismaService
  ) {}

  @Get('/n8n/oauth/callback')
  async n8nOAuthCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response
  ) {
    const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
    if (error) {
      return res.redirect(`${frontendBase}/settings?tab=integrations&oauth_error=${encodeURIComponent(error)}`);
    }
    try {
      await this.integrationManager.handleN8nOAuthCallback(code, state);
      return res.redirect(`${frontendBase}/settings?tab=integrations&oauth_connected=n8n`);
    } catch (err: any) {
      return res.redirect(`${frontendBase}/settings?tab=integrations&oauth_error=${encodeURIComponent(err.message || 'OAuth failed')}`);
    }
  }

  /**
   * Authenticated n8n execution callback webhook using the organization's Postiz API key.
   */
  @Post('/workflows/callback')
  async workflowExecutionCallback(
    @Headers('x-api-key') xApiKey: string,
    @Headers('authorization') authHeader: string,
    @Body() body: any
  ) {
    const token = xApiKey || (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader);
    if (!token) throw new UnauthorizedException('Missing x-api-key or Authorization header.');

    const org = await this.prisma.organization.findFirst({ where: { apiKey: token, deletedAt: null } });
    if (!org) throw new UnauthorizedException('Invalid organization API key.');

    const row = await this.integrationManager.recordWorkflowCallback(org.id, body);
    return { ok: true, executionId: row.executionId, status: row.status };
  }
}
