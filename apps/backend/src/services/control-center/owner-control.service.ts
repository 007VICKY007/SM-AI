import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Role } from '@prisma/client';
import { IntegrationManagerService } from './integration-manager.service';

export type SmccRole = 'OWNER' | 'ADMIN' | 'USER';

@Injectable()
export class OwnerControlService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationManager: IntegrationManagerService
  ) {}

  async resolveUserRole(userId: string, organizationId: string): Promise<{
    role: SmccRole;
    isOwner: boolean;
    isAdmin: boolean;
    email: string;
    name: string | null;
  }> {
    const [user, membership] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true, isSuperAdmin: true },
      }),
      this.prisma.userOrganization.findFirst({
        where: { userId, organizationId },
        select: { role: true, disabled: true },
      }),
    ]);

    if (!user) throw new ForbiddenException('User not found.');
    if (membership?.disabled) throw new ForbiddenException('Your workspace access is disabled.');

    const isOwner = Boolean(user.isSuperAdmin || membership?.role === Role.SUPERADMIN);
    const isAdmin = isOwner || membership?.role === Role.ADMIN;
    const role: SmccRole = isOwner ? 'OWNER' : membership?.role === Role.ADMIN ? 'ADMIN' : 'USER';

    return { role, isOwner, isAdmin, email: user.email, name: user.name };
  }

  async assertOwner(userId: string, organizationId: string) {
    const info = await this.resolveUserRole(userId, organizationId);
    if (!info.isOwner) {
      throw new ForbiddenException('Owner access required. Only the platform OWNER can access Master Control.');
    }
    return info;
  }

  async getMasterOverview(userId: string, organizationId: string) {
    await this.assertOwner(userId, organizationId);

    const [
      totalUsers,
      activeWorkspaces,
      connectedAccounts,
      scheduledPosts,
      publishedPosts,
      failedPosts,
      publishingQueue,
      recentActivities,
      integrationConnections,
      recentWorkflows,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.organization.count({ where: { deletedAt: null } }),
      this.prisma.integration.count({ where: { deletedAt: null } }),
      this.prisma.post.count({ where: { deletedAt: null, state: 'QUEUE' } }),
      this.prisma.post.count({ where: { deletedAt: null, state: 'PUBLISHED' } }),
      this.prisma.post.count({ where: { deletedAt: null, state: 'ERROR' } }),
      this.prisma.post.findMany({
        where: { deletedAt: null, state: { in: ['QUEUE', 'ERROR'] } },
        orderBy: { publishDate: 'asc' },
        take: 25,
        select: {
          id: true,
          content: true,
          state: true,
          publishDate: true,
          error: true,
          organizationId: true,
          integration: { select: { name: true, providerIdentifier: true } },
        },
      }),
      this.prisma.controlAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.integrationConnection.findMany({
        select: { id: true, provider: true, name: true, status: true, lastCheckedAt: true, lastError: true },
      }),
      this.prisma.workflowExecution.findMany({
        orderBy: { startedAt: 'desc' },
        take: 10,
      }),
    ]);

    return {
      kpis: {
        totalUsers,
        activeWorkspaces,
        connectedAccounts,
        scheduledPosts,
        publishedPosts,
        failedPosts,
      },
      platformHealth: {
        database: 'healthy',
        remoteMcp: process.env.MCP_AUTH_TOKEN_HASH ? 'configured' : 'unconfigured',
        facebookBusiness: process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_LOGIN_CONFIG_ID ? 'configured' : 'unconfigured',
        claudeAi: integrationConnections.find((c) => c.provider === 'claude_api')?.status || 'disconnected',
        n8nCloud: integrationConnections.find((c) => c.provider === 'n8n_mcp')?.status || 'disconnected',
      },
      publishingQueue,
      integrationConnections,
      recentWorkflows,
      recentActivities: recentActivities.map((a) => ({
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

  async listAllUsers(userId: string, organizationId: string) {
    await this.assertOwner(userId, organizationId);
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        name: true,
        activated: true,
        isSuperAdmin: true,
        createdAt: true,
        organizations: {
          select: {
            id: true,
            role: true,
            disabled: true,
            organization: { select: { id: true, name: true } },
          },
        },
      },
    });

    return users.map((u) => {
      const primaryOrg = u.organizations[0];
      const mappedRole: SmccRole =
        u.isSuperAdmin || primaryOrg?.role === Role.SUPERADMIN
          ? 'OWNER'
          : primaryOrg?.role === Role.ADMIN
          ? 'ADMIN'
          : 'USER';
      return {
        id: u.id,
        email: u.email,
        name: u.name || u.email.split('@')[0],
        activated: u.activated,
        role: mappedRole,
        workspaceName: primaryOrg?.organization?.name || 'Unassigned',
        workspaceId: primaryOrg?.organization?.id || null,
        createdAt: u.createdAt,
      };
    });
  }

  async updateUserRole(ownerUserId: string, ownerOrgId: string, targetUserId: string, nextRole: SmccRole) {
    await this.assertOwner(ownerUserId, ownerOrgId);
    if (!['OWNER', 'ADMIN', 'USER'].includes(nextRole)) {
      throw new BadRequestException('Invalid role. Must be OWNER, ADMIN, or USER.');
    }

    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw new NotFoundException('Target user not found.');
    if (target.id === ownerUserId && nextRole !== 'OWNER') {
      throw new BadRequestException('You cannot demote your own OWNER account.');
    }

    const prismaRole = nextRole === 'OWNER' ? Role.SUPERADMIN : nextRole === 'ADMIN' ? Role.ADMIN : Role.USER;
    await this.prisma.user.update({
      where: { id: targetUserId },
      data: { isSuperAdmin: nextRole === 'OWNER' },
    });
    await this.prisma.userOrganization.updateMany({
      where: { userId: targetUserId },
      data: { role: prismaRole },
    });

    await this.integrationManager.writeAudit(ownerOrgId, ownerUserId, 'user', 'owner.user_role_updated', 'user', targetUserId, {
      targetEmail: target.email,
      nextRole,
    });

    return { ok: true, userId: targetUserId, role: nextRole };
  }

  async updateUserActivation(ownerUserId: string, ownerOrgId: string, targetUserId: string, activated: boolean) {
    await this.assertOwner(ownerUserId, ownerOrgId);
    if (targetUserId === ownerUserId && !activated) {
      throw new BadRequestException('You cannot deactivate your own OWNER account.');
    }
    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: { activated },
      select: { id: true, email: true, activated: true },
    });
    await this.integrationManager.writeAudit(ownerOrgId, ownerUserId, 'user', 'owner.user_status_updated', 'user', targetUserId, {
      activated,
    });
    return updated;
  }
}
