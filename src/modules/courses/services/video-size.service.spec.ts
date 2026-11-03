// SEC62 / DEC-79: a video's size is the original file Bunny holds, never what the browser said.
import { realVideoSize } from './video-size.service';

describe('Real video size (SEC62)', () => {
  it('the original file size from Bunny wins over any declared size', () => {
    expect(realVideoSize(1, { original: 3_000_000, total: 36_000_000, ready: true })).toBe(3_000_000);
    expect(realVideoSize(9_000_000_000, { original: 3_000_000, total: 36_000_000, ready: false })).toBe(3_000_000);
  });

  it('not measured yet: no answer, so it is asked again later', () => {
    expect(realVideoSize(1, { original: 0, total: 0, ready: false })).toBeNull();
    expect(realVideoSize(1, { original: 0, total: 5_000_000, ready: false })).toBeNull();
  });

  it('a library without originals: the declared size, never more than everything Bunny stores', () => {
    expect(realVideoSize(4_000_000, { original: 0, total: 36_000_000, ready: true })).toBe(4_000_000);
    expect(realVideoSize(90_000_000, { original: 0, total: 36_000_000, ready: true })).toBe(36_000_000);
  });
});
