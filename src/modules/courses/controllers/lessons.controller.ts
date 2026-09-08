// src/modules/courses/lessons.controller.ts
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
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { LessonsService } from '../services/lessons.service';
import {
  CreateLessonDto,
  MoveLessonDto,
  ReorderLessonsDto,
  UpdateLessonDto,
} from '../dto/lesson.dto';

@ApiTags('lessons')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard, CourseAccessGuard)
@Roles('tenant_admin', 'instructor')
export class LessonsController {
  constructor(private readonly svc: LessonsService) {}

  @Post('modules/:id/lessons')
  @HttpCode(201)
  @CourseAccess({ source: 'module', param: 'id' })
  @ApiOperation({ summary: 'Create a lesson' })
  create(
    @Param('id') moduleId: string,
    @Body() dto: CreateLessonDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.svc.create(moduleId, dto, { sub: user.sub, roles: user.roles });
  }

  @Patch('modules/:id/lessons/reorder')
  @CourseAccess({ source: 'module', param: 'id' })
  @ApiOperation({ summary: 'Reorder lessons within a module' })
  reorder(@Param('id') moduleId: string, @Body() dto: ReorderLessonsDto) {
    return this.svc.reorder(moduleId, dto);
  }

  @Get('lessons/:id')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Lesson detail with content' })
  get(@Param('id') lessonId: string) {
    return this.svc.get(lessonId);
  }

  @Patch('lessons/:id')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Update lesson-level fields' })
  update(@Param('id') lessonId: string, @Body() dto: UpdateLessonDto) {
    return this.svc.update(lessonId, dto);
  }

  @Delete('lessons/:id')
  @HttpCode(204)
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({
    summary:
      'Soft-delete a lesson. It disappears from the course but can be restored until the ' +
      "tenant's bunny_video_delete_after_days window lapses, at which point its video is " +
      'permanently deleted from Bunny. ?force=true is still required when learners have progress.',
  })
  async remove(@Param('id') lessonId: string, @Query('force') force?: string): Promise<void> {
    await this.svc.remove(lessonId, force === 'true');
  }

  @Get('courses/:courseId/lessons/deleted')
  @CourseAccess({ source: 'course', param: 'courseId' })
  @ApiOperation({ summary: 'Deleted lessons still inside the retention window' })
  listDeleted(@Param('courseId') courseId: string) {
    return this.svc.listDeleted(courseId);
  }

  @Post('lessons/:id/restore')
  @HttpCode(204)
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({
    summary: 'Restore a soft-deleted lesson. Refused once its Bunny video has been purged.',
  })
  async restore(@Param('id') lessonId: string): Promise<void> {
    await this.svc.restore(lessonId);
  }

  @Patch('lessons/:id/move')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Move a lesson to another module (same course)' })
  move(@Param('id') lessonId: string, @Body() dto: MoveLessonDto) {
    return this.svc.move(lessonId, dto);
  }
}
