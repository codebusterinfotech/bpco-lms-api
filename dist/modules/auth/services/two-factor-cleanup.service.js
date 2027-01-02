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
var TwoFactorCleanupService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TwoFactorCleanupService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const identity_service_1 = require("../../../database/identity/identity.service");
const two_factor_service_1 = require("./two-factor.service");
let TwoFactorCleanupService = TwoFactorCleanupService_1 = class TwoFactorCleanupService {
    identities;
    twoFactor;
    logger = new common_1.Logger(TwoFactorCleanupService_1.name);
    running = false;
    constructor(identities, twoFactor) {
        this.identities = identities;
        this.twoFactor = twoFactor;
    }
    async run() {
        if (this.running)
            return 0;
        this.running = true;
        try {
            const done = await this.identities.finalizeAllDueResets((id) => this.twoFactor.recordResetDone(id));
            if (done > 0)
                this.logger.log(`Completed ${done} due 2FA reset(s).`);
            return done;
        }
        finally {
            this.running = false;
        }
    }
};
exports.TwoFactorCleanupService = TwoFactorCleanupService;
__decorate([
    (0, schedule_1.Cron)('45 3 * * *', { name: 'two-factor-reset-cleanup' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], TwoFactorCleanupService.prototype, "run", null);
exports.TwoFactorCleanupService = TwoFactorCleanupService = TwoFactorCleanupService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [identity_service_1.IdentityService,
        two_factor_service_1.TwoFactorService])
], TwoFactorCleanupService);
//# sourceMappingURL=two-factor-cleanup.service.js.map