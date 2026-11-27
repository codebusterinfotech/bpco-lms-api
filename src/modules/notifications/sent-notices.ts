// src/modules/notifications/sent-notices.ts
/**
 * LF15: the notice types the app really sends, with plain wording for the admin's
 * "Notification settings" page. Who gets each one and whether it is mandatory come from
 * public.notification_event_types. A test checks every eventKey the code sends is listed here.
 */
export const SENT_NOTICES: Record<string, { label: string; description: string }> = {
  enrolment_created: { label: 'Course assigned', description: 'A learner is told when a course is assigned to them.' },
  enrolment_reminder: { label: 'Course reminder', description: 'A learner is told when an admin or instructor reminds them to continue a course, with their progress and due date.' },
  course_completed: { label: 'Course completed', description: 'A learner is told when they finish a course.' },
  quiz_passed: { label: 'Quiz passed', description: 'A learner is told when they pass a quiz, with their score.' },
  quiz_extra_attempt: { label: 'One more quiz attempt', description: 'A learner is told when an admin gives them one more attempt at a quiz they had no attempts left for.' },
  certificate_issued: { label: 'Certificate issued', description: 'A learner is told their certificate is ready and where to find it.' },
  certificate_reissued: { label: 'Certificate re-issued', description: 'A learner is told when their certificate is issued again, for example after a correction.' },
  re_enrolled: { label: 'Enrolled again', description: 'A learner is told when they are enrolled in a course again, by an admin or by Auto re-enrol.' },
  completion_expired: { label: 'Training expired', description: 'A learner is told their training has expired and an admin will re-enrol them (course set to "Notify only").' },
  learner_completion_expired: { label: "A learner's training expired", description: 'Admins are told when a learner\'s completion expires in a course set to "Notify only", so they can re-enrol them.' },
  auto_reenrol_skipped: { label: 'Auto re-enrol skipped', description: 'Admins are told when "Auto re-enrol" could not enrol a learner again, with the reason.' },
  report_export_ready: { label: 'Report export ready', description: 'The admin who exported a report is told when the file is ready to download.' },
  report_export_failed: { label: 'Report export failed', description: 'The admin who exported a report is told when the export failed.' },
};
