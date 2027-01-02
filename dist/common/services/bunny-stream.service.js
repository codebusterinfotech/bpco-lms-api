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
var BunnyStreamService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.BunnyStreamService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const crypto_1 = require("crypto");
let BunnyStreamService = BunnyStreamService_1 = class BunnyStreamService {
    logger = new common_1.Logger(BunnyStreamService_1.name);
    libraryId;
    apiKey;
    cdnHostname;
    tokenKey;
    constructor(config) {
        this.libraryId = config.get('BUNNY_STREAM_LIBRARY_ID') ?? '';
        this.apiKey = config.get('BUNNY_STREAM_API_KEY') ?? '';
        this.cdnHostname = config.get('BUNNY_STREAM_CDN_HOSTNAME') ?? '';
        this.tokenKey = config.get('BUNNY_TOKEN_AUTH_KEY') ?? '';
    }
    get configured() {
        return !!(this.libraryId && this.apiKey);
    }
    async createVideo(title) {
        const res = await fetch(`https://video.bunnycdn.com/library/${this.libraryId}/videos`, {
            method: 'POST',
            headers: {
                AccessKey: this.apiKey,
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify({ title }),
        });
        if (!res.ok) {
            const body = await res.text().catch(() => '');
            this.logger.error(`Bunny Stream createVideo failed (${res.status}): ${body}`);
            throw new Error(`Bunny Stream createVideo failed with status ${res.status}`);
        }
        const json = (await res.json());
        return json.guid;
    }
    async deleteVideo(videoId) {
        return (await this.deleteVideoResult(videoId)).ok;
    }
    async deleteVideoResult(videoId) {
        if (!this.configured)
            return { ok: false, error: 'Bunny Stream is not set up on this server' };
        if (!videoId)
            return { ok: false, error: 'No video ID' };
        try {
            const res = await fetch(`https://video.bunnycdn.com/library/${this.libraryId}/videos/${encodeURIComponent(videoId)}`, { method: 'DELETE', headers: { AccessKey: this.apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
            if (res.ok || res.status === 404) {
                this.logger.log(`Bunny Stream deleteVideo ${videoId}: ${res.status === 404 ? 'already gone' : 'deleted'}`);
                return { ok: true };
            }
            const body = (await res.text().catch(() => '')).slice(0, 300);
            this.logger.error(`Bunny Stream deleteVideo ${videoId} failed (${res.status}): ${body}`);
            return { ok: false, error: `Bunny answered ${res.status}${body ? `: ${body}` : ''}` };
        }
        catch (err) {
            this.logger.error(`Bunny Stream deleteVideo ${videoId} failed: ${err.message}`);
            return { ok: false, error: err.message };
        }
    }
    async createTusTicket(title, ttlSeconds = 3600) {
        const videoId = await this.createVideo(title);
        const expiration = Math.floor(Date.now() / 1000) + ttlSeconds;
        const signature = (0, crypto_1.createHash)('sha256')
            .update(this.libraryId + this.apiKey + expiration + videoId)
            .digest('hex');
        return {
            library_id: this.libraryId,
            video_id: videoId,
            signature,
            expiration,
            endpoint: 'https://video.bunnycdn.com/tusupload',
            collection_id: null,
        };
    }
    async getStatus(videoId) {
        const res = await fetch(`https://video.bunnycdn.com/library/${this.libraryId}/videos/${videoId}`, { headers: { AccessKey: this.apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
        if (!res.ok) {
            throw new Error(`Bunny Stream getStatus failed with status ${res.status}`);
        }
        const j = (await res.json());
        return { status: j.status ?? 0, encodeProgress: j.encodeProgress ?? 0, length: j.length ?? 0 };
    }
    async videoSizes(videoId) {
        const headers = { AccessKey: this.apiKey, Accept: 'application/json' };
        const base = `https://video.bunnycdn.com/library/${this.libraryId}/videos/${encodeURIComponent(videoId)}`;
        const [video, storage] = await Promise.all([
            fetch(base, { headers, signal: AbortSignal.timeout(5000) }),
            fetch(`${base}/storage`, { headers, signal: AbortSignal.timeout(5000) }),
        ]);
        if (!video.ok)
            throw new Error(`Bunny Stream video lookup failed with status ${video.status}`);
        if (storage.status >= 500 || storage.status === 429) {
            throw new Error(`Bunny Stream storage lookup failed with status ${storage.status}`);
        }
        const v = (await video.json());
        const s = storage.ok ? (await storage.json()) : null;
        return {
            original: Number(s?.data?.originals) || 0,
            total: Number(v.storageSize) || 0,
            ready: (v.status ?? 0) >= 4 && v.status !== 5 && v.status !== 6,
        };
    }
    embedUrl(videoId) {
        return `https://iframe.mediadelivery.net/embed/${this.libraryId}/${videoId}`;
    }
    videoIdFromUrl(url) {
        return (url.split('?')[0].split('/').filter(Boolean).pop() ?? '').trim();
    }
    signedEmbedUrl(videoId, ttlSeconds = 43200) {
        const base = this.embedUrl(videoId);
        if (!this.tokenKey) {
            if (process.env.NODE_ENV === 'production')
                throw new Error('BUNNY_TOKEN_AUTH_KEY is not set: video links cannot be signed.');
            return base;
        }
        const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
        const token = (0, crypto_1.createHash)('sha256')
            .update(this.tokenKey + videoId + expires)
            .digest('hex');
        return `${base}?token=${token}&expires=${expires}`;
    }
    hlsUrl(videoId) {
        return this.cdnHostname ? `https://${this.cdnHostname}/${videoId}/playlist.m3u8` : null;
    }
};
exports.BunnyStreamService = BunnyStreamService;
exports.BunnyStreamService = BunnyStreamService = BunnyStreamService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], BunnyStreamService);
//# sourceMappingURL=bunny-stream.service.js.map