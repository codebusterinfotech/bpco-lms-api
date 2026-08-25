// src/modules/auth/services/captcha.service.ts
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../../common/services/redis.service';
import { emailHash } from '../../../common/crypto/email-crypto';
import {
  CAPTCHA_AFTER_FAILURES,
  CAPTCHA_FAIL_KEY_PREFIX,
  CAPTCHA_FAIL_WINDOW_SEC,
} from '../auth.constants';

interface SiteVerifyResponse {
  success: boolean;
  score?: number;
  action?: string;
  'error-codes'?: string[];
}

const VERIFY_URL = 'https://www.google.com/recaptcha/api/siteverify';

/**
 * Google reCAPTCHA v3 on login, shown only once an address or IP has failed a
 * few times (auth.constants CAPTCHA_AFTER_FAILURES) so normal sign-ins stay
 * frictionless. Counters live in Redis on a 15-minute sliding window.
 *
 * Disabled when RECAPTCHA_SECRET_KEY is unset — local dev and tests then behave
 * as though the captcha always passes.
 */
@Injectable()
export class CaptchaService {
  private readonly logger = new Logger(CaptchaService.name);

  constructor(private readonly redis: RedisService) {}

  get enabled(): boolean {
    return !!process.env.RECAPTCHA_SECRET_KEY;
  }

  get siteKey(): string | null {
    return process.env.RECAPTCHA_SITE_KEY || null;
  }

  private get minScore(): number {
    const raw = Number(process.env.RECAPTCHA_MIN_SCORE);
    return Number.isFinite(raw) && raw > 0 && raw <= 1 ? raw : 0.5;
  }

  /** Failure counters are keyed by email HMAC (never the address) and by IP. */
  private keys(email: string, ip: string): string[] {
    return [
      `${CAPTCHA_FAIL_KEY_PREFIX}e:${emailHash(email)}`,
      `${CAPTCHA_FAIL_KEY_PREFIX}i:${ip}`,
    ];
  }

  /** How many recent failures the worse of (this address, this IP) has. */
  async failureCount(email: string, ip: string): Promise<number> {
    const counts = await Promise.all(
      this.keys(email, ip).map(async (k) => Number((await this.redis.get(k)) ?? 0)),
    );
    return Math.max(...counts);
  }

  async isRequired(email: string, ip: string): Promise<boolean> {
    if (!this.enabled) return false;
    return (await this.failureCount(email, ip)) >= CAPTCHA_AFTER_FAILURES;
  }

  async recordFailure(email: string, ip: string): Promise<void> {
    for (const k of this.keys(email, ip)) {
      const n = await this.redis.incr(k);
      if (n === 1) await this.redis.expire(k, CAPTCHA_FAIL_WINDOW_SEC);
    }
  }

  /** Called after a successful login so the next sign-in is frictionless again. */
  async clearFailures(email: string, ip: string): Promise<void> {
    for (const k of this.keys(email, ip)) await this.redis.del(k);
  }

  /**
   * Enforce the captcha for this attempt. Throws AUTH_CAPTCHA_REQUIRED when the
   * client must solve one (the site key rides along so the login page can run
   * the widget), or AUTH_CAPTCHA_FAILED when the token is missing/low-scoring.
   */
  async assertPassed(email: string, ip: string, token?: string): Promise<void> {
    if (!(await this.isRequired(email, ip))) return;
    if (!token) {
      throw new BadRequestException({
        code: 'AUTH_CAPTCHA_REQUIRED',
        message: 'Please complete the security check and try again.',
        details: { siteKey: this.siteKey },
      });
    }
    if (!(await this.verifyToken(token, ip))) {
      throw new BadRequestException({
        code: 'AUTH_CAPTCHA_FAILED',
        message: 'The security check failed. Please try again.',
        details: { siteKey: this.siteKey },
      });
    }
  }

  /** POST to Google siteverify. A network/API failure fails closed (rejects). */
  private async verifyToken(token: string, ip: string): Promise<boolean> {
    try {
      const body = new URLSearchParams({
        secret: process.env.RECAPTCHA_SECRET_KEY!,
        response: token,
        remoteip: ip,
      });
      const res = await fetch(VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const data = (await res.json()) as SiteVerifyResponse;
      if (!data.success) {
        this.logger.warn(`reCAPTCHA rejected: ${(data['error-codes'] ?? []).join(',')}`);
        return false;
      }
      // v3 returns a score; v2 checkbox doesn't, in which case success is enough.
      return data.score === undefined || data.score >= this.minScore;
    } catch (err) {
      this.logger.error(`reCAPTCHA verify failed: ${(err as Error).message}`);
      return false;
    }
  }
}
