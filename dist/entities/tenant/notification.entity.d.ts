export declare class Notification {
    id: string;
    userId: string;
    eventKey: string;
    title: string;
    body: string;
    icon: string | null;
    priority: string;
    actionUrl: string | null;
    actionLabel: string | null;
    metadata: Record<string, unknown>;
    isRead: boolean;
    readAt: Date | null;
    readOnDevice: string | null;
    isArchived: boolean;
    archivedAt: Date | null;
    createdAt: Date;
}
