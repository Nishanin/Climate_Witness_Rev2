import { describe, it, expect, vi } from 'vitest';
// @ts-expect-error Cloudflare Pages Function JS module has no TypeScript declaration file
import { resolveAllowedApiOrigin, proxyApiRequest } from '../../functions/api/[[path]].js';

const TEST_API_ORIGIN = 'https://climora-staging-api.onrender.com';

describe('Cloudflare Pages API Proxy Function (/api/*)', () => {
  it('validates API_ORIGIN and rejects non-HTTPS, localhost, private IP, and path-bearing origins', () => {
    expect(resolveAllowedApiOrigin(TEST_API_ORIGIN)).toBe(TEST_API_ORIGIN);

    const invalidOrigins = [
      '',
      'not-a-url',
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
      expect(() => resolveAllowedApiOrigin(origin)).toThrow();
    }
  });

  it('forwards GET requests with query parameters and strips client Host header', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    const req = new Request('https://climora.pages.dev/api/v1/observations?limit=20&studyAreaId=PMC_Pune', {
      method: 'GET',
      headers: {
        Host: 'evil.attacker.example',
        Accept: 'application/json',
        Cookie: 'climora_session=sess-tok'
      }
    });

    const res = await proxyApiRequest(req, { API_ORIGIN: TEST_API_ORIGIN }, fetchMock);
    expect(res.status).toBe(200);

    const [forwardedUrl, forwardedInit] = fetchMock.mock.calls[0];
    expect(forwardedUrl).toBe(`${TEST_API_ORIGIN}/api/v1/observations?limit=20&studyAreaId=PMC_Pune`);
    expect(forwardedInit?.method).toBe('GET');
    expect(forwardedInit?.body).toBeUndefined();

    const forwardedHeaders = forwardedInit?.headers as Headers;
    expect(forwardedHeaders.has('host')).toBe(false);
    expect(forwardedHeaders.get('cookie')).toBe('climora_session=sess-tok');
    expect(forwardedHeaders.get('accept')).toBe('application/json');
  });

  it('forwards POST JSON, PATCH, and DELETE requests with cookies, CSRF headers, and Set-Cookie preservation', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      headers.append('Set-Cookie', 'climora_session=tok123; Path=/api/v1; HttpOnly; Secure; SameSite=Lax');
      headers.append('Set-Cookie', 'climora_hint=1; Path=/; Secure');
      return new Response(JSON.stringify({ status: 'success' }), { status: 201, headers });
    });

    const postReq = new Request('https://climora.pages.dev/api/v1/observations?source=web', {
      method: 'POST',
      headers: {
        Host: 'climora.pages.dev',
        Origin: 'https://climora.pages.dev',
        Referer: 'https://climora.pages.dev/report',
        Cookie: 'climora_session=existing',
        'X-CSRF-Token': 'csrf_abc',
        'X-Session-ID': 'sess_123',
        'Idempotency-Key': 'idem_456',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ observationType: 'flood_report', description: 'Water on road' })
    });

    const postRes = await proxyApiRequest(postReq, { API_ORIGIN: TEST_API_ORIGIN }, fetchMock);
    expect(postRes.status).toBe(201);

    const [postUrl, postInit] = fetchMock.mock.calls[0];
    expect(postUrl).toBe(`${TEST_API_ORIGIN}/api/v1/observations?source=web`);
    expect(postInit?.method).toBe('POST');

    const forwardedHeaders = postInit?.headers as Headers;
    expect(forwardedHeaders.has('host')).toBe(false);
    expect(forwardedHeaders.get('origin')).toBe('https://climora.pages.dev');
    expect(forwardedHeaders.get('referer')).toBe('https://climora.pages.dev/report');
    expect(forwardedHeaders.get('cookie')).toBe('climora_session=existing');
    expect(forwardedHeaders.get('x-csrf-token')).toBe('csrf_abc');
    expect(forwardedHeaders.get('x-session-id')).toBe('sess_123');
    expect(forwardedHeaders.get('idempotency-key')).toBe('idem_456');

    const setCookies: string[] = typeof postRes.headers.getSetCookie === 'function'
      ? postRes.headers.getSetCookie()
      : [postRes.headers.get('set-cookie') || ''];
    expect(setCookies.some((c: string) => c.includes('climora_session=tok123'))).toBe(true);
    expect(setCookies.some((c: string) => c.includes('climora_hint=1'))).toBe(true);

    const patchReq = new Request('https://climora.pages.dev/api/v1/observations/101', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: 'climora_session=tok123', 'X-CSRF-Token': 'csrf_abc' },
      body: JSON.stringify({ description: 'Updated note' })
    });
    const patchRes = await proxyApiRequest(patchReq, { API_ORIGIN: TEST_API_ORIGIN }, fetchMock);
    expect(patchRes.status).toBe(201);
    expect(fetchMock.mock.calls[1][1]?.method).toBe('PATCH');

    const deleteReq = new Request('https://climora.pages.dev/api/v1/observations/101', {
      method: 'DELETE',
      headers: { Cookie: 'climora_session=tok123', 'X-CSRF-Token': 'csrf_abc' }
    });
    const deleteRes = await proxyApiRequest(deleteReq, { API_ORIGIN: TEST_API_ORIGIN }, fetchMock);
    expect(deleteRes.status).toBe(201);
    expect(fetchMock.mock.calls[2][1]?.method).toBe('DELETE');
  });

  it('returns 500 on missing or invalid API_ORIGIN and 502 when upstream fetch fails', async () => {
    const req = new Request('https://climora.pages.dev/api/v1/health');

    const missingRes = await proxyApiRequest(req, {});
    expect(missingRes.status).toBe(500);
    expect((await missingRes.json()).code).toBe('PROXY_MISCONFIGURED');

    const invalidRes = await proxyApiRequest(req, { API_ORIGIN: 'http://127.0.0.1:3001' });
    expect(invalidRes.status).toBe(500);
    expect((await invalidRes.json()).code).toBe('PROXY_MISCONFIGURED');

    const failingFetch = vi.fn(async () => {
      throw new Error('network down');
    });
    const badGatewayRes = await proxyApiRequest(req, { API_ORIGIN: TEST_API_ORIGIN }, failingFetch);
    expect(badGatewayRes.status).toBe(502);
    expect((await badGatewayRes.json()).code).toBe('UPSTREAM_UNAVAILABLE');
  });
});
