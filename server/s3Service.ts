import crypto from 'node:crypto';
import net from 'node:net';

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface AwsS3Config {
  region: string;
  bucket: string;
  endpoint: string;
  forcePathStyle: boolean;
  cloudFrontDomain: string;
  hasRealCloudFront: boolean;
}

export interface S3UploadResult {
  ok: boolean;
  status: number;
  key: string;
  bucket: string;
  region: string;
  etag?: string;
  message?: string;
}

export interface S3PresignedUploadResult {
  uploadUrl: string;
  method: 'PUT';
  key: string;
  contentType: string;
  expiresSec: number;
  requiredHeaders: Record<string, string>;
}

export interface S3BucketProbeResult {
  ok: boolean;
  status: number;
  message?: string;
}

export interface S3ObjectHeadResult {
  exists: boolean;
  status: number;
  contentLength?: number;
  contentType?: string;
}

const DEFAULT_AWS_REGION = 'us-east-2';
const DEFAULT_AWS_BUCKET = 'lumina-media-prod';

function awsEncodeRfc3986(input: string): string {
  return encodeURIComponent(input).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function getAwsSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service = 's3'
): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function isBlockedEndpointHost(host: string): boolean {
  const lower = host.trim().toLowerCase();
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  const bare = lower.replace(/^\[|\]$/g, '');
  if (net.isIPv4(bare)) {
    const parts = bare.split('.').map(Number);
    if (parts.length !== 4 || parts.some(Number.isNaN)) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(bare)) {
    if (bare === '::1' || bare === '::') return true;
    if (bare.startsWith('fe80:') || bare.startsWith('fc') || bare.startsWith('fd')) return true;
    return false;
  }
  return false;
}

export function sanitizeAwsRegion(raw?: string, fallback = DEFAULT_AWS_REGION): string {
  const clean = String(raw || '')
    .trim()
    .toLowerCase();
  if (
    clean === 'auto' ||
    clean === 'wnam' ||
    clean === 'enam' ||
    clean === 'weur' ||
    clean === 'eeur' ||
    clean === 'apac' ||
    /^[a-z]{2}(-[a-z0-9]+)+-\d+$/.test(clean)
  ) {
    return clean;
  }
  return fallback;
}

export function sanitizeS3Bucket(raw?: string, fallback = DEFAULT_AWS_BUCKET): string {
  const clean = String(raw || '')
    .trim()
    .toLowerCase();
  if (
    clean.length >= 3 &&
    clean.length <= 63 &&
    /^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(clean) &&
    !clean.includes('..')
  ) {
    return clean;
  }
  return fallback;
}

export function sanitizeS3Endpoint(raw?: string, fallback = ''): string {
  const clean = String(raw || '').trim();
  if (!clean) return fallback;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') {
      return fallback;
    }
    if (isBlockedEndpointHost(parsed.hostname)) {
      return fallback;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return fallback;
  }
}

export function sanitizeCloudFrontDomain(raw?: string): string {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (
    clean &&
    clean.length <= 160 &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean) &&
    !clean.includes('..')
  ) {
    return clean;
  }
  return '';
}

export function encodeS3ObjectKey(key: string): string {
  const cleanSegments = key
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..');
  return cleanSegments.map(awsEncodeRfc3986).join('/');
}

export function isSafeS3ObjectKey(key: string): boolean {
  const clean = String(key || '').trim();
  if (!clean || clean.startsWith('/') || clean.includes('..') || clean.includes('\\')) {
    return false;
  }
  return /^[a-zA-Z0-9/_.-]{4,240}$/.test(clean);
}

export function buildReelObjectKey(
  ext: string,
  kind: 'video' | 'image' | 'audio' | 'file' = 'video'
): string {
  const safeExt =
    ext
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 8) ||
    (kind === 'video' ? 'mp4' : kind === 'audio' ? 'weba' : kind === 'file' ? 'bin' : 'jpg');
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const uniqueId = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const folder = kind === 'video' ? 'reels' : 'media';
  return `${folder}/${ym}/${uniqueId}.${safeExt}`;
}

/**
 * Reads S3-compatible / AWS credentials exclusively from server-side environment variables.
 */
export function getAwsCredentialsFromEnv(): AwsCredentials | null {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  const sessionToken = process.env.AWS_SESSION_TOKEN?.trim() || undefined;
  if (!accessKeyId || !secretAccessKey) return null;
  return { accessKeyId, secretAccessKey, sessionToken };
}

/**
 * Resolves non-secret S3 & CloudFront target parameters (supporting both Amazon S3
 * virtual-hosted endpoints and S3-compatible path-style endpoints such as Supabase Storage S3).
 */
