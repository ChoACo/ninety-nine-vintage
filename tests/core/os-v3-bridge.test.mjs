import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

test("OS v3 bidirectional bridge endpoints and migration exist with security guards", () => {
  const requiredFiles = [
    "supabase/migrations/20261223050000_os_v3_commerce_bridge.sql",
    "src/lib/os-bridge/auth.ts",
    "src/lib/os-bridge/r2Presign.ts",
    "src/app/api/os/media/presign/route.ts",
    "src/app/api/os/products/route.ts",
    "src/app/api/os/products/[id]/price/route.ts",
    "src/app/api/os/products/[id]/hide/route.ts",
    "src/app/api/os/orders/sold/route.ts",
    "src/app/api/os/health/route.ts",
    "src/components/pulse/PulseFeedProvider.tsx",
  ];
  for (const rel of requiredFiles) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing required bridge file: ${rel}`);
  }

  const hideSrc = fs.readFileSync(
    path.join(ROOT, "src/app/api/os/products/[id]/hide/route.ts"),
    "utf8",
  );
  assert.doesNotMatch(hideSrc, /\.delete\(\)/u, "hide route must NEVER hard-delete products");
  assert.match(hideSrc, /cross_channel_sold_channel/u);

  const toastSrc = fs.readFileSync(
    path.join(ROOT, "src/components/pulse/LivePulseToast.tsx"),
    "utf8",
  );
  assert.match(toastSrc, /\/checkout/u, "LivePulseToast must suppress on /checkout");
  assert.match(toastSrc, /sessionStorage/u, "LivePulseToast must persist dismissal in sessionStorage");

  const sitePulseSrc = fs.readFileSync(
    path.join(ROOT, "src/app/api/site/pulse/route.ts"),
    "utf8",
  );
  assert.match(sitePulseSrc, /available_direct_buy_count/u);
  assert.match(sitePulseSrc, /count:\s*"exact"/u);
});
