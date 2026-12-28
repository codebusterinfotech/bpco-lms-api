import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PLACE_TYPES, PlaceType } from '../../../entities/tenant/place.entity';

const MAX_INT = 2147483647;

/** SW48: one designation, in one place or in several at once. */
export class AssignDesignationDto {
  @ApiProperty({ description: "The company's id of the designation" })
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  designationId!: number;

  @ApiProperty({ type: [Number], description: "The company's ids of the places" })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_INT, { each: true })
  placeIds!: number[];
}

export class ListPlacesDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) q?: string;
  @ApiPropertyOptional({ enum: PLACE_TYPES }) @IsOptional() @IsIn(PLACE_TYPES) type?: PlaceType;
  @ApiPropertyOptional({ enum: ['male', 'female'] }) @IsOptional() @IsIn(['male', 'female']) wing?: 'male' | 'female';
}

/** any = everybody, several = two or more designations, none = without one. */
export const ASSIGNMENT_SHOW = ['any', 'with', 'several', 'none'] as const;

export class ListAssignmentsDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) q?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_INT) designationId?: number;
  @ApiPropertyOptional({ enum: ASSIGNMENT_SHOW }) @IsOptional() @IsIn(ASSIGNMENT_SHOW) show?: (typeof ASSIGNMENT_SHOW)[number];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}
