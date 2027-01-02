import { MailService } from '../../common/services/mail.service';
export declare function sendLockoutNotice(mail: MailService, email: string): Promise<void>;
