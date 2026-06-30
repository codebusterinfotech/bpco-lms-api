import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Course } from '../../../entities/tenant/course.entity';

@Injectable()
export class SlugService {
  slugify(input: string): string {
    const base = input
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '') 
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 140);
    return base || 'course';
  }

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
