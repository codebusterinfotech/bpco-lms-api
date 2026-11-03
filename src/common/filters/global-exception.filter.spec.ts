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
