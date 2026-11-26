// src/modules/notifications/notification-settings.controller.ts
import { Body, Controller, Get, HttpCode, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { NotificationService } from './notification.service';
import { SetNotificationSettingDto } from './dto/notification-settings.dto';

/** LF15: the workspace admin switches each notice type on or off for everyone in the workspace. */
@ApiTags('admin-notification-settings')
@ApiCookieAuth('elevity_auth')
@Controller('admin/notification-settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class NotificationSettingsController {
  constructor(private readonly svc: NotificationService) {}

  @Get()
  @ApiOperation({ summary: 'Notice types the app sends, with the workspace on/off for each' })
  list() {
    return this.svc.listSettings();
  }

  @Patch(':eventKey')
  @HttpCode(200)
  @ApiOperation({ summary: 'Switch one notice type on or off for the workspace (mandatory types stay on)' })
  set(@Param('eventKey') eventKey: string, @Body() body: SetNotificationSettingDto, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.setSetting(eventKey, body.in_app_enabled, u.sub);
  }
}
