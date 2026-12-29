// src/modules/org/services/users-import.service.ts
import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import { Injectable, Logger } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { In, IsNull } from 'typeorm';
import { getContext } from '../../../common/context/async-context';
import { emailHash, maskEmail } from '../../../common/crypto/email-crypto';
import { AuditService } from '../../../common/services/audit.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { IdentityService } from '../../../database/identity/identity.service';
import { Department } from '../../../entities/tenant/department.entity';
import { User } from '../../../entities/tenant/user.entity';
import { PasswordService } from '../../auth/services/password.service';
import { AssignableRole, PASSWORD_RULE } from '../dto/users.dto';
import { ImportUserRowDto, ImportUsersDto } from '../dto/users-import.dto';
import { AddedMember, UsersAdminService } from './users-admin.service';
import { brandText } from '../../../common/brand';

export type ImportRowResult =
  | 'added_with_password'
  | 'invite_sent'
  | 'existing_login_invited'
  | 'skipped'
  | 'error';

export interface ImportRowReport {
  /** 0-based position in `rows` (the page adds the header row for the sheet row number). */
  index: number;
  email: string;
  name: string;
  result: ImportRowResult;
  message?: string;
  roles?: AssignableRole[];
  department?: string | null;
  /** This row's department does not exist yet and is created by the import. */
  newDepartment?: boolean;
}

export interface ImportReport {
  dryRun: boolean;
  rows: ImportRowReport[];
  counts: Record<ImportRowResult, number>;
  newDepartments: Array<{ name: string; rows: number }>;
}

/** Sheet role words → roles. Blank = learner. */
const ROLE_WORDS: Record<string, AssignableRole> = {
  learner: 'learner',
  instructor: 'instructor',
  manager: 'manager',
  admin: 'tenant_admin',
  'tenant admin': 'tenant_admin',
  tenant_admin: 'tenant_admin',
};

interface CheckedRow {
  index: number;
  email: string;
  name: string;
  password: string | null;
  roles: AssignableRole[];
  /** Cleaned department name, or null for none. */
  department: string | null;
  designation: string | null;
  employeeId: string | null;
  mobile: string | null;
}

const clean = (v: string | undefined | null): string => (v ?? '').replace(/\s+/g, ' ').trim();

/**
 * Import sheet (BP-1.3, DEC-21). The browser reads the CSV / Excel file and
 * sends rows only. Every row is checked and reported on its own; good rows are
 * saved each in their own transaction, so one bad row never blocks the rest
 * and running the same sheet again just reports "skipped".
 */
@Injectable()
export class UsersImportService {
  private readonly logger = new Logger(UsersImportService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly users: UsersAdminService,
    private readonly identities: IdentityService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly limits: WorkspaceLimitsService,
  ) {}

