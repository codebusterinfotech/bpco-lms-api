// Certificate files go to Bunny when it is configured, else to a local folder (dev).
// A local path is any absolute path: on Windows it starts with a drive letter, and the
// old leading-'/' check sent it to Bunny ("Bunny Storage is not configured", LF6 check).
import { promises as fs } from 'fs';
import { isAbsolute } from 'path';
import { CertificatePdfService } from './certificate-pdf.service';

const PNG = Buffer.from('signature-bytes');

describe('Certificate file storage', () => {
  it('without Bunny: saves to a local absolute path and reads it back, Bunny untouched', async () => {
    const storage = { configured: false, upload: jest.fn(), remove: jest.fn(), fetchObject: jest.fn() };
    const svc = new CertificatePdfService(storage as never);
    const key = await svc.saveSignature('sig-local-test', PNG);
    expect(isAbsolute(key)).toBe(true);
    expect(storage.upload).not.toHaveBeenCalled();
    expect(await svc.read(key)).toEqual(PNG);
    await svc.remove(key);
    await expect(fs.access(key)).rejects.toThrow();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('with Bunny: saves under a relative Bunny key', async () => {
    const storage = { configured: true, upload: jest.fn(async () => ({})), remove: jest.fn(), fetchObject: jest.fn() };
    const svc = new CertificatePdfService(storage as never);
    const key = await svc.saveSignature('sig-remote-test', PNG);
    expect(key).toBe('certificates/signatures/sig-remote-test.png');
    expect(storage.upload).toHaveBeenCalledWith(key, PNG, 'image/png');
  });
});
