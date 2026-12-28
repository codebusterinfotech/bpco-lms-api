// src/modules/org/dto/users.dto.ts
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  Matches,
} from 'class-validator';

export type AssignableRole = 'tenant_admin' | 'manager' | 'instructor' | 'learner';
const ASSIGNABLE_ROLES: AssignableRole[] = ['tenant_admin', 'manager', 'instructor', 'learner'];

/** SW45: the gender of a person; empty when it is not known. */
export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

/** Same rule as everywhere else: 8+ characters, a letter and a number. */
export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).+$/;
export const PASSWORD_RULE_MESSAGE = 'Password must include at least one letter and one number';

export class CreateUserDto {
  @ApiProperty({ maxLength: 255 })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name: string;

  @ApiProperty({ enum: ASSIGNABLE_ROLES, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @IsEnum(ASSIGNABLE_ROLES, { each: true })
  roles: AssignableRole[];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  designation?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  employeeId?: string;

  @ApiPropertyOptional({ maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  mobile?: string;

  @ApiPropertyOptional({ enum: GENDERS })
  @IsOptional()
  @IsIn(GENDERS, { message: 'Gender must be male or female.' })
  gender?: Gender;

  @ApiPropertyOptional({ format: 'uuid', description: 'Must hold the Manager role' })
  @IsOptional()
  @IsUUID()
  managerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  setAsDepartmentHead?: boolean;

  @ApiPropertyOptional({
    minLength: 8,
    maxLength: 72,
    description:
      'Set a password now instead of sending an invite (BP-1.3). Ignored when the email already has an ElevityHub login.',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(PASSWORD_RULE, { message: PASSWORD_RULE_MESSAGE })
  password?: string;

  @ApiPropertyOptional({ default: true, description: 'With password: must choose their own at first sign-in' })
  @IsOptional()
  @IsBoolean()
  mustChangePassword?: boolean;
}

/** POST /users/:id/set-password (BP-1.3). */
export class SetUserPasswordDto {
  @ApiProperty({ minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(PASSWORD_RULE, { message: PASSWORD_RULE_MESSAGE })
  password: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  mustChangePassword?: boolean;
}

export class UpdateUserDto {
  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ enum: ASSIGNABLE_ROLES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsEnum(ASSIGNABLE_ROLES, { each: true })
  roles?: AssignableRole[];

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;

  // LF48: the reporting manager can be changed on Edit user; null removes it.
  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Must hold the Manager role; null removes' })
  @IsOptional()
  @IsUUID()
  managerId?: string | null;

  @ApiPropertyOptional({ maxLength: 255, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  designation?: string | null;

  @ApiPropertyOptional({ maxLength: 100, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  employeeId?: string | null;

  @ApiPropertyOptional({ maxLength: 20, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  mobile?: string | null;

  @ApiPropertyOptional({ enum: GENDERS, nullable: true, description: 'null removes it' })
  @IsOptional()
  @IsIn(GENDERS, { message: 'Gender must be male or female.' })
  gender?: Gender | null;
}
