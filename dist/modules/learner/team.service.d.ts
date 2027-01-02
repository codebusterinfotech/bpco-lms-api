import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { UserDesignationDto } from '../org/services/user-designations.service';
import { ListTeamDto } from './dto/team.dto';
export interface TeamProgressDto {
    state: 'completed' | 'in_progress' | 'not_started' | 'ended';
    late: boolean;
    percent: number;
    startedAt: string | null;
    lastSeenAt: string | null;
    completedAt: string | null;
    dueDate: string | null;
}
export interface TeamCourseDto {
    id: string;
    title: string;
    people: number;
    completed: number;
    inProgress: number;
    notStarted: number;
    ended: number;
    late: number;
    averagePercent: number;
    tickedFor: string[];
}
export interface TeamPeopleDto {
    all: number;
    completed: number;
}
export interface TeamMemberDto {
    id: string;
    name: string;
    employeeId: string | null;
    posts: UserDesignationDto[];
    courses: {
        assigned: number;
        completed: number;
        inProgress: number;
        notStarted: number;
        ended: number;
        overdue: number;
    };
    course?: TeamProgressDto;
}
export interface TeamDto {
    mine: UserDesignationDto[];
    designations: Array<{
        id: number;
        name: string;
        dgName: string;
        count: number;
    }>;
    items: TeamMemberDto[];
    page: number;
    pageSize: number;
    totalItems: number;
    total: number;
}
export declare class TeamService {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    hasTeam(userId: string): Promise<boolean>;
    courses(userId: string): Promise<{
        items: TeamCourseDto[];
        people: TeamPeopleDto;
    }>;
    memberCourses(userId: string, memberId: string): Promise<{
        items: Array<TeamProgressDto & {
            id: string;
            title: string;
        }>;
    }>;
    coursesCsv(userId: string): Promise<string>;
    peopleCsv(userId: string, query: ListTeamDto): Promise<string>;
    private params;
    list(userId: string, query: ListTeamDto): Promise<TeamDto>;
}
