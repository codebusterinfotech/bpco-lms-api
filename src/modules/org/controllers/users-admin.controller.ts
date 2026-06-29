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
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { UsersAdminService } from '../services/users-admin.service';
import { CreateUserDto, UpdateUserDto } from '../dto/users.dto';

@ApiTags('users (admin)')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class UsersAdminController {
  constructor(private readonly svc: UsersAdminService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a user and send the invite' })
  create(@Body() dto: CreateUserDto) {
    return this.svc.create(dto);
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
  ) {
    return this.svc.list({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      sort,
      q,
      status,
      role,
      departmentId,
    });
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
