"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_TIME_ZONE = void 0;
exports.cleanTimeZone = cleanTimeZone;
exports.zoneOrDefault = zoneOrDefault;
exports.dayInZone = dayInZone;
exports.isCalendarDay = isCalendarDay;
exports.addDays = addDays;
exports.startOfDayInZone = startOfDayInZone;
exports.DEFAULT_TIME_ZONE = 'Asia/Kolkata';
const MODERN_NAMES = {
    'Asia/Calcutta': 'Asia/Kolkata',
    'Asia/Katmandu': 'Asia/Kathmandu',
    'Asia/Rangoon': 'Asia/Yangon',
    'Asia/Saigon': 'Asia/Ho_Chi_Minh',
    'Asia/Dacca': 'Asia/Dhaka',
    'Asia/Thimbu': 'Asia/Thimphu',
    'Asia/Ulan_Bator': 'Asia/Ulaanbaatar',
    'Europe/Kiev': 'Europe/Kyiv',
    'Atlantic/Faeroe': 'Atlantic/Faroe',
    'Pacific/Truk': 'Pacific/Chuuk',
    'Pacific/Ponape': 'Pacific/Pohnpei',
    'Pacific/Enderbury': 'Pacific/Kanton',
    'America/Godthab': 'America/Nuuk',
    'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
    'America/Indianapolis': 'America/Indiana/Indianapolis',
    'America/Louisville': 'America/Kentucky/Louisville',
    'Africa/Asmera': 'Africa/Asmara',
};
function cleanTimeZone(input) {
    if (typeof input !== 'string')
        return null;
    const raw = input.trim();
    if (!raw || raw.length > 64)
        return null;
    let resolved;
    try {
        resolved = new Intl.DateTimeFormat('en-US', { timeZone: raw }).resolvedOptions().timeZone;
    }
    catch {
        return null;
    }
    const sent = Object.values(MODERN_NAMES).find((m) => m.toLowerCase() === raw.toLowerCase());
    if (sent)
        return sent;
    return MODERN_NAMES[resolved] ?? resolved;
}
function zoneOrDefault(zone) {
    return cleanTimeZone(zone) ?? exports.DEFAULT_TIME_ZONE;
}
const dayFormats = new Map();
function dayFormat(zone) {
    let f = dayFormats.get(zone);
    if (!f) {
        f = new Intl.DateTimeFormat('en-CA', {
            timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
        });
        dayFormats.set(zone, f);
    }
    return f;
}
function wallClock(at, zone) {
    const p = Object.fromEntries(dayFormat(zone).formatToParts(at).map((x) => [x.type, x.value]));
    return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
function dayInZone(at, zone) {
    const w = wallClock(at, zone);
    return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
}
function offsetMs(at, zone) {
    const w = wallClock(at, zone);
    const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
    return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}
function isCalendarDay(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))
        return false;
    const [y, m, d] = day.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function addDays(day, n) {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function startOfDayInZone(day, zone) {
    const [y, m, d] = day.split('-').map(Number);
    const guess = Date.UTC(y, m - 1, d);
    const o1 = offsetMs(new Date(guess), zone);
    const o2 = offsetMs(new Date(guess - o1), zone);
    const candidates = [...new Set([guess - o1, guess - o2])].sort((a, b) => a - b);
    for (const t of candidates) {
        if (dayInZone(new Date(t), zone) === day)
            return new Date(t);
    }
    let t = Math.max(...candidates);
    while (dayInZone(new Date(t), zone) !== day)
        t += 3_600_000;
    return new Date(t);
}
//# sourceMappingURL=time-zone.js.map