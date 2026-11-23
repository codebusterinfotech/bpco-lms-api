// src/modules/audit/audit-logs.dto.ts
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** The categories audit_logs allows (tenant schema CHECK). */
export const AUDIT_CATEGORIES = [
  'user', 'role', 'session', 'login', 'password', 'org', 'department', 'cohort',
  'course', 'module', 'lesson', 'quiz', 'enrolment', 'progress', 'certificate',
  'tenant_config', 'branding', 'notification_settings', 'auth_config',
  'billing', 'plan', 'invoice', 'payment', 'export',
];

export class AuditLogsQueryDto {
  @IsOptional() @IsIn(AUDIT_CATEGORIES) category?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) page_size?: number;
  /** OP71: one person's rows (a click on a name). */
  @IsOptional() @IsUUID() user_id?: string;
}

/** OP71 (DEC-186): the "Sign-in activity" tab's filters. */
export const SIGN_IN_RESULTS = ['success', 'failed'];

/** The "Sign-in activity" event filter's groups (OP71 mocks): one choice covers several events. */
export const SIGN_IN_GROUPS: Record<string, string[]> = {
  sign_in: ['sign_in'],
  lock: ['account_locked'],
  sign_out: ['sign_out', 'sign_out_all', 'session_ended'],
  password: ['password_reset_requested', 'password_reset', 'password_change_code_sent', 'password_changed'],
  two_factor: [
    'two_factor_verify', 'two_factor_setup', 'two_factor_enabled', 'two_factor_disabled', 'recovery_codes_new',
    'two_factor_reset_requested', 'two_factor_reset_confirmed', 'two_factor_reset_cancelled',
    'two_factor_reset_approved', 'two_factor_reset_done',
  ],
};

export class SignInEventsQueryDto {
  @IsOptional() @IsString() @MaxLength(40) event?: string;
  @IsOptional() @IsIn(Object.keys(SIGN_IN_GROUPS)) group?: string;
  @IsOptional() @IsIn(SIGN_IN_RESULTS) result?: string;
  @IsOptional() @IsUUID() user_id?: string;
  /** Name or the masked email's visible part. */
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) page_size?: number;
}
