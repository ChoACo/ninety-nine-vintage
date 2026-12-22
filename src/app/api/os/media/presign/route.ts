import { NextResponse } from "next/server";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";
import { createR2PresignedPutUrl } from "@/lib/os-bridge/r2Presign";

interface FileMeta {
  filename?: string;
  content_type?: string;
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const auth = verifyOsBridgeRequest(rawBody, request.headers);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  let body: { sku_code?: string; files?: FileMeta[] };
  try {
    body = JSON.parse(rawBody) as { sku_code?: string; files?: FileMeta[] };
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const skuCode = String(body.sku_code ?? "sku")
    .replace(/[^A-Za-z0-9_-]/gu, "")
    .slice(0, 48) || "sku";
  const files = Array.isArray(body.files) ? body.files.slice(0, 15) : [];
  if (files.length === 0) {
    return NextResponse.json({ ok: false, error: "files_required" }, { status: 400 });
  }

  const stamp = Date.now();
  const uploads = [];
  for (let i = 0; i < files.length; i += 1) {
    const f = files[i] ?? {};
    const safeName = String(f.filename ?? `img_${i}.jpg`)
      .replace(/[^A-Za-z0-9._-]/gu, "_")
      .slice(0, 80);
    const key = `os-v3/${skuCode}/${stamp}_${i}_${safeName}`;
    const slot = createR2PresignedPutUrl({
      key,
      contentType: String(f.content_type || "image/jpeg"),
    });
    if (!slot) {
      return NextResponse.json(
        { ok: false, error: "r2_credentials_not_configured" },
        { status: 503 },
      );
    }
    uploads.push(slot);
  }

  return NextResponse.json({ ok: true, sku_code: skuCode, uploads });
}
