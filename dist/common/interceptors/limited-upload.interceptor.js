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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LimitedUpload = LimitedUpload;
const common_1 = require("@nestjs/common");
const multer_1 = __importDefault(require("multer"));
const upload_limits_service_1 = require("../../modules/workspace/upload-limits.service");
const upload_limits_1 = require("../upload-limits");
function LimitedUpload(kind, opts) {
    let LimitedUploadInterceptor = class LimitedUploadInterceptor {
        limits;
        constructor(limits) {
            this.limits = limits;
        }
        async intercept(context, next) {
            const http = context.switchToHttp();
            const req = http.getRequest();
            const res = http.getResponse();
            const maxBytes = await this.limits.bytes(kind);
            const maxFiles = opts.multiple ? await this.limits.galleryFiles() : undefined;
            const upload = (0, multer_1.default)((0, upload_limits_1.uploadOptions)({ maxBytes, label: opts.label, accept: opts.accept, typeMessage: opts.typeMessage, maxFiles }));
            const handler = opts.multiple ? upload.array('files', maxFiles) : upload.single('file');
            await new Promise((resolve, reject) => handler(req, res, (err) => (err ? reject(err) : resolve())));
            return next.handle();
        }
    };
    LimitedUploadInterceptor = __decorate([
        (0, common_1.Injectable)(),
        __metadata("design:paramtypes", [upload_limits_service_1.UploadLimitsService])
    ], LimitedUploadInterceptor);
    return (0, common_1.mixin)(LimitedUploadInterceptor);
}
//# sourceMappingURL=limited-upload.interceptor.js.map