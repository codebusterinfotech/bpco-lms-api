"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.InternalReservedNamesController = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
const typeorm_2 = require("typeorm");
const internal_auth_1 = require("./internal-auth");
class AddReservedNameDto {
    name;
    group;
    matchAnywhere;
    note;
    addedBy;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.Matches)(/^[a-z0-9-]{2,30}$/, { message: 'Use 2 to 30 lowercase letters, numbers or hyphens.' }),
    __metadata("design:type", String)
], AddReservedNameDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsIn)(['brand', 'abuse']),
    __metadata("design:type", String)
], AddReservedNameDto.prototype, "group", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], AddReservedNameDto.prototype, "matchAnywhere", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], AddReservedNameDto.prototype, "note", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], AddReservedNameDto.prototype, "addedBy", void 0);
let InternalReservedNamesController = class InternalReservedNamesController {
    ds;
    constructor(ds) {
        this.ds = ds;
    }
    async list() {
        const rows = await this.ds.query(`SELECT * FROM public.reserved_names ORDER BY name_group, name`);
        const out = { system: [], brand: [], abuse: [] };
        for (const r of rows)
            out[r.name_group].push({ name: r.name, matchAnywhere: r.match_anywhere, note: r.note, addedBy: r.added_by });
        return out;
    }
    async add(dto) {
        const name = dto.name.toLowerCase();
        const anywhere = dto.group === 'abuse' && !!dto.matchAnywhere && name.length >= 4;
        await this.ds.transaction(async (m) => {
            const [exists] = await m.query(`SELECT 1 FROM public.reserved_names WHERE name = $1`, [name]);
            if (exists)
                throw new common_1.ConflictException({ code: 'RESERVED_NAME_EXISTS', message: 'This word is already reserved.' });
            await m.query(`INSERT INTO public.reserved_names (name, name_group, match_anywhere, note, added_by) VALUES ($1, $2, $3, $4, $5)`, [name, dto.group, anywhere, dto.note ?? null, dto.addedBy]);
            await m.query(`INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, details)
         VALUES ('reserved_name.added', 'reserved_name', NULL, $1)`, [JSON.stringify({ name, group: dto.group, matchAnywhere: anywhere, note: dto.note ?? null, by: dto.addedBy })]);
        });
        return { name, group: dto.group };
    }
    async remove(raw, by) {
        const name = raw.toLowerCase();
        await this.ds.transaction(async (m) => {
            const [row] = await m.query(`SELECT name_group FROM public.reserved_names WHERE name = $1`, [name]);
            if (!row)
                throw new common_1.NotFoundException({ code: 'RESERVED_NAME_NOT_FOUND', message: 'This word is not reserved.' });
            if (row.name_group !== 'abuse') {
                throw new common_1.ConflictException({ code: 'RESERVED_NAME_PROTECTED', message: 'System and brand words cannot be removed.' });
            }
            await m.query(`DELETE FROM public.reserved_names WHERE name = $1`, [name]);
            await m.query(`INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, details)
         VALUES ('reserved_name.removed', 'reserved_name', NULL, $1)`, [JSON.stringify({ name, by: by ?? null })]);
        });
        return { removed: name };
    }
};
exports.InternalReservedNamesController = InternalReservedNamesController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], InternalReservedNamesController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(201),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [AddReservedNameDto]),
    __metadata("design:returntype", Promise)
], InternalReservedNamesController.prototype, "add", null);
__decorate([
    (0, common_1.Delete)(':name'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('name')),
    __param(1, (0, common_1.Query)('by')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], InternalReservedNamesController.prototype, "remove", null);
exports.InternalReservedNamesController = InternalReservedNamesController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.Controller)('internal/reserved-names'),
    (0, common_1.UseGuards)(internal_auth_1.InternalAuthGuard),
    (0, common_1.UseInterceptors)(internal_auth_1.InternalAuditInterceptor),
    __param(0, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.DataSource])
], InternalReservedNamesController);
//# sourceMappingURL=internal-reserved-names.controller.js.map