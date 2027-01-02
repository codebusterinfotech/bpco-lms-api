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
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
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
var TotpService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TotpService = void 0;
const common_1 = require("@nestjs/common");
const otplib_1 = require("otplib");
const crypto_1 = require("crypto");
const QRCode = __importStar(require("qrcode"));
const secret_box_1 = require("../../../common/crypto/secret-box");
const auth_constants_1 = require("../auth.constants");
let TotpService = TotpService_1 = class TotpService {
    logger = new common_1.Logger(TotpService_1.name);
    epochTolerance = auth_constants_1.TOTP_WINDOW * auth_constants_1.TOTP_STEP_SEC;
    async createEnrolment(email, issuer) {
        const secret = (0, otplib_1.generateSecret)();
        const uri = (0, otplib_1.generateURI)({ issuer, label: email, secret });
        return { secret, uri, qrDataUrl: await QRCode.toDataURL(uri) };
    }
    encryptSeed(secret) {
        return (0, secret_box_1.encryptSecret)(secret);
    }
    async verify(code, encryptedSeed) {
        const cleaned = code.replace(/\s/g, '');
        if (!/^\d{6}$/.test(cleaned))
            return { valid: false, step: 0 };
        try {
            const secret = (0, secret_box_1.decryptSecret)(encryptedSeed);
            const result = await (0, otplib_1.verify)({
                secret,
                token: cleaned,
                epochTolerance: this.epochTolerance,
            });
            if (!result.valid)
                return { valid: false, step: 0 };
            return {
                valid: true,
                step: Math.floor(Date.now() / 1000 / auth_constants_1.TOTP_STEP_SEC) + result.delta,
            };
        }
        catch (err) {
            this.logger.error(`TOTP seed unreadable: ${err.message}`);
            return { valid: false, step: 0 };
        }
    }
    generateRecoveryCodes() {
        const plain = Array.from({ length: auth_constants_1.RECOVERY_CODE_COUNT }, () => {
            const raw = (0, crypto_1.randomBytes)(5).toString('hex').toUpperCase();
            return `${raw.slice(0, 5)}-${raw.slice(5)}`;
        });
        return { plain, hashed: plain.map((c) => this.hashRecoveryCode(c)) };
    }
    hashRecoveryCode(code) {
        return (0, crypto_1.createHash)('sha256').update(code.replace(/\s/g, '').toUpperCase()).digest('hex');
    }
    consumeRecoveryCode(code, stored) {
        const hash = this.hashRecoveryCode(code);
        if (!stored.includes(hash))
            return null;
        return stored.filter((h) => h !== hash);
    }
};
exports.TotpService = TotpService;
exports.TotpService = TotpService = TotpService_1 = __decorate([
    (0, common_1.Injectable)()
], TotpService);
//# sourceMappingURL=totp.service.js.map