import { ADMIN_EMAIL } from '../lib/firebase';

const STATIC_ADMIN_AUTH_KEY = 'lumina_static_admin_auth_v1';
const STATIC_SETUP_COMPLETED_KEY = 'lumina_setup_completed_v1';

interface StaticAdminAuthRecord {
  email: string;
  username?: string;
  salt: string;
  hash: string;
  createdAt: number;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function constantTimeHexEqual(aHex: string, bHex: string): boolean {
  const a = fromHex(aHex);
  const b = fromHex(bHex);
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function deriveAdminHash(
  passcode: string,
  saltHex: string,
  email: string = ADMIN_EMAIL
): Promise<string> {
  const enc = new TextEncoder();
  const normalizedEmail = email.trim().toLowerCase() || ADMIN_EMAIL.toLowerCase();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(`lumina-static-admin:${normalizedEmail}:${saltHex}`),
      iterations: 120_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return toHex(new Uint8Array(derivedBits));
}

export function readStaticAdminRecord(): StaticAdminAuthRecord | null {
  try {
    const raw = localStorage.getItem(STATIC_ADMIN_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StaticAdminAuthRecord>;
    if (
      parsed &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      typeof parsed.email === 'string' &&
      parsed.email.includes('@')
    ) {
      return {
        email: parsed.email.trim().toLowerCase(),
        username: typeof parsed.username === 'string' ? parsed.username.trim().toLowerCase() : undefined,
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: Number(parsed.createdAt) || Date.now(),
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function getConfiguredStaticAdminEmail(): string {
  return readStaticAdminRecord()?.email || ADMIN_EMAIL.toLowerCase();
}

export function hasStaticAdminPasscode(): boolean {
  return Boolean(readStaticAdminRecord());
}

export function hasCompletedStaticSetup(): boolean {
  if (hasStaticAdminPasscode()) return true;
  try {
    const raw = localStorage.getItem(STATIC_SETUP_COMPLETED_KEY);
    return Boolean(raw && raw !== 'false');
  } catch {
    return false;
  }
}

export function markStaticSetupCompleted(email?: string): void {
  try {
    localStorage.setItem(
      STATIC_SETUP_COMPLETED_KEY,
      JSON.stringify({
        completedAt: Date.now(),
        adminEmail: (email || ADMIN_EMAIL).trim().toLowerCase(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function claimOrUpdateStaticAdminPasscode(
  passcode: string,
  email: string = ADMIN_EMAIL,
  username?: string
): Promise<{ ok: boolean; error?: string }> {
  const clean = passcode.trim();
  const normalizedEmail = email.trim().toLowerCase() || ADMIN_EMAIL.toLowerCase();
  if (clean.length < 6) {
    return { ok: false, error: 'A senha administrativa deve ter pelo menos 6 caracteres.' };
  }
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = toHex(saltBytes);
  const hash = await deriveAdminHash(clean, salt, normalizedEmail);
  const record: StaticAdminAuthRecord = {
    email: normalizedEmail,
    ...(username ? { username: username.trim().toLowerCase().replace(/^@/, '') } : {}),
    salt,
    hash,
    createdAt: Date.now(),
  };
  try {
    localStorage.setItem(STATIC_ADMIN_AUTH_KEY, JSON.stringify(record));
    markStaticSetupCompleted(normalizedEmail);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Não foi possível salvar a senha administrativa neste navegador.' };
  }
}

export async function verifyStaticAdminPasscode(passcode: string): Promise<boolean> {
  const record = readStaticAdminRecord();
  if (!record) return false;
  const candidate = await deriveAdminHash(passcode.trim(), record.salt, record.email);
  return constantTimeHexEqual(candidate, record.hash);
}

export function clearStaticAdminPasscode(): void {
  try {
    localStorage.removeItem(STATIC_ADMIN_AUTH_KEY);
    localStorage.removeItem(STATIC_SETUP_COMPLETED_KEY);
  } catch {
    // Ignore storage removal errors
  }
}
