export declare class CreateCohortDto {
    name: string;
    description?: string;
}
export declare class UpdateCohortDto {
    name?: string;
    description?: string | null;
}
export declare class AddCohortMembersDto {
    userIds?: string[];
    departmentIds?: string[];
}
