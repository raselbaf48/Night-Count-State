import { MasterAuthConfig } from '../types/nightCount';

const MASTER_AUTH_KEY = 'night_count_master_auth';
const MASTER_SESSION_KEY = 'night_count_master_session';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function generateSaltHex(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

async function derivePinHashHex(pin: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const subtle = typeof window !== 'undefined' ? window.crypto?.subtle : undefined;

  if (subtle) {
    const keyMaterial = await subtle.importKey(
      'raw',
      encoder.encode(pin),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const saltBytes = hexToBytes(saltHex);
    const saltCopy = new Uint8Array(saltBytes.length);
    saltCopy.set(saltBytes);
    const bits = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltCopy,
        iterations: 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return bytesToHex(new Uint8Array(bits));
  }

  // Deterministic fallback only if Web Crypto Subtle is unavailable in an insecure context
  const input = `${saltHex}:${pin}`;
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  ).padEnd(64, '0');
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function createMasterAuthConfig(
  userId: string,
  pin: string
): Promise<MasterAuthConfig> {
  const cleanId = userId.trim().slice(0, 40);
  const cleanPin = pin.trim();
  const pinSalt = generateSaltHex(16);
  const pinHash = await derivePinHashHex(cleanPin, pinSalt);
  return {
    userId: cleanId,
    pinSalt,
    pinHash,
    updatedAtIso: new Date().toISOString(),
  };
}

export async function verifyMasterCredentials(
  config: MasterAuthConfig | null | undefined,
  candidateUserId: string,
  candidatePin: string
): Promise<boolean> {
  if (!config || !config.userId || !config.pinSalt || !config.pinHash) {
    return false;
  }
  const cleanId = candidateUserId.trim().toLowerCase();
  const storedId = config.userId.trim().toLowerCase();
  if (!cleanId || cleanId !== storedId) {
    return false;
  }
  const cleanPin = candidatePin.trim();
  if (!cleanPin) return false;
  const computedHash = await derivePinHashHex(cleanPin, config.pinSalt);
  return constantTimeHexEqual(computedHash.toLowerCase(), config.pinHash.toLowerCase());
}

export function sanitizeMasterAuthConfig(raw: unknown): MasterAuthConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<MasterAuthConfig>;
  const userId = typeof obj.userId === 'string' ? obj.userId.trim().slice(0, 40) : '';
  const pinSalt = typeof obj.pinSalt === 'string' ? obj.pinSalt.trim().slice(0, 64) : '';
  const pinHash = typeof obj.pinHash === 'string' ? obj.pinHash.trim().slice(0, 64) : '';
  const updatedAtIso =
    typeof obj.updatedAtIso === 'string' ? obj.updatedAtIso.trim().slice(0, 50) : '';
  if (userId.length < 3 || pinSalt.length < 16 || pinHash.length !== 64) {
    return null;
  }
  return { userId, pinSalt, pinHash, updatedAtIso };
}

export function loadMasterAuthConfig(): MasterAuthConfig | null {
  try {
    const raw = localStorage.getItem(MASTER_AUTH_KEY);
    if (!raw) return null;
    return sanitizeMasterAuthConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveMasterAuthConfig(config: MasterAuthConfig): MasterAuthConfig | null {
  const clean = sanitizeMasterAuthConfig(config);
  if (!clean) return null;
  try {
    localStorage.setItem(MASTER_AUTH_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
  return clean;
}

export function loadMasterSession(): boolean {
  try {
    return sessionStorage.getItem(MASTER_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMasterSession(active: boolean): void {
  try {
    if (active) {
      sessionStorage.setItem(MASTER_SESSION_KEY, '1');
      sessionStorage.removeItem('night_count_guest_session');
    } else {
      sessionStorage.removeItem(MASTER_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearMasterSession(): void {
  try {
    sessionStorage.removeItem(MASTER_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}
