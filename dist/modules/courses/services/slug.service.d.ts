import { EntityManager } from 'typeorm';
export declare class SlugService {
    slugify(input: string): string;
    generateUnique(manager: EntityManager, title: string, excludeId?: string): Promise<string>;
    isAvailable(manager: EntityManager, slug: string, excludeId?: string): Promise<boolean>;
}
