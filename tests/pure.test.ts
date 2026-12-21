// Pruebas de funciones puras. Ejecutar: node --experimental-strip-types --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNetworkError } from '../src/lib/netError.ts';
import { distanceMeters } from '../src/lib/geo.ts';

test('sin señal = reintentar', () => {
  assert.equal(isNetworkError({ message: 'TypeError: Network request failed', code: '' }), true);
  assert.equal(isNetworkError({ message: 'TypeError: Failed to fetch' }), true);
  assert.equal(isNetworkError(new Error('Load failed')), true);
});
test('sesión caducada o servidor caído = reintentar', () => {
  assert.equal(isNetworkError({ code: 'PGRST301', message: 'JWT expired' }), true);
  assert.equal(isNetworkError({ message: 'x', status: 503 }), true);
});
test('rechazo del servidor = no reintentar', () => {
  assert.equal(isNetworkError({ code: '42501', message: 'new row violates row-level security policy' }), false);
  assert.equal(isNetworkError({ code: '23514', message: 'check constraint' }), false);
  assert.equal(isNetworkError(null), false);
});
test('distancia Bogotá–Medellín ~ 240 km', () => {
  const d = distanceMeters(4.711, -74.0721, 6.2442, -75.5812);
  assert.ok(d > 230_000 && d < 250_000, String(d));
});
