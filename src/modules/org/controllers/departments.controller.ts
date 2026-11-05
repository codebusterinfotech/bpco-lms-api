// src/modules/org/departments.controller.ts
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
import { DepartmentsService } from '../services/departments.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from '../dto/departments.dto';

@ApiTags('departments')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('departments')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class DepartmentsController {
  constructor(private readonly svc: DepartmentsService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a department' })
  create(@Body() dto: CreateDepartmentDto) {
    return this.svc.create(dto);
  }

  @Get()
  @Roles('tenant_admin', 'manager')
  @ApiOperation({ summary: 'List departments' })
  list(@Query('q') q?: string, @Query('sort') sort?: string) {
    return this.svc.list(q, sort);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Department detail' })
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit a department' })
  update(@Param('id') id: string, @Body() dto: UpdateDepartmentDto) {
    return this.svc.update(id, dto);
  }
}
