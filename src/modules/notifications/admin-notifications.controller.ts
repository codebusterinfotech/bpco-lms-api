// src/modules/notifications/admin-notifications.controller.ts
import {
  Controller, Get, HttpCode, Param, Patch, Post, Query, Sse, UseGuards, MessageEvent,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable, filter, from, interval, map, merge, of, switchMap, take, takeUntil } from 'rxjs';
import { getTenantSchemaOrThrow } from '../../common/context/async-context';
import { SessionService } from '../auth/services/session.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { NotificationService } from './notification.service';

/**
 * Admin notifications inbox + SSE stream (M5 §8). Same per-user notification
 * store as the learner surface, exposed for the admin app (topbar bell,
 * export-ready / enrolment push). Scoped to the caller's own notifications.
 */
/** Workspace roles that may use the admin bell (the class @Roles, without the platform super_admin). */
const ADMIN_APP_ROLES = ['tenant_admin', 'manager', 'instructor'];

@ApiTags('admin-notifications')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'manager', 'instructor', 'super_admin')
export class AdminNotificationsController {
  constructor(
    private readonly svc: NotificationService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List the admin notification inbox' })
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
    }, 'admin'); // LF7: the admin bell shows only admin notices
  }

  @Post('mark-all-read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark all notifications as read' })
  markAll(@CurrentUser() u: AccessTokenPayload) {
    return this.svc.markAllRead(u.sub, 'admin');
  }

  @Patch(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark one notification as read' })
  markRead(@Param('id') id: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.markRead(u.sub, id, 'admin');
  }

  @Sse('stream')
  @ApiOperation({ summary: 'Real-time admin notification stream (SSE)' })
  stream(@CurrentUser() u: AccessTokenPayload): Observable<MessageEvent> {
    // LF7: only admin notices reach the admin bell.
    const events = this.svc.subscribe(getTenantSchemaOrThrow(), u.sub).pipe(
      filter((ev) => this.svc.appOf((JSON.parse(ev.data) as { event_key: string }).event_key) === 'admin'),
    );
    // Periodic heartbeat so idle connections aren't cut by proxies (Angular dev
    // proxy, nginx) — that manifests in the browser as ERR_INCOMPLETE_CHUNKED_ENCODING.
    // The client only listens for 'notification.created', so it ignores these.
    const heartbeat = interval(25_000).pipe(map(() => ({ type: 'heartbeat', data: '' })));
    // SEC71 (same as SEC58 on the learner stream): the stream lives only as long as its session and
    // the person's admin-app role. Checked every SSE_SESSION_CHECK_SEC (30 s), then it closes.
    const schema = getTenantSchemaOrThrow();
    const everyMs = (Number(process.env.SSE_SESSION_CHECK_SEC) || 30) * 1000;
    const platformAdmin = (u.roles ?? []).includes('super_admin'); // not a workspace role
    const ended$ = from(this.sessions.activeIdInSchema(schema, u.jti)).pipe(
      switchMap((id) =>
        id
          ? interval(everyMs).pipe(
              switchMap(() =>
                from(Promise.all([
                  this.sessions.isLiveInSchema(schema, id),
                  platformAdmin ? Promise.resolve(true) : this.sessions.hasRoleInSchema(schema, u.sub, ADMIN_APP_ROLES),
                ])),
              ),
              filter(([live, allowed]) => !live || !allowed),
            )
          : of(true),
      ),
      take(1),
    );
    return merge(events, heartbeat).pipe(takeUntil(ended$)) as unknown as Observable<MessageEvent>;
  }
}
