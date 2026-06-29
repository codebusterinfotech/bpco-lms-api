// src/modules/courses/lesson-content.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Put,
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
import { LessonContentService } from '../services/lesson-content.service';
import {
  PutExternalLinkDto,
  PutYoutubeDto,
  UpdateTextDto,
} from '../dto/lesson-content.dto';

@ApiTags('lesson-content')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/lessons')
@UseGuards(JwtAuthGuard, RolesGuard, CourseAccessGuard)
@Roles('tenant_admin', 'instructor')
export class LessonContentController {
  constructor(private readonly svc: LessonContentService) {}

  // ---- text -----------------------------------------------------------------

  @Get(':id/text')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get text lesson content' })
  getText(@Param('id') id: string) {
    return this.svc.getText(id);
  }

  @Patch(':id/text')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Update text lesson content (autosave)' })
  updateText(@Param('id') id: string, @Body() dto: UpdateTextDto) {
    return this.svc.updateText(id, dto);
  }

  // ---- youtube --------------------------------------------------------------

  @Get(':id/youtube')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get YouTube lesson content' })
  getYoutube(@Param('id') id: string) {
    return this.svc.getYoutube(id);
  }

  @Put(':id/youtube')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Create or replace YouTube lesson content' })
  putYoutube(@Param('id') id: string, @Body() dto: PutYoutubeDto) {
    return this.svc.putYoutube(id, dto);
  }

  // ---- external link --------------------------------------------------------

  @Get(':id/external-link')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get external-link lesson content' })
  getExternalLink(@Param('id') id: string) {
    return this.svc.getExternalLink(id);
  }

  @Put(':id/external-link')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Create or replace external-link lesson content' })
  putExternalLink(@Param('id') id: string, @Body() dto: PutExternalLinkDto) {
    return this.svc.putExternalLink(id, dto);
  }
}
