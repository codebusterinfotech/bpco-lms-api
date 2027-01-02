import { EntityManager } from 'typeorm';
import { Observable } from 'rxjs';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Notification } from '../../entities/tenant/notification.entity';
export interface CreateNotificationInput {
    userId: string;
    eventKey: string;
    title: string;
    body: string;
    icon?: string | null;
    priority?: 'low' | 'normal' | 'high';
    actionUrl?: string | null;
    actionLabel?: string | null;
    metadata?: Record<string, unknown>;
    mandatory?: boolean;
}
export type NoticeApp = 'learner' | 'admin';
interface SseMessage {
    data: string;
    type?: string;
    id?: string;
}
export declare class NotificationService {
    private readonly tenantDb;
    private readonly streams;
    private catalog;
    constructor(tenantDb: TenantDataSourceService);
    create(m: EntityManager, input: CreateNotificationInput): Promise<Notification | null>;
    private publish;
    subscribe(schema: string, userId: string): Observable<SseMessage>;
    openStreamUsers(): number;
    list(userId: string, q: {
        unread_only?: boolean;
        event_keys?: string[];
        since?: string;
        page?: number;
        page_size?: number;
    }, app?: NoticeApp): Promise<{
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
    markRead(userId: string, id: string, app?: NoticeApp): Promise<{
        id: string;
        is_read: boolean;
        read_at: string;
        unread_count: number;
    }>;
    markAllRead(userId: string, app?: NoticeApp): Promise<{
        marked_read_count: number;
        unread_count: number;
    }>;
    private notTakenBack;
    appOf(eventKey: string): NoticeApp;
    private loadCatalog;
    private appKeyFilter;
    listSettings(): Promise<{
        items: {
            event_key: string;
            label: string;
            description: string;
            audience: NoticeApp;
            mandatory: boolean;
            in_app_enabled: boolean;
        }[];
    }>;
    setSetting(eventKey: string, enabled: boolean, actorId: string): Promise<{
        event_key: string;
        in_app_enabled: boolean;
    }>;
    private toDto;
}
export {};
