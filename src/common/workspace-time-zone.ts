// src/common/workspace-time-zone.ts
//
// OP224: the one place the api reads the workspace time zone (tenant_settings.timezone_display,
// DEC-225). Run inside the tenant schema. Falls back to the default (India) when none is saved.
// SQL that needs it takes the zone as a query value ($n), never pasted into the SQL text.
import { zoneOrDefault } from './time-zone';

export async function workspaceTimeZone(m: { query: (sql: string) => Promise<unknown> }): Promise<string> {
  const rows = (await m.query(`SELECT timezone_display tz FROM tenant_settings LIMIT 1`)) as Array<{ tz: string | null }>;
  return zoneOrDefault(rows[0]?.tz);
}
