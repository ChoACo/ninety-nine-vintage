import { NextResponse } from "next/server";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";
import {
  ALLOWED_PRESIGN_IMAGE_TYPES,
  createR2PresignedPutUrl,
  MAX_PRESIGN_IMAGE_BYTES,
} from "@/lib/os-bridge/r2Presign";

interface FileMeta {
  filename?: string;
  content_type?: string;
  byte_size?: number;
}

const MIME_EXT_MAP: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/avif": ".avif",
};

export async function POST(request: Request) {
  const rawBody = await request.text();
  const auth = verifyOsBridgeRequest(rawBody, request.headers, {
    method: request.method,
    url: request.url,
  });
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  let body: { sku_code?: string; files?: FileMeta[] };
  try {
    body = JSON.parse(rawBody) as { sku_code?: string; files?: FileMeta[] };
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const skuCode =
    String(body.sku_code ?? "sku")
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
    const contentType = String(f.content_type || "image/jpeg").trim().toLowerCase();
    if (!ALLOWED_PRESIGN_IMAGE_TYPES.has(contentType)) {
      return NextResponse.json(
        { ok: false, error: `unsupported_media_type:${contentType}` },
        { status: 400 },
      );
    }
    if (typeof f.byte_size === "number" && (f.byte_size <= 0 || f.byte_size > MAX_PRESIGN_IMAGE_BYTES)) {
      return NextResponse.json(
        { ok: false, error: "file_size_out_of_bounds" },
        { status: 413 },
      );
    }
    const baseStem = String(f.filename ?? `img_${i}`)
      .replace(/\.[^.]+$/u, "")
      .replace(/[^A-Za-z0-9_-]/gu, "_")
      .slice(0, 64) || `img_${i}`;
    const safeExt = MIME_EXT_MAP[contentType] ?? ".jpg";
    const key = `os-v3/${skuCode}/${stamp}_${i}_${baseStem}${safeExt}`;
    const slot = createR2PresignedPutUrl({
      key,
      contentType,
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
