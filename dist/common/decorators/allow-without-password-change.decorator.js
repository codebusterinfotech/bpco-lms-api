"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AllowWithoutPasswordChange = exports.ALLOW_WITHOUT_PASSWORD_CHANGE_KEY = void 0;
const common_1 = require("@nestjs/common");
exports.ALLOW_WITHOUT_PASSWORD_CHANGE_KEY = 'allowWithoutPasswordChange';
const AllowWithoutPasswordChange = () => (0, common_1.SetMetadata)(exports.ALLOW_WITHOUT_PASSWORD_CHANGE_KEY, true);
exports.AllowWithoutPasswordChange = AllowWithoutPasswordChange;
//# sourceMappingURL=allow-without-password-change.decorator.js.map