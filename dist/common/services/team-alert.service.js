"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var TeamAlertService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TeamAlertService = void 0;
const common_1 = require("@nestjs/common");
let TeamAlertService = TeamAlertService_1 = class TeamAlertService {
    logger = new common_1.Logger(TeamAlertService_1.name);
    async send(title, message, priority = 'high') {
        const url = process.env.NTFY_URL;
        const topic = process.env.NTFY_TOPIC;
        const token = process.env.NTFY_TOKEN;
        if (!url || !topic || !token) {
            this.logger.warn(`ntfy not configured, alert not sent: ${title}`);
            return;
        }
        try {
            const res = await fetch(`${url.replace(/\/+$/, '')}/${encodeURIComponent(topic)}`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, Title: title, Priority: priority, Tags: 'warning' },
                body: message,
                signal: AbortSignal.timeout(5000),
            });
            if (!res.ok)
                this.logger.warn(`ntfy alert answered ${res.status}`);
        }
        catch (err) {
            this.logger.warn(`ntfy alert failed: ${err.message}`);
        }
    }
};
exports.TeamAlertService = TeamAlertService;
exports.TeamAlertService = TeamAlertService = TeamAlertService_1 = __decorate([
    (0, common_1.Injectable)()
], TeamAlertService);
//# sourceMappingURL=team-alert.service.js.map