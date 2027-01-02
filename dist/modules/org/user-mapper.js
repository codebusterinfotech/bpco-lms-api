"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildUserDto = buildUserDto;
const user_entity_1 = require("../../entities/tenant/user.entity");
const department_entity_1 = require("../../entities/tenant/department.entity");
const user_role_entity_1 = require("../../entities/tenant/user-role.entity");
const invite_token_entity_1 = require("../../entities/tenant/invite-token.entity");
const ASSIGNABLE_ROLES = ['tenant_admin', 'manager', 'instructor', 'learner'];
async function buildUserDto(m, userId) {
    const user = await m.getRepository(user_entity_1.User).findOne({ where: { id: userId } });
    if (!user)
        return null;
    const roles = (await m.getRepository(user_role_entity_1.UserRole).find({ where: { userId }, select: { role: true } }))
        .map((r) => r.role)
        .filter((r) => ASSIGNABLE_ROLES.includes(r));
    const department = user.departmentId
        ? await m
            .getRepository(department_entity_1.Department)
            .findOne({ where: { id: user.departmentId }, select: { id: true, name: true } })
        : null;
    const manager = user.managerId
        ? await m
            .getRepository(user_entity_1.User)
            .findOne({ where: { id: user.managerId }, select: { id: true, name: true } })
        : null;
    const headOf = await m
        .getRepository(department_entity_1.Department)
        .find({ where: { departmentHeadId: userId }, select: { id: true, name: true }, order: { name: 'ASC' } });
    const isDepartmentHead = headOf.length > 0;
    let invitedAt = null;
    if (user.status === 'pending_invite') {
        const latest = await m.getRepository(invite_token_entity_1.InviteToken).findOne({
            where: { userId },
            order: { createdAt: 'DESC' },
            select: { createdAt: true },
        });
        invitedAt = latest ? latest.createdAt.toISOString() : null;
    }
    return {
        id: user.id,
        email: user.email,
        name: user.name,
        status: user.status,
        roles,
        department: department ? { id: department.id, name: department.name } : null,
        designation: user.designation,
        employeeId: user.employeeId,
        mobile: user.mobile,
        gender: user.gender,
        manager: manager ? { id: manager.id, name: manager.name } : null,
        isDepartmentHead,
        headOfDepartments: headOf.map((d) => ({ id: d.id, name: d.name })),
        invitedAt,
        inviteAcceptedAt: user.inviteAcceptedAt ? user.inviteAcceptedAt.toISOString() : null,
        lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
    };
}
//# sourceMappingURL=user-mapper.js.map