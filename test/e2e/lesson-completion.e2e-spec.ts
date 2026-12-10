// test/e2e/lesson-completion.e2e-spec.ts
//
// SEC40 / LF8: a lesson is completed by the rules of its type, checked on the server.
// Video and audio are also checked against real time (at most 2x); YouTube has no known
// length, so it has the browser-reported rule only. Written as the attacks, plus what a
// genuine learner does. Real time passing is simulated by moving progress_saved_at back.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { audioLengthSeconds } from '../../src/modules/courses/audio-length';
import { signLinkClick } from '../../src/modules/learner/link-click-token';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Lesson completion rules on the server (SEC40)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'lessonrules';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@lessonrules.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  const REFUSED = 'completion_rule_not_met';
  let learnerId = '';
  let courseNo = 0;

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    put: (url: string, body: object = {}) => http().put(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let adminCookie = ''; // OP215: file uploads need the raw cookie
  let learner: ReturnType<typeof client>;

  /** One lesson of the type in its own course, the learner enrolled, content row added. */
  const lessonOf = async (type: string, content?: (id: string) => Promise<unknown>) => {
    courseNo += 1;
    const course = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Rules ${courseNo}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: `${type} lesson`, content_type: type }).expect(201);
    const id = lesson.body.id as string;
    if (content) await content(id);
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.body.id],
    );
    const base = `/api/v1/learner/courses/${e.id}/lessons/${id}`;
    return {
      id,
      enrolmentId: e.id as string,
      courseId: course.body.id as string,
      open: () => learner.get(base).expect(200),
      save: (body: object) => learner.patch(`${base}/position`, body),
      complete: (body: object = {}) => learner.post(`${base}/complete`, body),
      row: async () => (await ds.query(`SELECT * FROM "${SCHEMA}".lesson_progress WHERE lesson_id = $1`, [id]))[0],
      /** As if this many seconds of real time passed since the last save. */
      wait: (seconds: number) =>
        ds.query(`UPDATE "${SCHEMA}".lesson_progress SET progress_saved_at = now() - make_interval(secs => $2) WHERE lesson_id = $1`, [id, seconds]),
    };
  };
  const video = (seconds: number | null, percent = 90) => (id: string) =>
    ds.query(
      `INSERT INTO "${SCHEMA}".lesson_video (lesson_id, video_provider, video_provider_ref, file_size_bytes, duration_seconds, min_watch_percent)
       VALUES ($1, 'local', 'x.mp4', 1, $2, $3)`,
      [id, seconds, percent],
    );
  const audio = (seconds: number | null, percent = 85) => (id: string) =>
    ds.query(
      `INSERT INTO "${SCHEMA}".lesson_audio (lesson_id, storage_key, file_name, file_size_bytes, file_format, duration_seconds, min_listen_percent)
       VALUES ($1, 'a.mp3', 'a.mp3', 1, 'mp3', $2, $3)`,
      [id, seconds, percent],
    );
  const pdf = (pages: number, min: number | null = null) => (id: string) =>
    ds.query(`INSERT INTO "${SCHEMA}".lesson_pdf (lesson_id, storage_key, file_name, file_size_bytes, page_count, min_pages_read) VALUES ($1, 'p.pdf', 'p.pdf', 1, $2, $3)`, [id, pages, min]);
  const gallery = (count: number) => async (id: string) => {
    await ds.query(`INSERT INTO "${SCHEMA}".lesson_image_gallery (lesson_id, image_count) VALUES ($1, $2)`, [id, count]);
    for (let i = 0; i < count; i++) {
      await ds.query(`INSERT INTO "${SCHEMA}".lesson_gallery_images (lesson_id, storage_key, file_name, file_size_bytes, sort_order) VALUES ($1, $2, $2, 1, $3)`, [id, `i${i}.png`, i]);
    }
  };
  const youtube = (id: string) =>
    ds.query(`INSERT INTO "${SCHEMA}".lesson_youtube (lesson_id, youtube_video_id, youtube_url) VALUES ($1, 'abcdefghijk', 'https://youtu.be/abcdefghijk')`, [id]);
  /** OP182: a YouTube lesson whose length the admin's editor read (null: not known). */
  const youtubeOf = (seconds: number | null, percent = 90) => (id: string) =>
    ds.query(
      `INSERT INTO "${SCHEMA}".lesson_youtube (lesson_id, youtube_video_id, youtube_url, cached_duration_sec, min_watch_percent) VALUES ($1, 'abcdefghijk', 'https://youtu.be/abcdefghijk', $2, $3)`,
      [id, seconds, percent],
    );
  /** An External link lesson's content row. */
  const linkTo = (url: string) => (id: string) =>
    ds.query(`INSERT INTO "${SCHEMA}".lesson_external_link (lesson_id, external_url) VALUES ($1, $2)`, [id, url]);
  const code = (res: request.Response) => res.body.error?.code ?? res.body.code;
  /** OP164-OP166: the lesson's Completion switch. Off = complete_on_open (done when the learner opens it). */
  const switchOff = (id: string, off = true) => admin.patch(`/api/v1/admin/lessons/${id}`, { complete_on_open: off }).expect(200);
  const status = async (l: { row: () => Promise<{ status: string; completion_method: string } | undefined> }) => {
    const r = await l.row();
    return r ? `${r.status}/${r.completion_method}` : 'none';
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Rules Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    adminCookie = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[]);
    admin = client(adminCookie);
    const email = 'learner@lessonrules.test';
    learnerId = (await admin.post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn(email, PW);
  });

  afterAll(async () => {
    await app.close();
  });

  it('C-01 one request cannot complete an unwatched video, with or without the old override', async () => {
    const l = await lessonOf('video', video(600));
    await l.open();
    expect(code(await l.complete().expect(422))).toBe(REFUSED);
    expect(code(await l.complete({ method: 'override' }).expect(422))).toBe(REFUSED);
    expect((await l.row()).status).toBe('in_progress');
  });

  it('C-02 reporting "fully watched" straight away earns nothing, however many times it is sent', async () => {
    const l = await lessonOf('video', video(600));
    await l.open();
    for (let i = 0; i < 5; i++) await l.save({ position_seconds: 600, max_seen_seconds: 600 }).expect(200);
    expect((await l.row()).video_max_seen_seconds).toBeLessThan(10);
    expect(code(await l.complete().expect(422))).toBe(REFUSED);
  });

  it('C-03 a genuine learner at normal speed, saving every 30 seconds, can complete at 90%', async () => {
    const l = await lessonOf('video', video(300));
    await l.open();
    for (let seen = 30; seen <= 270; seen += 30) {
      await l.wait(30);
      await l.save({ position_seconds: seen, max_seen_seconds: seen, played_seconds: 30 }).expect(200);
      expect((await l.row()).video_max_seen_seconds).toBe(seen);
    }
    const res = await l.complete().expect(200);
    expect(res.body.lesson_progress).toMatchObject({ status: 'completed', completion_method: 'engagement' });
  });

  it('C-04 watching at 2x counts in full; anything faster is held to 2x', async () => {
    const l = await lessonOf('video', video(600));
    await l.open();
    await l.wait(30);
    await l.save({ max_seen_seconds: 60, played_seconds: 60 }).expect(200);
    expect((await l.row()).video_max_seen_seconds).toBe(60);
    await l.wait(30);
    await l.save({ max_seen_seconds: 600, played_seconds: 600 }).expect(200);
    expect((await l.row()).video_max_seen_seconds).toBe(120);
  });

  it('C-05 a sleeping laptop earns only one minute of credit, and a genuine learner can catch up', async () => {
    const l = await lessonOf('video', video(600));
    await l.open();
    await l.wait(3600);
    await l.save({ max_seen_seconds: 600, played_seconds: 600 }).expect(200);
    expect((await l.row()).video_max_seen_seconds).toBe(120);
    await l.wait(60);
    await l.save({ max_seen_seconds: 600, played_seconds: 600 }).expect(200);
    expect((await l.row()).video_max_seen_seconds).toBe(240);
  });

  it('C-06 a video with no known length: must have played, the time limit still holds', async () => {
    const l = await lessonOf('video', video(null));
    await l.open();
    expect(code(await l.complete().expect(422))).toBe(REFUSED);
    await l.wait(10);
    await l.save({ max_seen_seconds: 100000, played_seconds: 100000 }).expect(200);
    expect((await l.row()).video_max_seen_seconds).toBe(20);
    await l.complete().expect(200);
  });

  it('C-07 audio has the same rules and the admin\'s own percent', async () => {
    const l = await lessonOf('audio', audio(100, 50));
    await l.open();
    await l.save({ position_seconds: 100, max_seen_seconds: 100, played_seconds: 100 }).expect(200);
    expect(code(await l.complete().expect(422))).toBe(REFUSED);
    await l.wait(30);
    await l.save({ position_seconds: 60, max_seen_seconds: 60, played_seconds: 60 }).expect(200);
    await l.complete().expect(200);
  });

  it('C-08 a locked lesson takes no progress and cannot be completed', async () => {
    const l = await lessonOf('video', video(100));
    // Unlock days count only in a scheduled course at lesson level (LF4, DEC-105).
    await ds.query(
      `UPDATE "${SCHEMA}".courses SET drip_mode = 'scheduled', schedule_granularity = 'lesson', schedule_date_mode = 'relative_enrolment'
        WHERE id = (SELECT course_id FROM "${SCHEMA}".lessons WHERE id = $1)`,
      [l.id],
    );
    await ds.query(`UPDATE "${SCHEMA}".lessons SET unlock_offset_days = 30 WHERE id = $1`, [l.id]);
    expect(code(await l.save({ max_seen_seconds: 100 }).expect(409))).toBe('lesson_locked');
    expect(await l.row()).toBeUndefined();
    expect(code(await l.complete().expect(409))).toBe('lesson_locked');
  });

  it('C-09 impossible values are limited to the lesson, and values of the wrong kind are refused (OP140)', async () => {
    const v = await lessonOf('video', video(100));
    await v.open();
    await v.wait(60);
    await v.save({ position_seconds: 99999, max_seen_seconds: 99999, played_seconds: 99999 }).expect(200);
    expect(await v.row()).toMatchObject({ video_position_seconds: 100, video_max_seen_seconds: 100 });
    await v.save({ position_seconds: -5, max_seen_seconds: 'lots', time_spent_delta_seconds: 999999 }).expect(400); // OP140: was quietly ignored
    await v.save({ position_seconds: -5, time_spent_delta_seconds: 999999 }).expect(200);
    const after = await v.row();
    expect(after.video_max_seen_seconds).toBe(100);
    expect(after.time_spent_seconds).toBeLessThanOrEqual(60);

    const y = await lessonOf('youtube', youtubeOf(100)); // OP182: seconds, as for video
    await y.open();
    await y.wait(60);
    await y.save({ position_seconds: 99999, max_seen_seconds: 99999, played_seconds: 99999 }).expect(200);
    expect(await y.row()).toMatchObject({ youtube_max_seen_seconds: 100, youtube_max_percent: 100 });

    const p = await lessonOf('pdf', pdf(5));
    await p.open();
    await p.save({ last_page: 999, max_page_reached: 999 }).expect(200);
    expect((await p.row()).pdf_max_page_reached).toBe(5);

    const g = await lessonOf('image_gallery', gallery(3));
    await g.open();
    await g.save({ position: 999, max_seen: 999 }).expect(200);
    expect(await g.row()).toMatchObject({ gallery_position: 2, gallery_max_seen: 2 });
  });

  it('C-10 OP182 a YouTube percent from the browser alone no longer completes (it used to be trusted, DEC-55)', async () => {
    const y = await lessonOf('youtube', youtubeOf(100));
    await y.open();
    await y.save({ max_percent: 90 }).expect(200);
    await y.save({ max_percent: 100 }).expect(200);
    expect(code(await y.complete().expect(422))).toBe(REFUSED);
    expect((await y.row()).youtube_max_seen_seconds ?? 0).toBe(0);
  });

  it('C-11 PDF: last page or the admin\'s minimum; a one-page PDF is done on opening', async () => {
    const p = await lessonOf('pdf', pdf(5));
    await p.open();
    expect(code(await p.complete().expect(422))).toBe(REFUSED);
    await p.save({ last_page: 5, max_page_reached: 5 }).expect(200);
    await p.complete().expect(200);

    const min = await lessonOf('pdf', pdf(5, 2));
    await min.open();
    await min.save({ last_page: 2, max_page_reached: 2 }).expect(200);
    await min.complete().expect(200);

    const one = await lessonOf('pdf', pdf(1));
    await one.open();
    await one.complete().expect(200);
  });

  it('C-12 gallery: every image; a one-image gallery is done on opening', async () => {
    const g = await lessonOf('image_gallery', gallery(3));
    await g.open();
    expect(code(await g.complete().expect(422))).toBe(REFUSED);
    await g.save({ position: 2, max_seen: 2 }).expect(200);
    expect(code(await g.complete().expect(422))).toBe(REFUSED); // OP180: a jump to the last image is not every image
    await g.save({ position: 1 }).expect(200);
    await g.complete().expect(200);

    const one = await lessonOf('image_gallery', gallery(1));
    await one.open();
    await one.complete().expect(200);
  });

  it('C-13 text needs the scroll, and a link needs the click through our server (OP182)', async () => {
    const t = await lessonOf('text');
    await t.open();
    expect(code(await t.complete().expect(422))).toBe(REFUSED);
    await t.save({ scrolled_to_bottom: true }).expect(200);
    await t.complete().expect(200);

    const link = await lessonOf('external_link', linkTo('https://example.com/policy'));
    const openUrl = (await link.open()).body.content.external_link.open_url as string;
    expect(code(await link.complete().expect(422))).toBe(REFUSED);
    await http().get(openUrl).set('Host', hostFor(SUB)).expect(302);
    await link.complete().expect(200);
  });

  it('C-14 completing again is harmless, and the rule is not asked again', async () => {
    const t = await lessonOf('text');
    await t.open();
    await t.save({ scrolled_to_bottom: true }).expect(200);
    await t.complete().expect(200);
    await t.complete().expect(200);
  });

  it('C-15 the old progress-events route is gone', async () => {
    const t = await lessonOf('text');
    await learner.post(`/api/v1/me/lessons/${t.id}/progress-events`, { scrolledToBottom: true }).expect(404);
  });

  it('C-17 time with the page open earns nothing: a learner who waits, then drags to the end, is refused (SEC64)', async () => {
    for (const [type, content, col] of [['video', video(22), 'video_max_seen_seconds'], ['audio', audio(60, 90), 'audio_max_seen_seconds']] as const) {
      const l = await lessonOf(type, content);
      await l.open();
      await l.wait(60);
      await l.save({ position_seconds: 60, max_seen_seconds: 60 }).expect(200);
      await l.save({ position_seconds: 60, max_seen_seconds: 60, played_seconds: 0 }).expect(200);
      expect((await l.row())[col]).toBe(0);
      expect(code(await l.complete().expect(422))).toBe(REFUSED);
    }
  });

  it('C-18 only what the player played counts: 3 seconds played, then a drag to the end, earns 3 (SEC64)', async () => {
    const l = await lessonOf('video', video(22));
    await l.open();
    await l.wait(20);
    await l.save({ position_seconds: 22, max_seen_seconds: 22, played_seconds: 3 }).expect(200);
    expect((await l.row()).video_max_seen_seconds).toBe(3);
    expect(code(await l.complete().expect(422))).toBe(REFUSED);
    await l.wait(10);
    await l.save({ position_seconds: 22, max_seen_seconds: 22, played_seconds: 19 }).expect(200);
    await l.complete().expect(200);
  });

  it('C-19 saves sent together do not undo each other: the furthest point is kept (SEC64)', async () => {
    for (let round = 0; round < 5; round++) {
      const l = await lessonOf('audio', audio(60, 90));
      await l.open();
      await l.wait(30);
      await Promise.all([
        l.save({ position_seconds: 60, max_seen_seconds: 60, played_seconds: 60 }).expect(200),
        l.save({ position_seconds: 60, max_seen_seconds: 60, played_seconds: 0 }).expect(200),
        l.save({ position_seconds: 60, max_seen_seconds: 60, played_seconds: 0 }).expect(200),
      ]);
      expect((await l.row()).audio_max_seen_seconds).toBe(60);
    }
  });

  it('C-20 SEC80 "Time spent" grows no faster than real time, and never goes down', async () => {
    const t = await lessonOf('pdf', pdf(3));
    await t.open();
    for (let i = 0; i < 10; i++) await t.save({ last_page: 1, time_spent_delta_seconds: 30 }).expect(200); // 10 quick saves claiming 300 s
    const quick = Number((await t.row()).time_spent_seconds);
    expect(quick).toBeLessThanOrEqual(10);
    await t.save({ last_page: 1, time_spent_delta_seconds: -500 }).expect(200);
    expect(Number((await t.row()).time_spent_seconds)).toBeGreaterThanOrEqual(quick);
  });

  it('C-16 the length of an uploaded MP3 is read from the file; a bad file gives no length and no error', async () => {
    // 1,000 MPEG-1 Layer III frames (128 kbps, 44.1 kHz) of 417 bytes, each 26.12 ms.
    const frame = Buffer.alloc(417);
    frame.set([0xff, 0xfb, 0x90, 0x00]);
    const mp3 = Buffer.concat(Array.from({ length: 1000 }, () => frame));
    const seconds = await audioLengthSeconds(mp3, 'audio/mpeg');
    expect(seconds).toBeGreaterThanOrEqual(25);
    expect(seconds).toBeLessThanOrEqual(27);
    expect(await audioLengthSeconds(Buffer.from('not audio at all'), 'audio/mpeg')).toBeNull();
  });

  // ---- OP164 to OP167 (batch 2, DEC-218 Q2+Q3): the lesson Completion switch ----------------
  // On (the default): the type's rule. Off: the server completes the lesson when the learner opens it.

  it('C-21 OP164 video and audio, switch off: opening the lesson completes it, nothing played', async () => {
    for (const l of [await lessonOf('video', video(100)), await lessonOf('audio', audio(100))]) {
      await switchOff(l.id);
      await l.open();
      expect(await status(l)).toBe('completed/on_open');
      await l.complete().expect(200); // the button after it is harmless
    }
  });

  it('C-22 OP165 YouTube, PDF and gallery, switch off: opening the lesson completes it, nothing watched, read or viewed', async () => {
    for (const l of [await lessonOf('youtube', youtube), await lessonOf('pdf', pdf(6)), await lessonOf('image_gallery', gallery(4))]) {
      await switchOff(l.id);
      await l.open();
      expect(await status(l)).toBe('completed/on_open');
    }
  });

  it('C-23 OP166 text and link, switch off: opening the lesson completes it, no scroll and no link click', async () => {
    for (const l of [await lessonOf('text'), await lessonOf('external_link')]) {
      await switchOff(l.id);
      await l.open();
      expect(await status(l)).toBe('completed/on_open');
    }
  });

  it('C-24 new lessons of every type start with the switch on (standard rule); YouTube saves 90%', async () => {
    for (const type of ['video', 'audio', 'youtube', 'pdf', 'image_gallery', 'text', 'external_link']) {
      const l = await lessonOf(type);
      expect((await admin.get(`/api/v1/admin/lessons/${l.id}`).expect(200)).body.complete_on_open).toBe(false);
    }
    const y = await lessonOf('youtube');
    await admin.put(`/api/v1/admin/lessons/${y.id}/youtube`, { youtube_url: 'https://youtu.be/abcdefghijk' }).expect(200);
    expect((await admin.get(`/api/v1/admin/lessons/${y.id}/youtube`).expect(200)).body.min_watch_percent).toBe(90);
    // Switch on: opening alone completes nothing.
    for (const l of [await lessonOf('text'), await lessonOf('external_link'), y]) {
      await l.open();
      expect(await status(l)).toBe('in_progress/null');
      expect(code(await l.complete().expect(422))).toBe(REFUSED);
    }
  });

  it('C-25 the value is kept when the switch goes off and on again; PDF and gallery at "all" follow the file', async () => {
    const v = await lessonOf('video', video(100, 75));
    await switchOff(v.id);
    await switchOff(v.id, false);
    expect((await admin.get(`/api/v1/admin/lessons/${v.id}/video`).expect(200)).body.min_watch_percent).toBe(75);

    // PDF: the slider at the last page saves "all"; a longer PDF then needs its new last page.
    const p = await lessonOf('pdf', pdf(5));
    await admin.patch(`/api/v1/admin/lessons/${p.id}/pdf`, { auto_complete_on_last_page: true, min_pages_read: 5 }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".lesson_pdf SET page_count = 8 WHERE lesson_id = $1`, [p.id]);
    await p.open();
    await p.save({ last_page: 5, max_page_reached: 5 }).expect(200);
    expect(code(await p.complete().expect(422))).toBe(REFUSED);
    await p.save({ last_page: 8, max_page_reached: 8 }).expect(200);
    await p.complete().expect(200);
    // Below the top, the admin's number stays as set.
    const p2 = await lessonOf('pdf', pdf(5));
    await admin.patch(`/api/v1/admin/lessons/${p2.id}/pdf`, { auto_complete_on_last_page: true, min_pages_read: 3 }).expect(200);
    expect((await ds.query(`SELECT min_pages_read FROM "${SCHEMA}".lesson_pdf WHERE lesson_id = $1`, [p2.id]))[0].min_pages_read).toBe(3);

    // Gallery: the slider at every image saves "all"; an image added later is needed too.
    const g = await lessonOf('image_gallery', gallery(3));
    await admin.patch(`/api/v1/admin/lessons/${g.id}/gallery`, { min_images_viewed: 3 }).expect(200);
    await ds.query(`INSERT INTO "${SCHEMA}".lesson_gallery_images (lesson_id, storage_key, file_name, file_size_bytes, sort_order) VALUES ($1, 'i3.png', 'i3.png', 1, 3)`, [g.id]);
    await ds.query(`UPDATE "${SCHEMA}".lesson_image_gallery SET image_count = 4 WHERE lesson_id = $1`, [g.id]);
    await g.open();
    await g.save({ position: 1 }).expect(200); // OP180: each image really opened
    await g.save({ position: 2 }).expect(200);
    expect(code(await g.complete().expect(422))).toBe(REFUSED); // 3 of the 4 images
    await g.save({ position: 3 }).expect(200);
    await g.complete().expect(200);
  });

  it('C-26 a locked lesson with the switch off is not completed by opening it', async () => {
    const l = await lessonOf('text');
    await switchOff(l.id);
    await ds.query(
      `UPDATE "${SCHEMA}".courses SET drip_mode = 'scheduled', schedule_granularity = 'lesson', schedule_date_mode = 'relative_enrolment' WHERE id = $1`,
      [l.courseId],
    );
    await ds.query(`UPDATE "${SCHEMA}".lessons SET unlock_offset_days = 30 WHERE id = $1`, [l.id]);
    expect((await l.open()).body.locked).toBe(true);
    expect(await status(l)).toBe('none');
  });

  it('C-27 a cancelled, expired or past-end enrolment: opening a switch-off lesson writes nothing', async () => {
    for (const s of ['cancelled', 'expired'] as const) {
      const l = await lessonOf('text');
      await switchOff(l.id);
      await ds.query(`UPDATE "${SCHEMA}".courses SET closed_access = 'all' WHERE id = $1`, [l.courseId]);
      await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = $2 WHERE id = $1`, [l.enrolmentId, s]);
      await l.open();
      expect(await status(l)).toBe('none');
    }
    const past = await lessonOf('text');
    await switchOff(past.id);
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'completed', expires_at = now() - interval '1 day' WHERE id = $1`, [past.enrolmentId]);
    await past.open();
    expect(await status(past)).toBe('none');
  });

  it('C-28 opening the last required lesson with the switch off completes the course', async () => {
    const l = await lessonOf('text');
    await switchOff(l.id);
    const body = (await l.open()).body;
    expect(body.complete_on_open).toBe(true);
    expect(body.course_completed).toBe(true);
    const [e] = await ds.query(`SELECT status, progress_percent FROM "${SCHEMA}".enrolments WHERE id = $1`, [l.enrolmentId]);
    expect(e.status).toBe('completed');
    expect(Number(e.progress_percent)).toBe(100);
  });

  it('C-29 OP200 a video or audio save answers with what the server counted; a drag to the end is not counted', async () => {
    const v = await lessonOf('video', video(100, 90));
    await v.open();
    await v.wait(20);
    const dragged = await v.save({ position_seconds: 100, max_seen_seconds: 100, played_seconds: 5 }).expect(200);
    expect(dragged.body).toEqual({ counted_seconds: 5, length_seconds: 100, percent: 5, required_percent: 90, ready: false });
    await v.wait(60);
    const played = await v.save({ position_seconds: 100, max_seen_seconds: 100, played_seconds: 90 }).expect(200);
    expect(played.body).toEqual({ counted_seconds: 95, length_seconds: 100, percent: 95, required_percent: 90, ready: true });
    await v.complete().expect(200);

    const a = await lessonOf('audio', audio(60, 90));
    await a.open();
    await a.wait(30);
    const idle = await a.save({ position_seconds: 60, max_seen_seconds: 60, played_seconds: 0 }).expect(200);
    expect(idle.body).toEqual({ counted_seconds: 0, length_seconds: 60, percent: 0, required_percent: 90, ready: false });

    // No length known yet: only that it was played can be checked, as for Mark complete (C-06).
    const n = await lessonOf('video', video(null));
    await n.open();
    await n.wait(10);
    const noLength = await n.save({ max_seen_seconds: 3, played_seconds: 3 }).expect(200);
    expect(noLength.body).toEqual({ counted_seconds: 3, length_seconds: null, percent: null, required_percent: 90, ready: true });

    const t = await lessonOf('text');
    await t.open();
    expect((await t.save({ scrolled_to_bottom: true }).expect(200)).body).toEqual({});
  });

  it('C-30 OP200 a refused video or audio says about how much is left', async () => {
    const v = await lessonOf('video', video(100, 90));
    await v.open();
    await v.wait(20);
    await v.save({ max_seen_seconds: 20, played_seconds: 20 }).expect(200);
    const res = await v.complete().expect(422);
    expect(code(res)).toBe(REFUSED);
    // 90% with the 1% rounding allowance = 89 of 100 seconds; 20 counted.
    expect(res.body.message).toBe('Please keep watching. About 69 seconds more.');
    expect(res.body.details).toEqual({ remaining_seconds: 69 });

    const a = await lessonOf('audio', audio(600, 90));
    await a.open();
    const long = await a.complete().expect(422);
    expect(long.body.message).toBe('Please keep listening. About 9 minutes more.');
    expect(long.body.details).toEqual({ remaining_seconds: 534 });

    const s = await lessonOf('audio', audio(100, 90));
    await s.open();
    await s.wait(60);
    await s.save({ max_seen_seconds: 88, played_seconds: 88 }).expect(200);
    expect((await s.complete().expect(422)).body.message).toBe('Please keep listening. About 1 second more.');
  });

  it('C-31 OP180 gallery counts the images really opened, not the highest number; a reload shows exactly those', async () => {
    const g = await lessonOf('image_gallery', gallery(3));
    await g.open(); // image 1 is on screen
    await g.save({ position: 2, max_seen: 2 }).expect(200); // a jump straight to image 3
    expect(code(await g.complete().expect(422))).toBe(REFUSED);
    expect((await g.open()).body.progress).toMatchObject({ position: 2, seen: [0, 2] });
    await g.save({ position: 1 }).expect(200); // image 2, really opened
    expect((await g.open()).body.progress.seen).toEqual([0, 1, 2]);
    await g.complete().expect(200);

    // The same image twice counts once, and a "max_seen" sent by the app is not trusted.
    const twice = await lessonOf('image_gallery', gallery(3));
    await twice.open();
    await twice.save({ position: 1, max_seen: 2 }).expect(200);
    await twice.save({ position: 1, max_seen: 2 }).expect(200);
    expect((await twice.open()).body.progress.seen).toEqual([0, 1]);
    expect(code(await twice.complete().expect(422))).toBe(REFUSED);
  });

  it('C-32 OP180 seen images follow the images, not their places: a reordered or deleted image keeps the count honest', async () => {
    const g = await lessonOf('image_gallery', gallery(3));
    await g.open();
    await g.save({ position: 2 }).expect(200); // image "i2.png" at place 3
    // The admin moves that image to the front and deletes the old first image.
    await ds.query(`UPDATE "${SCHEMA}".lesson_gallery_images SET sort_order = -1 WHERE lesson_id = $1 AND storage_key = 'i2.png'`, [g.id]);
    await ds.query(`DELETE FROM "${SCHEMA}".lesson_gallery_images WHERE lesson_id = $1 AND storage_key = 'i0.png'`, [g.id]);
    await ds.query(`UPDATE "${SCHEMA}".lesson_image_gallery SET image_count = 2 WHERE lesson_id = $1`, [g.id]);
    // Now i2 is image 1 (seen), i1 is image 2 (never opened).
    expect((await g.open()).body.progress.seen).toEqual([0]);
    expect(code(await g.complete().expect(422))).toBe(REFUSED);
    await g.save({ position: 1 }).expect(200);
    await g.complete().expect(200);
  });

  // OP182 (DEC-222, user 2026-12-05): no time is measured for PDF, gallery or text. Once the server
  // has the fact (last required page reached, the images opened, the end of the article), Mark complete
  // is accepted at once.
  const textOf = (html: string) => (id: string) => ds.query(`UPDATE "${SCHEMA}".lesson_text SET content_html = $2 WHERE lesson_id = $1`, [id, html]);

  it('C-33 OP182 PDF, gallery and text: no waiting once the pages, images or the end are reached', async () => {
    const p = await lessonOf('pdf', pdf(100));
    await p.open();
    await p.save({ last_page: 100, max_page_reached: 100 }).expect(200);
    await p.complete().expect(200);

    const g = await lessonOf('image_gallery', gallery(3));
    await g.open();
    await g.save({ position: 1 }).expect(200);
    await g.save({ position: 2 }).expect(200);
    await g.complete().expect(200);

    const long = await lessonOf('text', textOf(`<p>${'word '.repeat(5000)}</p>`));
    await long.open();
    await long.save({ scrolled_to_bottom: true }).expect(200);
    await long.complete().expect(200);
  });

  // OP182 (DEC-222 answer 2a): YouTube is counted like video. The admin's editor reads the length from
  // YouTube's own player when the link is saved (no Google key); the learner app sends the seconds
  // really played, and the server counts no faster than real time at 2x. A drag adds nothing.
  it('C-36 OP182 YouTube with a known length: a drag to the end counts nothing; playing it through completes', async () => {
    const y = await lessonOf('youtube', youtubeOf(100, 90));
    await y.open();
    await y.wait(20);
    const dragged = await y.save({ position_seconds: 100, max_seen_seconds: 100, played_seconds: 5 }).expect(200);
    expect(dragged.body).toEqual({ counted_seconds: 5, length_seconds: 100, percent: 5, required_percent: 90, ready: false });
    const refused = await y.complete().expect(422);
    expect(refused.body.message).toBe('Please keep watching. About 84 seconds more.');
    await y.wait(60);
    const played = await y.save({ position_seconds: 100, max_seen_seconds: 100, played_seconds: 90 }).expect(200);
    expect(played.body).toEqual({ counted_seconds: 95, length_seconds: 100, percent: 95, required_percent: 90, ready: true });
    expect((await y.open()).body.progress).toMatchObject({ max_seen_seconds: 95, max_percent: 95 });
    await y.complete().expect(200);
  });

  it('C-37 OP182 YouTube with no known length: must have played, and real time still holds', async () => {
    const y = await lessonOf('youtube', youtubeOf(null));
    await y.open();
    expect(code(await y.complete().expect(422))).toBe(REFUSED);
    await y.wait(10);
    const reply = await y.save({ max_seen_seconds: 100000, played_seconds: 100000 }).expect(200);
    expect(reply.body).toEqual({ counted_seconds: 20, length_seconds: null, percent: null, required_percent: 90, ready: true });
    await y.complete().expect(200);
  });

  it('C-38 OP182 the admin save keeps the length the editor read; a new link clears it; bad lengths refused', async () => {
    const y = await lessonOf('youtube');
    const put = (body: object) => admin.put(`/api/v1/admin/lessons/${y.id}/youtube`, body);
    expect((await put({ youtube_url: 'https://youtu.be/abcdefghijk', duration_seconds: 142.4 }).expect(200)).body.cached_duration_sec).toBe(142);
    expect((await put({ youtube_url: 'https://youtu.be/abcdefghijk', min_watch_percent: 80 }).expect(200)).body.cached_duration_sec).toBe(142);
    expect((await y.open()).body.content.youtube).toMatchObject({ video_id: 'abcdefghijk', duration_seconds: 142, min_watch_percent: 80 });
    expect((await put({ youtube_url: 'https://youtu.be/zyxwvutsrqp' }).expect(200)).body.cached_duration_sec).toBeNull();
    for (const bad of [0, -5, 'abc', 100000]) await put({ youtube_url: 'https://youtu.be/zyxwvutsrqp', duration_seconds: bad }).expect(400);
  });

  // OP182 (DEC-222 answer 3a): an External link lesson is done when the learner's browser really goes
  // through our server to the site. The lesson reply carries a signed address for this learner and
  // lesson (no sign-in cookie needed, so it works however long the page was open); it records the
  // click, completes the lesson (switch On) and redirects. A save from the app no longer counts.
  it('C-39 OP182 the old "opened and confirmed" save from the app no longer completes a link lesson', async () => {
    const link = await lessonOf('external_link', linkTo('https://example.com/policy'));
    await link.open();
    await link.save({ link_opened_at: new Date().toISOString(), link_confirmed: true }).expect(200);
    expect(code(await link.complete().expect(422))).toBe(REFUSED);
    expect((await link.row()).external_link_visited).toBe(false);
  });

  it('C-40 OP182 the signed link records the click, completes the lesson and sends the browser to the site', async () => {
    const link = await lessonOf('external_link', linkTo('https://example.com/policy'));
    const openUrl = (await link.open()).body.content.external_link.open_url as string;
    expect(openUrl).toMatch(/^\/api\/v1\/learner\/link\/[\w-]+\.[\w-]+$/);
    const go = await http().get(openUrl).set('Host', hostFor(SUB)).expect(302); // no cookie
    expect(go.headers.location).toBe('https://example.com/policy');
    expect(await link.row()).toMatchObject({ status: 'completed', external_link_visited: true });
    expect((await link.row()).external_link_opened_at).not.toBeNull();
    expect((await link.open()).body.progress).toMatchObject({ status: 'completed', link_confirmed: true });
    // A second click only redirects.
    expect((await http().get(openUrl).set('Host', hostFor(SUB)).expect(302)).headers.location).toBe('https://example.com/policy');
  });

  it('C-41 OP182 a tampered or expired link, a locked lesson or an ended course: nothing is written', async () => {
    const link = await lessonOf('external_link', linkTo('https://example.com/policy'));
    const openUrl = (await link.open()).body.content.external_link.open_url as string;
    const lessonPage = `/courses/${link.enrolmentId}/lessons/${link.id}`;
    const get = (u: string) => http().get(u).set('Host', hostFor(SUB)).expect(302);

    const [body, sig] = openUrl.slice('/api/v1/learner/link/'.length).split('.');
    expect((await get(`/api/v1/learner/link/${body}.${sig.slice(0, -2)}xx`)).headers.location).toBe('/courses');
    const expired = signLinkClick({ s: SCHEMA, e: link.enrolmentId, l: link.id, u: learnerId }, Date.now() - 13 * 3600_000);
    expect((await get(`/api/v1/learner/link/${expired}`)).headers.location).toBe(lessonPage);
    expect((await link.row()).external_link_visited).toBe(false);

    // Locked after the page was opened (drip): back to the lesson page, nothing written.
    await ds.query(
      `UPDATE "${SCHEMA}".courses SET drip_mode = 'scheduled', schedule_granularity = 'lesson', schedule_date_mode = 'relative_enrolment' WHERE id = $1`,
      [link.courseId],
    );
    await ds.query(`UPDATE "${SCHEMA}".lessons SET unlock_offset_days = 30 WHERE id = $1`, [link.id]);
    expect((await get(openUrl)).headers.location).toBe(lessonPage);
    expect((await link.row()).external_link_visited).toBe(false);

    // A cancelled enrolment: the same.
    const ended = await lessonOf('external_link', linkTo('https://example.com/policy'));
    const endedUrl = (await ended.open()).body.content.external_link.open_url as string;
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'cancelled' WHERE id = $1`, [ended.enrolmentId]);
    expect((await get(endedUrl)).headers.location).toBe(`/courses/${ended.enrolmentId}/lessons/${ended.id}`);
    expect((await ended.row()).external_link_visited).toBe(false);
  });

  /** OP226: the progress rows of one lesson (there must never be more than one). */
  const progressRows = async (lessonId: string) =>
    (await ds.query(`SELECT * FROM "${SCHEMA}".lesson_progress WHERE lesson_id = $1`, [lessonId])) as Array<Record<string, unknown>>;
  const lessonUrl = (l: { enrolmentId: string; id: string }) => `/api/v1/learner/courses/${l.enrolmentId}/lessons/${l.id}`;

  it('C-42 OP226 a switch-off last lesson opened 5 times at once: every open works, one row, the course completes once', async () => {
    for (let round = 0; round < 3; round += 1) {
      const l = await lessonOf('text');
      await switchOff(l.id);
      const answers = await Promise.all(Array.from({ length: 5 }, () => learner.get(lessonUrl(l))));
      expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      const rows = await progressRows(l.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'completed', completion_method: 'on_open' });
      const [e] = await ds.query(`SELECT status FROM "${SCHEMA}".enrolments WHERE id = $1`, [l.enrolmentId]);
      expect(e.status).toBe('completed');
      const notices = await ds.query(
        `SELECT id FROM "${SCHEMA}".notifications WHERE event_key = 'course_completed' AND metadata->>'enrolment_id' = $1`,
        [l.enrolmentId],
      );
      expect(notices).toHaveLength(1);
    }
  });

  it('C-43 OP226 a new text lesson opened and saved at the same moment: every request works, one row, the end is kept', async () => {
    for (let round = 0; round < 3; round += 1) {
      const t = await lessonOf('text');
      const answers = await Promise.all([
        learner.get(lessonUrl(t)), t.save({ scrolled_to_bottom: true }), learner.get(lessonUrl(t)),
        t.save({ scrolled_to_bottom: true }), learner.get(lessonUrl(t)), t.save({ scrolled_to_bottom: true }),
      ]);
      expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
      const rows = await progressRows(t.id);
      expect(rows).toHaveLength(1);
      expect(rows[0].text_scrolled_to_bottom).toBe(true);
    }
  });

  it('C-44 OP226 the signed link on the last required lesson completes the course, and it stays completed', async () => {
    const link = await lessonOf('external_link', linkTo('https://example.com/policy'));
    const openUrl = (await link.open()).body.content.external_link.open_url as string;
    await http().get(openUrl).set('Host', hostFor(SUB)).expect(302);
    expect(await link.row()).toMatchObject({ status: 'completed' });
    const [e] = await ds.query(`SELECT status, progress_percent, current_lesson_id FROM "${SCHEMA}".enrolments WHERE id = $1`, [link.enrolmentId]);
    expect(e).toMatchObject({ status: 'completed', current_lesson_id: link.id });
    expect(Number(e.progress_percent)).toBe(100);
  });

  // OP238: listening time not used by one save carries forward (a small store, at most 120 seconds),
  // so a save that reaches the server late, then one on time, still count in full at 2x.
  it('C-45 OP238 at 2x, a late save then one on time count in full: video, audio, YouTube', async () => {
    for (const [type, content, col] of [
      ['video', video(26), 'video_max_seen_seconds'],
      ['audio', audio(26, 90), 'audio_max_seen_seconds'],
      ['youtube', youtubeOf(26), 'youtube_max_seen_seconds'],
    ] as const) {
      const l = await lessonOf(type, content);
      await l.open();
      await l.wait(5);
      await l.save({ position_seconds: 10, max_seen_seconds: 10, played_seconds: 10 }).expect(200);
      expect((await l.row())[col]).toBe(10);
      await l.wait(8); // this save reached the server late: 16 s may count, 10 were played
      await l.save({ position_seconds: 20, max_seen_seconds: 20, played_seconds: 10 }).expect(200);
      await l.save({ position_seconds: 26, max_seen_seconds: 26, played_seconds: 6 }).expect(200); // on time, straight after
      expect((await l.row())[col]).toBe(26);
      await l.complete().expect(200);
    }
  });

  it('C-46 OP238 the store never holds more than 120 seconds: an open page left for minutes earns no more than one save could before', async () => {
    const l = await lessonOf('audio', audio(600, 90));
    await l.open();
    await l.wait(60);
    await l.save({ position_seconds: 0, max_seen_seconds: 0, played_seconds: 0 }).expect(200);
    await l.wait(60);
    await l.save({ position_seconds: 0, max_seen_seconds: 0, played_seconds: 0 }).expect(200);
    await l.save({ position_seconds: 600, max_seen_seconds: 600, played_seconds: 600 }).expect(200);
    expect((await l.row()).audio_max_seen_seconds).toBe(120);
  });

  it('C-47 OP238 many empty saves at once do not fill the store: only real time does', async () => {
    const l = await lessonOf('video', video(600));
    await l.open();
    await l.wait(1);
    const started = Date.now();
    for (let i = 0; i < 20; i++) await l.save({ position_seconds: 0, max_seen_seconds: 0, played_seconds: 0 }).expect(200);
    await l.save({ position_seconds: 600, max_seen_seconds: 600, played_seconds: 600 }).expect(200);
    // OP255: the saves themselves take real time (about 70 ms each on a Windows laptop), and that
    // time rightly counts at 2x. So the limit is 2x the real time (the 1 s wait plus the saves), plus
    // 1 for whole-second rounding, not a fixed 3 that only a fast machine meets. The fixed ceiling
    // keeps the point of the test: if empty saves counted even 1 s each, 20 of them would give ~40.
    const realSeconds = 1 + (Date.now() - started) / 1000;
    const counted = (await l.row()).video_max_seen_seconds;
    expect(counted).toBeLessThanOrEqual(Math.ceil(2 * realSeconds) + 1);
    expect(counted).toBeLessThanOrEqual(10);
  });

  // ---- OP215: a replacement PDF with fewer pages than the saved minimum ----------------------

  /** A small valid PDF with `pages` blank pages, built in code (offsets computed, so pdf.js counts it). */
  const makePdf = (pages: number): Buffer => {
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${pages} >>`];
    for (let i = 0; i < pages; i++) objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>');
    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  };
  /** Upload a PDF file to the lesson as the admin does (the real upload route). */
  const uploadPdf = async (id: string, pages: number) => {
    const res = await http()
      .post(`/api/v1/admin/lessons/${id}/pdf`)
      .set('Host', hostFor(SUB))
      .set('Cookie', adminCookie)
      .attach('file', makePdf(pages), { filename: `p${pages}.pdf`, contentType: 'application/pdf' });
    expect(res.status).toBeLessThan(300);
    expect(res.body.page_count).toBe(pages);
    return res.body as { page_count: number; min_pages_read: number | null };
  };
  const pdfRule = async (id: string) => (await admin.get(`/api/v1/admin/lessons/${id}/pdf`).expect(200)).body.min_pages_read as number | null;

  it('OP215-E1 a 3-page file replacing one with a 5-page minimum: the rule becomes "all pages", logged, and page 3 completes', async () => {
    const p = await lessonOf('pdf');
    await uploadPdf(p.id, 6);
    await admin.patch(`/api/v1/admin/lessons/${p.id}/pdf`, { auto_complete_on_last_page: true, min_pages_read: 5 }).expect(200);
    expect(await pdfRule(p.id)).toBe(5);
    const replaced = await uploadPdf(p.id, 3);
    expect(replaced.min_pages_read).toBeNull();
    expect(await pdfRule(p.id)).toBeNull();
    const [log] = await ds.query(
      `SELECT before_value, after_value FROM "${SCHEMA}".audit_logs WHERE action = 'lesson.settings_updated' AND entity_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [p.id],
    );
    expect(log).toMatchObject({ before_value: { min_pages_read: 5 }, after_value: { min_pages_read: null } });
    await p.open();
    await p.save({ last_page: 3, max_page_reached: 3 }).expect(200);
    await p.complete().expect(200);
  });

  it('OP215-E2 a stored minimum above the page count is capped at the page count when checked and sent', async () => {
    const p = await lessonOf('pdf', pdf(3, 5));
    const opened = await p.open();
    expect(opened.body.content.pdf.min_pages_read).toBe(3);
    await p.save({ last_page: 3, max_page_reached: 3 }).expect(200);
    await p.complete().expect(200);
  });

  it('OP215-E3 a replacement that still has enough pages keeps the minimum', async () => {
    const p = await lessonOf('pdf');
    await uploadPdf(p.id, 6);
    await admin.patch(`/api/v1/admin/lessons/${p.id}/pdf`, { auto_complete_on_last_page: true, min_pages_read: 2 }).expect(200);
    await uploadPdf(p.id, 4);
    expect(await pdfRule(p.id)).toBe(2);
  });
});
