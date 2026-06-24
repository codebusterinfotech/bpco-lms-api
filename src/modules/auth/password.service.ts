// src/modules/auth/password.service.ts
import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

const BCRYPT_COST = 10;

@Injectable()
export class PasswordService {
  hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, BCRYPT_COST);
  }

  compare(plain: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plain, hash);
  }

  /**
   * Phase 1 password policy (api-spec §9): min 8, ≥1 letter, ≥1 number.
   * Returns the list of failed rule codes (empty = valid).
   */
  validatePolicy(password: string): string[] {
    const failed: string[] = [];
    if (password.length < 8) failed.push('needs_min_length');
    if (!/[A-Za-z]/.test(password)) failed.push('needs_letter');
    if (!/\d/.test(password)) failed.push('needs_number');
    return failed;
  }
}
