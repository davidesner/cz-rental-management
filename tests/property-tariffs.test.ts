import { describe, it, expect } from 'vitest';
import { freshDb } from './helpers/db.js';
import { makeApp } from './helpers/app.js';
import { registerUser } from './helpers/fixtures.js';

describe('property tariffs (SCD2)', () => {
  it('temporal tariff sequence', async () => {
    const { db, client } = await freshDb();
    const app = makeApp(db);
    const { cookie } = await registerUser(app, 'a@b.cz', 'password123', 'A');
    await app.request('/api/organizations', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'O' }) });
    const p = (await (await app.request('/api/properties', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'KP' }) })).json() as any).property;

    await app.request(`/api/properties/${p.id}/tariffs`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        validFrom: '2023-11-01',
        totalSvjAdvance: 888400, deductibleAmount: 187800,
        deductibleNote: 'Fond oprav 1424 + Odměny výbor 110 + Pojištění 85 + Správa 213 + Ostatní režie 46',
      }),
    });
    await app.request(`/api/properties/${p.id}/tariffs`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        validFrom: '2026-11-01',
        totalSvjAdvance: 920000, deductibleAmount: 195000,
      }),
    });
    const list = await app.request(`/api/properties/${p.id}/tariffs`, { headers: { cookie } });
    const rows = (await list.json() as any).tariffs;
    expect(rows).toHaveLength(2);
    expect(rows[0].validTo).toBe('2026-11-01');
    expect(rows[0].deductibleAmount).toBe(187800);
    expect(rows[1].validTo).toBeNull();
    await client.close();
  });

  it('neplatné tělo vrátí 400 s popisem a nic nezapíše', async () => {
    const { db, client } = await freshDb();
    const app = makeApp(db);
    const { cookie } = await registerUser(app, 'a@b.cz', 'password123', 'A');
    await app.request('/api/organizations', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'O' }) });
    const p = (await (await app.request('/api/properties', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'KP' }) })).json() as any).property;

    const negative = await app.request(`/api/properties/${p.id}/tariffs`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ validFrom: '2024-01-01', totalSvjAdvance: 100000, deductibleAmount: -1 }),
    });
    expect(negative.status).toBe(400);
    const err = (await negative.json() as any).error;
    expect(err.kind).toBe('bad_request');
    expect(err.message).toContain('deductibleAmount');
    expect(err.details.issues).toEqual([
      expect.objectContaining({ path: 'deductibleAmount', code: 'too_small' }),
    ]);

    const malformed = await app.request(`/api/properties/${p.id}/tariffs`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie },
      body: '{"validFrom": ',
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json() as any).error.kind).toBe('bad_request');

    const list = await app.request(`/api/properties/${p.id}/tariffs`, { headers: { cookie } });
    expect((await list.json() as any).tariffs).toHaveLength(0);
    await client.close();
  });
});
