// scripts/test-mail.ts
//
// Diagnose the MAIL_* configuration one layer at a time:
//   npm run mail:test                      # config + DNS + TCP + SMTP auth
//   npm run mail:test -- you@example.com   # …then actually send a test mail
//
// Each layer is reported separately so a failure names its own cause: DNS, the
// TCP connect (firewall / blocked port), the SMTP handshake, or the login.
import * as dotenv from 'dotenv';
dotenv.config();

import { lookup } from 'dns/promises';
import { connect } from 'net';
import { MailService } from '../src/common/services/mail.service';

const TCP_TIMEOUT_MS = 10_000;

/** Raw TCP reachability — separates "port blocked" from "SMTP rejected us". */
function tcpProbe(host: string, port: number): Promise<string> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const socket = connect({ host, port });
    socket.setTimeout(TCP_TIMEOUT_MS);
    const done = (msg: string) => {
      socket.destroy();
      resolve(`${msg} (${Date.now() - startedAt}ms)`);
    };
    socket.on('connect', () => done('connected'));
    socket.on('timeout', () => done('TIMEOUT — port blocked by a firewall or ISP'));
    socket.on('error', (err: NodeJS.ErrnoException) => done(`ERROR ${err.code}`));
  });
}

async function run(): Promise<void> {
  const to = process.argv[2];
  const host = process.env.MAIL_HOST;
  const port = Number(process.env.MAIL_PORT ?? 587);

  const mail = new MailService();
  console.log('--- provider ---');
  console.log(`active transport = ${mail.provider}`);
  if (mail.provider === 'gmail') {
    console.log('GMAIL_REFRESH_TOKEN = (set)');
    console.log(`GOOGLE_CLIENT_ID    = ${process.env.GOOGLE_CLIENT_ID ? '(set)' : '(unset)'}`);
    console.log(`GMAIL_CLIENT_ID     = ${process.env.GMAIL_CLIENT_ID ? '(set, used for mail)' : '(unset, mail uses GOOGLE_CLIENT_ID)'}`);
    console.log(`sends as            = ${process.env.MAIL_FROM_ADDRESS || '(unset)'}`);
    console.log('\nGmail API uses HTTPS to gmail.googleapis.com:443 — SMTP ports are not used.');
    console.log('\n--- gmail ---');
    const result = await mail.verify();
    console.log(
      result.ok
        ? `refresh token OK, access token obtained (${result.ms}ms)`
        : `FAILED (${result.ms}ms) ${result.code}: ${result.message}`,
    );
    if (to && result.ok) {
      console.log('\n--- send ---');
      const sent = await mail.send({
        to,
        subject: 'Elevity Hub mail test',
        text: 'If you are reading this in your inbox, the Gmail API transport works.',
      });
      console.log(sent ? 'sent' : 'NOT sent — see the error above');
    } else if (to) {
      console.log('\nSkipping the send — fix the failure above first.');
    }
    return;
  }

  if (mail.provider === 'resend') {
    console.log('RESEND_API_KEY    = (set)');
    console.log(`RESEND_FROM_EMAIL = ${process.env.RESEND_FROM_EMAIL || '(unset)'}`);
    console.log('\nResend uses HTTPS to api.resend.com:443 — the SMTP probes below do not apply.');
    console.log('\n--- resend ---');
    const result = await mail.verify();
    console.log(
      result.ok
        ? `API key OK (${result.ms}ms)`
        : `FAILED (${result.ms}ms) ${result.code}: ${result.message}`,
    );
    if (to && result.ok) {
      console.log('\n--- send ---');
      const sent = await mail.send({
        to,
        subject: 'Elevity Hub mail test',
        text: 'If you are reading this in your inbox, mail is configured correctly.',
      });
      console.log(sent ? 'sent' : 'NOT sent — see the error above');
    } else if (to) {
      console.log('\nSkipping the send — fix the failure above first.');
    }
    return;
  }

  console.log('--- config ---');
  console.log(`MAIL_HOST       = ${host || '(unset)'}`);
  console.log(`MAIL_PORT       = ${port}`);
  console.log(`MAIL_ENCRYPTION = ${process.env.MAIL_ENCRYPTION || '(unset)'}`);
  console.log(`MAIL_USERNAME   = ${process.env.MAIL_USERNAME || '(unset)'}`);
  console.log(`MAIL_PASSWORD   = ${process.env.MAIL_PASSWORD ? '(set)' : '(unset)'}`);

  if (!host) {
    console.log('\nMAIL_HOST is unset — nothing to probe.');
    return;
  }

  console.log('\n--- dns ---');
  try {
    const addrs = await lookup(host, { all: true });
    for (const a of addrs) console.log(`IPv${a.family}  ${a.address}`);
  } catch (err) {
    console.log(`lookup failed: ${(err as Error).message}`);
    return;
  }

  console.log('\n--- tcp ---');
  console.log(`${host}:${port}  ${await tcpProbe(host, port)}`);

  console.log('\n--- smtp ---');
  const result = await mail.verify();
  if (result.ok) {
    console.log(`handshake + login OK (${result.ms}ms)`);
  } else {
    console.log(`FAILED (${result.ms}ms) code=${result.code}`);
    console.log(result.message?.split('\n')[0] ?? '');
    console.log(`\nhint: ${hintFor(result.code)}`);
  }

  if (to && result.ok) {
    console.log('\n--- send ---');
    await mail.send({
      to,
      subject: 'Elevity Hub SMTP test',
      text: 'If you are reading this in your inbox, MAIL_* is configured correctly.',
    });
  } else if (to) {
    console.log('\nSkipping the send — fix the failure above first.');
  } else {
    console.log('\nPass an address to also send a test mail: npm run mail:test -- you@example.com');
  }

  await mail.onModuleDestroy();
}

function hintFor(code?: string): string {
  switch (code) {
    case 'DISABLED':
      return 'Fill MAIL_USERNAME and MAIL_PASSWORD in .env, then restart the API.';
    case 'ETIMEDOUT':
    case 'ECONNECTION':
      return `The port is unreachable. Common causes: an ISP or cloud provider blocking outbound
      SMTP (very common on port 25, and on 587 at DigitalOcean/AWS/Azure until you ask them to
      unblock it), a corporate firewall, or MAIL_PORT not matching MAIL_ENCRYPTION — use 587 with
      tls (STARTTLS) or 465 with ssl.

      If the port really is blocked, the fix that needs no cooperation from the host is to set
      RESEND_API_KEY — Resend delivers over HTTPS on :443 and takes precedence over MAIL_*.`;
    case 'EAUTH':
      return `The credentials were rejected. Gmail needs an App Password (16 characters, no spaces)
      with 2-Step Verification enabled — the normal account password never works.`;
    case 'ESOCKET':
      return 'TLS negotiation failed — check that MAIL_PORT and MAIL_ENCRYPTION agree (587+tls / 465+ssl).';
    default:
      return 'See the message above.';
  }
}

run().catch((err) => {
  console.error('❌ test mail failed:', err.message ?? err);
  process.exit(1);
});
