import { BunnyStorageService } from './bunny-storage.service';

// SEC37: whatever key reaches it, the storage request stays inside the key's own path.
describe('BunnyStorageService.fetchObject', () => {
  const service = Object.assign(Object.create(BunnyStorageService.prototype), {
    host: 'storage.bunnycdn.com',
    zone: 'zone',
    key: 'secret',
  }) as BunnyStorageService;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('x'));
  });
  afterEach(() => fetchSpy.mockRestore());

  const pathOf = () => new URL(fetchSpy.mock.calls[0][0] as string).pathname;

  it('builds the normal address', async () => {
    await service.fetchObject('t/abc/pdf/file-1.pdf');
    expect(pathOf()).toBe('/zone/t/abc/pdf/file-1.pdf');
  });

  it('encoded dots stay literal and do not climb out of the folder', async () => {
    await service.fetchObject('t/abc/%2e%2e/%2e%2e/certificates/x.pdf');
    expect(pathOf()).toBe('/zone/t/abc/%252e%252e/%252e%252e/certificates/x.pdf');
  });

  it.each(['t/abc/../x.pdf', 't/abc/./x.pdf', 't/abc//x.pdf', 't/abc/'])('refuses %s without calling storage', (key) => {
    expect(() => service.fetchObject(key)).toThrow('Unsafe storage key.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// OP31: a delete Bunny refuses is logged with its status and short answer (never the access key),
// and the reason is handed back so a clean-up queue can save it.
describe('BunnyStorageService.removeResult', () => {
  const logger = { warn: jest.fn() };
  const service = Object.assign(Object.create(BunnyStorageService.prototype), {
    host: 'storage.bunnycdn.com',
    zone: 'zone',
    key: 'the-access-key',
    logger,
  }) as BunnyStorageService;
  const warns = () => logger.warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');

  beforeEach(() => logger.warn.mockClear());
  afterEach(() => jest.restoreAllMocks());

  it('a refusal gives Bunny\'s status and answer, logged without the key', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('Unauthorized', { status: 401 }));
    expect(await service.removeResult('t/abc/pdf/a.pdf')).toEqual({ ok: false, error: 'Bunny answered 401: Unauthorized' });
    expect(warns()).toContain('t/abc/pdf/a.pdf');
    expect(warns()).toContain('401');
    expect(warns()).not.toContain('the-access-key');
    expect(await service.removeChecked('t/abc/pdf/a.pdf')).toBe(false);
  });

  it('gone already (404) and deleted (200) are fine and not logged', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response('', { status: 200 }));
    expect(await service.removeResult('t/abc/a.png')).toEqual({ ok: true });
    expect(await service.removeResult('t/abc/b.png')).toEqual({ ok: true });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('Bunny not reachable: the error is handed back and logged', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    expect(await service.removeResult('t/abc/c.png')).toEqual({ ok: false, error: 'fetch failed' });
    expect(warns()).toContain('fetch failed');
  });
});

// OP31: the best-effort delete (certificate PDFs, logo) looks at Bunny's answer and logs a refusal; it still never throws.
describe('BunnyStorageService.remove', () => {
  const logger = { warn: jest.fn() };
  const service = Object.assign(Object.create(BunnyStorageService.prototype), {
    host: 'storage.bunnycdn.com',
    zone: 'zone',
    key: 'the-access-key',
    logger,
  }) as BunnyStorageService;

  beforeEach(() => logger.warn.mockClear());
  afterEach(() => jest.restoreAllMocks());

  it('a refused delete is logged with the path and status, never the key, and does not throw', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('Forbidden', { status: 403 }));
    await expect(service.remove('certificates/x/CERT-1.pdf')).resolves.toBeUndefined();
    const lines = logger.warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(lines).toContain('certificates/x/CERT-1.pdf');
    expect(lines).toContain('403');
    expect(lines).not.toContain('the-access-key');
  });

  it('a done or already gone delete is not logged', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('', { status: 200 })).mockResolvedValueOnce(new Response('', { status: 404 }));
    await service.remove('branding/x/logo.png');
    await service.remove('branding/x/logo2.png');
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
