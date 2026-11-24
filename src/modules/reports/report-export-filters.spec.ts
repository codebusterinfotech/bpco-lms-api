import { cleanExportFilters } from './report-export.service';

describe('cleanExportFilters (SEC72)', () => {
  it('keeps the known filters and drops everything else', () => {
    const out = cleanExportFilters({
      course_id: 'c1', status: 'active', progress_min: 10, include_departments_with_zero_enrolments: true,
      planted: 'Admin approved a refund', __unbounded: false, nested: { a: 1 },
    });
    expect(out).toEqual({ course_id: 'c1', status: 'active', progress_min: 10, include_departments_with_zero_enrolments: true });
  });

  it('cuts long text, keeps short lists of plain values, and drops objects', () => {
    const out = cleanExportFilters({
      sort: 'x'.repeat(5000),
      department_id: [...Array.from({ length: 80 }, (_, i) => `d${i}`), { evil: true }],
      cohort_id: { $ne: null },
    });
    expect((out.sort as string).length).toBe(200);
    expect((out.department_id as string[]).length).toBe(50);
    expect(out.cohort_id).toBeUndefined();
  });

  it('a body that is not an object gives no filters', () => {
    expect(cleanExportFilters(null)).toEqual({});
    expect(cleanExportFilters(['course_id'])).toEqual({});
    expect(cleanExportFilters('course_id=1')).toEqual({});
  });
});
