// src/modules/learner/enrolment-state.ts
import { Enrolment } from '../../entities/tenant/enrolment.entity';

/**
 * SEC93 (L14): a completed enrolment past its end date, before the hourly expiry job closes it.
 * Nothing the learner sends may change it any more (OP179: Mark complete and the quiz too).
 */
export function isPastValidity(enrolment: Enrolment): boolean {
  return enrolment.status === 'completed' && !!enrolment.expiresAt && enrolment.expiresAt.getTime() < Date.now();
}
