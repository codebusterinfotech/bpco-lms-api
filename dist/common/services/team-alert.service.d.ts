export declare class TeamAlertService {
    private readonly logger;
    send(title: string, message: string, priority?: 'default' | 'high' | 'urgent'): Promise<void>;
}
