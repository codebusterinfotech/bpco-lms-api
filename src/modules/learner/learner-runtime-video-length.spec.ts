// OP31: when Bunny does not answer the video length lookup on a lesson open, one warning is
// logged; the learner still gets the video as stored, and the next open tries again.
import { Logger } from '@nestjs/common';
import { LearnerRuntimeService } from './learner-runtime.service';

describe('LearnerRuntimeService video length lookup (OP31)', () => {
  const video = { video_provider: 'bunny', duration_seconds: null, video_url: 'https://iframe.mediadelivery.net/embed/1/vid-123' };
  const content = { getVideo: jest.fn().mockResolvedValue(video), setVideoLength: jest.fn() };
  const stream = {
    configured: true,
    videoIdFromUrl: (u: string) => u.split('/').pop(),
    getStatus: jest.fn().mockRejectedValue(new Error('Bunny Stream getStatus failed with status 503')),
  };
  const svc = new LearnerRuntimeService(null as never, content as never, stream as never, null as never, null as never, null as never);
  const lookup = (id: string) => (svc as unknown as { videoWithLength(id: string): Promise<unknown> }).videoWithLength(id);

  afterEach(() => jest.restoreAllMocks());

  it('Bunny not answering: logged with the lesson and the reason; the stored video is returned unchanged', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(await lookup('lesson-1')).toBe(video);
    expect(content.setVideoLength).not.toHaveBeenCalled();
    const lines = warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(lines).toContain('lesson-1');
    expect(lines).toContain('503');
  });
});
