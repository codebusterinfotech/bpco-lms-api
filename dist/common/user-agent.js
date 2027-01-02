"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.describeUserAgent = describeUserAgent;
function describeUserAgent(ua) {
    if (!ua)
        return 'an unknown browser';
    const browser = /Edg\//.test(ua)
        ? 'Edge'
        : /OPR\/|Opera/.test(ua)
            ? 'Opera'
            : /Firefox\//.test(ua)
                ? 'Firefox'
                : /Chrome\//.test(ua)
                    ? 'Chrome'
                    : /Safari\//.test(ua)
                        ? 'Safari'
                        : 'a browser';
    const os = /Windows/.test(ua)
        ? 'Windows'
        : /Android/.test(ua)
            ? 'Android'
            : /iPhone|iPad|iPod/.test(ua)
                ? 'iPhone / iPad'
                : /Mac OS X|Macintosh/.test(ua)
                    ? 'Mac'
                    : /Linux/.test(ua)
                        ? 'Linux'
                        : 'an unknown device';
    return `${browser} on ${os}`;
}
//# sourceMappingURL=user-agent.js.map