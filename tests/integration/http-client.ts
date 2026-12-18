import assert from 'node:assert/strict';
import crypto from 'node:crypto';

export const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

export class TestHttpClient {
  cookies = new Map<string, string>();
  ip: string;
  userAgent: string;

  constructor(ip: string, userAgent: string) {
    this.ip = ip;
    this.userAgent = userAgent;
  }

  private cookieHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  private storeSetCookies(res: Response): void {
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    for (const raw of rawList) {
      const first = raw.split(';')[0];
      const eqIdx = first.indexOf('=');
      if (eqIdx === -1) continue;
      const name = first.slice(0, eqIdx).trim();
      const val = first.slice(eqIdx + 1).trim();
      if (!val || raw.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  async request(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      formData?: FormData;
      skipCsrf?: boolean;
      customCsrf?: string;
      customOrigin?: string;
      skipCookies?: boolean;
    } = {}
  ): Promise<{ status: number; json: Record<string, unknown>; headers: Headers; elapsedMs: number }> {
    const method = options.method || 'GET';
    const headers: Record<string, string> = {
      'User-Agent': this.userAgent,
      'X-Forwarded-For': this.ip,
      Origin: options.customOrigin ?? BASE_URL,
    };

    if (!options.skipCookies) {
      const ch = this.cookieHeader();
      if (ch) headers['Cookie'] = ch;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      if (options.customCsrf !== undefined) {
        headers['X-CSRF-Token'] = options.customCsrf;
      } else if (!options.skipCsrf) {
        const csrf = this.cookies.get('projecty_csrf');
        if (csrf) headers['X-CSRF-Token'] = csrf;
      }
    }

    let body: BodyInit | undefined;
    if (options.formData) {
      body = options.formData;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    const start = performance.now();
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body,
      redirect: 'manual',
    });
    const elapsedMs = performance.now() - start;
    this.storeSetCookies(res);

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = { rawText: text };
    }
    return { status: res.status, json, headers: res.headers, elapsedMs };
  }
}

export function randomSuffix(): string {
  return crypto.randomBytes(4).toString('hex');
}

export function randomTestIp(): string {
  const octet = () => 1 + Math.floor(Math.random() * 254);
  return `10.${octet()}.${octet()}.${octet()}`;
}

export function newTestEmail(): string {
  return `user_${randomSuffix()}@example.test`;
}

export const TEST_PASSWORD = 'correct horse battery 42';

export async function registerUser(
  client: TestHttpClient,
  username: string,
  displayName: string,
  email = newTestEmail(),
  password = TEST_PASSWORD
): Promise<{ username: string; email: string; password: string; userId: string }> {
  const regRes = await client.request('/api/auth/register', {
    method: 'POST',
    body: { email, password, username, displayName, ageConfirmed: true },
  });
  assert.equal(regRes.status, 201, `Registration failed: ${JSON.stringify(regRes.json)}`);

  const meRes = await client.request('/api/auth/me');
  assert.equal(meRes.json.authenticated, true);
  const user = meRes.json.user as Record<string, unknown>;
  assert.equal(user.username, username);
  return { username, email, password, userId: String(user.userId) };
}

export async function signIn(
  client: TestHttpClient,
  email: string,
  password: string
): Promise<{ status: number; json: Record<string, unknown>; headers: Headers; elapsedMs: number }> {
  return client.request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}