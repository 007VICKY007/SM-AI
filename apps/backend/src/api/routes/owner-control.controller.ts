import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { OwnerControlService, SmccRole } from '@gitroom/backend/services/control-center/owner-control.service';

@ApiTags('SMCC-AI Owner Master Control')
@Controller('owner-control')
export class OwnerControlController {
  constructor(private readonly ownerControl: OwnerControlService) {}

  @Get('/me-role')
  getMyRole(@GetUserFromRequest() user: User, @GetOrgFromRequest() org: Organization) {
    return this.ownerControl.resolveUserRole(user.id, org.id);
  }

  @Get('/overview')
  getOverview(@GetUserFromRequest() user: User, @GetOrgFromRequest() org: Organization) {
    return this.ownerControl.getMasterOverview(user.id, org.id);
  }

  @Get('/users')
  listUsers(@GetUserFromRequest() user: User, @GetOrgFromRequest() org: Organization) {
    return this.ownerControl.listAllUsers(user.id, org.id);
  }

  @Patch('/users/:userId/role')
  updateRole(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Param('userId') targetUserId: string,
    @Body() body: { role: SmccRole }
  ) {
    return this.ownerControl.updateUserRole(user.id, org.id, targetUserId, body.role);
  }

  @Patch('/users/:userId/status')
  updateStatus(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Param('userId') targetUserId: string,
    @Body() body: { activated: boolean }
  ) {
    return this.ownerControl.updateUserActivation(user.id, org.id, targetUserId, Boolean(body.activated));
  }
}
