"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UploadLimitsConfig1931000000000 = void 0;
const MB = 1024 * 1024;
const LIMITS = [
    ['file_size_limit.video_bytes', 2048 * MB, 'Max video file size (2 GB). LF83'],
    ['file_size_limit.audio_bytes', 100 * MB, 'Max audio file size (100 MB). LF83'],
    ['file_size_limit.pdf_bytes', 50 * MB, 'Max PDF size (50 MB). LF83'],
    ['file_size_limit.gallery_image_bytes', 10 * MB, 'Max size of one gallery or text-lesson image (10 MB). LF83'],
    ['file_size_limit.course_image_bytes', 5 * MB, 'Max course cover / thumbnail (5 MB; under the 12 MB request limit). LF83'],
    ['file_size_limit.lesson_thumbnail_bytes', 5 * MB, 'Max audio lesson poster image (5 MB; under the 12 MB request limit). LF83'],
    ['file_size_limit.tenant_logo_bytes', 2 * MB, 'Max workspace logo (2 MB). LF83'],
    ['file_size_limit.signature_bytes', 500 * 1024, 'Max certificate signature PNG (500 KB). LF83'],
    ['file_size_limit.lesson_text_bytes', 5 * MB, 'Max text lesson content (5 MB). LF83'],
    ['upload_limit.gallery_files_per_upload', 20, 'Images accepted in one gallery upload (20). LF83'],
];
class UploadLimitsConfig1931000000000 {
    name = 'UploadLimitsConfig1931000000000';
    async up(queryRunner) {
        for (const [key, value, description] of LIMITS) {
            await queryRunner.query(`INSERT INTO public.system_config (key, value, description, updated_at)
         VALUES ($1, $2::jsonb, $3, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, description = EXCLUDED.description, updated_at = now()`, [key, String(value), description]);
        }
        await queryRunner.query(`DELETE FROM public.system_config WHERE key = 'file_size_limit.avatar_bytes'`);
    }
    async down(queryRunner) {
        await queryRunner.query(`DELETE FROM public.system_config WHERE key = ANY($1)`, [LIMITS.map(([k]) => k)]);
    }
}
exports.UploadLimitsConfig1931000000000 = UploadLimitsConfig1931000000000;
//# sourceMappingURL=1931000000000-upload-limits-config.js.map