  async import(dto: ImportUsersDto): Promise<ImportReport> {
    const adminId = getContext().userId!;
    const dryRun = !!dto.dryRun;
    const mustChange = dto.mustChangePassword ?? true;
    const reports: ImportRowReport[] = [];

    // 1. check each row on its own
    const checked: CheckedRow[] = [];
    const firstRowOfEmail = new Map<string, number>();
    dto.rows.forEach((raw, index) => {
      const res = this.checkRow(raw, index);
      if ('error' in res) {
        reports.push(res.error);
        return;
      }
      const seen = firstRowOfEmail.get(res.row.email);
      if (seen !== undefined) {
        reports.push(this.error(res.row, `Same email as row ${seen + 2} of the sheet.`));
        return;
      }
      firstRowOfEmail.set(res.row.email, index);
      checked.push(res.row);
    });

    // 2. people already in this workspace → skipped
    const existing = await this.existingMembers(checked.map((r) => r.email));
    const toAdd: CheckedRow[] = [];
    for (const row of checked) {
      const status = existing.get(row.email);
      if (status) {
        reports.push({
          ...this.base(row),
          result: 'skipped',
          message: status === 'deactivated' ? 'Already in this workspace (deactivated).' : 'Already in this workspace.',
        });
      } else {
        toAdd.push(row);
      }
    }

    // 3. departments: match by name ignoring case; unknown names are created (DEC-21 Q2 b)
    const departments = await this.departmentsByName();
    const newDepartments = new Map<string, { name: string; rows: number }>();
    for (const row of toAdd) {
      if (!row.department) continue;
      const key = row.department.toLowerCase();
      if (departments.has(key)) continue;
      const entry = newDepartments.get(key) ?? { name: row.department, rows: 0 };
      entry.rows += 1;
      newDepartments.set(key, entry);
    }

    if (dryRun) {
      // BP-1.8: rows beyond the user limit are marked in the preview.
      const usage = await this.limits.usage();
      let room = usage.users.max ? Math.max(0, usage.users.max - usage.users.used) : Infinity;
      const overMessage = usage.users.max ? await this.limits.userLimitMessage() : '';
      for (const row of toAdd) {
        if (room <= 0) {
          reports.push(this.error(row, overMessage));
          continue;
        }
        room -= 1;
        reports.push(await this.preview(row, departments, newDepartments));
      }
      return this.finish(true, reports, newDepartments);
    }

    // 4. save: new departments first, then each row in its own transaction
    for (const [key, entry] of newDepartments) {
      departments.set(key, await this.createDepartment(entry.name));
    }
    const added: AddedMember[] = [];
    for (const row of toAdd) {
      try {
        const dept = row.department ? departments.get(row.department.toLowerCase())! : null;
        const passwordHash = row.password ? await this.passwords.hash(row.password) : null;
        const member = await this.tenantDb.runInTenant(async (m) => {
          // Re-check inside the transaction: someone may have added them meanwhile.
          const taken = await m
            .getRepository(User)
            .findOne({ where: { emailHash: emailHash(row.email), deletedAt: IsNull() }, select: { id: true } });
          if (taken) return null;
          await this.limits.assertRoomForUsers(1, m); // BP-1.8
          return this.users.insertMember(
            m,
            {
              email: row.email,
              name: row.name,
              roles: row.roles,
              departmentId: dept?.id ?? null,
              setAsDepartmentHead: false,
              designation: row.designation,
              employeeId: row.employeeId,
              mobile: row.mobile,
              gender: null, // the sheet has no gender column
              managerId: null,
              passwordHash,
              mustChangePassword: mustChange,
            },
            adminId,
            'import',
          );
        });
        if (!member) {
          reports.push({ ...this.base(row), result: 'skipped', message: 'Already in this workspace.' });
          continue;
        }
        added.push(member);
        reports.push({
          ...this.base(row),
          department: dept?.name ?? null,
          newDepartment: !!row.department && newDepartments.has(row.department.toLowerCase()),
          ...this.outcome(member, !!row.password),
        });
      } catch (err) {
        const limitHit = (err as { getResponse?: () => { code?: string; message?: string } }).getResponse?.();
        if (limitHit?.code === 'USER_LIMIT_REACHED') {
          reports.push(this.error(row, limitHit.message ?? 'User limit reached.'));
          continue;
        }
        this.logger.error(`import row ${row.index} (${maskEmail(row.email)}) failed: ${(err as Error).message}`);
        reports.push(this.error(row, 'Could not add this person. Try this row again.'));
      }
    }

    const report = this.finish(false, reports, newDepartments);
    await this.tenantDb.runInTenant((m) =>
      this.audit.logWith(m, {
        action: 'users.import',
        category: 'user',
        entityType: 'user',
        entityLabel: `Import of ${dto.rows.length} rows`,
        details: { counts: report.counts, newDepartments: report.newDepartments.map((d) => d.name), mustChangePassword: mustChange },
      }),
    );

    // 5. emails after saving, one by one, without holding the response
    void this.sendWelcomes(added);
    await this.limits.checkWarning('users'); // 90% email (BP-1.8)
    return report;
  }

  // ---- row checks -----------------------------------------------------------

