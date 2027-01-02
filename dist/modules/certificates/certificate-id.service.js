"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificateIdService = void 0;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
const MAX_TRIES = 5;
let CertificateIdService = class CertificateIdService {
    async next(m, year = new Date().getFullYear()) {
        const schema = (await m.query(`SELECT current_schema() AS s`))[0].s;
        const prefixRow = (await m.query(`SELECT certificate_prefix FROM public.tenants WHERE schema_name = $1 LIMIT 1`, [schema]))[0];
        const prefix = prefixRow?.certificate_prefix || 'ELV';
        for (let i = 0; i < MAX_TRIES; i++) {
            const id = `CERT-${prefix}-${year}-${this.randomCode()}`;
            const claimed = await m.query(`INSERT INTO public.certificate_verification_index (certificate_id_text, tenant_schema, status, updated_at)
         VALUES ($1, $2, 'active', now())
         ON CONFLICT (certificate_id_text) DO NOTHING
         RETURNING certificate_id_text`, [id, schema]);
            if (claimed.length)
                return id;
        }
        throw new Error(`Could not reserve a unique certificate ID after ${MAX_TRIES} tries`);
    }
    randomCode() {
        let s = '';
        for (let i = 0; i < CODE_LENGTH; i++)
            s += ALPHABET[(0, crypto_1.randomInt)(ALPHABET.length)];
        return s;
    }
};
exports.CertificateIdService = CertificateIdService;
exports.CertificateIdService = CertificateIdService = __decorate([
    (0, common_1.Injectable)()
], CertificateIdService);
//# sourceMappingURL=certificate-id.service.js.map