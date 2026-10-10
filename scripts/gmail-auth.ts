// scripts/gmail-auth.ts
//
// One-time consent that produces GMAIL_REFRESH_TOKEN, so the API can send mail
// through the Gmail API (HTTPS :443) instead of SMTP — the only way out of a
// host that blocks the SMTP ports.
//
// Two flows, chosen by the redirect URI:
//
//   npm run gmail:auth
//       Loopback flow. Starts a listener on http://localhost:53682 and captures
//       the redirect itself. Needs a browser on THIS machine.
//
//   npm run gmail:auth -- --redirect-uri https://demo.dev.elevityhub.com/oauth2callback
//       Hosted flow, for a headless server. Prints the consent URL; you open it,
//       approve, and Google redirects to that address. Copy the `code` value out
//       of the browser's address bar and finish with:
//
//   npm run gmail:auth -- --redirect-uri https://demo.dev.elevityhub.com/oauth2callback --code 4/0AX...
//       (--code also accepts the whole redirected URL — the code is extracted.)
//
// The redirect URI may also come from GMAIL_OAUTH_REDIRECT_URI in .env.
//
// A refresh token is not tied to a machine: generating it anywhere and pasting
// it into the server's .env works.
//
// Prerequisites, once, in Google Cloud Console for the OAuth client in
// GOOGLE_CLIENT_ID:
//   1. Enable the "Gmail API" for the project.
//   2. Add the exact redirect URI you use here to the client's
//      "Authorized redirect URIs". It must match character for character.
import * as dotenv from 'dotenv';
dotenv.config();

import { createServer } from 'http';
import { randomBytes } from 'crypto';

const DEFAULT_REDIRECT = 'http://localhost:53682/oauth2callback';
/**
 * Send-only for mail; `openid email` is requested purely so the token exchange
 * returns an id_token, which tells us WHICH account was approved. In a browser
 * signed into several Google accounts it is easy to approve the wrong one, and
 * the resulting token would send as that account instead.
 */
const SCOPE = 'openid email https://www.googleapis.com/auth/gmail.send';

interface Args {
  redirectUri: string;
  code?: string;
}

function parseArgs(argv: string[]): Args {
  let redirectUri = process.env.GMAIL_OAUTH_REDIRECT_URI || DEFAULT_REDIRECT;
  let code: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--redirect-uri' && argv[i + 1]) redirectUri = argv[++i];
    else if (argv[i] === '--code' && argv[i + 1]) code = argv[++i];
  }
  return { redirectUri, code: code ? extractCode(code) : undefined };
}

/** Accept either a bare code or the full redirected URL pasted from the browser. */
function extractCode(input: string): string {
  if (!input.includes('://')) return input.trim();
  try {
    const value = new URL(input).searchParams.get('code');
    if (!value) throw new Error('no code');
    return value;
  } catch {
    throw new Error(`Could not find a "code" parameter in: ${input}`);
  }
}

function isLoopback(uri: string): boolean {
  try {
    const { hostname } = new URL(uri);
    return hostname === 'localhost' || hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function consentUrl(clientId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    // offline + consent is what makes Google return a refresh_token; without
    // them you get an access token that expires in an hour and nothing else.
    access_type: 'offline',
    // select_account forces the chooser even when the browser is already signed
    // in, so a multi-account browser cannot silently approve the wrong one.
    prompt: 'select_account consent',
    state,
  });
  // Pre-selects the intended account in the chooser.
  const hint = process.env.MAIL_FROM_ADDRESS || process.env.MAIL_USERNAME;
  if (hint) params.set('login_hint', hint);
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + params.toString();
}

