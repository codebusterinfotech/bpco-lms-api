"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SlugService = void 0;
const common_1 = require("@nestjs/common");
const course_entity_1 = require("../../../entities/tenant/course.entity");
let SlugService = class SlugService {
    slugify(input) {
        const base = input
            .normalize('NFKD')
            .replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 140);
        return base || 'course';
    }
    async generateUnique(manager, title, excludeId) {
        const base = this.slugify(title);
        let candidate = base;
        let suffix = 2;
        while (!(await this.isAvailable(manager, candidate, excludeId))) {
            candidate = `${base}-${suffix}`;
            suffix += 1;
        }
        return candidate;
    }
    async isAvailable(manager, slug, excludeId) {
        const qb = manager
            .getRepository(course_entity_1.Course)
            .createQueryBuilder('c')
            .where('c.slug = :slug', { slug });
        if (excludeId)
            qb.andWhere('c.id != :excludeId', { excludeId });
        return (await qb.getCount()) === 0;
    }
};
exports.SlugService = SlugService;
exports.SlugService = SlugService = __decorate([
    (0, common_1.Injectable)()
], SlugService);
//# sourceMappingURL=slug.service.js.map