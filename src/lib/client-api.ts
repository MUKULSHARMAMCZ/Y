'use client';

export function getCsrfCookie(): string {
  if (typeof document === 'undefined') return '';
  const pairs = document.cookie.split(';');
  for (const part of pairs) {
    const [k, ...rest] = part.trim().split('=');
    if (k === 'projecty_csrf') {
      return decodeURIComponent(rest.join('='));
    }
  }
  return '';
}

export async function apiFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = getCsrfCookie();
    if (csrf) headers.set('X-CSRF-Token', csrf);
    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
  }

  try {
    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'same-origin',
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { error: text || 'Unexpected server response.' };
    }
    return {
      ok: res.ok,
      status: res.status,
      data: parsed as T & { error?: string },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: { error: 'Network error. Check your connection and try again.' } as T & {
        error?: string;
      },
    };
  }
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 45) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d`;
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}
