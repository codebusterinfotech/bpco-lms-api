"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityDevices1740000000000 = void 0;
class IdentityDevices1740000000000 {
    name = 'IdentityDevices1740000000000';
    async up(queryRunner) {
        await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.identity_devices (
        id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        identity_id    UUID NOT NULL REFERENCES public.identities(id) ON DELETE CASCADE,
        token_hash     CHAR(64) NOT NULL,
        user_agent     TEXT,
        first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (identity_id, token_hash)
      )
    `);
    }
    async down(queryRunner) {
        await queryRunner.query(`DROP TABLE IF EXISTS public.identity_devices`);
    }
}
exports.IdentityDevices1740000000000 = IdentityDevices1740000000000;
//# sourceMappingURL=1740000000000-identity-devices.js.map