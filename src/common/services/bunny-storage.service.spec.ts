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
