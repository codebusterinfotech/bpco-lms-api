export declare const USER_IMPORT_MAX_ROWS: number;
export declare class ImportUserRowDto {
    name?: string;
    email?: string;
    password?: string;
    department?: string;
    role?: string;
    designation?: string;
    employeeId?: string;
    mobile?: string;
}
export declare class ImportUsersDto {
    rows: ImportUserRowDto[];
    mustChangePassword?: boolean;
    dryRun?: boolean;
}
