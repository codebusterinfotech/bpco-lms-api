// src/modules/courses/categories.controller.ts
import {
  Body,
  Controller,
  Delete,
  Get,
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
import { Roles } from '../../../common/decorators/roles.decorator';
import { CategoriesService } from '../services/categories.service';
import { CreateCategoryDto, UpdateCategoryDto } from '../dto/category.dto';

@ApiTags('course-categories')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/categories')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'instructor')
export class CategoriesController {
  constructor(private readonly svc: CategoriesService) {}

  @Get()
  @Roles('tenant_admin', 'instructor', 'manager')
  @ApiOperation({ summary: 'List course categories' })
  list() {
    return this.svc.list();
  }

  @Post()
  @HttpCode(201)
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Create a category (Tenant Admin only)' })
  create(@Body() dto: CreateCategoryDto) {
    return this.svc.create(dto);
  }

  @Patch(':id')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Update a category (Tenant Admin only)' })
  update(@Param('id') id: string, @Body() dto: UpdateCategoryDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Delete a category (Tenant Admin only)' })
  async remove(@Param('id') id: string): Promise<void> {
    await this.svc.remove(id);
  }
}
