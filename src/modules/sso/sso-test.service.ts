// src/modules/sso/sso-test.service.ts
//
// SW26, SW41 (client copy): the test page of the sign-in from the client's app. It lists the
// learners of the workspace; the page signs in as one of them with a real token, so the whole
// path is the one the client's app will use.
import { Injectable, NotFoundException } from '@nestjs/common';
import { SelectQueryBuilder } from 'typeorm';
import { getContext } from '../../common/context/async-context';
import { ssoEncKey } from '../../common/sso';
import { makeSsoToken } from '../../common/sso-token';
import { tenantUrl } from '../../common/tenant-url';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { UserRole } from '../../entities/tenant/user-role.entity';
import { User } from '../../entities/tenant/user.entity';

export interface SsoTestPerson {
  name: string;
  /** The number the client's app would send: the person's Employee ID. */
  number: string;
  designation: string | null;
}

export interface SsoTestPeople {
  items: SsoTestPerson[];
  total: number;
  page: number;
  limit: number;
}

const PAGE_SIZE = 50;

/** What goes in the middle part of a token made here (the client's own apps put their own text there). */
const TOKEN_MIDDLE = 'sso-test-page';

@Injectable()
export class SsoTestService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** POST /sso/test/people: the learners by name, a page at a time; "q" looks in name, number and designation. */
  async people(q = '', page = 1): Promise<SsoTestPeople> {
    const text = q.trim().toLowerCase();
    const [rows, total] = await this.tenantDb.runInTenant((m) => {
      const qb = this.learners(m.getRepository(User).createQueryBuilder('u'));
      if (text) {
        // position(), not LIKE: a "%" that somebody types is a sign like any other.
        qb.andWhere(
          `(position(:text in lower(u.name)) > 0 OR position(:text in lower(u.employee_id)) > 0 OR position(:text in lower(coalesce(u.designation, ''))) > 0)`,
          { text },
        );
      }
      return qb
        .orderBy('u.name', 'ASC')
        .addOrderBy('u.id', 'ASC')
        .skip((page - 1) * PAGE_SIZE)
        .take(PAGE_SIZE)
        .getManyAndCount();
    });
    return {
      items: rows.map((u) => ({ name: u.name, number: (u.employeeId ?? '').trim(), designation: u.designation || null })),
      total,
      page,
      limit: PAGE_SIZE,
    };
  }

  /** POST /sso/test/token: the address the client's app would send a browser to for this learner. */
  async token(personNumber: string): Promise<{ url: string }> {
    const key = ssoEncKey();
    const { subdomain } = getContext();
    if (!key || !subdomain) throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
    const number = personNumber.trim();
    const known = await this.tenantDb.runInTenant((m) =>
      this.learners(m.getRepository(User).createQueryBuilder('u')).andWhere('btrim(u.employee_id) = :number', { number }).getCount(),
    );
    if (known === 0) {
      throw new NotFoundException({ code: 'SSO_TEST_PERSON_NOT_FOUND', message: 'No learner has this number.' });
    }
    const token = makeSsoToken(number, key, Math.floor(Date.now() / 1000), TOKEN_MIDDLE);
    return { url: tenantUrl(subdomain, `/sso?t=${encodeURIComponent(token)}`) };
  }

  /** Only people this page may sign in as: a learner and nothing more, not switched off, with a number. */
  private learners(qb: SelectQueryBuilder<User>): SelectQueryBuilder<User> {
    const otherRole = qb.subQuery().select('1').from(UserRole, 'r').where(`r.user_id = u.id AND r.role <> 'learner'`).getQuery();
    return qb
      .where('u.deleted_at IS NULL')
      .andWhere(`u.status IN ('active', 'pending_invite')`)
      .andWhere(`btrim(coalesce(u.employee_id, '')) <> ''`)
      .andWhere(`NOT EXISTS ${otherRole}`);
  }
}
