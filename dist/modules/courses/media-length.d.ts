import { EntityManager } from 'typeorm';
export declare function mediaLengths(m: EntityManager, lessonIds: string[]): Promise<Map<string, number>>;
