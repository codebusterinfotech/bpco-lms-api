// src/database/migrations/public/1840000000000-product-name-elevityhub.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Product name is "ElevityHub", one word (user 2026-10-29). Rows written by the
 * one-time seed still say "Elevity Hub": platform_settings.platform_name (and its
 * column default) and the notification_templates text (plan_changed subject).
 */
export class ProductNameElevityHub1840000000000 implements MigrationInterface {
  name = 'ProductNameElevityHub1840000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.rename(queryRunner, 'Elevity Hub', 'ElevityHub');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.rename(queryRunner, 'ElevityHub', 'Elevity Hub');
  }

  private async rename(q: QueryRunner, from: string, to: string): Promise<void> {
    await q.query(`ALTER TABLE public.platform_settings ALTER COLUMN platform_name SET DEFAULT '${to}'`);
    await q.query(`UPDATE public.platform_settings SET platform_name = $2 WHERE platform_name = $1`, [from, to]);
    await q.query(
      `UPDATE public.notification_templates
          SET subject   = REPLACE(subject, $1, $2),
              body_html = REPLACE(body_html, $1, $2),
              body_text = REPLACE(body_text, $1, $2)
        WHERE subject LIKE '%' || $1 || '%' OR body_html LIKE '%' || $1 || '%' OR body_text LIKE '%' || $1 || '%'`,
      [from, to],
    );
  }
}
