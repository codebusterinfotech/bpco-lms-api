import { EntityManager } from 'typeorm';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { Course } from '../../entities/tenant/course.entity';
import { ModuleProgress } from '../../entities/tenant/module-progress.entity';
import { NotificationService } from '../notifications/notification.service';
import { CertificateIssuerService } from '../certificates/certificate-issuer.service';
export type DueDateMode = 'relative' | 'absolute' | 'course_default' | 'none';
export declare class EnrolmentRollupService {
    private readonly notifications;
    private readonly certIssuer;
    constructor(notifications: NotificationService, certIssuer: CertificateIssuerService);
    static resolveDueDate(mode: DueDateMode | undefined, value: unknown, course?: Course | null): Date | null;
    recompute(m: EntityManager, enrolmentId: string): Promise<{
        enrolment: Enrolment;
        justCompleted: boolean;
        modules: ModuleProgress[];
    }>;
}
