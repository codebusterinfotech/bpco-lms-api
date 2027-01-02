export type AssignableRole = 'tenant_admin' | 'manager' | 'instructor' | 'learner';
export declare const GENDERS: readonly ["male", "female"];
export type Gender = (typeof GENDERS)[number];
export declare const PASSWORD_RULE: RegExp;
export declare const PASSWORD_RULE_MESSAGE = "Password must include at least one letter and one number";
export declare class CreateUserDto {
    email: string;
    name: string;
    roles: AssignableRole[];
    departmentId?: string;
    designation?: string;
    employeeId?: string;
    mobile?: string;
    gender?: Gender;
    managerId?: string;
    setAsDepartmentHead?: boolean;
    password?: string;
    mustChangePassword?: boolean;
}
export declare class SetUserPasswordDto {
    password: string;
    mustChangePassword?: boolean;
}
export declare class UpdateUserDto {
    email?: string;
    name?: string;
    roles?: AssignableRole[];
    departmentId?: string | null;
    managerId?: string | null;
    designation?: string | null;
    employeeId?: string | null;
    mobile?: string | null;
    gender?: Gender | null;
}
