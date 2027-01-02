import 'reflect-metadata';
import { EntityManager } from 'typeorm';
export interface KaryakarRow {
    kno: number;
    company_id: number;
    name: string;
    name_g: string | null;
    gender: 'male' | 'female';
    mobile: string | null;
    posts: Array<[number, number]>;
}
export interface KaryakarsImportResult {
    added: number;
    updated: number;
    posts: number;
}
export declare const karyakarEmail: (kno: number) => string;
export declare function karyakarProblems(rows: KaryakarRow[], places: Set<number>, designations: Set<number>): string[];
export declare function importKaryakars(m: EntityManager, tenantId: string, rows: KaryakarRow[]): Promise<KaryakarsImportResult>;
