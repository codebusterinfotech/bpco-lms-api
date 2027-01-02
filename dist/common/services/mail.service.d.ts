import { OnModuleDestroy } from '@nestjs/common';
export interface MailMessage {
    to: string;
    subject: string;
    text: string;
    html?: string;
    noReply?: boolean;
}
export declare function gmailClient(env?: NodeJS.ProcessEnv): {
    id: string;
    secret: string;
} | null;
export declare class MailService implements OnModuleDestroy {
    private readonly logger;
    private transporter;
    private initialised;
    private resendClient;
    private resendInitialised;
    private gmailToken;
    private gmailConfigured;
    private gmailAccessToken;
    private resend;
    private transport;
    get enabled(): boolean;
    get provider(): 'gmail' | 'resend' | 'smtp' | 'none';
    verify(): Promise<{
        ok: boolean;
        ms: number;
        code?: string;
        message?: string;
    }>;
    send(message: MailMessage): Promise<boolean>;
    private sendViaGmail;
    private buildMime;
    private sendViaResend;
    private from;
    onModuleDestroy(): Promise<void>;
}
