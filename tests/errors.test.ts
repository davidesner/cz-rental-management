import { describe, it, expect } from 'vitest';
import { AppError } from '../core/errors.js';
import { Hono } from 'hono';
import { z } from 'zod';
import { errorMiddleware } from '../server/middleware/errors.js';

describe('error middleware', () => {
  const app = new Hono();
  app.onError(errorMiddleware);
  app.get('/not-found', () => { throw new AppError('not_found', 'no'); });
  app.get('/forbidden', () => { throw new AppError('forbidden', 'no'); });
  app.get('/conflict', () => { throw new AppError('conflict', 'no'); });
  app.get('/validation', () => { throw new AppError('validation', 'no', { field: 'x' }); });
  app.get('/unauth', () => { throw new AppError('unauthenticated', 'no'); });
  app.get('/boom', () => { throw new Error('boom'); });
  const Body = z.object({ amount: z.number().int().nonnegative(), items: z.array(z.object({ name: z.string() })) });
  app.post('/body', async (c) => c.json(Body.parse(await c.req.json())));
  app.post('/syntax-elsewhere', async (c) => {
    await c.req.json();
    JSON.parse('{not json'); // a server-side parse failure is not the client's fault
    return c.json({});
  });
  const post = (path: string, body: string) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

  it.each([
    ['/not-found', 404],
    ['/forbidden', 403],
    ['/conflict', 409],
    ['/validation', 422],
    ['/unauth', 401],
    ['/boom', 500],
  ])('maps %s to %i', async (path, status) => {
    const res = await app.request(path);
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body).toHaveProperty('error');
  });

  it('maps a body that fails its schema to 400 bad_request with per-field issues', async () => {
    const res = await post('/body', JSON.stringify({ amount: -1, items: [{ name: 1 }] }));
    expect(res.status).toBe(400);
    const { error } = await res.json() as any;
    expect(error.kind).toBe('bad_request');
    expect(error.message).toMatch(/^invalid request body: /);
    expect(error.message).toContain('amount');
    expect(error.message).toContain('items.0.name');
    expect(error.details.issues).toEqual([
      expect.objectContaining({ path: 'amount', code: 'too_small' }),
      expect.objectContaining({ path: 'items.0.name', code: 'invalid_type' }),
    ]);
  });

  it('maps a malformed JSON body to 400 bad_request', async () => {
    const res = await post('/body', '{"amount": ');
    expect(res.status).toBe(400);
    const { error } = await res.json() as any;
    expect(error).toMatchObject({ kind: 'bad_request', message: 'request body is not valid JSON' });
  });

  it('maps a missing body to 400 bad_request', async () => {
    const res = await post('/body', '');
    expect(res.status).toBe(400);
  });

  it('keeps a SyntaxError from elsewhere a 500 when the body itself is valid JSON', async () => {
    const res = await post('/syntax-elsewhere', '{}');
    expect(res.status).toBe(500);
    expect((await res.json() as any).error.kind).toBe('internal');
  });
});
