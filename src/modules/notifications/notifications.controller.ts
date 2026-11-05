// src/modules/notifications/notifications.controller.ts
import {
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Sse,
  UseGuards,
  MessageEvent,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable, filter, finalize, from, interval, of, switchMap, take, takeUntil } from 'rxjs';
import { getTenantSchemaOrThrow } from '../../common/context/async-context';
import { SessionService } from '../auth/services/session.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { NotificationService } from './notification.service';

/** Learner notifications inbox + SSE stream (M4 §8). */
@ApiTags('learner')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('learner/notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(
    private readonly svc: NotificationService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List the learner notification inbox' })
  list(
    @CurrentUser() u: AccessTokenPayload,
    @Query('unread_only') unreadOnly?: string,
    @Query('event_keys') eventKeys?: string | string[],
    @Query('since') since?: string,
    @Query('page') page?: string,
    @Query('page_size') pageSize?: string,
  ) {
    const keys = eventKeys ? (Array.isArray(eventKeys) ? eventKeys : [eventKeys]) : undefined;
    return this.svc.list(u.sub, {
      unread_only: unreadOnly === 'true',
      event_keys: keys,
      since,
      page: page ? parseInt(page, 10) : undefined,
      page_size: pageSize ? parseInt(pageSize, 10) : undefined,
    });
  }

  @Post('mark-all-read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark all notifications as read' })
  markAll(@CurrentUser() u: AccessTokenPayload) {
    return this.svc.markAllRead(u.sub);
  }

  @Patch(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark one notification as read' })
  markRead(@Param('id') id: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.markRead(u.sub, id);
  }

  @Sse('stream')
  @ApiOperation({ summary: 'Real-time notification stream (SSE)' })
  stream(@CurrentUser() u: AccessTokenPayload): Observable<MessageEvent> {
    const subject = this.svc.subscribe(u.sub);
    // SEC58: the stream lives only as long as its session. Checked every SSE_SESSION_CHECK_SEC
    // (30 s): after a logout, a session ended by an admin or a password change, it closes.
    const schema = getTenantSchemaOrThrow();
    const everyMs = (Number(process.env.SSE_SESSION_CHECK_SEC) || 30) * 1000;
    const ended$ = from(this.sessions.activeIdInSchema(schema, u.jti)).pipe(
      switchMap((id) =>
        id
          ? interval(everyMs).pipe(
              switchMap(() => from(this.sessions.isLiveInSchema(schema, id))),
              filter((live) => !live),
            )
          : of(true),
      ),
      take(1),
    );
    return subject
      .asObservable()
      .pipe(
        // LF7: only learner notices reach the learner bell.
        filter((ev) => this.svc.appOf((JSON.parse(ev.data) as { event_key: string }).event_key) === 'learner'),
        takeUntil(ended$),
        finalize(() => undefined),
      ) as unknown as Observable<MessageEvent>;
  }
}
