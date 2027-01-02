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
var BunnyStorageService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.BunnyStorageService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
let BunnyStorageService = BunnyStorageService_1 = class BunnyStorageService {
    logger = new common_1.Logger(BunnyStorageService_1.name);
    zone;
    key;
    host;
    cdnHost;
    constructor(config) {
        this.zone = config.get('BUNNY_STORAGE_ZONE') ?? '';
        this.key = config.get('BUNNY_STORAGE_KEY') ?? '';
        this.host = config.get('BUNNY_STORAGE_HOST') || 'storage.bunnycdn.com';
        this.cdnHost = config.get('BUNNY_STORAGE_CDN_HOST') ?? '';
    }
    get configured() {
        return !!(this.zone && this.key);
    }
    publicUrl(key) {
        const clean = key.replace(/^\/+/, '');
        return `/api/v1/media/${clean}`;
    }
    fetchObject(key, range) {
        const headers = { AccessKey: this.key };
        if (range)
            headers['Range'] = range;
        const segments = key.replace(/^\/+/, '').split('/');
        if (segments.some((s) => !s || s === '.' || s === '..')) {
            throw new Error('Unsafe storage key.');
        }
        return fetch(`https://${this.host}/${this.zone}/${segments.map(encodeURIComponent).join('/')}`, { headers });
    }
    async upload(key, data, contentType) {
        if (!this.configured) {
            throw new Error('Bunny Storage is not configured.');
        }
        const cleanKey = key.replace(/^\/+/, '');
        const endpoint = `https://${this.host}/${this.zone}/${cleanKey}`;
        const res = await fetch(endpoint, {
            method: 'PUT',
            headers: {
                AccessKey: this.key,
                'Content-Type': contentType || 'application/octet-stream',
            },
            body: new Uint8Array(data),
        });
        if (!res.ok) {
            const body = await res.text().catch(() => '');
            this.logger.error(`Bunny upload failed (${res.status}) for ${cleanKey}: ${body}`);
            throw new Error(`Bunny Storage upload failed with status ${res.status}`);
        }
        return { key: cleanKey, url: this.publicUrl(cleanKey) };
    }
    removeFolder(prefix) {
        return this.removeChecked(`${prefix.replace(/^\/+|\/+$/g, '')}/`);
    }
    async removeChecked(key) {
        return (await this.removeResult(key)).ok;
    }
    async removeResult(key) {
        const clean = key.replace(/^\/+/, '');
        if (!this.configured || !clean || clean === '/')
            return { ok: true };
        try {
            const res = await fetch(`https://${this.host}/${this.zone}/${clean}`, {
                method: 'DELETE',
                headers: { AccessKey: this.key },
            });
            if (res.ok || res.status === 404)
                return { ok: true };
            const body = (await res.text().catch(() => '')).slice(0, 300);
            const error = `Bunny answered ${res.status}${body ? `: ${body}` : ''}`;
            this.logger.warn(`Bunny delete refused for ${clean}: ${error}`);
            return { ok: false, error };
        }
        catch (err) {
            this.logger.warn(`Bunny delete failed for ${clean}: ${err.message}`);
            return { ok: false, error: err.message };
        }
    }
    async remove(key) {
        if (!key)
            return;
        await this.removeResult(key);
    }
};
exports.BunnyStorageService = BunnyStorageService;
exports.BunnyStorageService = BunnyStorageService = BunnyStorageService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], BunnyStorageService);
//# sourceMappingURL=bunny-storage.service.js.map