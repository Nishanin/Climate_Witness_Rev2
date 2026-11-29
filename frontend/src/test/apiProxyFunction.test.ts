import { describe, it, expect, vi } from 'vitest';
// @ts-expect-error Cloudflare Pages Function JS module has no TypeScript declaration file
import { resolveAllowedBackendOrigin, proxyApiRequest } from '../../functions/api/[[path]].js';

describe('Cloudflare Pages API Proxy Function (/api/*)', () => {
  it('validates BACKEND_ORIGIN and rejects non-HTTPS, localhost, private IP, and path-bearing origins', () => {
    expect(resolveAllowedBackendOrigin('https://climora-staging-api.onrender.com')).toBe(
      'https://climora-staging-api.onrender.com'
    );

    const invalidOrigins = [
      '',
      'http://climora-staging-api.onrender.com',
      'https://localhost:3001',
      'https://127.0.0.1:3001',
      'https://169.254.169.254',
      'https://10.0.0.5',
      'https://user:pass@climora-staging-api.onrender.com',
      'https://climora-staging-api.onrender.com/api',
      'https://climora-staging-api.onrender.com/'
    ];

    for (const origin of invalidOrigins) {
      expect(() => resolveAllowedBackendOrigin(origin)).toThrow();
    }
  });

  it('forwards method, query string, body, session cookies, CSRF headers, and Set-Cookie responses', async () => {
    const fetchMock = vi.fn(async (_url, _init) => {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      headers.append('Set-Cookie', 'cw_reporter_session=tok123; Path=/api/v1; HttpOnly; Secure; SameSite=Lax');
      return new Response(JSON.stringify({ status: 'success' }), { status: 201, headers });
    });

    const req = new Request('https://climora.pages.dev/api/v1/observations?source=web', {
      method: 'POST',
      headers: {
        Host: 'climora.pages.dev',
        Origin: 'https://climora.pages.dev',
        Referer: 'https://climora.pages.dev/report',
        Cookie: 'cw_reporter_session=existing',
        'X-CSRF-Token': 'csrf_abc',
        'X-Session-ID': 'sess_123',
        'Idempotency-Key': 'idem_456',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ observationType: 'flood', description: 'Water on road' })
    });

    const res = await proxyApiRequest(
      req,
      { BACKEND_ORIGIN: 'https://climora-staging-api.onrender.com' },
      fetchMock
    );

    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [forwardedUrl, forwardedInit] = fetchMock.mock.calls[0];
    expect(forwardedUrl).toBe('https://climora-staging-api.onrender.com/api/v1/observations?source=web');
    expect(forwardedInit.method).toBe('POST');

    const forwardedHeaders = forwardedInit.headers as Headers;
    expect(forwardedHeaders.has('host')).toBe(false);
    expect(forwardedHeaders.get('origin')).toBe('https://climora.pages.dev');
    expect(forwardedHeaders.get('referer')).toBe('https://climora.pages.dev/report');
    expect(forwardedHeaders.get('cookie')).toBe('cw_reporter_session=existing');
    expect(forwardedHeaders.get('x-csrf-token')).toBe('csrf_abc');
    expect(forwardedHeaders.get('x-session-id')).toBe('sess_123');
    expect(forwardedHeaders.get('idempotency-key')).toBe('idem_456');

    expect(res.headers.get('set-cookie')).toContain('cw_reporter_session=tok123');
  });

  it('returns 500 on misconfigured BACKEND_ORIGIN and 502 when upstream fetch fails', async () => {
    const req = new Request('https://climora.pages.dev/api/v1/health');
    const misconfiguredRes = await proxyApiRequest(req, {});
    expect(misconfiguredRes.status).toBe(500);

    const failingFetch = vi.fn(async () => {
      throw new Error('network down');
    });
    const badGatewayRes = await proxyApiRequest(
      req,
      { BACKEND_ORIGIN: 'https://climora-staging-api.onrender.com' },
      failingFetch
    );
    expect(badGatewayRes.status).toBe(502);
    const body = await badGatewayRes.json();
    expect(body.code).toBe('UPSTREAM_UNAVAILABLE');
  });
});
