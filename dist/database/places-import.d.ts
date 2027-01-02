import 'reflect-metadata';
import { EntityManager } from 'typeorm';
import { PlaceType } from '../entities/tenant/place.entity';
export interface PlaceRow {
    id: number;
    type: PlaceType;
    kind: string;
    name: string;
    name_g: string | null;
    wing: 'male' | 'female';
    parent_id: number | null;
    lft: number;
    rgt: number;
    is_pr_mandal: boolean;
    reg_no: string | null;
    print_order: number | null;
}
export interface PlacesImportResult {
    added: number;
    updated: number;
    same: number;
    notInFile: number;
}
export declare function placeProblems(rows: PlaceRow[]): string[];
export declare function importPlaces(m: EntityManager, rows: PlaceRow[]): Promise<PlacesImportResult>;
