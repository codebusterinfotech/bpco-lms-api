export type CohortStatus = 'active' | 'archived';
export declare class Cohort {
    id: string;
    name: string;
    description: string | null;
    status: CohortStatus;
    memberCount: number;
    createdBy: string;
    archivedBy: string | null;
    archivedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}
