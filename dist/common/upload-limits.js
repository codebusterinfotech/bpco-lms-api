"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GALLERY_FILES_KEY = exports.UPLOAD_LIMIT_KEYS = exports.MAX_GALLERY_UPLOAD = exports.UPLOAD_LIMITS = void 0;
exports.formatBytes = formatBytes;
exports.uploadLimitOf = uploadLimitOf;
exports.uploadOptions = uploadOptions;
exports.assertDataUrlWithin = assertDataUrlWithin;
exports.tooLargeMessage = tooLargeMessage;
const common_1 = require("@nestjs/common");
const multer_1 = require("multer");
exports.UPLOAD_LIMITS = {
    video: 2 * 1024 * 1024 * 1024,
    audio: 100 * 1024 * 1024,
    pdf: 50 * 1024 * 1024,
    galleryImage: 10 * 1024 * 1024,
    courseImage: 5 * 1024 * 1024,
    lessonThumbnail: 5 * 1024 * 1024,
    tenantLogo: 2 * 1024 * 1024,
    signature: 500 * 1024,
    lessonTextHtml: 5 * 1024 * 1024,
};
exports.MAX_GALLERY_UPLOAD = 20;
exports.UPLOAD_LIMIT_KEYS = {
    video: 'file_size_limit.video_bytes',
    audio: 'file_size_limit.audio_bytes',
    pdf: 'file_size_limit.pdf_bytes',
    galleryImage: 'file_size_limit.gallery_image_bytes',
    courseImage: 'file_size_limit.course_image_bytes',
    lessonThumbnail: 'file_size_limit.lesson_thumbnail_bytes',
    tenantLogo: 'file_size_limit.tenant_logo_bytes',
    signature: 'file_size_limit.signature_bytes',
    lessonTextHtml: 'file_size_limit.lesson_text_bytes',
};
exports.GALLERY_FILES_KEY = 'upload_limit.gallery_files_per_upload';
function formatBytes(bytes) {
    if (bytes >= 1024 * 1024 * 1024)
        return `${round(bytes / 1024 ** 3)} GB`;
    if (bytes >= 1024 * 1024)
        return `${round(bytes / 1024 ** 2)} MB`;
    if (bytes >= 1024)
        return `${round(bytes / 1024)} KB`;
    return `${bytes} bytes`;
}
function round(n) {
    return (Math.round(n * 10) / 10).toString();
}
function uploadLimitOf(req) {
    return req?.uploadLimit;
}
function uploadOptions(opts) {
    const { maxBytes, label, accept, typeMessage, maxFiles } = opts;
    return {
        storage: (0, multer_1.memoryStorage)(),
        limits: { fileSize: maxBytes, ...(maxFiles ? { files: maxFiles } : {}) },
        fileFilter: (req, file, cb) => {
            req.uploadLimit = {
                maxBytes,
                label,
                maxFiles,
            };
            return accept(file.mimetype)
                ? cb(null, true)
                : cb(new common_1.BadRequestException({
                    error: { code: 'unsupported_file_type', message: typeMessage },
                }), false);
        },
    };
}
function assertDataUrlWithin(value, maxBytes, label) {
    if (typeof value !== 'string' || !value.startsWith('data:'))
        return;
    const comma = value.indexOf(',');
    const header = comma === -1 ? '' : value.slice(5, comma);
    if (comma === -1 || !/;base64$/i.test(header)) {
        throw badUpload('invalid_data_url', `${label} could not be read. Please re-select the image.`);
    }
    if (!/^image\//i.test(header)) {
        throw badUpload('unsupported_file_type', `${label} must be an image.`);
    }
    const decoded = decodedBase64Length(value.slice(comma + 1));
    if (decoded > maxBytes) {
        throw badUpload('file_too_large', tooLargeMessage(decoded, maxBytes, label));
    }
}
function tooLargeMessage(bytes, maxBytes, label) {
    const max = formatBytes(maxBytes);
    const actual = formatBytes(bytes);
    return actual === max
        ? `${label} is just over the ${max} limit. Please choose a smaller file.`
        : `${label} is ${actual} — over the ${max} limit. Please choose a smaller file.`;
}
function decodedBase64Length(b64) {
    const len = b64.length;
    if (len === 0)
        return 0;
    const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.floor((len * 3) / 4) - padding;
}
function badUpload(code, message) {
    return new common_1.BadRequestException({ error: { code, message } });
}
//# sourceMappingURL=upload-limits.js.map