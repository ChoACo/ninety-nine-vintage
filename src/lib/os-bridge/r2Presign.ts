import crypto from "node:crypto";

export interface PresignedPutSlot {
  key: string;
  upload_url: string;
  public_url: string;
  content_type: string;
  expires_in: number;
}

function encodeRfc3986(input: string): string {
  return encodeURIComponent(input).replace(
    /[!'()*]/gu,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function createR2PresignedPutUrl(params: {
  key: string;
  contentType: string;
  expiresInSec?: number;
}): PresignedPutSlot | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim() || "";
  const bucket = process.env.R2_BUCKET_NAME?.trim() || "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
  const publicDomain = (process.env.R2_PUBLIC_URL_DOMAIN?.trim() || "").replace(/^https?:\/\//u, "").replace(/\/+$/u, "");

  if (!accountId || !bucket || !accessKeyId || !secretAccessKey || !publicDomain) {
    return null;
  }

  const expiresIn = Math.max(60, Math.min(3600, params.expiresInSec ?? 600));
  const cleanKey = params.key.replace(/^\/+/u, "");
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const now = new Date();
  const datetime = now.toISOString().replace(/[:-]|\.\d{3}/gu, "");
  const date = datetime.slice(0, 8);
  const credentialScope = `${date}/auto/s3/aws4_request`;

  const queryParams: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", datetime],
    ["X-Amz-Expires", String(expiresIn)],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .sort()
    .join("&");

  const canonicalUri = `/${bucket}/${cleanKey.split("/").map(encodeRfc3986).join("/")}`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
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
    public_url: `https://${publicDomain}/${cleanKey}`,
    content_type: params.contentType || "image/jpeg",
    expires_in: expiresIn,
  };
}
