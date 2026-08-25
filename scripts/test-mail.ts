// scripts/test-mail.ts
//
// Verify the MAIL_* configuration without touching the app:
//   npm run mail:test -- you@example.com
//
// Prints the SMTP handshake result. With no MAIL_USERNAME/MAIL_PASSWORD it
// reports that the transport is disabled and the mail would only be logged.
import * as dotenv from 'dotenv';
dotenv.config();

import { MailService } from '../src/common/services/mail.service';

async function run(): Promise<void> {
  const to = process.argv[2];
  if (!to) {
    console.error('Usage: npm run mail:test -- you@example.com');
    process.exit(1);
  }

  const mail = new MailService();
  console.log(`MAIL_HOST     = ${process.env.MAIL_HOST || '(unset)'}`);
  console.log(`MAIL_PORT     = ${process.env.MAIL_PORT || '(unset)'}`);
  console.log(`MAIL_USERNAME = ${process.env.MAIL_USERNAME || '(unset)'}`);
  console.log(`MAIL_PASSWORD = ${process.env.MAIL_PASSWORD ? '(set)' : '(unset)'}`);

  if (!mail.enabled) {
    console.log('\nSMTP is disabled — mails are logged, not sent. Fill MAIL_USERNAME / MAIL_PASSWORD.');
  }

  await mail.send({
    to,
    subject: 'Elevity Hub SMTP test',
    text: 'If you are reading this in your inbox, MAIL_* is configured correctly.',
  });
  await mail.onModuleDestroy();
}

run().catch((err) => {
  console.error('❌ test mail failed:', err.message ?? err);
  process.exit(1);
});
