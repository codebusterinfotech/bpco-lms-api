import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** SW58: where a person is with a course. 'late' = still open and past its due date. SW74: 'pending' = everybody who has not completed it. */
export const TEAM_STATES = ['completed', 'in_progress', 'not_started', 'late', 'pending'] as const;
export type TeamState = (typeof TEAM_STATES)[number];

/** SW52: the search, filter and page of "My team". */
export class ListTeamDto {
  @ApiPropertyOptional({ description: 'Part of a name, a number (Employee ID) or a place' }) @IsOptional() @IsString() @MaxLength(200) q?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) designationId?: number;
  @ApiPropertyOptional({ description: 'SW58: only the people who have this course; each then has its progress in `course`' }) @IsOptional() @IsUUID() courseId?: string;
  @ApiPropertyOptional({ enum: TEAM_STATES, description: 'SW58: only with courseId' }) @IsOptional() @IsIn(TEAM_STATES) state?: TeamState;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}
