// src/modules/org/users-admin.controller.ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Headers } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { UsersAdminService } from '../services/users-admin.service';
import { CreateUserDto, SetUserPasswordDto, UpdateUserDto } from '../dto/users.dto';
import { ImportUsersDto } from '../dto/users-import.dto';
import { UsersImportService } from '../services/users-import.service';
import { randomUUID } from 'crypto';
import { BulkUserActionDto } from '../dto/bulk-action.dto';

@ApiTags('users (admin)')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class UsersAdminController {
  constructor(
    private readonly svc: UsersAdminService,
    private readonly importer: UsersImportService,
  ) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Add a person: invite email, or set a password now (BP-1.3)' })
  create(@Body() dto: CreateUserDto) {
    return this.svc.create(dto);
  }

  @Post('import')
  @HttpCode(200)
  @ApiOperation({ summary: 'Import people from sheet rows; dryRun reports what would happen (BP-1.3)' })
  importUsers(@Body() dto: ImportUsersDto) {
    return this.importer.import(dto);
  }

  @Get()
  @ApiOperation({ summary: 'List users (filter, search, paginate)' })
  list(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sort') sort?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('role') role?: string,
    @Query('departmentId') departmentId?: string,
    @Query('managerId') managerId?: string,
    @Query('enrolmentStatus') enrolmentStatus?: string,
    @Query('enrolledInCourseId') enrolledInCourseId?: string,
    @Query('progressMin') progressMin?: string,
    @Query('progressMax') progressMax?: string,
    @Query('includeColumns') includeColumns?: string,
  ) {
    return this.svc.list({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      sort,
      q,
      status,
      role,
      departmentId,
      managerId,
      enrolmentStatus,
      enrolledInCourseId,
      progressMin: progressMin != null && progressMin !== '' ? Number(progressMin) : undefined,
      progressMax: progressMax != null && progressMax !== '' ? Number(progressMax) : undefined,
      includeColumns: includeColumns ? includeColumns.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    });
  }

  @Post('bulk-action')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bulk user action (transfer_department / change_manager / activate / deactivate / enrol)' })
  bulkAction(
    @Body() body: BulkUserActionDto,
    @CurrentUser() u: AccessTokenPayload,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.svc.bulkAction(body as { user_ids: string[]; action: string; params?: Record<string, unknown> }, u, key || randomUUID());
  }

  @Get(':id')
  @ApiOperation({ summary: 'User detail' })
  get(@Param('id') id: string) {
    return this.svc.getDetail(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit user fields + roles' })
  update(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.svc.update(id, dto);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Email this user a password-reset link — they choose the new password',
  })
  resetPassword(@Param('id') id: string) {
    return this.svc.triggerPasswordReset(id);
  }

  @Post(':id/set-password')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Set this person\'s password (only when they are in this workspace alone)',
  })
  setPassword(@Param('id') id: string, @Body() dto: SetUserPasswordDto) {
    return this.svc.setPassword(id, dto);
  }

  @Post(':id/2fa/disable')
  @HttpCode(200)
  @ApiOperation({ summary: 'Turn off two-factor for a person who belongs to this workspace only' })
  disableTwoFactor(@Param('id') id: string) {
    return this.svc.disableTwoFactor(id);
  }

  @Post(':id/resend-invite')
  @HttpCode(200)
  @ApiOperation({ summary: 'Re-issue an invite token' })
  resend(@Param('id') id: string) {
    return this.svc.resendInvite(id);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Soft-delete (deactivate) a user' })
  deactivate(@Param('id') id: string) {
    return this.svc.deactivate(id);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reactivate a deactivated user' })
  reactivate(@Param('id') id: string) {
    return this.svc.reactivate(id);
  }
}
