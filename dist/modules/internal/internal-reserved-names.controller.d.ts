import { DataSource } from 'typeorm';
type Group = 'system' | 'brand' | 'abuse';
type ReservedName = {
    name: string;
    matchAnywhere: boolean;
    note: string | null;
    addedBy: string;
};
declare class AddReservedNameDto {
    name: string;
    group: 'brand' | 'abuse';
    matchAnywhere?: boolean;
    note?: string;
    addedBy: string;
}
export declare class InternalReservedNamesController {
    private readonly ds;
    constructor(ds: DataSource);
    list(): Promise<Record<Group, ReservedName[]>>;
    add(dto: AddReservedNameDto): Promise<{
        name: string;
        group: string;
    }>;
    remove(raw: string, by?: string): Promise<{
        removed: string;
    }>;
}
export {};
