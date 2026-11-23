// src/common/services/audit-role.spec.ts: the role saved on an audit row (OP71, DEC-186).
import { mainRole } from './audit.service';

describe('mainRole (OP71)', () => {
  it('AR-01 saves the heaviest role the person has', () => {
    expect(mainRole(['learner', 'tenant_admin'], 'u1')).toBe('tenant_admin');
    expect(mainRole(['manager', 'instructor', 'learner'], 'u1')).toBe('instructor');
    expect(mainRole(['learner', 'manager'], 'u1')).toBe('manager');
    expect(mainRole(['learner'], 'u1')).toBe('learner');
  });

  it('AR-02 no person is "system"; a person with unknown roles saves nothing (never a guess)', () => {
    expect(mainRole(undefined, undefined)).toBe('system');
    expect(mainRole(undefined, 'u1')).toBeNull();
    expect(mainRole([], 'u1')).toBeNull();
  });
});
