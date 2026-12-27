import crypto from "node:crypto";

export const ALLOWED_PRESIGN_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

export const MAX_PRESIGN_IMAGE_BYTES = 15 * 1024 * 1024;

export interface PresignedPutSlot {
  key: string;
  upload_url: string;
  public_url: string;
  content_type: string;
  expires_in: number;
}

export function encodeRfc3986(input: string): string {
  return encodeURIComponent(input).replace(
    /[!'()*]/gu,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function readR2BucketName(): string {
  return (
    process.env.R2_BUCKET_NAME?.trim() ||
    process.env.MULTICLOUD_R2_BUCKET?.trim() ||
    process.env.MULTICLOUD_PRODUCT_IMAGE_BUCKET?.trim() ||
    ""
  );
}

export function readR2PublicDomain(): string {
  const raw =
    process.env.R2_PUBLIC_DOMAIN?.trim() ||
    process.env.NEXT_PUBLIC_R2_PUBLIC_URL?.trim() ||
    process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() ||
    process.env.R2_PUBLIC_BASE_URL?.trim() ||
    process.env.R2_PUBLIC_URL_DOMAIN?.trim() ||
    "";
  if (!raw) return "";
  try {
    const parsed = raw.includes("://") ? new URL(raw) : new URL(`https://${raw}`);
    return parsed.host;
  } catch {
    return raw.replace(/^https?:\/\//u, "").replace(/\/.*$/u, "");
  }
}

export function createR2PresignedPutUrl(params: {
  key: string;
  contentType: string;
  expiresInSec?: number;
}): PresignedPutSlot | null {
  const normalizedType = params.contentType.trim().toLowerCase();
  if (!ALLOWED_PRESIGN_IMAGE_TYPES.has(normalizedType)) {
    throw new Error(`unsupported_content_type:${normalizedType}`);
  }

  const accountId = process.env.R2_ACCOUNT_ID?.trim() || "";
  const bucket = readR2BucketName();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
  const publicDomain = readR2PublicDomain();

  if (!accountId || !bucket || !accessKeyId || !secretAccessKey || !publicDomain) {
    return null;
  }

  const expiresIn = Math.max(60, Math.min(3600, params.expiresInSec ?? 600));
  const cleanKey = params.key.replace(/^\/+/u, "");
  const encodedKey = cleanKey.split("/").map(encodeRfc3986).join("/");
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const now = new Date();
  const datetime = now.toISOString().replace(/[:-]|\.\d{3}/gu, "");
  const date = datetime.slice(0, 8);
  const credentialScope = `${date}/auto/s3/aws4_request`;

  // Bind content-type into SignedHeaders so callers cannot upload text/html or image/svg+xml (Stored XSS)
  const signedHeaders = "content-type;host";
  const queryParams: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", datetime],
    ["X-Amz-Expires", String(expiresIn)],
    ["X-Amz-SignedHeaders", signedHeaders],
  ];
  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .sort()
    .join("&");

  const canonicalUri = `/${encodeRfc3986(bucket)}/${encodedKey}`;
  const canonicalHeaders = `content-type:${normalizedType}\nhost:${host}\n`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const hash = (data: string) => crypto.createHash("sha256").update(data, "utf8").digest("hex");
  const hmac = (key: crypto.BinaryLike, data: string) =>
    crypto.createHmac("sha256", key).update(data, "utf8").digest();

  const stringToSign = `AWS4-HMAC-SHA256\n${datetime}\n${credentialScope}\n${hash(canonicalRequest)}`;
  const kDate = hmac(`AWS4${secretAccessKey}`, date);
  const kRegion = hmac(kDate, "auto");
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  return {
    key: cleanKey,
    upload_url: `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    public_url: `https://${publicDomain}/${encodedKey}`,
    content_type: normalizedType,
    expires_in: expiresIn,
  };
}
