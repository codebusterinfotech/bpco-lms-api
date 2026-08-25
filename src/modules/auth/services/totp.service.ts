// src/modules/auth/services/totp.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { generateSecret, generateURI, verify as verifyOtp } from 'otplib';
import { createHash, randomBytes } from 'crypto';
import * as QRCode from 'qrcode';
import { encryptSecret, decryptSecret } from '../../../common/crypto/secret-box';
import { RECOVERY_CODE_COUNT, TOTP_STEP_SEC, TOTP_WINDOW } from '../auth.constants';

export interface TotpEnrolment {
  /** Base32 seed — shown once, for manual entry into the authenticator app. */
  secret: string;
  /** otpauth:// URI the authenticator app consumes. */
  uri: string;
  /** PNG data URL of `uri`, ready for an <img src>. */
  qrDataUrl: string;
}

/**
 * RFC 6238 TOTP (30-second steps, 6 digits) for admin second-factor login.
 *
 * Seeds are stored AES-GCM encrypted (never plaintext, never hashed — they must
 * be readable to verify a code). Recovery codes are the opposite: only their
 * SHA-256 hashes are stored, so a stolen database can't be used to sign in.
 */
@Injectable()
export class TotpService {
  private readonly logger = new Logger(TotpService.name);

  /**
   * Accept codes one step either side of now — covers clock drift between the
   * phone and the server without meaningfully widening the attack window.
   */
  private readonly epochTolerance = TOTP_WINDOW * TOTP_STEP_SEC;

  /** Fresh seed + the QR/URI an authenticator app needs to enrol. */
  async createEnrolment(email: string, issuer: string): Promise<TotpEnrolment> {
    const secret = generateSecret();
    const uri = generateURI({ issuer, label: email, secret });
    return { secret, uri, qrDataUrl: await QRCode.toDataURL(uri) };
  }

  encryptSeed(secret: string): string {
    return encryptSecret(secret);
  }

  /**
   * Constant-time-ish check of a 6-digit code against the stored seed.
   * Returns the accepted time step so the caller can reject a replay of it.
   */
  async verify(code: string, encryptedSeed: string): Promise<{ valid: boolean; step: number }> {
    const cleaned = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(cleaned)) return { valid: false, step: 0 };
    try {
      const secret = decryptSecret(encryptedSeed);
      const result = await verifyOtp({
        secret,
        token: cleaned,
        epochTolerance: this.epochTolerance,
      });
      if (!result.valid) return { valid: false, step: 0 };
      // delta is the accepted step offset — fold it in so a replay of the SAME
      // code (even one accepted from a neighbouring step) is rejected.
      return {
        valid: true,
        step: Math.floor(Date.now() / 1000 / TOTP_STEP_SEC) + result.delta,
      };
    } catch (err) {
      // A seed we can't decrypt (rotated key) must never authenticate anyone.
      this.logger.error(`TOTP seed unreadable: ${(err as Error).message}`);
      return { valid: false, step: 0 };
    }
  }

  /** One-time codes shown once at enrolment; only their hashes are persisted. */
  generateRecoveryCodes(): { plain: string[]; hashed: string[] } {
    const plain = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const raw = randomBytes(5).toString('hex').toUpperCase(); // 10 chars
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    return { plain, hashed: plain.map((c) => this.hashRecoveryCode(c)) };
  }

  hashRecoveryCode(code: string): string {
    return createHash('sha256').update(code.replace(/\s/g, '').toUpperCase()).digest('hex');
  }

  /**
   * Consume a recovery code: returns the remaining hashes when it matched, or
   * null when it didn't. The caller persists the shortened list.
   */
  consumeRecoveryCode(code: string, stored: string[]): string[] | null {
    const hash = this.hashRecoveryCode(code);
    if (!stored.includes(hash)) return null;
    return stored.filter((h) => h !== hash);
  }
}
