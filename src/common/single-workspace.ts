// src/common/single-workspace.ts
//
// SW1 Single-workspace mode (client copy). With SINGLE_WORKSPACE=<name> the API serves
// one fixed workspace on one site address (SINGLE_WORKSPACE_URL), whatever the host:
//   - TenantMiddleware puts every request in that workspace;
//   - every link (emails, Google sign-in, certificate verify) is on the site address;
//   - central sign-in, the workspace picker, "Switch workspace", the internal API for the
//     marketing system and the billing link answer "not found".
// With the setting empty the product is unchanged (workspace from the host).
// The database keeps its shape: `public` plus the one workspace schema.
import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';

/** The one workspace's name, or null when the product runs with many workspaces. Read on every call. */
export function singleWorkspace(): string | null {
  const name = (process.env.SINGLE_WORKSPACE || '').trim().toLowerCase();
  return name || null;
}

/** The one site address (no trailing slash), or null when the mode is off. */
export function singleSiteUrl(): string | null {
  if (!singleWorkspace()) return null;
  const url = (process.env.SINGLE_WORKSPACE_URL || '').trim().replace(/\/+$/, '');
  if (!url) {
    throw new Error('SINGLE_WORKSPACE is set but SINGLE_WORKSPACE_URL is empty: set it to the site address, for example https://learn.example.com');
  }
  return url;
}

/** For routes that only make sense with many workspaces: "not found" in single-workspace mode. */
@Injectable()
export class MultiWorkspaceOnlyGuard implements CanActivate {
  canActivate(): boolean {
    if (singleWorkspace()) {
      throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
    }
    return true;
  }
}
