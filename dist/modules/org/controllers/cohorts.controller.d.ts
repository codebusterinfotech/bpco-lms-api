import { CohortsService } from '../services/cohorts.service';
import { AddCohortMembersDto, CreateCohortDto, UpdateCohortDto } from '../dto/cohorts.dto';
export declare class CohortsController {
    private readonly svc;
    constructor(svc: CohortsService);
    create(dto: CreateCohortDto): Promise<import("../services/cohorts.service").CohortDto>;
    list(page?: string, pageSize?: string, sort?: string, q?: string, status?: string): Promise<{
        items: import("../services/cohorts.service").CohortDto[];
        page: number;
        pageSize: number;
        totalItems: number;
        totalPages: number;
    }>;
    get(id: string): Promise<import("../services/cohorts.service").CohortDto>;
    update(id: string, dto: UpdateCohortDto): Promise<import("../services/cohorts.service").CohortDto>;
    archive(id: string): Promise<import("../services/cohorts.service").CohortDto>;
    listMembers(id: string): Promise<{
        items: import("../services/cohorts.service").CohortMemberDto[];
    }>;
    addMembers(id: string, dto: AddCohortMembersDto): Promise<{
        cohort: import("../services/cohorts.service").CohortDto;
        added: number;
        alreadyMembers: number;
        skippedDeactivated: number;
    }>;
    removeMember(id: string, userId: string): Promise<void>;
}
