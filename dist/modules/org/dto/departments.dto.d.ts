export declare class CreateDepartmentDto {
    name: string;
    shortCode?: string;
    description?: string;
    departmentHeadId?: string;
}
export declare class UpdateDepartmentDto {
    name?: string;
    shortCode?: string | null;
    description?: string | null;
    departmentHeadId?: string | null;
}
