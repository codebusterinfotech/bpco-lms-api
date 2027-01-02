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
exports.TipTapSanitizerService = void 0;
const common_1 = require("@nestjs/common");
const sanitize_html_1 = __importDefault(require("sanitize-html"));
let TipTapSanitizerService = class TipTapSanitizerService {
    config;
    constructor() {
        const cdnHost = process.env.BUNNY_CDN_HOSTNAME ?? '';
        const colorValues = [
            /^#(?:[0-9a-fA-F]{3,4}){1,2}$/,
            /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/,
            /^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\)$/,
            /^[a-zA-Z]+$/,
        ];
        this.config = {
            allowedTags: [
                'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br',
                'ul', 'ol', 'li',
                'a', 'strong', 'em', 'u', 'span',
                'code', 'pre',
                'blockquote',
                'table', 'thead', 'tbody', 'tr', 'td', 'th',
                'img',
            ],
            allowedAttributes: {
                '*': ['style'],
                a: ['href', 'target', 'rel'],
                img: ['src', 'alt', 'width', 'height'],
                td: ['colspan', 'rowspan'],
                th: ['colspan', 'rowspan'],
            },
            allowedStyles: {
                '*': {
                    color: colorValues,
                    'background-color': colorValues,
                    'font-size': [/^\d+(?:\.\d+)?(?:px|em|rem|pt|%)$/],
                    'text-align': [/^(?:left|right|center|justify)$/],
                },
            },
            allowedSchemes: ['http', 'https'],
            allowedSchemesByTag: { img: ['https'] },
            exclusiveFilter: (frame) => {
                if (frame.tag !== 'img')
                    return false;
                const src = frame.attribs.src ?? '';
                try {
                    return new URL(src).hostname !== cdnHost;
                }
                catch {
                    return true;
                }
            },
            transformTags: {
                a: (_tag, attribs) => {
                    if (/^https?:\/\/[^\s/]+/i.test(attribs.href ?? '')) {
                        return { tagName: 'a', attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' } };
                    }
                    const keep = {};
                    if (attribs.style)
                        keep.style = attribs.style;
                    return { tagName: 'span', attribs: keep };
                },
            },
        };
    }
    sanitize(input, maxBytes, code, imageSrc) {
        if (Buffer.byteLength(input, 'utf8') > maxBytes) {
            throw new common_1.UnprocessableEntityException({
                error: { code, message: `Content exceeds the ${maxBytes}-byte limit.` },
            });
        }
        if (!imageSrc)
            return (0, sanitize_html_1.default)(input, this.config);
        return (0, sanitize_html_1.default)(input, {
            ...this.config,
            allowedSchemesByTag: { img: ['https'] },
            transformTags: {
                ...this.config.transformTags,
                img: (_tag, attribs) => ({ tagName: 'img', attribs: { ...attribs, src: imageSrc(attribs.src ?? '') ?? '' } }),
            },
            exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src,
        });
    }
    toPlainText(html) {
        return (0, sanitize_html_1.default)(html, { allowedTags: [], allowedAttributes: {} })
            .replace(/\s+/g, ' ')
            .trim();
    }
};
exports.TipTapSanitizerService = TipTapSanitizerService;
exports.TipTapSanitizerService = TipTapSanitizerService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [])
], TipTapSanitizerService);
//# sourceMappingURL=tiptap-sanitizer.service.js.map