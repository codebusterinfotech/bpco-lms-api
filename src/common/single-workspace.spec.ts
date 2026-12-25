// src/common/single-workspace.spec.ts
//
// SW1 Single-workspace mode: one fixed workspace on one site address (client copy).
import { singleSiteUrl, singleWorkspace } from './single-workspace';
import { centralAppUrl, tenantUrl, workspaceAddress, workspaceUrlFromCentral } from './tenant-url';

const KEYS = ['SINGLE_WORKSPACE', 'SINGLE_WORKSPACE_URL', 'TENANT_APP_DOMAIN', 'CENTRAL_APP_URL'] as const;

describe('SW1 single-workspace mode: setting and links', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    process.env.TENANT_APP_DOMAIN = 'elevityhub.com';
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const turnOn = (url = 'https://learn.bpco.example') => {
    process.env.SINGLE_WORKSPACE = 'bpco';
    process.env.SINGLE_WORKSPACE_URL = url;
  };

  it('SW-U01 SW1: off when the setting is missing or empty', () => {
    expect(singleWorkspace()).toBeNull();
    expect(singleSiteUrl()).toBeNull();
    process.env.SINGLE_WORKSPACE = '   ';
    expect(singleWorkspace()).toBeNull();
  });

  it('SW-U02 SW1: on with a workspace name, trimmed and in lower case', () => {
    process.env.SINGLE_WORKSPACE = '  BPCO ';
    expect(singleWorkspace()).toBe('bpco');
  });

  it('SW-U03 SW1: the site address has no trailing slash', () => {
    turnOn('https://learn.bpco.example/');
    expect(singleSiteUrl()).toBe('https://learn.bpco.example');
  });

  it('SW-U04 SW1: on without a site address is refused with a clear message', () => {
    process.env.SINGLE_WORKSPACE = 'bpco';
    expect(() => singleSiteUrl()).toThrow(/SINGLE_WORKSPACE_URL/);
  });

  it('SW-U05 SW1: the normal product still builds one address per workspace', () => {
    expect(tenantUrl('acme', '/login')).toBe('https://acme.elevityhub.com/login');
    expect(centralAppUrl()).toBe('https://app.elevityhub.com');
    expect(workspaceUrlFromCentral('acme', '/auth/callback?exchange=x')).toBe('https://acme.elevityhub.com/auth/callback?exchange=x');
    expect(workspaceAddress('acme')).toBe('acme.elevityhub.com');
  });

  it('SW-U06 SW1: every link is on the one site address, with no workspace name in it', () => {
    turnOn();
    expect(tenantUrl('bpco', '/accept-invite?token=t')).toBe('https://learn.bpco.example/accept-invite?token=t');
    expect(tenantUrl('app', '/reset-password?token=t')).toBe('https://learn.bpco.example/reset-password?token=t');
    expect(centralAppUrl()).toBe('https://learn.bpco.example');
    expect(workspaceUrlFromCentral('bpco', '/auth/callback?exchange=x')).toBe('https://learn.bpco.example/auth/callback?exchange=x');
  });

  it('SW-U07 SW1: local work keeps http and the port; CENTRAL_APP_URL is ignored', () => {
    process.env.CENTRAL_APP_URL = 'http://app.localtest.me:4201';
    turnOn('http://localhost:4201');
    expect(centralAppUrl()).toBe('http://localhost:4201');
    expect(tenantUrl('bpco', '/login')).toBe('http://localhost:4201/login');
  });

  it('SW-U08 SW1: emails name the site address as the workspace', () => {
    turnOn('http://localhost:4201');
    expect(workspaceAddress('bpco')).toBe('localhost:4201');
    turnOn();
    expect(workspaceAddress('bpco')).toBe('learn.bpco.example');
  });
});
