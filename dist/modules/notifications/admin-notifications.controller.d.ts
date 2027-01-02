import { MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { SessionService } from '../auth/services/session.service';
import { AccessTokenPayload } from '../auth/auth.constants';
import { NotificationService } from './notification.service';
export declare class AdminNotificationsController {
    private readonly svc;
    private readonly sessions;
    constructor(svc: NotificationService, sessions: SessionService);
    list(u: AccessTokenPayload, unreadOnly?: string, eventKeys?: string | string[], since?: string, page?: string, pageSize?: string): Promise<{
        data: {
            id: string;
            event_key: string;
            title: string;
            body: string;
            icon: string | null;
            priority: string;
            action_url: string | null;
            action_label: string | null;
            metadata: Record<string, unknown>;
            is_read: boolean;
            read_at: string | null;
            created_at: string;
        }[];
        unread_count: number;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
    }>;
    markAll(u: AccessTokenPayload): Promise<{
        marked_read_count: number;
        unread_count: number;
    }>;
    markRead(id: string, u: AccessTokenPayload): Promise<{
        id: string;
        is_read: boolean;
        read_at: string;
        unread_count: number;
    }>;
    stream(u: AccessTokenPayload): Observable<MessageEvent>;
}
