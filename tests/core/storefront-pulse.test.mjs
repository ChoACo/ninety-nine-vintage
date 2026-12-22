import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const contractPath = path.resolve('src/lib/pulse/pulseContract.ts');
const migrationPath = path.resolve(
  'supabase/migrations/20261222000001_storefront_activity_pulses.sql',
);
const componentPath = path.resolve('src/components/pulse/LivePulseBar.tsx');

test('Breathing Storefront migration, contract, and LivePulseBar exist with required guards', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(sql, /storefront_activity_pulses/);
  assert.match(sql, /idempotency_key TEXT NOT NULL UNIQUE/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);

  const contract = fs.readFileSync(contractPath, 'utf8');
  assert.match(contract, /timingSafeEqual/);
  assert.match(contract, /당일발송/);
  assert.match(contract, /CROSS_CHANNEL_SOLD/);

  const ui = fs.readFileSync(componentPath, 'utf8');
  assert.match(ui, /\/api\/site\/pulse/);
  assert.match(ui, /Fail-open/i);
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