export function resolveAwsS3Config(overrides?: {
  region?: string;
  bucket?: string;
  endpoint?: string;
  cloudFrontDomain?: string;
  cloudFrontEnabled?: boolean;
}): AwsS3Config {
  const region = sanitizeAwsRegion(
    process.env.AWS_REGION?.trim() || overrides?.region,
    DEFAULT_AWS_REGION
  );
  const bucket = sanitizeS3Bucket(
    process.env.AWS_S3_BUCKET?.trim() || overrides?.bucket,
    DEFAULT_AWS_BUCKET
  );
  const endpoint = sanitizeS3Endpoint(
    process.env.AWS_S3_ENDPOINT?.trim() || overrides?.endpoint,
    ''
  );
  const cloudFrontDomain = sanitizeCloudFrontDomain(
    process.env.AWS_CLOUDFRONT_DOMAIN?.trim() || overrides?.cloudFrontDomain
  );
  const cloudFrontEnabled =
    overrides?.cloudFrontEnabled ?? Boolean(process.env.AWS_CLOUDFRONT_DOMAIN?.trim());
  const hasRealCloudFront =
    cloudFrontEnabled &&
    Boolean(cloudFrontDomain) &&
    (Boolean(process.env.AWS_CLOUDFRONT_DOMAIN?.trim()) ||
      cloudFrontDomain !== 'cdn.lumina.social');

  return {
    region,
    bucket,
    endpoint,
    forcePathStyle: Boolean(endpoint),
    cloudFrontDomain,
    hasRealCloudFront,
  };
}

export function isAwsS3Configured(): boolean {
  return Boolean(getAwsCredentialsFromEnv());
}

function buildS3Target(
  config: AwsS3Config,
  objectKey?: string
): { origin: string; host: string; canonicalUri: string } {
  const cleanBucket = sanitizeS3Bucket(config.bucket);
  const cleanRegion = sanitizeAwsRegion(config.region);

  if (config.endpoint) {
    const parsed = new URL(config.endpoint);
    const basePath = parsed.pathname.replace(/\/+$/, '');
    const bucketSeg = awsEncodeRfc3986(cleanBucket);
    const canonicalUri = objectKey
      ? `${basePath}/${bucketSeg}/${encodeS3ObjectKey(objectKey)}`
      : `${basePath}/${bucketSeg}`;
    return {
      origin: parsed.origin,
      host: parsed.host,
      canonicalUri,
    };
  }

  const host = `${cleanBucket}.s3.${cleanRegion}.amazonaws.com`;
  return {
    origin: `https://${host}`,
    host,
    canonicalUri: objectKey ? `/${encodeS3ObjectKey(objectKey)}` : '/',
  };
}

