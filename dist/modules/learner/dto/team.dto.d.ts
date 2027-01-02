export declare const TEAM_STATES: readonly ["completed", "in_progress", "not_started", "late", "pending"];
export type TeamState = (typeof TEAM_STATES)[number];
export declare class ListTeamDto {
    q?: string;
    designationId?: number;
    courseId?: string;
    state?: TeamState;
    page?: number;
    pageSize?: number;
}
