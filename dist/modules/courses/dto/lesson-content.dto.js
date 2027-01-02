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
exports.FinalizeVideoDto = exports.VideoTusTicketDto = exports.UpdateGalleryImageDto = exports.UpdateGalleryDto = exports.UpdatePdfSettingsDto = exports.UpdateAudioSettingsDto = exports.UpdateVideoSettingsDto = exports.PutExternalLinkDto = exports.PutYoutubeDto = exports.UpdateTextDto = void 0;
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
const raw_value_decorator_1 = require("../../../common/decorators/raw-value.decorator");
class UpdateTextDto {
    content_html;
}
exports.UpdateTextDto = UpdateTextDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'TipTap HTML; sanitized server-side' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], UpdateTextDto.prototype, "content_html", void 0);
class PutYoutubeDto {
    youtube_url;
    min_watch_percent;
    duration_seconds;
}
exports.PutYoutubeDto = PutYoutubeDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(2048),
    __metadata("design:type", String)
], PutYoutubeDto.prototype, "youtube_url", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true, minimum: 1, maximum: 100 }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(100),
    __metadata("design:type", Object)
], PutYoutubeDto.prototype, "min_watch_percent", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ minimum: 1, maximum: 86400 }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(86400),
    __metadata("design:type", Number)
], PutYoutubeDto.prototype, "duration_seconds", void 0);
class PutExternalLinkDto {
    external_url;
    button_label;
    short_description;
}
exports.PutExternalLinkDto = PutExternalLinkDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(2048),
    __metadata("design:type", String)
], PutExternalLinkDto.prototype, "external_url", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ maxLength: 100 }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], PutExternalLinkDto.prototype, "button_label", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", Object)
], PutExternalLinkDto.prototype, "short_description", void 0);
const present = (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined);
class UpdateVideoSettingsDto {
    min_watch_percent;
}
exports.UpdateVideoSettingsDto = UpdateVideoSettingsDto;
__decorate([
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Number)
], UpdateVideoSettingsDto.prototype, "min_watch_percent", void 0);
class UpdateAudioSettingsDto {
    min_listen_percent;
    thumbnail_url;
}
exports.UpdateAudioSettingsDto = UpdateAudioSettingsDto;
__decorate([
    present,
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Number)
], UpdateAudioSettingsDto.prototype, "min_listen_percent", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", Object)
], UpdateAudioSettingsDto.prototype, "thumbnail_url", void 0);
class UpdatePdfSettingsDto {
    auto_complete_on_last_page;
    min_pages_read;
}
exports.UpdatePdfSettingsDto = UpdatePdfSettingsDto;
__decorate([
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdatePdfSettingsDto.prototype, "auto_complete_on_last_page", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Object)
], UpdatePdfSettingsDto.prototype, "min_pages_read", void 0);
class UpdateGalleryDto {
    order;
    min_images_viewed;
}
exports.UpdateGalleryDto = UpdateGalleryDto;
__decorate([
    present,
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'order must list image ids.' }),
    __metadata("design:type", Array)
], UpdateGalleryDto.prototype, "order", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Object)
], UpdateGalleryDto.prototype, "min_images_viewed", void 0);
class UpdateGalleryImageDto {
    caption;
}
exports.UpdateGalleryImageDto = UpdateGalleryImageDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", Object)
], UpdateGalleryImageDto.prototype, "caption", void 0);
class VideoTusTicketDto {
    size_bytes;
    content_type;
}
exports.VideoTusTicketDto = VideoTusTicketDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Number)
], VideoTusTicketDto.prototype, "size_bytes", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], VideoTusTicketDto.prototype, "content_type", void 0);
class FinalizeVideoDto {
    video_id;
    size_bytes;
}
exports.FinalizeVideoDto = FinalizeVideoDto;
__decorate([
    (0, class_validator_1.IsUUID)('all', { message: 'video_id must be the id of the uploaded video.' }),
    __metadata("design:type", String)
], FinalizeVideoDto.prototype, "video_id", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Number)
], FinalizeVideoDto.prototype, "size_bytes", void 0);
//# sourceMappingURL=lesson-content.dto.js.map