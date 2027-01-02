"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RawValue = void 0;
const class_transformer_1 = require("class-transformer");
const RawValue = () => (0, class_transformer_1.Transform)(({ obj, key }) => obj[key]);
exports.RawValue = RawValue;
//# sourceMappingURL=raw-value.decorator.js.map