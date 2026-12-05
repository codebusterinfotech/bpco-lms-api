// src/common/time-zone.spec.ts
// OP174, OP173 (DEC-218 Q6, Q7): workspace time zone names and calendar-day maths.
import { addDays, cleanTimeZone, dayInZone, isCalendarDay, startOfDayInZone, zoneOrDefault } from './time-zone';

describe('time zone helper (OP174, OP173)', () => {
  it('TZ-01 12:00 AM of a day in India and in New York', () => {
    expect(startOfDayInZone('2026-11-29', 'Asia/Kolkata').toISOString()).toBe('2026-11-28T18:30:00.000Z');
    expect(startOfDayInZone('2026-11-29', 'America/New_York').toISOString()).toBe('2026-11-29T05:00:00.000Z');
    expect(startOfDayInZone('2026-11-29', 'UTC').toISOString()).toBe('2026-11-29T00:00:00.000Z');
  });

  it('TZ-02 New York daylight saving start and end days still open at 12:00 AM', () => {
    expect(startOfDayInZone('2027-03-14', 'America/New_York').toISOString()).toBe('2027-03-14T05:00:00.000Z');
    expect(startOfDayInZone('2027-03-15', 'America/New_York').toISOString()).toBe('2027-03-15T04:00:00.000Z');
    expect(startOfDayInZone('2027-11-07', 'America/New_York').toISOString()).toBe('2027-11-07T04:00:00.000Z');
    expect(startOfDayInZone('2027-11-08', 'America/New_York').toISOString()).toBe('2027-11-08T05:00:00.000Z');
  });

  it('TZ-03 when a clock change skips midnight the day starts at its first real moment', () => {
    // Chile moves 12:00 AM to 1:00 AM on 6 Sep 2026: the day starts at 1:00 AM (-03:00).
    expect(startOfDayInZone('2026-09-06', 'America/Santiago').toISOString()).toBe('2026-09-06T04:00:00.000Z');
  });

  it('TZ-04 the day of a moment depends on the zone', () => {
    const at = new Date('2026-11-30T20:04:00.000Z'); // 1:34 AM on 1 Dec in India, 3:04 PM on 30 Nov in New York
    expect(dayInZone(at, 'Asia/Kolkata')).toBe('2026-12-01');
    expect(dayInZone(at, 'America/New_York')).toBe('2026-11-30');
  });

  it('TZ-05 calendar days add across months and years', () => {
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-01', 0)).toBe('2026-12-01');
  });

  it('TZ-06 only real calendar days pass', () => {
    expect(isCalendarDay('2026-12-01')).toBe(true);
    expect(isCalendarDay('2026-02-30')).toBe(false);
    expect(isCalendarDay('2026-12-01T00:00:00Z')).toBe(false);
    expect(isCalendarDay('1/12/2026')).toBe(false);
    expect(isCalendarDay(null)).toBe(false);
  });

  it('TZ-07 zone names: real zones are kept in their modern spelling, others are refused', () => {
    expect(cleanTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(cleanTimeZone('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(cleanTimeZone('asia/kolkata')).toBe('Asia/Kolkata');
    expect(cleanTimeZone('America/New_York')).toBe('America/New_York');
    expect(cleanTimeZone('Europe/Kiev')).toBe('Europe/Kyiv');
    expect(cleanTimeZone('Mars/Base')).toBeNull();
    expect(cleanTimeZone('')).toBeNull();
    expect(cleanTimeZone(42)).toBeNull();
    expect(zoneOrDefault(null)).toBe('Asia/Kolkata');
    expect(zoneOrDefault('Mars/Base')).toBe('Asia/Kolkata');
  });
});
