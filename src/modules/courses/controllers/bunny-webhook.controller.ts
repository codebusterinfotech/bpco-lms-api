// src/modules/courses/controllers/bunny-webhook.controller.ts
import { Controller, Headers, HttpCode, Logger, Post, RawBodyRequest, Req, UnauthorizedException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { createHmac, timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { BunnyWebhookBody, VideoStatusService } from '../services/video-status.service';

/**
 * Bunny's signature check (bunny.net/docs/stream/webhooks): HMAC-SHA256 of the RAW body with
 * the library's READ-ONLY API key, as lowercase hex, version v1. Checked on the raw bytes,
 * because parsing and re-writing the JSON would change them.
 */
export function bunnySignatureValid(raw: Buffer | undefined, key: string, h: { version?: string; algorithm?: string; signature?: string }): boolean {
  if (!raw || !key || h.version !== 'v1' || h.algorithm !== 'hmac-sha256' || !/^[0-9a-f]{64}$/.test(h.signature ?? '')) return false;
  const expected = Buffer.from(createHmac('sha256', key).update(raw).digest('hex'));
  const given = Buffer.from(h.signature!);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * LF71: Bunny Stream calls this when a video's encoding changes (set once per library in the
 * Bunny portal, on the central address, e.g. https://app.dev.elevityhub.com/api/v1/webhooks/bunny-stream).
 * Public by design; only a valid signature is accepted. A bad or missing signature gets 401
 * (Bunny does not retry other 4xx); an unknown video gets 200 so Bunny stops sending it.
 */
@ApiExcludeController()
@Controller('webhooks')
export class BunnyWebhookController {
  private readonly logger = new Logger(BunnyWebhookController.name);

  constructor(private readonly videoStatus: VideoStatusService) {}

  @Post('bunny-stream')
  @HttpCode(200)
  async bunnyStream(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-bunnystream-signature-version') version?: string,
    @Headers('x-bunnystream-signature-algorithm') algorithm?: string,
    @Headers('x-bunnystream-signature') signature?: string,
  ): Promise<{ ok: true }> {
    const key = process.env.BUNNY_STREAM_WEBHOOK_KEY ?? '';
    if (!key) this.logger.warn('Bunny webhook refused: BUNNY_STREAM_WEBHOOK_KEY is not set');
    if (!bunnySignatureValid(req.rawBody, key, { version, algorithm, signature })) {
      if (key) this.logger.warn('Bunny webhook refused: bad or missing signature');
      throw new UnauthorizedException({ code: 'bad_signature', message: 'Signature check failed.' });
    }
    try {
      await this.videoStatus.handleWebhook((req.body ?? {}) as BunnyWebhookBody);
    } catch (err) {
      // 5xx makes Bunny retry later (6 times over about 4 hours); the safety job is the backstop.
      this.logger.error(`Bunny webhook handling failed: ${(err as Error)?.message ?? err}`);
      throw err;
    }
    return { ok: true };
  }
}
