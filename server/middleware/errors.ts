import type { Context } from 'hono';
import { ZodError } from 'zod';
import { AppError } from '../../core/errors.js';

const statusByKind: Record<string, number> = {
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  validation: 422,
  unauthenticated: 401,
  bad_request: 400,
  must_change_password: 403,
  unavailable: 503,
};

/** Issues listed in the message; the rest stay in `details.issues`. */
const MESSAGE_ISSUES = 3;

/**
 * A request body that failed its route schema (`Schema.parse(await c.req.json())`).
 * Paths are dotted (`items.0.amount`, empty for the body itself) so a client or an
 * agent can point at the field without knowing zod's issue shape.
 */
function invalidBody(err: ZodError): AppError {
  const issues = err.issues.map((i) => ({
    path: i.path.map(String).join('.'),
    code: i.code,
    message: i.message,
  }));
  const listed = issues.slice(0, MESSAGE_ISSUES).map((i) => (i.path ? `${i.path}: ${i.message}` : i.message));
  const more = issues.length > MESSAGE_ISSUES ? ` (+${issues.length - MESSAGE_ISSUES} more)` : '';
  return new AppError('bad_request', `invalid request body: ${listed.join('; ')}${more}`, { issues });
}

/**
 * `c.req.json()` rejects with a SyntaxError on a malformed body. Other code can
 * throw SyntaxError too, so re-parse the (cached) body text: only a body that
 * really is not JSON counts as the client's fault.
 */
async function isMalformedJsonBody(c: Context): Promise<boolean> {
  try {
    JSON.parse(await c.req.text());
    return false;
  } catch {
    return true;
  }
}

export async function errorMiddleware(err: Error, c: Context) {
  if (err instanceof ZodError) {
    err = invalidBody(err);
  } else if (err instanceof SyntaxError && (await isMalformedJsonBody(c))) {
    err = new AppError('bad_request', 'request body is not valid JSON');
  }
  if (err instanceof AppError) {
    const status = statusByKind[err.kind] ?? 500;
    return c.json({ error: { kind: err.kind, message: err.message, details: err.details } }, status as never);
  }
  console.error(err);
  return c.json({ error: { kind: 'internal', message: 'internal error' } }, 500);
}
