// src/modules/courses/courses.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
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
import { CourseAccess, CourseRole, CurrentCourseRole } from '../../../common/decorators/course-access.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { AudienceSyncService } from '../../enrolments/audience-sync.service';
import { CoursesService } from '../services/courses.service';
import {
  AddCollaboratorDto,
  ArchiveCourseDto,
  CourseListQueryDto,
  CreateCourseDto,
  DestructiveImpactDto,
  ReassignOwnerDto,
  UpdateCourseDto,
  ReorderCoursesDto,
} from '../dto/course.dto';

@ApiTags('courses')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/courses')
@UseGuards(JwtAuthGuard, RolesGuard, CourseAccessGuard)
@Roles('tenant_admin', 'instructor')
export class CoursesController {
  constructor(
    private readonly svc: CoursesService,
    private readonly audience: AudienceSyncService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List courses visible to the current user' })
  list(@Query() query: CourseListQueryDto, @CurrentUser() user: AccessTokenPayload) {
    return this.svc.list(query, { sub: user.sub, roles: user.roles });
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a draft course' })
  create(@Body() dto: CreateCourseDto, @CurrentUser() user: AccessTokenPayload) {
    return this.svc.create(dto, { sub: user.sub, roles: user.roles });
  }

  // Declared before ':id' routes so 'reorder' isn't captured as a course id.
  @Patch('reorder')
  @ApiOperation({ summary: 'Set the manual course order (drag-to-reorder)' })
  reorderCourses(@Body() dto: ReorderCoursesDto, @CurrentUser() user: AccessTokenPayload) {
    return this.svc.reorderCourses(dto.order, { sub: user.sub, roles: user.roles });
  }

  @Get('deleted')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Courses deleted but still inside the retention window' })
  listDeleted() {
    return this.svc.listDeleted();
  }

  @Get(':id')
  @CourseAccess()
  @ApiOperation({ summary: 'Course detail' })
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Get(':id/audience-history')
  @CourseAccess()
  @ApiOperation({ summary: 'SW62: who changed the audience ticks and when, and who got or lost the course by it' })
  audienceHistory(@Param('id', ParseUUIDPipe) id: string) {
    return this.audience.history(id);
  }

  @Get(':id/tree')
  @CourseAccess()
  @ApiOperation({ summary: 'Course module/lesson tree for the builder' })
  tree(@Param('id') id: string) {
    return this.svc.tree(id);
  }

  @Patch(':id')
  @CourseAccess()
  @ApiOperation({ summary: 'Update course fields (autosave)' })
  update(@Param('id') id: string, @Body() dto: UpdateCourseDto, @CurrentCourseRole() role: CourseRole) {
    // OP188: a collaborator may change the course details only; the service checks the fields.
    return this.svc.update(id, dto, role);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @CourseAccess({ ownerOnly: true }) // OP188
  @ApiOperation({ summary: 'Publish a draft course' })
  publish(@Param('id') id: string) {
    return this.svc.publish(id);
  }

  @Get(':id/publish-readiness')
  @CourseAccess()
  @ApiOperation({ summary: 'Diagnostic: run publish gates without transitioning' })
  publishReadiness(@Param('id') id: string) {
    return this.svc.publishReadiness(id);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @CourseAccess({ ownerOnly: true }) // OP188
  @ApiOperation({ summary: 'Archive a course' })
  archive(@Param('id') id: string, @Body() dto: ArchiveCourseDto) {
    return this.svc.archive(id, dto);
  }

  @Post(':id/unarchive')
  @HttpCode(200)
  @CourseAccess({ ownerOnly: true }) // OP189
  @ApiOperation({ summary: 'Unarchive a course: Published again, or Draft if it was never published' })
  unarchive(@Param('id') id: string) {
    return this.svc.unarchive(id);
  }

  @Post(':id/destructive-impact')
  @HttpCode(200)
  @CourseAccess()
  @ApiOperation({ summary: 'Dry-run impact count for a destructive edit' })
  destructiveImpact(@Param('id') id: string, @Body() dto: DestructiveImpactDto) {
    return this.svc.destructiveImpact(id, dto);
  }

  @Patch(':id/owner')
  @Roles('tenant_admin')
  @CourseAccess()
  @ApiOperation({ summary: 'Reassign course owner (Tenant Admin only)' })
  reassignOwner(@Param('id') id: string, @Body() dto: ReassignOwnerDto) {
    return this.svc.reassignOwner(id, dto);
  }
  
  @Get(':id/collaborators')
  @CourseAccess()
  @ApiOperation({ summary: 'List course collaborators' })
  listCollaborators(@Param('id') id: string) {
    return this.svc.listCollaborators(id);
  }

  @Post(':id/collaborators')
  @HttpCode(201)
  @Roles('tenant_admin')
  @CourseAccess()
  @ApiOperation({ summary: 'Add a collaborator (Tenant Admin only)' })
  addCollaborator(
    @Param('id') id: string,
    @Body() dto: AddCollaboratorDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.svc.addCollaborator(id, dto, { sub: user.sub, roles: user.roles });
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('tenant_admin')
  @CourseAccess()
  @ApiOperation({
    summary:
      'Soft-delete a course with its modules and lessons (LF35). The admin must type "delete": ' +
      '?confirm=delete is required. ?force=true is also required when learners are enrolled. ' +
      'Admins cannot restore it; after the retention days its videos and files are removed.',
  })
  async remove(
    @Param('id') courseId: string,
    @CurrentUser() user: AccessTokenPayload,
    @Query('force') force?: string,
    @Query('confirm') confirm?: string,
  ): Promise<void> {
    if (confirm !== 'delete') {
      throw new BadRequestException({
        error: { code: 'delete_not_confirmed', message: 'Type delete to confirm deleting this course.' },
      });
    }
    await this.svc.remove(courseId, force === 'true', user.sub);
  }

  @Delete(':id/collaborators/:userId')
  @HttpCode(204)
  @Roles('tenant_admin')
  @CourseAccess()
  @ApiOperation({ summary: 'Remove a collaborator (Tenant Admin only)' })
  async removeCollaborator(
    @Param('id') id: string,
    @Param('userId') userId: string,
  ): Promise<void> {
    await this.svc.removeCollaborator(id, userId);
  }
}
