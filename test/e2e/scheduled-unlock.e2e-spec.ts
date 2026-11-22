// test/e2e/scheduled-unlock.e2e-spec.ts
//
// LF4 (DEC-105): Settings accepts only the schedule options that work (per module or per
// lesson; days after enrolment or a fixed date), and unlock days stay within 0 to 3650.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Scheduled unlock settings (LF4)', () => {
  let app: NestExpressApplication;
  const SUB = 'schedunlock';
  const ADMIN = { email: 'admin@schedunlock.test', password: 'Admin@12345' };
  let cookie: string;
  let courseId: string;
  let moduleId: string;

  const http = () => request(app.getHttpServer());
  const post = (url: string, body: object) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const patch = (url: string, body: object) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const get = (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie);

  beforeAll(async () => {
    app = await createTestApp();
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Scheduled Unlock Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
    courseId = (await post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Scheduled course', short_description: 'LF4' }).expect(201)).body.id;
    moduleId = (await post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'Week 2' }).expect(201)).body.id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('S-01 accepts Scheduled per module with days after enrolment, and per lesson with a fixed date', async () => {
    await patch(`/api/v1/admin/courses/${courseId}`, { drip_mode: 'scheduled', schedule_granularity: 'module', schedule_date_mode: 'relative_enrolment' }).expect(200);
    await patch(`/api/v1/admin/courses/${courseId}`, { drip_mode: 'scheduled_and_sequential', schedule_granularity: 'lesson', schedule_date_mode: 'absolute' }).expect(200);
  });

  it('S-02 refuses "Whole course" granularity and "Days after a start date", which nothing can use', async () => {
    await patch(`/api/v1/admin/courses/${courseId}`, { drip_mode: 'scheduled', schedule_granularity: 'course', schedule_date_mode: 'relative_enrolment' }).expect(400);
    await patch(`/api/v1/admin/courses/${courseId}`, { drip_mode: 'scheduled', schedule_granularity: 'module', schedule_date_mode: 'relative_start' }).expect(400);
  });

  it('S-03 unlock days on a module are a whole number from 0 to 3650', async () => {
    await patch(`/api/v1/admin/modules/${moduleId}`, { unlock_offset_days: 7 }).expect(200);
    await patch(`/api/v1/admin/modules/${moduleId}`, { unlock_offset_days: null }).expect(200);
    await patch(`/api/v1/admin/modules/${moduleId}`, { unlock_offset_days: -1 }).expect(400);
    await patch(`/api/v1/admin/modules/${moduleId}`, { unlock_offset_days: 3651 }).expect(400);
  });

  it('S-04 the builder tree shows the saved unlock day of each module and lesson', async () => {
    const lessonId = (await post(`/api/v1/admin/modules/${moduleId}/lessons`, { title: 'Day 1 reading', content_type: 'text' }).expect(201)).body.id;
    await patch(`/api/v1/admin/modules/${moduleId}`, { unlock_offset_days: 7 }).expect(200);
    await patch(`/api/v1/admin/lessons/${lessonId}`, { unlock_absolute_at: '2030-01-15T00:00:00.000Z' }).expect(200);
    const tree = (await get(`/api/v1/admin/courses/${courseId}/tree`).expect(200)).body;
    const mod = tree.modules.find((x: { id: string }) => x.id === moduleId);
    expect(mod.unlock_offset_days).toBe(7);
    expect(mod.unlock_absolute_at).toBeNull();
    const les = mod.lessons.find((x: { id: string }) => x.id === lessonId);
    expect(les.unlock_offset_days).toBeNull();
    expect(new Date(les.unlock_absolute_at).toISOString()).toBe('2030-01-15T00:00:00.000Z');
  });
});
