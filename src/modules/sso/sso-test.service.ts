// src/modules/sso/sso-test.service.ts
//
// SW26 (client copy): the test page of the sign-in from the client's app. One test person for
// each designation of the company's list; the page signs in as one of them with a real token,
// so the whole path is the one the client's app will use.
import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager, In, IsNull } from 'typeorm';
import { getContext } from '../../common/context/async-context';
import { emailHash } from '../../common/crypto/email-crypto';
import { SSO_TEST_EMPLOYEE_PREFIX, ssoEncKey, ssoTestEmail, ssoTestEmployeeId } from '../../common/sso';
import { makeSsoToken } from '../../common/sso-token';
import { tenantUrl } from '../../common/tenant-url';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Designation } from '../../entities/tenant/designation.entity';
import { User } from '../../entities/tenant/user.entity';
import { UsersAdminService } from '../org/services/users-admin.service';
import { WorkspaceLimitsService } from '../workspace/workspace-limits.service';

export interface SsoTestDesignation {
  id: number;
  name: string;
  dg_name: string;
  /** The test person of this designation, or null until the command has made one. */
  person: { name: string; number: string } | null;
}

/** What goes in the middle part of a token made here (the client's own apps put their own text there). */
const TOKEN_MIDDLE = 'sso-test-page';

@Injectable()
export class SsoTestService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly users: UsersAdminService,
    private readonly limits: WorkspaceLimitsService,
  ) {}

  /** GET /sso/test/designations: the list in the order of the hierarchy number, each with its test person. */
  async designations(): Promise<{ items: SsoTestDesignation[] }> {
    return this.tenantDb.runInTenant(async (m) => {
      const [list, people] = [await this.list(m), await this.people(m)];
      return { items: list.map((d) => ({ id: d.id, name: d.name, dg_name: d.dgName, person: people.get(d.id) ?? null })) };
    });
  }

  /**
   * POST /sso/test/token: the address the client's app would send a browser to for this
   * designation's test person. The number in the token is always "SSOTEST-<id>", built here
   * and never read from the request or a person's record, so a real person cannot be named.
   */
  async token(designationId: number): Promise<{ url: string }> {
    const key = ssoEncKey();
    const { subdomain } = getContext();
    if (!key || !subdomain) throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
    await this.tenantDb.runInTenant(async (m) => {
      if ((await m.getRepository(Designation).count({ where: { id: designationId } })) === 0) {
        throw new NotFoundException({ code: 'SSO_TEST_DESIGNATION_NOT_FOUND', message: 'This designation is not in the list.' });
      }
      if (!(await this.people(m)).has(designationId)) {
        throw new NotFoundException({
          code: 'SSO_TEST_PERSON_NOT_FOUND',
          message: 'This designation has no test person yet. Run "npm run sso:test-people" on the API server.',
        });
      }
    });
    const token = makeSsoToken(ssoTestEmployeeId(designationId), key, Math.floor(Date.now() / 1000), TOKEN_MIDDLE);
    return { url: tenantUrl(subdomain, `/sso?t=${encodeURIComponent(token)}`) };
  }

  /**
   * Makes the test person of every designation that has none (the command "sso:test-people").
   * Safe to run again: a designation that has its person is left alone, so a later run only
   * adds people for designations added since. Each is a learner whose invite is open; the
   * first sign-in from the test page makes them active. No mail is sent: their email ends in
   * ".invalid", an ending that can never exist, so nothing can reach anybody.
   */
  async ensurePeople(): Promise<{ made: number; kept: number }> {
    return this.tenantDb.runInTenant(async (m) => {
      const list = await this.list(m);
      const have = await this.people(m);
      const missing = list.filter((d) => !have.has(d.id));
      // A test person whose Employee ID the admin changed still holds the email: left alone too.
      const taken = missing.length
        ? await m.getRepository(User).find({
            where: { emailHash: In(missing.map((d) => emailHash(ssoTestEmail(d.id)))), deletedAt: IsNull() },
            select: { id: true, emailHash: true },
          })
        : [];
      const takenHashes = new Set(taken.map((u) => u.emailHash));
      const toMake = missing.filter((d) => !takenHashes.has(emailHash(ssoTestEmail(d.id))));
      if (toMake.length === 0) return { made: 0, kept: list.length };

      // "Added by": the workspace's first admin who is still active.
      const [admin]: Array<{ id: string }> = await m.query(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id
          WHERE r.role = 'tenant_admin' AND u.status = 'active' AND u.deleted_at IS NULL
          ORDER BY u.created_at, u.id LIMIT 1`,
      );
      if (!admin) throw new Error('This workspace has no active admin; the test people are added in the name of one.');
      await this.limits.assertRoomForUsers(toMake.length, m);

      for (const d of toMake) {
        await this.users.insertMember(
          m,
          {
            email: ssoTestEmail(d.id),
            name: `Test ${d.name}`,
            roles: ['learner'],
            departmentId: null,
            setAsDepartmentHead: false,
            designation: d.name,
            employeeId: ssoTestEmployeeId(d.id),
            mobile: null,
            managerId: null,
            passwordHash: null,
            mustChangePassword: false,
          },
          admin.id,
          'manual',
        );
      }
      return { made: toMake.length, kept: list.length - toMake.length };
    });
  }

  private list(m: EntityManager): Promise<Designation[]> {
    return m.getRepository(Designation).createQueryBuilder('d').orderBy('d.hierarchy', 'ASC').addOrderBy('d.id', 'ASC').getMany();
  }

  /** The test people here, by the id of their designation (taken from their Employee ID). */
  private async people(m: EntityManager): Promise<Map<number, { name: string; number: string }>> {
    const rows = await m
      .getRepository(User)
      .createQueryBuilder('u')
      .where('btrim(u.employee_id) LIKE :prefix', { prefix: `${SSO_TEST_EMPLOYEE_PREFIX}%` })
      .andWhere('u.deleted_at IS NULL')
      .orderBy('u.created_at', 'ASC')
      .getMany();
    const byDesignation = new Map<number, { name: string; number: string }>();
    for (const u of rows) {
      const number = (u.employeeId ?? '').trim();
      const id = /^\d{1,10}$/.test(number.slice(SSO_TEST_EMPLOYEE_PREFIX.length)) ? Number(number.slice(SSO_TEST_EMPLOYEE_PREFIX.length)) : null;
      if (id !== null && !byDesignation.has(id)) byDesignation.set(id, { name: u.name, number });
    }
    return byDesignation;
  }
}
