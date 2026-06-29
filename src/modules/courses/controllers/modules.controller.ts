// src/modules/courses/modules.controller.ts
import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CourseAccessGuard } from '../../../common/guards/course-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CourseAccess } from '../../../common/decorators/course-access.decorator';
import { ModulesService } from '../services/modules.service';
import {
  CreateModuleDto,
  ReorderModulesDto,
  UpdateModuleDto,
} from '../dto/module.dto';

@ApiTags('modules')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard, CourseAccessGuard)
@Roles('tenant_admin', 'instructor')
export class ModulesController {
  constructor(private readonly svc: ModulesService) {}

  @Post('courses/:id/modules')
  @HttpCode(201)
  @CourseAccess({ source: 'course', param: 'id' })
  @ApiOperation({ summary: 'Create a module' })
  create(@Param('id') courseId: string, @Body() dto: CreateModuleDto) {
    return this.svc.create(courseId, dto);
  }

  @Patch('courses/:id/modules/reorder')
  @CourseAccess({ source: 'course', param: 'id' })
  @ApiOperation({ summary: 'Reorder modules (full ordered set)' })
  reorder(@Param('id') courseId: string, @Body() dto: ReorderModulesDto) {
    return this.svc.reorder(courseId, dto);
  }

  @Patch('modules/:id')
  @CourseAccess({ source: 'module', param: 'id' })
  @ApiOperation({ summary: 'Update a module' })
  update(@Param('id') moduleId: string, @Body() dto: UpdateModuleDto) {
    return this.svc.update(moduleId, dto);
  }

  @Delete('modules/:id')
  @HttpCode(204)
  @CourseAccess({ source: 'module', param: 'id' })
  @ApiOperation({ summary: 'Delete a module (cascades to lessons)' })
  async remove(@Param('id') moduleId: string): Promise<void> {
    await this.svc.remove(moduleId);
  }
}
