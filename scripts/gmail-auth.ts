// scripts/gmail-auth.ts
//
// One-time consent that produces GMAIL_REFRESH_TOKEN, so the API can send mail
// through the Gmail API (HTTPS :443) instead of SMTP — the only way out of a
// host that blocks the SMTP ports.
//
//   npm run gmail:auth
//
// Run this on a machine with a browser (your laptop), then copy the printed
// token into the SERVER's .env. Refresh tokens are not tied to a host.
//
// Prerequisite, once, in Google Cloud Console for the OAuth client in
// GOOGLE_CLIENT_ID:
//   1. Enable the "Gmail API" for the project.
//   2. Add this to the client's Authorized redirect URIs:
//        http://localhost:53682/oauth2callback
import * as dotenv from 'dotenv';
dotenv.config();

import { createServer } from 'http';
import { randomBytes } from 'crypto';

const PORT = 53682;
const REDIRECT_URI = `http://localhost:${PORT}/oauth2callback`;
/** Send-only: this token can send mail, not read the mailbox. */
const SCOPE = 'https://www.googleapis.com/auth/gmail.send';

async function main(): Promise<void> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    console.error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET must be set in .env first.');
    process.exit(1);
  }

  const state = randomBytes(16).toString('base64url');
  const authUrl =
    'https://accounts.google.com/o/oauth2/v2/auth?' +
    new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: SCOPE,
      // offline + consent is what makes Google return a refresh_token; without
      // them you get an access token that expires in an hour and nothing else.
      access_type: 'offline',
      prompt: 'consent',
      state,
    }).toString();

  console.log('\nSign in as the account the app should send mail FROM');
  console.log('(the address in MAIL_FROM_ADDRESS), then approve the request.\n');
  console.log(authUrl);
  console.log(`\nWaiting for the redirect on ${REDIRECT_URI} …`);

  const code = await waitForCode(state);
  const tokens = await exchange(clientId, clientSecret, code);

  if (!tokens.refresh_token) {
    console.error(
      '\nGoogle returned no refresh_token. That happens when this client was already\n' +
        'authorised for the account. Remove the app at\n' +
        '  https://myaccount.google.com/permissions\n' +
        'and run this again.',
    );
    process.exit(1);
  }

  console.log('\n--- add this to .env (server and local) ---\n');
  console.log(`GMAIL_REFRESH_TOKEN=${tokens.refresh_token}`);
  console.log('\nThen restart the API and check it with:');
  console.log('  npm run mail:test -- you@example.com\n');
}

/** Serve the single redirect, pull `code` out of it, and shut down. */
function waitForCode(expectedState: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
      if (url.pathname !== '/oauth2callback') {
        res.writeHead(404).end('not here');
        return;
      }
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      const state = url.searchParams.get('state');

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        `<body style="font:16px system-ui;padding:3rem">${
          code && state === expectedState
            ? 'Done — - return to the terminal.'
            : 'Something went wrong. Check the terminal.'
        }</body>`,
      );
      server.close();

      if (error) return reject(new Error(`Google returned: ${error}`));
      if (state !== expectedState) return reject(new Error('state mismatch — try again'));
      if (!code) return reject(new Error('no authorisation code in the redirect'));
      resolve(code);
    });
    server.on('error', reject);
    server.listen(PORT);
  });
}

async function exchange(
  clientId: string,
  clientSecret: string,
  code: string,
): Promise<{ refresh_token?: string; access_token?: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT_URI,
    }),
  });
  const body = (await res.json()) as Record<string, string>;
  if (!res.ok) {
    throw new Error(`token exchange failed (${res.status}): ${body.error} ${body.error_description ?? ''}`);
  }
  return body;
}

main().catch((err) => {
  console.error('\ngmail:auth failed:', err.message ?? err);
  process.exit(1);
});
