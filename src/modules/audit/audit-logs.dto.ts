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

export class SignInEventsQueryDto {
  @IsOptional() @IsString() @MaxLength(40) event?: string;
  @IsOptional() @IsIn(SIGN_IN_RESULTS) result?: string;
  @IsOptional() @IsUUID() user_id?: string;
  /** Name or the masked email's visible part. */
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) page_size?: number;
}
