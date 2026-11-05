// test/e2e/overdue-sync.e2e-spec.ts
//
// LF2: overdue follows the clock, not only the moment a due date is saved.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { OverdueService } from '../../src/modules/enrolments/overdue.service';
import { createTestApp } from './helpers';

describe('Overdue status follows time (LF2)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let overdue: OverdueService;
  const SUB = 'overduesync';
  const SCHEMA = `tenant_${SUB}`;
  let userId: string;
  let courseNo = 0;

  /** A new course and enrolment for the admin, with the given state. */
  const enrol = async (state: { status?: string; due?: string | null; flagged?: boolean }) => {
    courseNo += 1;
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ($1, $2, 'Short', $3, $3, 'published') RETURNING id`,
      [`Course ${courseNo}`, `course-${courseNo}`, userId],
    );
    const due = state.due === undefined ? null : state.due;
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, due_date, is_overdue, overdue_flagged_at)
       VALUES ($1, $2, 'individual', $3, ${due ? `now() + interval '${due}'` : 'NULL'}, $4, ${state.flagged ? 'now()' : 'NULL'})
       RETURNING id`,
      [userId, c.id, state.status ?? 'active', state.flagged ?? false],
    );
    return e.id as string;
  };
  const row = async (id: string) =>
    (await ds.query(`SELECT is_overdue, overdue_flagged_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [id]))[0];

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    overdue = app.get(OverdueService);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Overdue Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@overduesync.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
    userId = (await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`))[0].id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('O-01 an active enrolment whose due date has passed becomes overdue', async () => {
    const id = await enrol({ due: '-1 hour' });
    await overdue.syncTenant(SCHEMA);
    const r = await row(id);
    expect(r.is_overdue).toBe(true);
    expect(r.overdue_flagged_at).not.toBeNull();
  });

  it('O-02 a future due date, or no due date, is not overdue', async () => {
    const future = await enrol({ due: '2 days' });
    const none = await enrol({});
    await overdue.syncTenant(SCHEMA);
    expect((await row(future)).is_overdue).toBe(false);
    expect((await row(none)).is_overdue).toBe(false);
  });

  it('O-03 completed and cancelled enrolments do not become overdue, and an old flag clears', async () => {
    const completed = await enrol({ status: 'completed', due: '-1 day' });
    const cancelled = await enrol({ status: 'cancelled', due: '-1 day' });
    const staleFlag = await enrol({ status: 'completed', due: '-1 day', flagged: true });
    await overdue.syncTenant(SCHEMA);
    expect((await row(completed)).is_overdue).toBe(false);
    expect((await row(cancelled)).is_overdue).toBe(false);
    const stale = await row(staleFlag);
    expect(stale.is_overdue).toBe(false);
    expect(stale.overdue_flagged_at).toBeNull();
  });

  it('O-04 a due date moved to the future clears the flag', async () => {
    const id = await enrol({ due: '3 days', flagged: true });
    await overdue.syncTenant(SCHEMA);
    expect((await row(id)).is_overdue).toBe(false);
  });

  it('O-05 running twice changes nothing the second time, and the first flagged time stays', async () => {
    const id = await enrol({ due: '-2 hours' });
    await overdue.syncTenant(SCHEMA);
    const first = (await row(id)).overdue_flagged_at;
    const again = await overdue.syncTenant(SCHEMA);
    expect(again).toEqual({ flagged: 0, cleared: 0 });
    expect((await row(id)).overdue_flagged_at).toEqual(first);
  });

  it('O-06 the all-workspace run reaches this workspace', async () => {
    const id = await enrol({ due: '-3 hours' });
    await overdue.syncAll();
    expect((await row(id)).is_overdue).toBe(true);
  });
});
