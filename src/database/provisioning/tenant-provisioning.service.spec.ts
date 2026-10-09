// Unit tests for tenant schema naming (pure, no database).
import { TenantProvisioningService } from './tenant-provisioning.service';

describe('TenantProvisioningService.schemaNameFor', () => {
  it('prefixes tenant_ and lowercases', () => {
    expect(TenantProvisioningService.schemaNameFor('Acme')).toBe('tenant_acme');
  });

  it('replaces non a-z0-9 characters with underscores', () => {
    expect(TenantProvisioningService.schemaNameFor('acme-training')).toBe('tenant_acme_training');
  });

  it('maps a-b and a_b to the same schema (why underscores are banned in names, DEC-14)', () => {
    expect(TenantProvisioningService.schemaNameFor('a-b')).toBe(
      TenantProvisioningService.schemaNameFor('a_b'),
    );
  });
});