  private checkRow(raw: ImportUserRowDto, index: number): { row: CheckedRow } | { error: ImportRowReport } {
    const email = clean(raw.email).toLowerCase();
    const name = clean(raw.name);
    const row: CheckedRow = {
      index,
      email,
      name,
      password: raw.password ? raw.password.trim() || null : null,
      roles: ['learner'],
      department: clean(raw.department) || null,
      designation: clean(raw.designation) || null,
      employeeId: clean(raw.employeeId) || null,
      mobile: clean(raw.mobile) || null,
    };
    const fail = (message: string) => ({ error: this.error(row, message) });

    if (!email) return fail('Email is missing.');
    if (email.length > 255 || !isEmail(email)) return fail('Email is not valid.');
    if (!name) return fail('Name is missing.');
    if (name.length > 255) return fail('Name is too long (255 characters at most).');
    if (row.password !== null) {
      if (row.password.length < 8 || row.password.length > 72 || !PASSWORD_RULE.test(row.password)) {
        return fail('Password must be 8 to 72 characters with at least one letter and one number.');
      }
    }
    const words = clean(raw.role)
      .split(/[,;]/)
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean);
    if (words.length) {
      const roles = new Set<AssignableRole>();
      for (const w of words) {
        const role = ROLE_WORDS[w];
        if (!role) return fail(`Unknown role "${w}". Use learner, instructor, manager or admin.`);
        roles.add(role);
      }
      row.roles = [...roles];
    }
    if (row.department && row.department.length > 255) return fail('Department name is too long (255 characters at most).');
    if (row.designation && row.designation.length > 255) return fail('Designation is too long (255 characters at most).');
    if (row.employeeId && row.employeeId.length > 100) return fail('Employee ID is too long (100 characters at most).');
    if (row.mobile && row.mobile.length > 20) return fail('Mobile number is too long (20 characters at most).');
    return { row };
  }

  /** What saving this row would do (dry run). */
  private async preview(
    row: CheckedRow,
    departments: Map<string, { id: string; name: string }>,
    newDepartments: Map<string, { name: string; rows: number }>,
  ): Promise<ImportRowReport> {
    const key = row.department?.toLowerCase();
    const department = key ? (departments.get(key)?.name ?? newDepartments.get(key)!.name) : null;
    const identity = await this.identities.findByEmail(row.email);
    let existingLogin = false;
    if (identity) {
      existingLogin = !!identity.passwordHash || (await this.identities.memberships(identity.id)).length > 0;
    }
    const result: ImportRowResult = existingLogin
      ? 'existing_login_invited'
      : row.password
        ? 'added_with_password'
        : 'invite_sent';
    return {
      ...this.base(row),
      department,
      newDepartment: !!key && !departments.has(key),
      result,
      ...(existingLogin && row.password ? { message: brandText('Has an ElevityHub login already: password not used.') } : {}),
    };
  }

  private outcome(member: AddedMember, hadPassword: boolean): Pick<ImportRowReport, 'result' | 'message'> {
    if (member.passwordSet) return { result: 'added_with_password' };
    if (member.existingAccount) {
      return {
        result: 'existing_login_invited',
        ...(hadPassword ? { message: brandText('Has an ElevityHub login already: password not used.') } : {}),
      };
    }
    return { result: 'invite_sent' };
  }

  // ---- helpers --------------------------------------------------------------

  private base(row: Pick<CheckedRow, 'index' | 'email' | 'name' | 'roles' | 'department'>): ImportRowReport {
    return {
      index: row.index,
      email: row.email,
      name: row.name,
      result: 'error',
      roles: row.roles,
      department: row.department,
    };
  }

  private error(row: Pick<CheckedRow, 'index' | 'email' | 'name' | 'roles' | 'department'>, message: string): ImportRowReport {
    return { ...this.base(row), result: 'error', message };
  }

  private finish(
    dryRun: boolean,
    rows: ImportRowReport[],
    newDepartments: Map<string, { name: string; rows: number }>,
  ): ImportReport {
    rows.sort((a, b) => a.index - b.index);
    const counts: Record<ImportRowResult, number> = {
      added_with_password: 0,
      invite_sent: 0,
      existing_login_invited: 0,
      skipped: 0,
      error: 0,
    };
    for (const r of rows) counts[r.result] += 1;
    return { dryRun, rows, counts, newDepartments: [...newDepartments.values()] };
  }

  /** email → membership status, for people already in this workspace. */
  private async existingMembers(emails: string[]): Promise<Map<string, string>> {
    if (emails.length === 0) return new Map();
    const byHash = new Map(emails.map((e) => [emailHash(e), e]));
    const rows = await this.tenantDb.withRepo(User, (repo) =>
      repo.find({
        where: { emailHash: In([...byHash.keys()]), deletedAt: IsNull() },
        select: { id: true, emailHash: true, status: true },
      }),
    );
    return new Map(rows.map((u) => [byHash.get(u.emailHash!)!, u.status]));
  }

  /** lower-case name → department. */
  private async departmentsByName(): Promise<Map<string, { id: string; name: string }>> {
    const rows = await this.tenantDb.withRepo(Department, (repo) => repo.find({ select: { id: true, name: true } }));
    return new Map(rows.map((d) => [d.name.toLowerCase(), { id: d.id, name: d.name }]));
  }

  /** Name only; short code, description and head stay empty (DEC-21 Q2 b). */
  private async createDepartment(name: string): Promise<{ id: string; name: string }> {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Department);
      const saved = await repo.save(repo.create({ name, shortCode: null, description: null, departmentHeadId: null }));
      await this.audit.logWith(m, {
        action: 'department.created',
        category: 'department',
        entityType: 'department',
        entityId: saved.id,
        entityLabel: saved.name,
        details: { name: saved.name, source: 'import' },
      });
      return { id: saved.id, name: saved.name };
    });
  }

  private async sendWelcomes(added: AddedMember[]): Promise<void> {
    for (const member of added) {
      try {
        await this.users.sendWelcome(member);
      } catch (err) {
        this.logger.error(`import email to ${maskEmail(member.email)} failed: ${(err as Error).message}`);
      }
    }
  }
}
