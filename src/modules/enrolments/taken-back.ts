// src/modules/enrolments/taken-back.ts

/** SW67: an enrolment (alias e) the ticks took back. The learner does not see it anywhere, also not by an old link. */
export const TAKEN_BACK_SQL = `(e.status = 'cancelled' AND e.source_type = 'audience' AND e.cancelled_by IS NULL)`;
export const isTakenBack = (e: { status: string; sourceType: string; cancelledBy: string | null }): boolean =>
  e.status === 'cancelled' && e.sourceType === 'audience' && !e.cancelledBy;
