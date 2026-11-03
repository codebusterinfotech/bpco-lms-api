// src/common/services/team-alert.service.ts
import { Injectable, Logger } from '@nestjs/common';

/**
 * Team alert as an ntfy push (company server, topic per project), as in the marketing
 * API. Skipped when NTFY_URL / NTFY_TOPIC / NTFY_TOKEN are not set; an alert never
 * breaks the flow that raised it.
 */
@Injectable()
export class TeamAlertService {
  private readonly logger = new Logger(TeamAlertService.name);

  async send(title: string, message: string, priority: 'default' | 'high' | 'urgent' = 'high'): Promise<void> {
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
      if (!res.ok) this.logger.warn(`ntfy alert answered ${res.status}`);
    } catch (err) {
      this.logger.warn(`ntfy alert failed: ${(err as Error).message}`);
    }
  }
}
