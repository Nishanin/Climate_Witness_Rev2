/**
 * Cloudflare Pages Function — Same-Origin API Proxy (/api/* -> Render Backend)
 *
 * Preserves method, query string, request body, session cookies, Origin/Referer,
 * and CSRF/Idempotency headers without hardcoding backend URLs or logging secrets.
 */

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length'
]);

function isPrivateOrLoopbackHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '::') {
    return true;
  }

  // IPv4 literal checks (loopback, unspecified, RFC1918, link-local/metadata, CGNAT)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  // IPv6 ULA (fc00::/7), link-local (fe80::/10), and IPv4-mapped loopback/private
  if (host.includes(':')) {
    if (host.startsWith('::ffff:')) {
      return isPrivateOrLoopbackHost(host.slice('::ffff:'.length));
    }
    const firstHextet = parseInt(host.split(':')[0] || '0', 16);
    if (!Number.isNaN(firstHextet)) {
      if ((firstHextet & 0xfe00) === 0xfc00) return true;
      if ((firstHextet & 0xffc0) === 0xfe80) return true;
    }
  }

  return false;
}

/**
 * Validates and normalizes the configured BACKEND_ORIGIN.
 *
 * @param {string | undefined} rawOrigin
 * @returns {string}
 */
export function resolveAllowedBackendOrigin(rawOrigin) {
  const trimmed = String(rawOrigin || '').trim();
  if (!trimmed) {
    throw new Error('BACKEND_ORIGIN is not configured.');
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('BACKEND_ORIGIN is not a valid URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('BACKEND_ORIGIN must use HTTPS.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('BACKEND_ORIGIN must be a pure origin without path, query, fragment, or credentials.');
  }
  if (trimmed !== parsed.origin) {
    throw new Error('BACKEND_ORIGIN must not include trailing slashes or default port overrides.');
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error('BACKEND_ORIGIN must target a public remote host.');
  }

  return parsed.origin;
}

function jsonError(status, code, message) {
  return new Response(JSON.stringify({ status: 'error', code, message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

/**
 * Proxies an incoming /api/* request to the validated BACKEND_ORIGIN.
 *
 * @param {Request} request
 * @param {Record<string, unknown>} env
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Response>}
 */
export async function proxyApiRequest(request, env, fetchImpl = fetch) {
  let backendOrigin;
  try {
    backendOrigin = resolveAllowedBackendOrigin(env?.BACKEND_ORIGIN);
  } catch {
    return jsonError(500, 'PROXY_MISCONFIGURED', 'API proxy backend origin is not validly configured.');
  }

  const incomingUrl = new URL(request.url);
  if (incomingUrl.pathname !== '/api' && !incomingUrl.pathname.startsWith('/api/')) {
    return jsonError(404, 'NOT_FOUND', 'Unsupported proxy path.');
  }

  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, backendOrigin);
  if (targetUrl.origin !== backendOrigin) {
    return jsonError(400, 'INVALID_PROXY_TARGET', 'Invalid target URL.');
  }

  const outboundHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      outboundHeaders.append(key, value);
    }
  }

  const method = request.method.toUpperCase();
  const init = {
    method,
    headers: outboundHeaders,
    redirect: 'manual'
  };

  if (method !== 'GET' && method !== 'HEAD') {
    init.body = request.body;
    if (typeof ReadableStream !== 'undefined' && request.body instanceof ReadableStream) {
      init.duplex = 'half';
    }
  }

  let upstreamResponse;
  try {
    upstreamResponse = await fetchImpl(targetUrl.toString(), init);
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE', 'Backend service temporarily unavailable.');
  }

  const responseHeaders = new Headers();
  for (const [key, value] of upstreamResponse.headers.entries()) {
    const lower = key.toLowerCase();
    if (!HOP_BY_HOP_HEADERS.has(lower) && lower !== 'set-cookie') {
      responseHeaders.append(key, value);
    }
  }

  if (typeof upstreamResponse.headers.getSetCookie === 'function') {
    for (const cookie of upstreamResponse.headers.getSetCookie()) {
      responseHeaders.append('Set-Cookie', cookie);
    }
  } else if (upstreamResponse.headers.has('set-cookie')) {
    responseHeaders.append('Set-Cookie', upstreamResponse.headers.get('set-cookie'));
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders
  });
}

export async function onRequest(context) {
  return proxyApiRequest(context.request, context.env);
}
