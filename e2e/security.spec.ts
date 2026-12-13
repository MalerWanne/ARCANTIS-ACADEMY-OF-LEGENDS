import { test, expect, request as pwRequest } from '@playwright/test';
import { apiSession, uniqueEmail, uniqueName, PASSWORD, APPEARANCE } from './helpers';

const BASE = 'http://127.0.0.1:5173';

test.describe('API-Sicherheit (gegen laufenden Server)', () => {
  test('Schreibzugriff ohne CSRF-Token wird abgelehnt', async ({ request }) => {
    const res = await request.post('/api/v1/auth/login', { data: { email: 'x@arcantis.test', password: 'egal egal egal' } });
    expect(res.status()).toBe(403);
    expect((await res.json()).error.code).toBe('csrf_invalid');
  });

  test('Fremde Herkunft wird abgelehnt, auch mit gültigem Token', async ({ request }) => {
    await request.get('/api/v1/auth/csrf');
    const token = (await request.storageState()).cookies.find((c) => c.name === 'arc_csrf')?.value ?? '';
    const res = await request.post('/api/v1/auth/login', {
      headers: { 'X-CSRF-Token': token, Origin: 'https://boese.example' },
      data: { email: 'x@arcantis.test', password: 'egal egal egal' },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).error.code).toBe('csrf_origin');
  });

  test('Ohne Anmeldung keine Charakterdaten', async ({ request }) => {
    const res = await request.get('/api/v1/characters');
    expect(res.status()).toBe(401);
  });

  test('IDOR: fremde Charaktere können weder gewählt noch gelöscht werden', async () => {
    const ctxA = await pwRequest.newContext({ baseURL: BASE });
    const ctxB = await pwRequest.newContext({ baseURL: BASE });
    const a = await apiSession(ctxA);
    const b = await apiSession(ctxB);

    expect((await a.post('/api/v1/auth/register', { email: uniqueEmail('a'), password: PASSWORD, acceptTerms: true })).status()).toBe(200);
    expect((await b.post('/api/v1/auth/register', { email: uniqueEmail('b'), password: PASSWORD, acceptTerms: true })).status()).toBe(200);

    const name = uniqueName('Idor');
    const created = await a.post('/api/v1/characters', { name, school: 'astral', appearance: APPEARANCE });
    expect(created.status()).toBe(201);
    const id: number = (await created.json()).data.character.id;

    const sel = await b.post(`/api/v1/characters/${id}/select`);
    expect(sel.status()).toBe(404);
    const del = await b.post(`/api/v1/characters/${id}/delete`, { confirmName: name });
    expect(del.status()).toBe(404);

    // Der Besitzer sieht seinen Charakter weiterhin
    const list = await (await a.get('/api/v1/characters')).json();
    expect(list.data.characters.map((c: { id: number }) => c.id)).toContain(id);

    // Manipulierte Erscheinung wird serverseitig abgelehnt
    const bad = await a.post('/api/v1/characters', { name: uniqueName('Hack'), school: 'astral', appearance: { ...APPEARANCE, hair: '<script>' } });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.code).toBe('validation');

    await ctxA.dispose();
    await ctxB.dispose();
  });
});
