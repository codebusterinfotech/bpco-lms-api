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
Object.defineProperty(exports, "__esModule", { value: true });
exports.TokenService = void 0;
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const crypto_1 = require("crypto");
const uuid_1 = require("uuid");
let TokenService = class TokenService {
    jwt;
    constructor(jwt) {
        this.jwt = jwt;
    }
    signAccess(payload) {
        return this.jwt.signAsync(payload, {
            secret: process.env.JWT_ACCESS_SECRET,
            expiresIn: process.env.JWT_ACCESS_TTL || '1h',
        });
    }
    verifyAccess(token) {
        return this.jwt.verifyAsync(token, {
            secret: process.env.JWT_ACCESS_SECRET,
        });
    }
    async verifyIgnoringExpiry(token) {
        try {
            return await this.jwt.verifyAsync(token, { secret: process.env.JWT_ACCESS_SECRET, ignoreExpiration: true });
        }
        catch {
            return null;
        }
    }
    decode(token) {
        return this.jwt.decode(token);
    }
    newJti() {
        return (0, uuid_1.v4)();
    }
    newRefreshToken() {
        return (0, crypto_1.randomBytes)(48).toString('hex');
    }
    newSessionRefreshToken(sessionId) {
        const random = (0, crypto_1.randomBytes)(24).toString('hex');
        return `${sessionId}.${random}${this.sessionSignature(sessionId, random)}`;
    }
    sessionIdOf(token) {
        const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9a-f]{48})([0-9a-f]{48})$/.exec(token);
        if (!m)
            return null;
        const expected = Buffer.from(this.sessionSignature(m[1], m[2]), 'hex');
        const given = Buffer.from(m[3], 'hex');
        return given.length === expected.length && (0, crypto_1.timingSafeEqual)(given, expected) ? m[1] : null;
    }
    sessionSignature(sessionId, random) {
        const secret = process.env.JWT_REFRESH_SECRET;
        if (!secret)
            throw new Error('JWT_REFRESH_SECRET is not set');
        return (0, crypto_1.createHmac)('sha256', secret).update(`${sessionId}.${random}`).digest('hex').slice(0, 48);
    }
    hashToken(token) {
        return (0, crypto_1.createHash)('sha256').update(token).digest('hex');
    }
};
exports.TokenService = TokenService;
exports.TokenService = TokenService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [jwt_1.JwtService])
], TokenService);
//# sourceMappingURL=token.service.js.map