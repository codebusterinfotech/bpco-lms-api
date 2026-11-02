// src/common/csv.spec.ts
import { csvCell } from './csv';

describe('csvCell (SEC48)', () => {
  it('turns text that a spreadsheet would run into plain text', () => {
    for (const s of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\t=1', '\r=1', '=HYPERLINK("http://x","y")']) {
      expect(csvCell(s).replace(/^"/, '').startsWith("'")).toBe(true);
    }
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
  });

  it('leaves numbers, normal text and empty values as they were', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('-5')).toBe('-5');
    expect(csvCell('-2.5')).toBe('-2.5');
    expect(csvCell('Asha Patel')).toBe('Asha Patel');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell(true)).toBe('Yes');
    expect(csvCell(null)).toBe('');
  });
});
