// src/modules/org/services/designations.service.ts
import { Injectable } from '@nestjs/common';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Designation } from '../../../entities/tenant/designation.entity';

export interface DesignationDto {
  id: number;
  name: string;
  g_shortcode: string | null;
  dg_name: string;
  hierarchy: number;
}

/** SW24: reads the company's list of designations (SW20). The list is not changed through the API. */
@Injectable()
export class DesignationsService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** The whole list, in the order of the hierarchy number. */
  async list(): Promise<{ items: DesignationDto[] }> {
    return this.tenantDb.runInTenant(async (m) => {
      const rows = await m
        .getRepository(Designation)
        .createQueryBuilder('d')
        .orderBy('d.hierarchy', 'ASC')
        .addOrderBy('d.id', 'ASC')
        .getMany();
      return {
        items: rows.map((d) => ({
          id: d.id,
          name: d.name,
          g_shortcode: d.gShortcode,
          dg_name: d.dgName,
          hierarchy: Number(d.hierarchy),
        })),
      };
    });
  }
}
