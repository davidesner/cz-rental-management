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

  async function setup() {
    const { db, client } = await freshDb();
    const app = makeApp(db);
    const { cookie } = await registerUser(app, 'a@b.cz', 'password123', 'A');
    const json = { 'content-type': 'application/json', cookie };
    await app.request('/api/organizations', { method: 'POST', headers: json, body: JSON.stringify({ name: 'O' }) });
    const newProperty = async (name: string) =>
      (await (await app.request('/api/properties', { method: 'POST', headers: json, body: JSON.stringify({ name }) })).json() as any).property;
    const addTariff = async (propertyId: string, validFrom: string) =>
      (await (await app.request(`/api/properties/${propertyId}/tariffs`, {
        method: 'POST', headers: json,
        body: JSON.stringify({ validFrom, totalSvjAdvance: 100000, deductibleAmount: 20000, documentRef: '/cesta/evidencni-list.pdf' }),
      })).json() as any).tariff;
    const patch = (propertyId: string, tariffId: string, body: unknown) =>
      app.request(`/api/properties/${propertyId}/tariffs/${tariffId}`, { method: 'PATCH', headers: json, body: JSON.stringify(body) });
    return { client, newProperty, addTariff, patch };
  }

  it('PATCH opraví řádek na místě, validFrom a validTo se nemění', async () => {
    const { client, newProperty, addTariff, patch } = await setup();
    const p = await newProperty('P');
    const first = await addTariff(p.id, '2024-01-01');
    await addTariff(p.id, '2025-01-01');

    const res = await patch(p.id, first.id, {
      documentRef: 'https://drive.google.com/file/d/<id>/view',
      totalSvjAdvance: 110000, deductibleNote: 'Fond oprav', validFrom: '2023-01-01',
    });
    expect(res.status).toBe(200);
    const { tariff } = await res.json() as any;
    expect(tariff).toMatchObject({
      id: first.id, validFrom: '2024-01-01', validTo: '2025-01-01',
      totalSvjAdvance: 110000, deductibleAmount: 20000, deductibleNote: 'Fond oprav',
      documentRef: 'https://drive.google.com/file/d/<id>/view',
    });

    const cleared = await (await patch(p.id, first.id, { documentRef: null })).json() as any;
    expect(cleared.tariff.documentRef).toBeNull();
    expect(cleared.tariff.totalSvjAdvance).toBe(110000);
    await client.close();
  });

  it('PATCH evidenčního listu jiné nemovitosti vrátí 404', async () => {
    const { client, newProperty, addTariff, patch } = await setup();
    const a = await newProperty('A');
    const b = await newProperty('B');
    const tariffOfB = await addTariff(b.id, '2024-01-01');
    const res = await patch(a.id, tariffOfB.id, { note: 'x' });
    expect(res.status).toBe(404);
    await client.close();
  });

  it('PATCH odmítne zápornou částku a řádek nezmění', async () => {
    const { client, newProperty, addTariff, patch } = await setup();
    const p = await newProperty('P');
    const t = await addTariff(p.id, '2024-01-01');
    const res = await patch(p.id, t.id, { deductibleAmount: -1 });
    expect(res.status).toBe(400);
    expect((await res.json() as any).error).toMatchObject({ kind: 'bad_request', details: { issues: [expect.objectContaining({ path: 'deductibleAmount' })] } });
    const unchanged = await (await patch(p.id, t.id, {})).json() as any;
    expect(unchanged.tariff.deductibleAmount).toBe(20000);
    await client.close();
  });
});
