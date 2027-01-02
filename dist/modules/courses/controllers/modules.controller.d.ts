import { ModulesService } from '../services/modules.service';
import { CreateModuleDto, ReorderModulesDto, UpdateModuleDto } from '../dto/module.dto';
export declare class ModulesController {
    private readonly svc;
    constructor(svc: ModulesService);
    create(courseId: string, dto: CreateModuleDto): Promise<{
        id: string;
        course_id: string;
        title: string;
        description: string | null;
        sort_order: number;
        lesson_count: number;
        storage_bytes: number;
        unlock_offset_days: number | null;
        unlock_date: string | null;
        is_required: boolean;
        completion_rule_override: null;
        created_at: string;
        updated_at: string;
    }>;
    reorder(courseId: string, dto: ReorderModulesDto): Promise<{
        id: string;
        course_id: string;
        title: string;
        description: string | null;
        sort_order: number;
        lesson_count: number;
        storage_bytes: number;
        unlock_offset_days: number | null;
        unlock_date: string | null;
        is_required: boolean;
        completion_rule_override: null;
        created_at: string;
        updated_at: string;
    }[]>;
    update(moduleId: string, dto: UpdateModuleDto): Promise<{
        id: string;
        course_id: string;
        title: string;
        description: string | null;
        sort_order: number;
        lesson_count: number;
        storage_bytes: number;
        unlock_offset_days: number | null;
        unlock_date: string | null;
        is_required: boolean;
        completion_rule_override: null;
        created_at: string;
        updated_at: string;
    }>;
    remove(moduleId: string): Promise<void>;
    listDeleted(courseId: string): Promise<{
        id: string;
        title: string;
        deleted_at: string;
        lesson_count: number;
    }[]>;
    restore(moduleId: string): Promise<void>;
}
