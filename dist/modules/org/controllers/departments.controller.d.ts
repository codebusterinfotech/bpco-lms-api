import { DepartmentsService } from '../services/departments.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from '../dto/departments.dto';
export declare class DepartmentsController {
    private readonly svc;
    constructor(svc: DepartmentsService);
    create(dto: CreateDepartmentDto): Promise<import("../services/departments.service").DepartmentDto>;
    list(q?: string, sort?: string): Promise<{
        items: import("../services/departments.service").DepartmentDto[];
    }>;
    get(id: string): Promise<import("../services/departments.service").DepartmentDto>;
    update(id: string, dto: UpdateDepartmentDto): Promise<import("../services/departments.service").DepartmentDto>;
    remove(id: string, moveTo?: string): Promise<void>;
}
