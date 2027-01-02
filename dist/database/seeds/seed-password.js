"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
require("dotenv/config");
const bcrypt = __importStar(require("bcrypt"));
const data_source_1 = __importDefault(require("../data-source"));
const SCHEMA = 'tenant_demo';
const USER_ID = '54d6c194-b7b5-4943-9d17-97389514a5c2';
const PASSWORD = '123456';
async function run() {
    if (process.env.NODE_ENV === 'production') {
        console.error('❌ seed-password is a dev helper and refuses to run when NODE_ENV=production.');
        process.exitCode = 1;
        return;
    }
    await data_source_1.default.initialize();
    try {
        const hash = await bcrypt.hash(PASSWORD, 10);
        const [, updated] = (await data_source_1.default.query(`UPDATE public.identities i
          SET password_hash = $1, password_changed_at = now(), failed_login_count = 0,
              locked_until = NULL, updated_at = now()
         FROM ${SCHEMA}.users u
        WHERE u.id = $2 AND i.id = u.identity_id`, [hash, USER_ID]));
        console.log(updated
            ? `✅ Password set to '${PASSWORD}' for ${USER_ID}`
            : `❌ No user ${USER_ID} in ${SCHEMA}`);
    }
    finally {
        await data_source_1.default.destroy();
    }
}
run().catch((err) => {
    console.error('❌ seed-password failed:', err.message);
    process.exit(1);
});
//# sourceMappingURL=seed-password.js.map