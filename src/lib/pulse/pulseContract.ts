import crypto from 'node:crypto';

export const ALLOWED_PULSE_EVENT_TYPES = [
  'CROSS_CHANNEL_SOLD',
  'NEW_DROP_BATCH',
  'PRICE_DROP',
  'WAREHOUSE_DISPATCH',
  'SHIPMENT_PULSE',
] as const;

export type PulseEventType = (typeof ALLOWED_PULSE_EVENT_TYPES)[number];

export interface IncomingPulsePayload {
  idempotency_key: string;
  event_type: PulseEventType;
  channel_label: string;
  title: string;
  brand?: string | null;
  thumbnail_url?: string | null;
  price_krw?: number | null;
  discount_pct?: number | null;
  product_id?: string | null;
}

const FORBIDDEN_PHRASES = [
  '당일발송',
  '당일 발송',
  '당일출고',
  '당일 출고',
  '오늘출발',
  '오늘 출발',
  '4시 전 결제',
  '오후 4시 전',
];

export function verifyPulseSignature(
  rawBody: string,
  signatureHex: string | null,
  secret: string,
): boolean {
  if (!signatureHex || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHex.trim().toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const PII_PATTERNS = [
  /\b01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}\b/gu,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu,
  /\b\d{3,6}-\d{2,6}-\d{4,8}\b/gu,
];

export function sanitizePulseTitle(raw: string): string {
  let cleaned = String(raw ?? '').trim();
  for (const phrase of FORBIDDEN_PHRASES) {
    cleaned = cleaned.split(phrase).join('');
  }
  for (const piiRx of PII_PATTERNS) {
    cleaned = cleaned.replace(piiRx, '[보호됨]');
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, 160);
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text || text.length > 500) return null;
  try {
    const parsed = new URL(text);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function validateIncomingPulse(raw: unknown): IncomingPulsePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const key = String(obj.idempotency_key ?? '').trim();
  const eventType = String(obj.event_type ?? '').trim() as PulseEventType;
  const channel = String(obj.channel_label ?? '').trim().slice(0, 40);
  const title = sanitizePulseTitle(String(obj.title ?? ''));

  if (key.length < 4 || key.length > 128) return null;
  if (!ALLOWED_PULSE_EVENT_TYPES.includes(eventType)) return null;
  if (!channel || !title) return null;

  return {
    idempotency_key: key,
    event_type: eventType,
    channel_label: channel,
    title,
    brand: obj.brand ? String(obj.brand).trim().slice(0, 80) : null,
    thumbnail_url: sanitizeHttpsUrl(obj.thumbnail_url),
    price_krw: typeof obj.price_krw === 'number' && obj.price_krw >= 0 ? Math.round(obj.price_krw) : null,
    discount_pct:
      typeof obj.discount_pct === 'number' && obj.discount_pct >= 0 && obj.discount_pct <= 95
        ? Math.round(obj.discount_pct)
        : null,
    product_id: obj.product_id ? String(obj.product_id).trim().slice(0, 128) : null,
  };
}
