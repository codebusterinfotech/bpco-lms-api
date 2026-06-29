// src/modules/courses/courses/slug.service.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Course } from '../../../entities/tenant/course.entity';

/**
 * Course slug generation (flows.md §1, scope §11.2).
 * Lowercase, dashed, ASCII-folded; collision-suffixed with -2, -3, ... within
 * the current tenant schema. Caller must run within a tenant transaction.
 */
@Injectable()
export class SlugService {
  /** Slugify a title: ASCII-fold, lowercase, collapse non-alphanumerics to dashes. */
  slugify(input: string): string {
    const base = input
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '') // strip combining diacritics
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 140);
    return base || 'course';
  }

  /**
   * Produce a slug unique among `courses.slug`. Appends -2, -3, ... on collision.
   * Pass `excludeId` to ignore the row being updated.
   */
  async generateUnique(
    manager: EntityManager,
    title: string,
    excludeId?: string,
  ): Promise<string> {
    const base = this.slugify(title);
    let candidate = base;
    let suffix = 2;
    while (!(await this.isAvailable(manager, candidate, excludeId))) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  /** True if `slug` is free (optionally excluding a row). */
  async isAvailable(
    manager: EntityManager,
    slug: string,
    excludeId?: string,
  ): Promise<boolean> {
    const qb = manager
      .getRepository(Course)
      .createQueryBuilder('c')
      .where('c.slug = :slug', { slug });
    if (excludeId) qb.andWhere('c.id != :excludeId', { excludeId });
    return (await qb.getCount()) === 0;
  }
}
