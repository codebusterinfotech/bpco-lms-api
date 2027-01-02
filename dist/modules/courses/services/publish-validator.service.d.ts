import { EntityManager } from 'typeorm';
export interface ValidationIssue {
    code: string;
    message: string;
    details?: Record<string, unknown>;
}
export interface ChecklistGate {
    label: string;
    status: 'pass' | 'fail';
    sub?: string;
    fix_field?: string;
    items?: {
        id: string;
        title: string;
    }[];
}
export interface ChecklistSection {
    title: string;
    gates: ChecklistGate[];
}
export interface PublishReadiness {
    ready: boolean;
    blocking_issues: ValidationIssue[];
    warnings: ValidationIssue[];
    checklist: ChecklistSection[];
}
export declare class PublishValidatorService {
    validate(m: EntityManager, courseId: string): Promise<PublishReadiness>;
    private certificatesNeedSignatory;
    private countByGroup;
    private contentPresence;
    private lessonContentComplete;
    private quotaWarning;
}
