"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SsoModule = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../../common/services/audit.service");
const redis_service_1 = require("../../common/services/redis.service");
const sso_key_guard_1 = require("./sso-key.guard");
const sso_controller_1 = require("./sso.controller");
const sso_service_1 = require("./sso.service");
const sso_test_controller_1 = require("./sso-test.controller");
const sso_test_guard_1 = require("./sso-test.guard");
const sso_test_service_1 = require("./sso-test.service");
const sso_token_controller_1 = require("./sso-token.controller");
const sso_token_guard_1 = require("./sso-token.guard");
let SsoModule = class SsoModule {
};
exports.SsoModule = SsoModule;
exports.SsoModule = SsoModule = __decorate([
    (0, common_1.Module)({
        controllers: [sso_controller_1.SsoController, sso_token_controller_1.SsoTokenController, sso_test_controller_1.SsoTestController],
        providers: [sso_service_1.SsoService, sso_test_service_1.SsoTestService, sso_key_guard_1.SsoKeyGuard, sso_token_guard_1.SsoTokenGuard, sso_test_guard_1.SsoTestPageGuard, redis_service_1.RedisService, audit_service_1.AuditService],
    })
], SsoModule);
//# sourceMappingURL=sso.module.js.map