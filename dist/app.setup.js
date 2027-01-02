"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UPLOAD_ROOT = void 0;
exports.configureApp = configureApp;
const common_1 = require("@nestjs/common");
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const helmet_1 = __importDefault(require("helmet"));
const path_1 = require("path");
const fs_1 = require("fs");
const global_exception_filter_1 = require("./common/filters/global-exception.filter");
exports.UPLOAD_ROOT = (0, path_1.join)(process.cwd(), 'uploads');
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
function configureApp(app) {
    app.useBodyParser('json', { limit: '12mb' });
    app.useBodyParser('urlencoded', { limit: '12mb', extended: true });
    if (process.env.NODE_ENV !== 'production') {
        (0, fs_1.mkdirSync)(exports.UPLOAD_ROOT, { recursive: true });
        app.useStaticAssets(exports.UPLOAD_ROOT, { prefix: '/uploads/' });
    }
    app.set('trust proxy', 1);
    app.use((0, helmet_1.default)({
        contentSecurityPolicy: false,
    }));
    app.use((0, cookie_parser_1.default)(process.env.COOKIE_SECRET));
    app.use((req, res, next) => {
        const origin = req.headers.origin;
        if (!origin || !UNSAFE_METHODS.has(req.method))
            return next();
        let from = '';
        try {
            from = new URL(origin).hostname.toLowerCase();
        }
        catch {
        }
        if (from && from === (req.hostname || '').toLowerCase())
            return next();
        res.status(403).json({ statusCode: 403, code: 'ORIGIN_NOT_ALLOWED', message: 'This request must come from this site.' });
    });
    app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
    }));
    app.useGlobalFilters(new global_exception_filter_1.GlobalExceptionFilter());
    app.setGlobalPrefix('api/v1');
}
//# sourceMappingURL=app.setup.js.map