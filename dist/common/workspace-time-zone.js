"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.workspaceTimeZone = workspaceTimeZone;
const time_zone_1 = require("./time-zone");
async function workspaceTimeZone(m) {
    const rows = (await m.query(`SELECT timezone_display tz FROM tenant_settings LIMIT 1`));
    return (0, time_zone_1.zoneOrDefault)(rows[0]?.tz);
}
//# sourceMappingURL=workspace-time-zone.js.map