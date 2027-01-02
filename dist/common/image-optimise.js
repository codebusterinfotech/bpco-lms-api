"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IMAGE_TOO_LARGE_MESSAGE = exports.MAX_INPUT_PIXELS = exports.IMAGE_UNREADABLE_MESSAGE = exports.WEBP_QUALITY = exports.IMAGE_MAX_EDGE = void 0;
exports.assertImagePixels = assertImagePixels;
exports.optimiseImage = optimiseImage;
exports.optimiseImageDataUrl = optimiseImageDataUrl;
const common_1 = require("@nestjs/common");
const sharp_1 = __importDefault(require("sharp"));
exports.IMAGE_MAX_EDGE = {
    gallery: 2400,
    textImage: 1600,
    courseCover: 1920,
    squareThumb: 800,
};
exports.WEBP_QUALITY = 80;
exports.IMAGE_UNREADABLE_MESSAGE = 'This picture could not be read. Please save it again as JPG or PNG and upload it.';
function unreadable() {
    return new common_1.BadRequestException({ error: { code: 'image_unreadable', message: exports.IMAGE_UNREADABLE_MESSAGE } });
}
exports.MAX_INPUT_PIXELS = 100_000_000;
exports.IMAGE_TOO_LARGE_MESSAGE = 'This picture is too large (more than 100 megapixels). Please make it smaller and upload it again.';
function assertImagePixels(meta) {
    if ((meta.width ?? 0) * (meta.height ?? 0) > exports.MAX_INPUT_PIXELS) {
        throw new common_1.BadRequestException({ error: { code: 'image_too_large', message: exports.IMAGE_TOO_LARGE_MESSAGE } });
    }
}
async function optimiseImage(input, kind) {
    const max = exports.IMAGE_MAX_EDGE[kind];
    let meta;
    try {
        meta = await (0, sharp_1.default)(input, { animated: true, limitInputPixels: false }).metadata();
    }
    catch {
        throw unreadable();
    }
    assertImagePixels(meta);
    try {
        const animated = (meta.pages ?? 1) > 1;
        let img = (0, sharp_1.default)(input, { animated, failOn: 'error', limitInputPixels: exports.MAX_INPUT_PIXELS });
        if (!animated)
            img = img.rotate();
        return await img
            .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: exports.WEBP_QUALITY })
            .toBuffer();
    }
    catch {
        throw unreadable();
    }
}
async function optimiseImageDataUrl(value, kind) {
    if (typeof value !== 'string' || !/^data:image\//i.test(value))
        return value;
    const comma = value.indexOf(',');
    if (comma === -1)
        throw unreadable();
    const webp = await optimiseImage(Buffer.from(value.slice(comma + 1), 'base64'), kind);
    return `data:image/webp;base64,${webp.toString('base64')}`;
}
//# sourceMappingURL=image-optimise.js.map