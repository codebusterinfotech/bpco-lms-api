// src/modules/audit/audit-logs.dto.ts
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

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
}
