export declare const DEFAULT_TIME_ZONE = "Asia/Kolkata";
export declare function cleanTimeZone(input: unknown): string | null;
export declare function zoneOrDefault(zone: string | null | undefined): string;
export declare function dayInZone(at: Date, zone: string): string;
export declare function isCalendarDay(day: unknown): day is string;
export declare function addDays(day: string, n: number): string;
export declare function startOfDayInZone(day: string, zone: string): Date;
