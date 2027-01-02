import { CategoriesService } from '../services/categories.service';
import { CreateCategoryDto, UpdateCategoryDto } from '../dto/category.dto';
export declare class CategoriesController {
    private readonly svc;
    constructor(svc: CategoriesService);
    list(): Promise<{
        items: import("../services/categories.service").CategoryDto[];
    }>;
    create(dto: CreateCategoryDto): Promise<import("../services/categories.service").CategoryDto>;
    update(id: string, dto: UpdateCategoryDto): Promise<import("../services/categories.service").CategoryDto>;
    remove(id: string): Promise<void>;
}
