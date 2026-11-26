// src/modules/notifications/dto/notification-settings.dto.ts
import { IsBoolean } from 'class-validator';
import { RawValue } from '../../../common/decorators/raw-value.decorator';

/** OP140: PATCH /admin/notification-settings/:eventKey. Before, anything but `true` switched the notice off. */
export class SetNotificationSettingDto {
  @RawValue()
  @IsBoolean()
  in_app_enabled!: boolean;
}
