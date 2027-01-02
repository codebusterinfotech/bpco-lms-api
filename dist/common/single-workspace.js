"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MultiWorkspaceOnlyGuard = void 0;
exports.singleWorkspace = singleWorkspace;
exports.singleSiteUrl = singleSiteUrl;
const common_1 = require("@nestjs/common");
function singleWorkspace() {
    const name = (process.env.SINGLE_WORKSPACE || '').trim().toLowerCase();
    return name || null;
}
function singleSiteUrl() {
    if (!singleWorkspace())
        return null;
    const url = (process.env.SINGLE_WORKSPACE_URL || '').trim().replace(/\/+$/, '');
    if (!url) {
        throw new Error('SINGLE_WORKSPACE is set but SINGLE_WORKSPACE_URL is empty: set it to the site address, for example https://learn.example.com');
    }
    return url;
}
let MultiWorkspaceOnlyGuard = class MultiWorkspaceOnlyGuard {
    canActivate() {
        if (singleWorkspace()) {
            throw new common_1.NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
        }
        return true;
    }
};
exports.MultiWorkspaceOnlyGuard = MultiWorkspaceOnlyGuard;
exports.MultiWorkspaceOnlyGuard = MultiWorkspaceOnlyGuard = __decorate([
    (0, common_1.Injectable)()
], MultiWorkspaceOnlyGuard);
//# sourceMappingURL=single-workspace.js.map