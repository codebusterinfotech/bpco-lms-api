"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProductNameElevityHub1840000000000 = void 0;
class ProductNameElevityHub1840000000000 {
    name = 'ProductNameElevityHub1840000000000';
    async up(queryRunner) {
        await this.rename(queryRunner, 'Elevity Hub', 'ElevityHub');
    }
    async down(queryRunner) {
        await this.rename(queryRunner, 'ElevityHub', 'Elevity Hub');
    }
    async rename(q, from, to) {
        await q.query(`ALTER TABLE public.platform_settings ALTER COLUMN platform_name SET DEFAULT '${to}'`);
        await q.query(`UPDATE public.platform_settings SET platform_name = $2 WHERE platform_name = $1`, [from, to]);
        await q.query(`UPDATE public.notification_templates
          SET subject   = REPLACE(subject, $1, $2),
              body_html = REPLACE(body_html, $1, $2),
              body_text = REPLACE(body_text, $1, $2)
        WHERE subject LIKE '%' || $1 || '%' OR body_html LIKE '%' || $1 || '%' OR body_text LIKE '%' || $1 || '%'`, [from, to]);
    }
}
exports.ProductNameElevityHub1840000000000 = ProductNameElevityHub1840000000000;
//# sourceMappingURL=1840000000000-product-name-elevityhub.js.map