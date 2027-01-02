"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const swagger_1 = require("@nestjs/swagger");
const app_module_1 = require("./app.module");
const app_setup_1 = require("./app.setup");
const sso_1 = require("./common/sso");
const brand_1 = require("./common/brand");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule, {
        rawBody: true,
        logger: process.env.NODE_ENV === 'production'
            ? ['error', 'warn', 'log']
            : ['error', 'warn', 'log', 'debug'],
        bodyParser: true,
    });
    (0, app_setup_1.configureApp)(app);
    if (process.env.NODE_ENV !== 'production') {
        const config = new swagger_1.DocumentBuilder()
            .setTitle(`${(0, brand_1.displayName)()} API`)
            .setVersion('1.0')
            .addBearerAuth()
            .addCookieAuth('elevity_auth')
            .build();
        const document = swagger_1.SwaggerModule.createDocument(app, config);
        swagger_1.SwaggerModule.setup('api/docs', app, document);
    }
    const port = process.env.PORT || 3000;
    await app.listen(port);
    console.log(`API listening on port ${port}`);
    if ((0, sso_1.ssoTestPage)()) {
        console.warn('SSO test page is ON (SSO_TEST_PAGE=true): whoever has its access code (SSO_TEST_CODE) can sign in as any learner on <learner site>/sso-test. Keep it off on a site in real use.');
    }
}
bootstrap();
//# sourceMappingURL=main.js.map