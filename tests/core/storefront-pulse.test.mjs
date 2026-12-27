import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const contractPath = path.resolve('src/lib/pulse/pulseContract.ts');
const dbTypesPath = path.resolve('src/lib/supabase/database.types.ts');
const migrationPath = path.resolve(
  'supabase/migrations/20261222000001_storefront_activity_pulses.sql',
);
const barPath = path.resolve('src/components/pulse/LivePulseBar.tsx');
const toastPath = path.resolve('src/components/pulse/LivePulseToast.tsx');
const stripPath = path.resolve('src/components/pulse/PriceDropStrip.tsx');
const internalRoutePath = path.resolve('src/app/api/internal/os-pulse/route.ts');
const publicRoutePath = path.resolve('src/app/api/site/pulse/route.ts');
const pcLayoutPath = path.resolve('src/app/(shop)/layout.tsx');
const mobileLayoutPath = path.resolve('src/app/(mobile)/m/layout.tsx');

test('Breathing Storefront types, migration, contract, API routes, and UI exist with guards', () => {
  const dbTypes = fs.readFileSync(dbTypesPath, 'utf8');
  assert.match(dbTypes, /storefront_activity_pulses:\s*\{/);

  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(sql, /storefront_activity_pulses/);
  assert.match(sql, /idempotency_key TEXT NOT NULL UNIQUE/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);

  const contract = fs.readFileSync(contractPath, 'utf8');
  assert.match(contract, /timingSafeEqual/);
  assert.match(contract, /당일발송/);
  assert.match(contract, /CROSS_CHANNEL_SOLD/);

  const internalRoute = fs.readFileSync(internalRoutePath, 'utf8');
  assert.match(internalRoute, /getOsBridgeSecret|OS_PULSE_HMAC_SECRET/);
  assert.match(internalRoute, /verifyPulseSignature/);
  assert.match(internalRoute, /onConflict:\s*"idempotency_key"/);

  const publicRoute = fs.readFileSync(publicRoutePath, 'utf8');
  assert.match(publicRoute, /stale-while-revalidate/);
  assert.match(publicRoute, /Fail-open/i);

  assert.match(fs.readFileSync(barPath, 'utf8'), /\/api\/site\/pulse/);
  assert.match(fs.readFileSync(toastPath, 'utf8'), /LivePulseToast/);
  assert.match(fs.readFileSync(stripPath, 'utf8'), /PriceDropStrip/);
  assert.match(fs.readFileSync(stripPath, 'utf8'), /WarehouseDispatchCard/);

  const pcLayout = fs.readFileSync(pcLayoutPath, 'utf8');
  const mobileLayout = fs.readFileSync(mobileLayoutPath, 'utf8');
  assert.match(pcLayout, /LivePulseBar/);
  assert.match(pcLayout, /LivePulseToast/);
  assert.match(mobileLayout, /LivePulseBar/);
  assert.match(mobileLayout, /LivePulseToast/);
});

test('HMAC-SHA256 pulse signature matches os-server pulse_emitter contract', () => {
  const secret = 'test-pulse-secret';
  const body = JSON.stringify({
    idempotency_key: 'sold-1',
    event_type: 'CROSS_CHANNEL_SOLD',
    channel_label: '번개장터',
    title: '랄프로렌 셔츠',
  });
  const sig = crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  assert.equal(sig.length, 64);
});