/** The `email` claim from Google's id_token — which account actually consented. */
function accountFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = idToken.split('.')[1];
    const json = Buffer.from(payload, 'base64url').toString('utf8');
    return (JSON.parse(json) as { email?: string }).email ?? null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  // Same choice as the mail service: GMAIL_CLIENT_* when set, else GOOGLE_CLIENT_*.
  const own = process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET;
  const clientId = own ? process.env.GMAIL_CLIENT_ID : process.env.GOOGLE_CLIENT_ID;
  const clientSecret = own ? process.env.GMAIL_CLIENT_SECRET : process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    console.error('GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET (or GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) must be set in .env first.');
    process.exit(1);
  }

  const { redirectUri, code: providedCode } = parseArgs(process.argv.slice(2));
  console.log(`\nredirect URI : ${redirectUri}`);
  console.log('(this exact string must be listed in the OAuth client\'s Authorized redirect URIs)');

  // Step 2 of the hosted flow: we already have the code, just trade it in.
  if (providedCode) {
    const tokens = await exchange(clientId, clientSecret, providedCode, redirectUri);
    report(tokens);
    return;
  }

  const state = randomBytes(16).toString('base64url');
  const url = consentUrl(clientId, redirectUri, state);

  console.log('\nSign in as the account the app should send mail FROM');
  console.log('(the address in MAIL_FROM_ADDRESS), then approve the request.\n');
  console.log(url);

  if (!isLoopback(redirectUri)) {
    // Nothing on this machine can catch a redirect to a public host, so the
    // code is copied out of the browser by hand.
    console.log('\nAfter approving, the browser lands on a URL like:');
    console.log(`  ${redirectUri}?code=4/0AX...&scope=...`);
    console.log('\nThe page itself may 404 — that does not matter. Copy the code and run:\n');
    console.log(`  npm run gmail:auth -- --redirect-uri ${redirectUri} --code <paste it here>`);
    console.log('\n(you can paste the whole URL instead of just the code)\n');
    return;
  }

  console.log(`\nWaiting for the redirect on ${redirectUri} …`);
  const code = await waitForCode(redirectUri, state);
  report(await exchange(clientId, clientSecret, code, redirectUri));
}

function report(tokens: { refresh_token?: string; id_token?: string }): void {
  const account = accountFromIdToken(tokens.id_token);
  const expected = process.env.MAIL_FROM_ADDRESS || process.env.MAIL_USERNAME;
  if (account) {
    console.log(`
approved by   : ${account}`);
    if (expected && account.toLowerCase() !== expected.toLowerCase()) {
      console.error(
        `
WRONG ACCOUNT. MAIL_FROM_ADDRESS is ${expected}, but consent was given as
` +
          `${account}. Gmail sends as the authenticated account, so this token would
` +
          'be rejected. Run gmail:auth again and pick the right account.',
      );
      process.exit(1);
    }
  }
  if (!tokens.refresh_token) {
    console.error(
      '\nGoogle returned no refresh_token. That happens when this client was already\n' +
        'authorised for the account. Remove the app at\n' +
        '  https://myaccount.google.com/permissions\n' +
        'and run this again.',
    );
    process.exit(1);
  }
  console.log('\n--- add this to the .env of whichever machine sends mail ---\n');
  console.log(`GMAIL_REFRESH_TOKEN=${tokens.refresh_token}`);
  console.log('\nThen restart the API and check it with:');
  console.log('  npm run mail:test -- you@example.com\n');
}

/** Serve the single loopback redirect, pull `code` out of it, and shut down. */
function waitForCode(redirectUri: string, expectedState: string): Promise<string> {
  const { port, pathname } = new URL(redirectUri);
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', redirectUri);
      if (url.pathname !== pathname) {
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
            ? 'Done — return to the terminal.'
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
    server.listen(Number(port) || 80);
  });
}

async function exchange(
  clientId: string,
  clientSecret: string,
  code: string,
  redirectUri: string,
): Promise<{ refresh_token?: string; access_token?: string; id_token?: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  const body = (await res.json()) as Record<string, string>;
  if (!res.ok) {
    throw new Error(
      `token exchange failed (${res.status}): ${body.error} ${body.error_description ?? ''}\n` +
        'A "redirect_uri_mismatch" here means the URI above is not the one registered\n' +
        'on the OAuth client; "invalid_grant" usually means the code was already used\n' +
        'or has expired (they are single-use and short-lived).',
    );
  }
  return body;
}

main().catch((err) => {
  console.error('\ngmail:auth failed:', err.message ?? err);
  process.exit(1);
});