function signS3RequestHeaders(params: {
  method: 'PUT' | 'HEAD' | 'DELETE' | 'GET';
  host: string;
  canonicalUri: string;
  canonicalQuery?: string;
  region: string;
  payloadHash: string;
  credentials: AwsCredentials;
  extraHeaders?: Record<string, string>;
}): Record<string, string> {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const canonicalHeadersList: [string, string][] = [
    ['host', params.host],
    ['x-amz-content-sha256', params.payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (params.credentials.sessionToken) {
    canonicalHeadersList.push(['x-amz-security-token', params.credentials.sessionToken]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = canonicalHeadersList.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(';');
  const canonicalRequest = [
    params.method,
    params.canonicalUri,
    params.canonicalQuery || '',
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = getAwsSigningKey(
    params.credentials.secretAccessKey,
    dateStamp,
    params.region,
    's3'
  );
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const headers: Record<string, string> = {
    ...(params.extraHeaders || {}),
    'x-amz-content-sha256': params.payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (params.credentials.sessionToken) {
    headers['x-amz-security-token'] = params.credentials.sessionToken;
  }
  return headers;
}

/**
 * Uploads a Reel video (or media buffer) directly to S3 / Supabase Storage S3 using SigV4.
 */
export async function uploadReelToS3(params: {
  key: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string;
  config?: AwsS3Config;
}): Promise<S3UploadResult> {
  if (!isSafeS3ObjectKey(params.key)) {
    throw new Error('Chave S3 inválida para upload.');
  }
  const credentials = getAwsCredentialsFromEnv();
  if (!credentials) {
    throw new Error('Credenciais S3 não configuradas nas variáveis de ambiente.');
  }
  const cfg = params.config || resolveAwsS3Config();
  const target = buildS3Target(cfg, params.key);
  const payloadHash = sha256Hex(params.body);

  const headers = signS3RequestHeaders({
    method: 'PUT',
    host: target.host,
    canonicalUri: target.canonicalUri,
    region: cfg.region,
    payloadHash,
    credentials,
    extraHeaders: {
      'Content-Type': params.contentType,
      'Content-Length': String(params.body.length),
      'Cache-Control': params.cacheControl || 'public, max-age=31536000, immutable',
    },
  });

  const resp = await fetch(`${target.origin}${target.canonicalUri}`, {
    method: 'PUT',
    headers,
    body: new Uint8Array(params.body),
    signal: AbortSignal.timeout(45_000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    return {
      ok: false,
      status: resp.status,
      key: params.key,
      bucket: cfg.bucket,
      region: cfg.region,
      message: errText.slice(0, 240) || `HTTP ${resp.status}`,
    };
  }

  return {
    ok: true,
    status: resp.status,
    key: params.key,
    bucket: cfg.bucket,
    region: cfg.region,
    etag: resp.headers.get('etag')?.replace(/"/g, '') || undefined,
  };
}

/**
 * Generates an AWS Signature Version 4 pre-signed GET URL for streaming
 * S3 / Supabase Storage S3 media objects (supports HTTP Range seeking).
 */
export function getSignedReelDownloadUrl(params: {
  key: string;
  expiresSec?: number;
  responseContentType?: string;
  config?: AwsS3Config;
}): string {
  if (!isSafeS3ObjectKey(params.key)) {
    throw new Error('Chave S3 inválida para geração de URL assinada.');
  }
  const credentials = getAwsCredentialsFromEnv();
  if (!credentials) {
    throw new Error('Credenciais S3 não configuradas nas variáveis de ambiente.');
  }
  const cfg = params.config || resolveAwsS3Config();
  const expiresSec = Math.min(604800, Math.max(60, Math.round(params.expiresSec ?? 3600)));
  const target = buildS3Target(cfg, params.key);
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;

  const queryEntries: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${credentials.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSec)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  if (params.responseContentType) {
    queryEntries.push(['response-content-type', params.responseContentType]);
  }
  if (credentials.sessionToken) {
    queryEntries.push(['X-Amz-Security-Token', credentials.sessionToken]);
  }
  queryEntries.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalQuery = queryEntries
    .map(([k, v]) => `${awsEncodeRfc3986(k)}=${awsEncodeRfc3986(v)}`)
    .join('&');
  const canonicalRequest = [
    'GET',
    target.canonicalUri,
    canonicalQuery,
    `host:${target.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const signingKey = getAwsSigningKey(credentials.secretAccessKey, dateStamp, cfg.region, 's3');
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  return `${target.origin}${target.canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/**
 * Generates an AWS Signature Version 4 pre-signed PUT URL so authorized
 * requests can upload media directly to S3 / Supabase Storage S3.
 */
export function getSignedReelUploadUrl(params: {
  key: string;
  contentType: string;
  expiresSec?: number;
  config?: AwsS3Config;
}): S3PresignedUploadResult {
  if (!isSafeS3ObjectKey(params.key)) {
    throw new Error('Chave S3 inválida para geração de URL de upload.');
  }
  const credentials = getAwsCredentialsFromEnv();
  if (!credentials) {
    throw new Error('Credenciais S3 não configuradas nas variáveis de ambiente.');
  }
  const cfg = params.config || resolveAwsS3Config();
  const expiresSec = Math.min(900, Math.max(60, Math.round(params.expiresSec ?? 300)));
  const cleanContentType = params.contentType.split(';')[0].trim().toLowerCase();
  const target = buildS3Target(cfg, params.key);
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;

  const queryEntries: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${credentials.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSec)],
    ['X-Amz-SignedHeaders', 'content-type;host'],
  ];
  if (credentials.sessionToken) {
    queryEntries.push(['X-Amz-Security-Token', credentials.sessionToken]);
  }
  queryEntries.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalQuery = queryEntries
    .map(([k, v]) => `${awsEncodeRfc3986(k)}=${awsEncodeRfc3986(v)}`)
    .join('&');
  const canonicalHeaders = `content-type:${cleanContentType}\nhost:${target.host}\n`;
  const canonicalRequest = [
    'PUT',
    target.canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    'content-type;host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const signingKey = getAwsSigningKey(credentials.secretAccessKey, dateStamp, cfg.region, 's3');
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  return {
    uploadUrl: `${target.origin}${target.canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    method: 'PUT',
    key: params.key,
    contentType: cleanContentType,
    expiresSec,
    requiredHeaders: {
      'Content-Type': cleanContentType,
    },
  };
}

/**
 * Resolves the canonical playback URL stored with the media item (CloudFront CDN if configured,
 * or our same-origin signed-URL redirect endpoint for private/S3-compatible buckets).
 */
export function resolveReelPlaybackUrl(key: string, config: AwsS3Config): string {
  if (!isSafeS3ObjectKey(key)) {
    throw new Error('Chave S3 inválida.');
  }
  if (config.hasRealCloudFront && config.cloudFrontDomain) {
    return `https://${config.cloudFrontDomain}/${encodeS3ObjectKey(key)}`;
  }
  return `/api/media/s3/${key}`;
}

export async function deleteReelFromS3(params: {
  key: string;
  config?: AwsS3Config;
}): Promise<{ ok: boolean; status: number }> {
  if (!isSafeS3ObjectKey(params.key)) {
    throw new Error('Chave S3 inválida.');
  }
  const credentials = getAwsCredentialsFromEnv();
  if (!credentials) {
    throw new Error('Credenciais S3 não configuradas nas variáveis de ambiente.');
  }
  const cfg = params.config || resolveAwsS3Config();
  const target = buildS3Target(cfg, params.key);
  const headers = signS3RequestHeaders({
    method: 'DELETE',
    host: target.host,
    canonicalUri: target.canonicalUri,
    region: cfg.region,
    payloadHash: sha256Hex(''),
    credentials,
  });

  const resp = await fetch(`${target.origin}${target.canonicalUri}`, {
    method: 'DELETE',
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  return { ok: resp.ok, status: resp.status };
}

export async function headS3Object(params: {
  key: string;
  config?: AwsS3Config;
}): Promise<S3ObjectHeadResult> {
  if (!isSafeS3ObjectKey(params.key)) {
    throw new Error('Chave S3 inválida.');
  }
  const credentials = getAwsCredentialsFromEnv();
  if (!credentials) {
    throw new Error('Credenciais S3 não configuradas nas variáveis de ambiente.');
  }
  const cfg = params.config || resolveAwsS3Config();
  const target = buildS3Target(cfg, params.key);
  const headers = signS3RequestHeaders({
    method: 'HEAD',
    host: target.host,
    canonicalUri: target.canonicalUri,
    region: cfg.region,
    payloadHash: sha256Hex(''),
    credentials,
  });

  const resp = await fetch(`${target.origin}${target.canonicalUri}`, {
    method: 'HEAD',
    headers,
    signal: AbortSignal.timeout(8_000),
  });
  const lenRaw = resp.headers.get('content-length');
  return {
    exists: resp.ok,
    status: resp.status,
    contentLength: lenRaw ? Number.parseInt(lenRaw, 10) : undefined,
    contentType: resp.headers.get('content-type') || undefined,
  };
}

function extractS3XmlMessage(xml: string): string | undefined {
  const m = xml.match(/<Message>([^<]{1,240})<\/Message>/i);
  return m?.[1]?.trim() || undefined;
}

export async function headS3Bucket(config?: AwsS3Config): Promise<S3BucketProbeResult> {
  const credentials = getAwsCredentialsFromEnv();
  if (!credentials) {
    return { ok: false, status: 401 };
  }
  const cfg = config || resolveAwsS3Config();
  const target = buildS3Target(cfg);
  const headHeaders = signS3RequestHeaders({
    method: 'HEAD',
    host: target.host,
    canonicalUri: target.canonicalUri,
    region: cfg.region,
    payloadHash: sha256Hex(''),
    credentials,
  });

  const headResp = await fetch(`${target.origin}${target.canonicalUri}`, {
    method: 'HEAD',
    headers: headHeaders,
    signal: AbortSignal.timeout(8_000),
  });

  if (headResp.ok) {
    return { ok: true, status: headResp.status };
  }

  // Some S3-compatible gateways (or path-style proxies) reject HEAD /:bucket or prefer ListObjectsV2
  if (cfg.endpoint && (headResp.status === 400 || headResp.status === 405)) {
    const canonicalQuery = 'list-type=2&max-keys=1';
    const listHeaders = signS3RequestHeaders({
      method: 'GET',
      host: target.host,
      canonicalUri: target.canonicalUri,
      canonicalQuery,
      region: cfg.region,
      payloadHash: sha256Hex(''),
      credentials,
    });
    const listResp = await fetch(`${target.origin}${target.canonicalUri}?${canonicalQuery}`, {
      method: 'GET',
      headers: listHeaders,
      signal: AbortSignal.timeout(8_000),
    });
    const listBody = !listResp.ok ? await listResp.text().catch(() => '') : '';
    return {
      ok: listResp.ok,
      status: listResp.status,
      message: extractS3XmlMessage(listBody),
    };
  }

  const errBody = await headResp.text().catch(() => '');
  return {
    ok: false,
    status: headResp.status,
    message: extractS3XmlMessage(errBody),
  };
}
