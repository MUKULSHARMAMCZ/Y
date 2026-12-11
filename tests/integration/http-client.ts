import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { base58Encode } from '../../src/lib/security/solana.ts';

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

export interface TestWallet {
  address: string;
  privateKey: crypto.KeyObject;
}

export function newTestWallet(): TestWallet {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { address: base58Encode(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)), privateKey };
}

// Performs the same challenge -> sign -> verify steps Phantom performs in the browser.
export async function walletSignIn(client: TestHttpClient, wallet: TestWallet) {
  const challenge = await client.request('/api/auth/wallet/challenge', {
    method: 'POST',
    body: { walletAddress: wallet.address },
  });
  assert.equal(challenge.status, 200, `Challenge failed: ${JSON.stringify(challenge.json)}`);
  const message = String(challenge.json.message);
  const signature = crypto.sign(null, Buffer.from(message, 'utf8'), wallet.privateKey).toString('base64');
  const verify = await client.request('/api/auth/wallet/verify', {
    method: 'POST',
    body: { challengeId: String(challenge.json.challengeId), signature },
  });
  return { ...verify, challengeId: String(challenge.json.challengeId), message, signature };
}

export async function registerWalletUser(
  client: TestHttpClient,
  username: string,
  displayName: string,
  wallet: TestWallet = newTestWallet()
): Promise<{ username: string; wallet: TestWallet; userId: string }> {
  const signIn = await walletSignIn(client, wallet);
  assert.equal(signIn.status, 200, `Wallet verify failed: ${JSON.stringify(signIn.json)}`);
  assert.equal(signIn.json.status, 'REGISTRATION_REQUIRED');

  const regRes = await client.request('/api/auth/wallet/register', {
    method: 'POST',
    body: {
      registrationToken: String(signIn.json.registrationToken),
      username,
      displayName,
      ageConfirmed: true,
    },
  });
  assert.equal(regRes.status, 201, `Registration failed: ${JSON.stringify(regRes.json)}`);

  const meRes = await client.request('/api/auth/me');
  const userObj = meRes.json.user as Record<string, unknown>;
  assert.equal(userObj.username, username);
  return { username, wallet, userId: String(userObj.userId) };
}
