"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AllowWithoutTwoFactor = exports.ALLOW_WITHOUT_TWO_FACTOR_KEY = void 0;
const common_1 = require("@nestjs/common");
exports.ALLOW_WITHOUT_TWO_FACTOR_KEY = 'allowWithoutTwoFactor';
const AllowWithoutTwoFactor = () => (0, common_1.SetMetadata)(exports.ALLOW_WITHOUT_TWO_FACTOR_KEY, true);
exports.AllowWithoutTwoFactor = AllowWithoutTwoFactor;
//# sourceMappingURL=allow-without-two-factor.decorator.js.map