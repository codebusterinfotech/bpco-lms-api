// src/modules/org/dto/users-import.dto.ts — POST /users/import (BP-1.3, DEC-21)
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** Rows per file (setting). */
export const USER_IMPORT_MAX_ROWS = Number(process.env.USER_IMPORT_MAX_ROWS ?? 500);

/**
 * One sheet row as the browser read it. Everything is a loose string here:
 * each row is checked in the service so a bad row is reported, not the whole
 * request refused. The length caps only stop absurd input.
 */
export class ImportUserRowDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) password?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) department?: string;
  @ApiPropertyOptional({ description: 'learner (default), instructor, admin; comma separated' })
  @IsOptional() @IsString() @MaxLength(1000) role?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) designation?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) employeeId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) mobile?: string;
}

export class ImportUsersDto {
  @ApiProperty({ type: [ImportUserRowDto], maxItems: USER_IMPORT_MAX_ROWS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(USER_IMPORT_MAX_ROWS, { message: `A sheet can have at most ${USER_IMPORT_MAX_ROWS} rows.` })
  @ValidateNested({ each: true })
  @Type(() => ImportUserRowDto)
  rows: ImportUserRowDto[];

  @ApiPropertyOptional({ default: true, description: 'Rows with a password: must choose their own at first sign-in' })
  @IsOptional()
  @IsBoolean()
  mustChangePassword?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Check only: report what would happen, save nothing' })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
