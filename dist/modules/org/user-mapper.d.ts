import { EntityManager } from 'typeorm';
import { AssignableRole, Gender } from './dto/users.dto';
export interface UserDto {
    id: string;
    email: string;
    name: string;
    status: 'active' | 'locked' | 'deactivated' | 'pending_invite';
    roles: AssignableRole[];
    department: {
        id: string;
        name: string;
    } | null;
    designation: string | null;
    employeeId: string | null;
    mobile: string | null;
    gender: Gender | null;
    manager: {
        id: string;
        name: string;
    } | null;
    isDepartmentHead: boolean;
    headOfDepartments: Array<{
        id: string;
        name: string;
    }>;
    invitedAt: string | null;
    inviteAcceptedAt: string | null;
    lastLoginAt: string | null;
    createdAt: string;
    updatedAt: string;
}
export declare function buildUserDto(m: EntityManager, userId: string): Promise<UserDto | null>;
