// src/modules/courses/unlock-date.ts
import { BadRequestException } from '@nestjs/common';
import { isCalendarDay } from '../../common/time-zone';

/**
 * OP174: a fixed unlock day from the builder ('YYYY-MM-DD', or null to clear). The DTO checks the
 * shape; this refuses days that do not exist (31 April) with a readable message.
 */
export function checkUnlockDate(day: string | null | undefined): string | null {
  if (day === null || day === undefined || day === '') return null;
  if (!isCalendarDay(day)) {
    throw new BadRequestException({ error: { code: 'invalid_unlock_date', message: 'Unlock date must be a real date like 2026-12-31.' } });
  }
  return day;
}
