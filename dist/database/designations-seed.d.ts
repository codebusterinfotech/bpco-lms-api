export interface DesignationSeed {
    id: number;
    name: string;
    gShortcode: string | null;
    dgName: string;
    hierarchy: number;
}
export declare const BPCO_DESIGNATIONS: readonly DesignationSeed[];
export declare function designationValuesSql(rows: readonly DesignationSeed[]): string;
