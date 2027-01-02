import { AccessTokenPayload } from '../auth/auth.constants';
import { NotificationService } from './notification.service';
import { SetNotificationSettingDto } from './dto/notification-settings.dto';
export declare class NotificationSettingsController {
    private readonly svc;
    constructor(svc: NotificationService);
    list(): Promise<{
        items: {
            event_key: string;
            label: string;
            description: string;
            audience: import("./notification.service").NoticeApp;
            mandatory: boolean;
            in_app_enabled: boolean;
        }[];
    }>;
    set(eventKey: string, body: SetNotificationSettingDto, u: AccessTokenPayload): Promise<{
        event_key: string;
        in_app_enabled: boolean;
    }>;
}
