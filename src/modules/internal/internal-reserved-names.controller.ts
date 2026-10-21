// src/modules/internal/internal-reserved-names.controller.ts
//
// Signed internal routes for the marketing super admin (BP-6.4, E-2, DEC-14):
// reserved workspace names. System words live in code and can't be added or
// removed here; brand words can be added; only abuse words can be removed.
// Moved from the old /superadmin token routes (removed). Who did it is passed
// as `addedBy` / `by` and audited on both sides.
import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { DataSource } from 'typeorm';
import { InternalAuditInterceptor, InternalAuthGuard } from './internal-auth';

type Group = 'system' | 'brand' | 'abuse';
type ReservedName = { name: string; matchAnywhere: boolean; note: string | null; addedBy: string };

class AddReservedNameDto {
  @IsString()
  @Matches(/^[a-z0-9-]{2,30}$/, { message: 'Use 2 to 30 lowercase letters, numbers or hyphens.' })
  name: string;

  @IsIn(['brand', 'abuse'])
  group: 'brand' | 'abuse';

  /** abuse only: also block the word inside longer names (4+ letters) */
  @IsOptional()
  @IsBoolean()
  matchAnywhere?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  /** The super admin's name, shown as "added by". */
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  addedBy: string;
}

@ApiExcludeController()
@Controller('internal/reserved-names')
@UseGuards(InternalAuthGuard)
@UseInterceptors(InternalAuditInterceptor)
export class InternalReservedNamesController {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  @Get()
  async list(): Promise<Record<Group, ReservedName[]>> {
    const rows: Array<{ name: string; name_group: Group; match_anywhere: boolean; note: string | null; added_by: string }> =
      await this.ds.query(`SELECT * FROM public.reserved_names ORDER BY name_group, name`);
    const out: Record<Group, ReservedName[]> = { system: [], brand: [], abuse: [] };
    for (const r of rows) out[r.name_group].push({ name: r.name, matchAnywhere: r.match_anywhere, note: r.note, addedBy: r.added_by });
    return out;
  }

  @Post()
  @HttpCode(201)
  async add(@Body() dto: AddReservedNameDto): Promise<{ name: string; group: string }> {
    const name = dto.name.toLowerCase();
    const anywhere = dto.group === 'abuse' && !!dto.matchAnywhere && name.length >= 4;
    await this.ds.transaction(async (m) => {
      const [exists] = await m.query(`SELECT 1 FROM public.reserved_names WHERE name = $1`, [name]);
      if (exists) throw new ConflictException({ code: 'RESERVED_NAME_EXISTS', message: 'This word is already reserved.' });
      await m.query(
        `INSERT INTO public.reserved_names (name, name_group, match_anywhere, note, added_by) VALUES ($1, $2, $3, $4, $5)`,
        [name, dto.group, anywhere, dto.note ?? null, dto.addedBy],
      );
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, details)
         VALUES ('reserved_name.added', 'reserved_name', NULL, $1)`,
        [JSON.stringify({ name, group: dto.group, matchAnywhere: anywhere, note: dto.note ?? null, by: dto.addedBy })],
      );
    });
    return { name, group: dto.group };
  }

  @Delete(':name')
  @HttpCode(200)
  async remove(@Param('name') raw: string, @Query('by') by?: string): Promise<{ removed: string }> {
    const name = raw.toLowerCase();
    await this.ds.transaction(async (m) => {
      const [row] = await m.query(`SELECT name_group FROM public.reserved_names WHERE name = $1`, [name]);
      if (!row) throw new NotFoundException({ code: 'RESERVED_NAME_NOT_FOUND', message: 'This word is not reserved.' });
      if (row.name_group !== 'abuse') {
        throw new ConflictException({ code: 'RESERVED_NAME_PROTECTED', message: 'System and brand words cannot be removed.' });
      }
      await m.query(`DELETE FROM public.reserved_names WHERE name = $1`, [name]);
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, details)
         VALUES ('reserved_name.removed', 'reserved_name', NULL, $1)`,
        [JSON.stringify({ name, by: by ?? null })],
      );
    });
    return { removed: name };
  }
}
