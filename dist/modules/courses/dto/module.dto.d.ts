export declare class CreateModuleDto {
    title: string;
    description?: string | null;
    sort_order?: number;
}
export declare class UpdateModuleDto {
    title?: string;
    description?: string | null;
    unlock_offset_days?: number | null;
    unlock_date?: string | null;
    is_required?: boolean;
    completion_rule_override?: string | null;
}
export declare class ReorderModulesDto {
    module_ids: string[];
}
