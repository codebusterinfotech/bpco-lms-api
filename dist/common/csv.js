"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.csvCell = csvCell;
function csvCell(v) {
    if (v == null)
        return '';
    let s;
    if (v instanceof Date)
        s = v.toISOString();
    else if (typeof v === 'boolean')
        s = v ? 'Yes' : 'No';
    else if (typeof v === 'object')
        s = JSON.stringify(v);
    else
        s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s))
        s = `'${s}`;
    if (/[",\r\n]/.test(s))
        s = `"${s.replace(/"/g, '""')}"`;
    return s;
}
//# sourceMappingURL=csv.js.map