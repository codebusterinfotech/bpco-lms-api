// src/modules/org/cohorts.controller.ts
import {
  Body,
  Controller,
  Delete,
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
import { CohortsService } from '../services/cohorts.service';
import {
  AddCohortMembersDto,
  CreateCohortDto,
  UpdateCohortDto,
} from '../dto/cohorts.dto';

@ApiTags('cohorts')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('cohorts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class CohortsController {
  constructor(private readonly svc: CohortsService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a cohort' })
  create(@Body() dto: CreateCohortDto) {
    return this.svc.create(dto);
  }

  @Get()
  @ApiOperation({ summary: 'List cohorts' })
  list(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sort') sort?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
  ) {
    return this.svc.list({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      sort,
      q,
      status,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Cohort detail' })
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit a cohort' })
  update(@Param('id') id: string, @Body() dto: UpdateCohortDto) {
    return this.svc.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'Archive a cohort' })
  archive(@Param('id') id: string) {
    return this.svc.archive(id);
  }

  @Get(':id/members')
  @ApiOperation({ summary: 'List current members of a cohort' })
  listMembers(@Param('id') id: string) {
    return this.svc.listMembers(id);
  }

  @Post(':id/members')
  @HttpCode(200)
  @ApiOperation({ summary: 'Add members (by user ids and/or department ids)' })
  addMembers(@Param('id') id: string, @Body() dto: AddCohortMembersDto) {
    return this.svc.addMembers(id, dto);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a member from a cohort' })
  async removeMember(@Param('id') id: string, @Param('userId') userId: string): Promise<void> {
    await this.svc.removeMember(id, userId);
  }
}
