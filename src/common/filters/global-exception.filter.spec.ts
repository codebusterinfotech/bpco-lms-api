// SEC59: a server error never shows its own text to the browser; it is logged instead.
import { ArgumentsHost, ConflictException, HttpStatus, Logger } from '@nestjs/common';
import { GlobalExceptionFilter } from './global-exception.filter';

function run(exception: unknown) {
  const json = jest.fn();
  const response = { status: jest.fn((_code: number) => ({ json })) };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ method: 'GET', url: '/api/v1/x', headers: { 'x-request-id': 'req-1' } }),
    }),
  } as unknown as ArgumentsHost;
  new GlobalExceptionFilter().catch(exception, host);
  return { status: response.status.mock.calls[0][0], body: json.mock.calls[0][0] };
}

describe('Server error messages (SEC59)', () => {
  let logged: jest.SpyInstance;
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => logged.mockRestore());

  it('a plain error: the browser gets the general message; the real text is only logged', () => {
    const { status, body } = run(new Error('relation "tenant_acme.secret_table" does not exist'));
    expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body).toEqual({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', requestId: 'req-1' });
    expect(logged.mock.calls[0][0]).toContain('secret_table');
  });

  it('an unmapped database error: the same general message, never the SQL', () => {
    const err = Object.assign(new Error('syntax error at or near "FROM users"'), { code: '42601' });
    const { body } = run(err);
    expect(body.message).toBe('A database constraint prevented this operation.');
    expect(JSON.stringify(body)).not.toContain('users');
  });

  it('an intended error keeps its own message', () => {
    const { status, body } = run(new ConflictException({ code: 'name_taken', message: 'This name is taken.' }));
    expect(status).toBe(409);
    expect(body).toMatchObject({ code: 'name_taken', message: 'This name is taken.' });
  });
});

// OP264: Postgres "invalid text" (22P02) was not recognised (its code has a letter), so a malformed id
// in a link gave a 500. A malformed id now answers 404 like an unknown id; other bad text answers 400.
describe('Malformed values from the database (OP264)', () => {
  let logged: jest.SpyInstance;
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => logged.mockRestore());

  const pgError = (code: string, message: string) =>
    Object.assign(new Error(message), { code, driverError: { code, message } });

  it('OP264-U1 a malformed id answers 404 not_found, with no SQL text', () => {
    const { status, body } = run(pgError('22P02', 'invalid input syntax for type uuid: "not-a-uuid"'));
    expect(status).toBe(HttpStatus.NOT_FOUND);
    expect(body).toEqual({
      statusCode: 404,
      code: 'not_found',
      message: 'We could not find this item. The link may be wrong or out of date.',
      requestId: 'req-1',
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it('OP264-U2 other malformed text answers 400 invalid_value', () => {
    const { status, body } = run(pgError('22P02', 'invalid input value for enum enrolment_status: "foo"'));
    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(body).toMatchObject({ code: 'invalid_value', message: 'One of the values is not in the right format.' });
    expect(JSON.stringify(body)).not.toContain('enrolment_status');
  });

  it('OP264-U3 another database code with a letter (deadlock 40P01) still gives the general 500', () => {
    const { status, body } = run(pgError('40P01', 'deadlock detected'));
    expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body).toEqual({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', requestId: 'req-1' });
  });
});
