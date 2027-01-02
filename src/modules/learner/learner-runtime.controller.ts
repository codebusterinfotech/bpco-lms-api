// src/modules/learner/learner-runtime.controller.ts
import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { LearnerRuntimeService } from './learner-runtime.service';
import { SavePositionDto } from './dto/learner-progress.dto';
import { ListTeamDto } from './dto/team.dto';
import { TeamService } from './team.service';

/** Learner runtime: home, my-courses, course detail, lesson delivery, progress, completion (M4 §4–§6, §7A). */
@ApiTags('learner')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('learner')
@UseGuards(JwtAuthGuard)
export class LearnerRuntimeController {
  constructor(
    private readonly svc: LearnerRuntimeService,
    private readonly teamSvc: TeamService,
  ) {}

  @Get('home')
  @ApiOperation({ summary: 'Learner home dashboard' })
  home(
    @CurrentUser() u: AccessTokenPayload,
    @Query('continue_limit') c?: string,
    @Query('due_soon_limit') d?: string,
    @Query('recently_enrolled_limit') r?: string,
    @Query('completed_limit') co?: string,
  ) {
    const cap = (v: string | undefined, def: number) => Math.min(10, Math.max(1, v ? parseInt(v, 10) || def : def));
    return this.svc.home(u.sub, {
      continue: cap(c, 5), due_soon: cap(d, 5), recently_enrolled: cap(r, 5), completed: cap(co, 5),
    });
  }

  @Get('nav')
  @ApiOperation({ summary: 'Learner sidebar: whether the Certificates link is of use (workspace on + a certificate or a course that gives one), and whether My team is (somebody below, SW52)' })
  async nav(@CurrentUser() u: AccessTokenPayload) {
    const [nav, show_team] = await Promise.all([this.svc.nav(u.sub), this.teamSvc.hasTeam(u.sub)]);
    return { ...nav, show_team };
  }

  @Get('team')
  @ApiOperation({ summary: 'The people below the signed-in person, by place and designation, with their course counts (SW52)' })
  team(@CurrentUser() u: AccessTokenPayload, @Query() q: ListTeamDto) {
    return this.teamSvc.list(u.sub, q);
  }

  @Get('team/courses')
  @ApiOperation({ summary: 'The courses that the people below have, with how far they are (SW58)' })
  teamCourses(@CurrentUser() u: AccessTokenPayload) {
    return this.teamSvc.courses(u.sub);
  }

  @Get('team/report/courses.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="course-report.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The course report of the people below as a CSV file (SW71)' })
  teamCoursesCsv(@CurrentUser() u: AccessTokenPayload) {
    return this.teamSvc.coursesCsv(u.sub);
  }

  @Get('team/report/people.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="karyakar-report.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The report of each person below as a CSV file, with the search and filter of the list (SW71)' })
  teamPeopleCsv(@CurrentUser() u: AccessTokenPayload, @Query() q: ListTeamDto) {
    return this.teamSvc.peopleCsv(u.sub, q);
  }

  @Get('team/:userId/courses')
  @ApiOperation({ summary: 'The courses of one person below, with the progress (SW58)' })
  teamMemberCourses(@Param('userId', ParseUUIDPipe) userId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.teamSvc.memberCourses(u.sub, userId);
  }

  @Get('my-courses')
  @ApiOperation({ summary: "The learner's enrolments" })
  myCourses(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.myCourses(u.sub, q);
  }

  @Get('courses/:enrolmentId')
  @ApiOperation({ summary: 'Course detail with curriculum + lock state' })
  courseDetail(@Param('enrolmentId') enrolmentId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.courseDetail(enrolmentId, u.sub);
  }

  @Get('courses/:enrolmentId/lessons/:lessonId')
  @ApiOperation({ summary: 'Fetch a lesson for rendering (drip re-evaluated)' })
  lesson(@Param('enrolmentId') enrolmentId: string, @Param('lessonId') lessonId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.lessonDetail(enrolmentId, lessonId, u.sub);
  }

  @Post('courses/:enrolmentId/lessons/:lessonId/complete')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark a lesson complete' })
  complete(
    @Param('enrolmentId') enrolmentId: string,
    @Param('lessonId') lessonId: string,
    @CurrentUser() u: AccessTokenPayload,
  ) {
    return this.svc.complete(enrolmentId, lessonId, u.sub);
  }

  @Patch('courses/:enrolmentId/lessons/:lessonId/position')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Save the learner position within a lesson',
    description: 'OP200: video and audio answer with what the server counted (counted_seconds, length_seconds, percent, required_percent, ready); other types answer {}.',
  })
  async position(
    @Param('enrolmentId') enrolmentId: string,
    @Param('lessonId') lessonId: string,
    @Body() body: SavePositionDto,
    @CurrentUser() u: AccessTokenPayload,
  ): Promise<Record<string, unknown>> {
    return this.svc.position(enrolmentId, lessonId, u.sub, body as Record<string, unknown>);
  }

  /**
   * OP182 (DEC-222 answer 3a): an External link button opens this signed address. No sign-in cookie
   * is needed (the signature names the learner and lesson, 12 hours); the click is recorded and the
   * browser is sent on to the site, or back to the lesson page when nothing may be written.
   */
  @Public()
  @Get('link/:token')
  @ApiOperation({ summary: 'Record an External link click and go to the site' })
  async linkClick(@Param('token') token: string, @Res() res: Response): Promise<void> {
    res.redirect(302, await this.svc.linkClick(token));
  }

  @Get('enrolments/:enrolmentId/completion-summary')
  @ApiOperation({ summary: 'Course completion summary' })
  completionSummary(@Param('enrolmentId') enrolmentId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.completionSummary(enrolmentId, u.sub);
  }

  @Get('enrolments/:enrolmentId/certificate.pdf')
  @ApiOperation({ summary: 'Download certificate PDF (ships in M6)' })
  certificate(@Param('enrolmentId') _enrolmentId: string) {
    // Ships in M6 — always 501 for now. Throwing keeps the error envelope consistent.
    this.svc.certificate();
  }
}
