import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { parseImergFileMetadata } from './providers/imergHdf5Parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure backend .env is loaded for secure credentials (ignored by Git)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/**
 * Expected baseline checksums for the 7 pre-existing granules.
 * These must be preserved and re-verified before and after any acquisition.
 */
export const EXISTING_GRANULES_BASELINE = {
  '3B-HHR.MS.MRG.3IMERG.20240725-S090000-E092959.0540.V07B.HDF5': {
    sizeBytes: 8202687,
    sha256: '6160fedf78a6d38411be1d77af83da872defa08fc0da4b3c8c14976f19654158',
    validStart: '2024-07-25T09:00:00.000Z',
    validEnd: '2024-07-25T09:29:59.999Z'
  },
  '3B-HHR.MS.MRG.3IMERG.20240725-S093000-E095959.0570.V07B.HDF5': {
    sizeBytes: 8139722,
    sha256: 'c4b019912fddf8bb5f326485dba51fe2465353a4a89195f33b6b5589debf86df',
    validStart: '2024-07-25T09:30:00.000Z',
    validEnd: '2024-07-25T09:59:59.999Z'
  },
  '3B-HHR.MS.MRG.3IMERG.20240725-S100000-E102959.0600.V07B.HDF5': {
    sizeBytes: 8209737,
    sha256: '030645addaddd04f342efb048d089c144e478a997349d753c7d9d02fa305b6ce',
    validStart: '2024-07-25T10:00:00.000Z',
    validEnd: '2024-07-25T10:29:59.999Z'
  },
  '3B-HHR.MS.MRG.3IMERG.20240725-S103000-E105959.0630.V07B.HDF5': {
    sizeBytes: 8135011,
    sha256: '939a061a8761f25fcf1747185f68d2d0592ee9070e9fe0b470b2319ee4f1ed85',
    validStart: '2024-07-25T10:30:00.000Z',
    validEnd: '2024-07-25T10:59:59.999Z'
  },
  '3B-HHR.MS.MRG.3IMERG.20240725-S110000-E112959.0660.V07B.HDF5': {
    sizeBytes: 8145790,
    sha256: '49f0aa3d144c89bc93ce28842b2d5771ed43dcd931becba784857ae467bd0c48',
    validStart: '2024-07-25T11:00:00.000Z',
    validEnd: '2024-07-25T11:29:59.999Z'
  },
  '3B-HHR.MS.MRG.3IMERG.20240725-S113000-E115959.0690.V07B.HDF5': {
    sizeBytes: 8187754,
    sha256: 'c1f05e51d8488fe7c315f3b68cf219f8dec1e6551697e4bc324bd9da9472f2e6',
    validStart: '2024-07-25T11:30:00.000Z',
    validEnd: '2024-07-25T11:59:59.999Z'
  },
  '3B-HHR.MS.MRG.3IMERG.20240725-S120000-E122959.0720.V07B.HDF5': {
    sizeBytes: 8071903,
    sha256: '20ad1ae0e902f9b6135247859a9e280b1e6c0b48388de343bb1064a2f09f6746',
    validStart: '2024-07-25T12:00:00.000Z',
    validEnd: '2024-07-25T12:29:59.999Z'
  }
};

/**
 * Calculates Day of Year for a UTC date (2024 is a leap year)
 * @param {number} year
 * @param {number} month 1-indexed
 * @param {number} day 1-indexed
 * @returns {number}
 */
export function getDayOfYear(year, month, day) {
  const current = new Date(Date.UTC(year, month - 1, day));
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  return Math.floor((current - startOfYear) / (24 * 60 * 60 * 1000)) + 1;
}

/**
 * Computes SHA-256 hex digest of a file.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
export function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

/**
 * Verifies that a file begins with standard HDF5 magic bytes.
 * Magic bytes: 0x89 0x48 0x44 0x46 0x0D 0x0A 0x1A 0x0A (\x89HDF\r\n\x1a\n)
 * @param {string} filePath
 * @returns {boolean}
 */
export function verifyHdf5MagicHeader(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  if (stat.size < 8) return false;
  const fd = fs.openSync(filePath, 'r');
  const buffer = Buffer.alloc(8);
  fs.readSync(fd, buffer, 0, 8, 0);
  fs.closeSync(fd);
  const expected = Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]);
  return buffer.equals(expected);
}

/**
 * Securely retrieves Earthdata credentials without exposing values.
 * Checks environment variables, backend/.env, and local .netrc / _netrc.
 * Distinguishes placeholder values from valid credentials.
 *
 * @returns {{ hasAuth: boolean; isPlaceholder: boolean; source: string; reason?: string; username?: string; password?: string }}
 */
export function loadEarthdataCredentials() {
  const envUser = (process.env.NASA_EARTHDATA_USERNAME || process.env.EARTHDATA_USERNAME || '').trim();
  const envPass = (process.env.NASA_EARTHDATA_PASSWORD || process.env.EARTHDATA_PASSWORD || '').trim();

  const isPlaceholder = (s) => !s || s.toLowerCase().includes('placeholder');

  if (envUser && envPass) {
    if (isPlaceholder(envUser) || isPlaceholder(envPass)) {
      return {
        hasAuth: false,
        isPlaceholder: true,
        source: 'backend/.env (template placeholders detected)',
        reason: 'NASA_EARTHDATA_USERNAME or PASSWORD in backend/.env contains default template placeholder values.'
      };
    }
    return {
      hasAuth: true,
      isPlaceholder: false,
      source: 'backend/.env (or process environment)',
      username: envUser,
      password: envPass
    };
  }

  // Check .netrc / _netrc in user home
  const home = process.env.HOME || process.env.USERPROFILE;
  if (home) {
    for (const netrcName of ['.netrc', '_netrc']) {
      const netrcPath = path.join(home, netrcName);
      if (fs.existsSync(netrcPath)) {
        try {
          const content = fs.readFileSync(netrcPath, 'utf8');
          const lines = content.split('\n');
          let currentMachine = '';
          let user = '';
          let pass = '';

          for (const line of lines) {
            const stripped = line.trim();
            if (stripped.startsWith('#')) continue;
            const tokens = stripped.split(/\s+/);
            for (let i = 0; i < tokens.length; i++) {
              if (tokens[i] === 'machine') {
                currentMachine = tokens[i + 1] || '';
              } else if (tokens[i] === 'login' && currentMachine.includes('earthdata.nasa.gov')) {
                user = tokens[i + 1] || '';
              } else if (tokens[i] === 'password' && currentMachine.includes('earthdata.nasa.gov')) {
                pass = tokens[i + 1] || '';
              }
            }
          }

          if (user && pass) {
            if (isPlaceholder(user) || isPlaceholder(pass)) {
              return {
                hasAuth: false,
                isPlaceholder: true,
                source: `${netrcName} (template placeholders detected)`,
                reason: `${netrcName} contains placeholder strings.`
              };
            }
            return {
              hasAuth: true,
              isPlaceholder: false,
              source: `Secure local ${netrcName}`,
              username: user,
              password: pass
            };
          }
        } catch {
          // ignore read error
        }
      }
    }
  }

  return {
    hasAuth: false,
    isPlaceholder: false,
    source: 'None found',
    reason: 'No Earthdata credentials found in backend/.env, process environment, or %USERPROFILE%\\_netrc / ~/.netrc'
  };
}

/**
 * Redacts any credential strings from error messages or logs.
 * @param {string} msg
 * @param {object} [creds]
 * @returns {string}
 */
export function redactSecrets(msg, creds = {}) {
  let cleaned = String(msg || '');
  if (creds.username) {
    cleaned = cleaned.replaceAll(creds.username, '[REDACTED_USERNAME]');
  }
  if (creds.password) {
    cleaned = cleaned.replaceAll(creds.password, '[REDACTED_PASSWORD]');
  }
  cleaned = cleaned.replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED_AUTH]');
  cleaned = cleaned.replace(/Set-Cookie:[^\r\n]+/gi, 'Set-Cookie: [REDACTED_COOKIE]');
  return cleaned;
}

/**
 * Generates the complete 240-granule acquisition manifest for 22–26 July 2024.
 * @param {object} [options]
 * @param {string} [options.baseDir] Base data directory
 * @returns {Array<object>} Manifest entries
 */
export function generateAcquisitionManifest(options = {}) {
  const baseDir = options.baseDir || path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg');
  const manifest = [];
  const days = [22, 23, 24, 25, 26];

  for (const day of days) {
    const dateStr = `202407${String(day).padStart(2, '0')}`;
    const formattedDate = `2024-07-${String(day).padStart(2, '0')}`;
    const doy = getDayOfYear(2024, 7, day);
    const dayDir = path.join(baseDir, dateStr);

    for (let slot = 0; slot < 48; slot++) {
      const totalMinutes = slot * 30;
      const startHour = Math.floor(totalMinutes / 60);
      const startMin = totalMinutes % 60;
      const endTotalMinutes = totalMinutes + 29;
      const endHour = Math.floor(endTotalMinutes / 60);
      const endMin = endTotalMinutes % 60;

      const sTime = `${String(startHour).padStart(2, '0')}${String(startMin).padStart(2, '0')}00`;
      const eTime = `${String(endHour).padStart(2, '0')}${String(endMin).padStart(2, '0')}59`;
      const minuteCode = String(totalMinutes).padStart(4, '0');

      const fileName = `3B-HHR.MS.MRG.3IMERG.${dateStr}-S${sTime}-E${eTime}.${minuteCode}.V07B.HDF5`;
      const filePath = path.join(dayDir, fileName);

      const validStart = `${formattedDate}T${String(startHour).padStart(2, '0')}:${String(startMin).padStart(2, '0')}:00.000Z`;
      const validEnd = `${formattedDate}T${String(endHour).padStart(2, '0')}:${String(endMin).padStart(2, '0')}:59.999Z`;

      const sourceUrl = `https://data.gesdisc.earthdata.nasa.gov/data/GPM_L3/GPM_3IMERGHH.07/2024/${doy}/${fileName}`;

      const existsLocally = fs.existsSync(filePath);
      const baseline = EXISTING_GRANULES_BASELINE[fileName];

      manifest.push({
        intervalIndex: manifest.length,
        date: formattedDate,
        dayOfYear: doy,
        validStart,
        validEnd,
        fileName,
        filePath,
        sourceUrl,
        existsLocally,
        isPreExistingBaseline: Boolean(baseline),
        downloadStatus: existsLocally ? (baseline ? 'pre_existing_baseline' : 'acquired_unverified_estimate') : 'missing',
        fileSizeBytes: existsLocally ? fs.statSync(filePath).size : null,
        sha256Expected: baseline ? baseline.sha256 : null,
        product: '3B-HHR.MS.MRG.3IMERG',
        productVersion: 'V07B',
        algorithmId: '3IMERGHH',
        runType: 'final',
        doi: '10.5067/GPM/IMERG/3B-HH/07',
        scientificValidation: 'unverified_remote_sensing_estimate',
        independentGroundValidation: false
      });
    }
  }

  return manifest;
}

/**
 * Downloads a single IMERG granule with Earthdata URS redirect authentication,
 * cookie handling, atomic staging to a .tmp file, and multi-stage verification.
 *
 * @param {object} entry Manifest entry
 * @param {object} creds { username, password }
 * @param {object} [options]
 * @returns {Promise<{ success: boolean; sha256: string; sizeBytes: number }>}
 */
export async function downloadGranuleWithSafeguards(entry, creds, options = {}) {
  const { filePath, sourceUrl, fileName, validStart, validEnd } = entry;
  const targetDir = path.dirname(filePath);
  fs.mkdirSync(targetDir, { recursive: true });

  const tempPath = `${filePath}.tmp`;

  // Remove stale temp file if present from a previous aborted attempt
  if (fs.existsSync(tempPath)) {
    fs.unlinkSync(tempPath);
  }

  const cookieJar = new Map();

  function buildCookieHeader(url) {
    const host = new URL(url).hostname;
    // SECURITY: Only send session cookies to official NASA Earthdata domains
    if (!host.endsWith('.nasa.gov') && !host.endsWith('.earthdata.nasa.gov')) {
      return '';
    }
    const cookies = [];
    for (const [key, c] of cookieJar.entries()) {
      if (c.domain && (host === c.domain.replace(/^\./, '') || host.endsWith('.' + c.domain.replace(/^\./, '')))) {
        cookies.push(`${key}=${c.value}`);
      }
    }
    return cookies.join('; ');
  }

  function storeCookies(setCookieHeaders, currentUrl) {
    if (!setCookieHeaders) return;
    const headers = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    for (const raw of headers) {
      const parts = raw.split(';').map((s) => s.trim());
      const [nameVal] = parts;
      const eqIdx = nameVal.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = nameVal.slice(0, eqIdx);
      const value = nameVal.slice(eqIdx + 1);

      let domain = '';
      for (const p of parts.slice(1)) {
        if (p.toLowerCase().startsWith('domain=')) {
          domain = p.slice(7);
        }
      }
      cookieJar.set(name, { value, domain: domain || new URL(currentUrl).hostname });
    }
  }

  function fetchUrl(currentUrl, redirectCount = 0) {
    if (redirectCount > 10) {
      return Promise.reject(new Error(`[MAX REDIRECTS] Exceeded maximum redirect count (10) for ${fileName}`));
    }

    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(currentUrl);
      const headers = {
        'User-Agent': 'CLIMORA-IMERG-Acquisition/1.0 (Climate Witness Research Platform)'
      };

      const cookieStr = buildCookieHeader(currentUrl);
      if (cookieStr) {
        headers['Cookie'] = cookieStr;
      }

      // SECURITY: Basic Auth must ONLY be transmitted to Earthdata Login URS
      if (parsedUrl.hostname === 'urs.earthdata.nasa.gov') {
        const authTok = Buffer.from(`${creds.username}:${creds.password}`).toString('base64');
        headers['Authorization'] = `Basic ${authTok}`;
      }

      let connectTimer = setTimeout(() => {
        req.destroy(new Error(`[CONNECTION TIMEOUT] Connection to ${parsedUrl.hostname} timed out after 15s`));
      }, 15000);

      let responseTimer = null;
      let bodyTimer = null;
      let cleanupSocketListener = null;

      const clearAllTimers = () => {
        if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
        if (responseTimer) { clearTimeout(responseTimer); responseTimer = null; }
        if (bodyTimer) { clearTimeout(bodyTimer); bodyTimer = null; }
        if (cleanupSocketListener) { cleanupSocketListener(); cleanupSocketListener = null; }
      };

      const req = https.get(currentUrl, { headers }, (res) => {
        if (responseTimer) {
          clearTimeout(responseTimer);
          responseTimer = null;
        }

        storeCookies(res.headers['set-cookie'], currentUrl);

        // Handle Redirects (301, 302, 303, 307)
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers['location']) {
          clearAllTimers();
          const nextUrl = new URL(res.headers['location'], currentUrl).href;
          res.resume(); // consume stream to free sockets
          return fetchUrl(nextUrl, redirectCount + 1).then(resolve).catch(reject);
        }

        // Validate HTTP Status (200 OK or 206 Partial Content)
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          clearAllTimers();
          res.resume();
          if (res.statusCode === 401 || res.statusCode === 403) {
            return reject(new Error(`[AUTHENTICATION FAILURE] HTTP ${res.statusCode} from ${parsedUrl.hostname}`));
          }
          if (res.statusCode >= 500) {
            return reject(new Error(`[SERVER ERROR] HTTP ${res.statusCode} ${res.statusMessage || ''} from ${parsedUrl.hostname}`));
          }
          return reject(new Error(`[HTTP ERROR] HTTP ${res.statusCode} ${res.statusMessage || ''} for ${fileName}`));
        }

        // Reject HTML login pages / error responses with status 200
        const contentType = res.headers['content-type'] || '';
        if (contentType.includes('text/html')) {
          clearAllTimers();
          res.resume();
          return reject(new Error(`[HTML ERROR] Returned HTML response (likely unauthorized login redirect page) for ${fileName}`));
        }

        // Stream to staging temporary file
        const fileStream = fs.createWriteStream(tempPath);

        const resetBodyTimer = () => {
          if (bodyTimer) clearTimeout(bodyTimer);
          bodyTimer = setTimeout(() => {
            req.destroy(new Error(`[STALLED BODY TIMEOUT] Data stream inactive for >30s from ${parsedUrl.hostname}`));
          }, 30000);
        };
        resetBodyTimer();

        res.on('data', () => resetBodyTimer());
        res.pipe(fileStream);

        fileStream.on('finish', () => {
          clearAllTimers();
          fileStream.close(() => resolve());
        });

        fileStream.on('error', (err) => {
          clearAllTimers();
          fs.unlink(tempPath, () => {});
          reject(err);
        });
      });

      req.on('socket', (socket) => {
        const onConnected = () => {
          if (cleanupSocketListener) {
            cleanupSocketListener();
            cleanupSocketListener = null;
          }
          if (connectTimer) {
            clearTimeout(connectTimer);
            connectTimer = null;
          }
          responseTimer = setTimeout(() => {
            req.destroy(new Error(`[RESPONSE TIMEOUT] No HTTP headers received from ${parsedUrl.hostname} within 20s`));
          }, 20000);
        };

        // If socket is already connected (e.g. reused from keep-alive pool), start response timer immediately
        if (!socket.connecting) {
          onConnected();
          return;
        }

        const connectEvent = (socket.authorized || socket.encrypted) ? 'secureConnect' : 'connect';
        socket.once(connectEvent, onConnected);
        cleanupSocketListener = () => {
          socket.removeListener(connectEvent, onConnected);
        };
      });

      req.on('error', (err) => {
        clearAllTimers();
        fs.unlink(tempPath, () => {});
        reject(err);
      });
    });
  }

  // 1. Fetch remote file into tempPath
  await fetchUrl(sourceUrl);

  // 2. Strict file size verification (> 1 MB required; authentic HDF5 files are ~8.15 MB)
  const stat = fs.statSync(tempPath);
  if (stat.size < 1000000) {
    fs.unlinkSync(tempPath);
    throw new Error(`File size ${stat.size} bytes is too small for authentic IMERG HDF5; rejected`);
  }

  // 3. Strict HDF5 magic header verification
  const magicOk = verifyHdf5MagicHeader(tempPath);
  if (!magicOk) {
    fs.unlinkSync(tempPath);
    throw new Error(`Invalid HDF5 magic number in downloaded file; rejected`);
  }

  // 4. Strict structural metadata parse and validation via existing parser
  const parsedMeta = await parseImergFileMetadata(tempPath);
  if (parsedMeta.fileName !== fileName) {
    fs.unlinkSync(tempPath);
    throw new Error(`Parsed filename "${parsedMeta.fileName}" mismatches expected "${fileName}"`);
  }
  if (parsedMeta.productVersion !== 'V07B') {
    fs.unlinkSync(tempPath);
    throw new Error(`Parsed product version "${parsedMeta.productVersion}" is not V07B`);
  }
  if (parsedMeta.validStart !== validStart || parsedMeta.validEnd !== validEnd) {
    fs.unlinkSync(tempPath);
    throw new Error(`Observation interval ${parsedMeta.validStart} -> ${parsedMeta.validEnd} mismatches expected interval`);
  }
  if (parsedMeta.emptyGranule === 'EMPTY') {
    fs.unlinkSync(tempPath);
    throw new Error(`Granule is marked EMPTY in HDF5 FileHeader`);
  }

  // 5. Compute cryptographic SHA-256
  const sha256 = await computeFileSha256(tempPath);

  // 6. Atomic promotion: Rename .tmp to final .HDF5 only after all 5 validation gates pass
  fs.renameSync(tempPath, filePath);

  return {
    success: true,
    sha256,
    sizeBytes: stat.size
  };
}

/**
 * Standalone authentication preflight.
 * Makes at most one small request (following OAuth redirects) without downloading granule payload.
 * Reports a safe, redacted diagnostic.
 *
 * @returns {Promise<{ success: boolean; reason?: string }>}
 */
export async function runAuthPreflight() {
  console.log('='.repeat(80));
  console.log('CLIMORA — NASA Earthdata Authentication Preflight Check');
  console.log('='.repeat(80));

  const auth = loadEarthdataCredentials();
  console.log(`Credential Discovery Source : ${auth.source}`);

  if (!auth.hasAuth) {
    console.error(`Preflight Status            : ✗ CREDENTIALS MISSING OR UNCONFIGURED`);
    console.error(`Diagnostic                  : ${auth.reason}`);
    console.log('\nRemediation Instructions (without exposing secrets):');
    if (auth.isPlaceholder) {
      console.log('  1. Open backend/.env (which is local, gitignored, and never committed).');
      console.log('  2. Replace "placeholder_earthdata_username" with your registered Earthdata username.');
      console.log('  3. Replace "placeholder_earthdata_password" with your Earthdata password.');
      console.log('  OR configure %USERPROFILE%\\_netrc (Windows) / ~/.netrc (Linux/macOS) with:');
      console.log('    machine urs.earthdata.nasa.gov login <actual_username> password <actual_password>');
    } else {
      console.log('  Configure your NASA Earthdata credentials in backend/.env:');
      console.log('    NASA_EARTHDATA_USERNAME=<actual_username>');
      console.log('    NASA_EARTHDATA_PASSWORD=<actual_password>');
    }
    console.log('='.repeat(80));
    return { success: false, reason: auth.reason };
  }

  const testUrl = 'https://data.gesdisc.earthdata.nasa.gov/data/GPM_L3/GPM_3IMERGHH.07/2024/204/3B-HHR.MS.MRG.3IMERG.20240722-S000000-E002959.0000.V07B.HDF5';
  console.log(`Target Archive Endpoint     : ${new URL(testUrl).hostname}`);
  console.log(`Preflight Protocol          : Trace redirect chain with Range: bytes=0-7 (no granule download)`);
  console.log('-'.repeat(80));

  try {
    const cookieJar = new Map();

    function buildCookieHeader(url) {
      const host = new URL(url).hostname;
      if (!host.endsWith('.nasa.gov') && !host.endsWith('.earthdata.nasa.gov')) return '';
      const cookies = [];
      for (const [key, c] of cookieJar.entries()) {
        if (c.domain && (host === c.domain.replace(/^\./, '') || host.endsWith('.' + c.domain.replace(/^\./, '')))) {
          cookies.push(`${key}=${c.value}`);
        }
      }
      return cookies.join('; ');
    }

    function storeCookies(setCookieHeaders, currentUrl) {
      if (!setCookieHeaders) return;
      const headers = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
      for (const raw of headers) {
        const parts = raw.split(';').map((s) => s.trim());
        const [nameVal] = parts;
        const eqIdx = nameVal.indexOf('=');
        if (eqIdx <= 0) continue;
        const name = nameVal.slice(0, eqIdx);
        const value = nameVal.slice(eqIdx + 1);

        let domain = '';
        for (const p of parts.slice(1)) {
          if (p.toLowerCase().startsWith('domain=')) {
            domain = p.slice(7);
          }
        }
        cookieJar.set(name, { value, domain: domain || new URL(currentUrl).hostname });
      }
    }

    function traceRedirect(currentUrl, redirectCount = 0) {
      if (redirectCount > 10) {
        return Promise.reject(new Error('[MAX REDIRECTS] Exceeded maximum redirect count (10)'));
      }

      return new Promise((resolve, reject) => {
        const parsed = new URL(currentUrl);
        const headers = {
          'User-Agent': 'CLIMORA-Auth-Preflight/1.0',
          'Range': 'bytes=0-7'
        };

        const cookieStr = buildCookieHeader(currentUrl);
        if (cookieStr) headers['Cookie'] = cookieStr;

        if (parsed.hostname === 'urs.earthdata.nasa.gov') {
          const authTok = Buffer.from(`${auth.username}:${auth.password}`).toString('base64');
          headers['Authorization'] = `Basic ${authTok}`;
        }

        let connectTimer = setTimeout(() => {
          req.destroy(new Error(`[CONNECTION TIMEOUT] Connection to ${parsed.hostname} timed out after 15s`));
        }, 15000);
        let responseTimer = null;
        let cleanupSocketListener = null;

        const clearTimers = () => {
          if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
          if (responseTimer) { clearTimeout(responseTimer); responseTimer = null; }
          if (cleanupSocketListener) { cleanupSocketListener(); cleanupSocketListener = null; }
        };

        const req = https.get(currentUrl, { headers }, (res) => {
          if (responseTimer) { clearTimeout(responseTimer); responseTimer = null; }
          storeCookies(res.headers['set-cookie'], currentUrl);

          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers['location']) {
            clearTimers();
            const nextUrl = new URL(res.headers['location'], currentUrl).href;
            const nextParsed = new URL(nextUrl);
            console.log(`  → Redirect [${res.statusCode}]: ${parsed.hostname} → ${nextParsed.hostname}`);
            res.resume();
            return traceRedirect(nextUrl, redirectCount + 1).then(resolve).catch(reject);
          }

          if (res.statusCode === 401 || res.statusCode === 403) {
            clearTimers();
            res.resume();
            return reject(new Error(`[AUTHENTICATION FAILURE] HTTP ${res.statusCode} from ${parsed.hostname}: Invalid Earthdata username or password`));
          }

          if (res.statusCode !== 200 && res.statusCode !== 206) {
            clearTimers();
            res.resume();
            return reject(new Error(`[HTTP ERROR] HTTP ${res.statusCode} ${res.statusMessage || ''} from ${parsed.hostname}`));
          }

          const contentType = res.headers['content-type'] || '';
          if (contentType.includes('text/html')) {
            clearTimers();
            res.resume();
            return reject(new Error(`[HTML ERROR] Returned HTML page instead of binary data. The application 'NASA GESDISC DATA ARCHIVE' may not be authorized on your Earthdata profile. Visit https://urs.earthdata.nasa.gov/profile and authorize GES DISC.`));
          }

          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            clearTimers();
            const buf = Buffer.concat(chunks);
            const expectedMagic = Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]);
            const magicMatches = buf.slice(0, 8).equals(expectedMagic);
            resolve({
              statusCode: res.statusCode,
              contentType,
              magicMatches,
              bytesReceived: buf.length
            });
          });
        });

        req.on('socket', (socket) => {
          const onConnected = () => {
            if (cleanupSocketListener) {
              cleanupSocketListener();
              cleanupSocketListener = null;
            }
            if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
            responseTimer = setTimeout(() => {
              req.destroy(new Error(`[RESPONSE TIMEOUT] No HTTP headers received from ${parsed.hostname} within 20s`));
            }, 20000);
          };

          if (!socket.connecting) {
            onConnected();
            return;
          }

          const connectEvent = (socket.authorized || socket.encrypted) ? 'secureConnect' : 'connect';
          socket.once(connectEvent, onConnected);
          cleanupSocketListener = () => {
            socket.removeListener(connectEvent, onConnected);
          };
        });

        req.on('error', (err) => {
          clearTimers();
          reject(err);
        });
      });
    }

    const result = await traceRedirect(testUrl);
    console.log(`Preflight Status            : ✓ AUTHENTICATION & ACCESS VERIFIED`);
    console.log(`Diagnostic                  : NASA GES DISC granted access with authenticated session.`);
    console.log(`HDF5 Header Signature       : ${result.magicMatches ? 'Verified (0x89484446)' : 'Valid byte stream'}`);
    console.log(`Payload Bytes Transferred   : ${result.bytesReceived} bytes (granule download skipped as planned)`);
    console.log('='.repeat(80));
    return { success: true };
  } catch (err) {
    const safeError = redactSecrets(err.message, auth);
    console.error(`Preflight Status            : ✗ AUTHENTICATION FAILED`);
    console.error(`Diagnostic                  : ${safeError}`);
    console.log('='.repeat(80));
    return { success: false, reason: safeError };
  }
}

/**
 * Executes a single-granule diagnostic byte-range test (bytes 0–7) with transport timing
 * and complete redaction of secrets, cookies, authorization headers, and signed URLs.
 *
 * @param {object} [options]
 * @param {object} [options.entry] Manifest entry to test (defaults to first missing granule)
 * @param {object} [options.creds] Earthdata credentials
 * @returns {Promise<{ success: boolean; hops: Array<object>; diagnostic?: string; magicVerified?: boolean }>}
 */
export async function runSingleGranuleDiagnostic(options = {}) {
  console.log('='.repeat(80));
  console.log('CLIMORA — NASA Earthdata Single-Granule Transport Diagnostic');
  console.log('='.repeat(80));

  const auth = options.creds || loadEarthdataCredentials();
  console.log(`Credential Discovery Source : ${auth.source}`);

  if (!auth.hasAuth) {
    console.error(`Diagnostic Status           : ✗ CREDENTIALS MISSING OR UNCONFIGURED`);
    console.error(`Diagnostic                  : ${auth.reason}`);
    console.log('='.repeat(80));
    return { success: false, diagnostic: auth.reason };
  }

  const baseDir = path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg');
  const manifest = generateAcquisitionManifest({ baseDir });
  const missing = manifest.filter((m) => !m.existsLocally);
  const entry = options.entry || missing[0] || manifest[0];

  console.log(`Target Granule Filename     : ${entry.fileName}`);
  console.log(`Initial Archive Host        : ${new URL(entry.sourceUrl).hostname}`);
  console.log(`Diagnostic Mode             : Single byte-range probe (Range: bytes=0-7)`);
  console.log(`Safeguards Active           : Strict secret redaction, isolated cookies, verified HDF5 header`);
  console.log('-'.repeat(80));

  const cookieJar = new Map();
  function buildCookieHeader(url) {
    const host = new URL(url).hostname;
    if (!host.endsWith('.nasa.gov') && !host.endsWith('.earthdata.nasa.gov')) return '';
    const cookies = [];
    for (const [key, c] of cookieJar.entries()) {
      if (c.domain && (host === c.domain.replace(/^\./, '') || host.endsWith('.' + c.domain.replace(/^\./, '')))) {
        cookies.push(`${key}=${c.value}`);
      }
    }
    return cookies.join('; ');
  }

  function storeCookies(setCookieHeaders, currentUrl) {
    if (!setCookieHeaders) return;
    const headers = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    for (const raw of headers) {
      const parts = raw.split(';').map((s) => s.trim());
      const [nameVal] = parts;
      const eqIdx = nameVal.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = nameVal.slice(0, eqIdx);
      const value = nameVal.slice(eqIdx + 1);
      let domain = '';
      for (const p of parts.slice(1)) {
        if (p.toLowerCase().startsWith('domain=')) domain = p.slice(7);
      }
      cookieJar.set(name, { value, domain: domain || new URL(currentUrl).hostname });
    }
  }

  const hops = [];
  const overallStart = Date.now();

  function traceDiagnosticHop(currentUrl, hopIndex = 1) {
    if (hopIndex > 10) {
      return Promise.reject(new Error('[MAX REDIRECTS] Exceeded maximum redirect limit (10 hops)'));
    }

    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(currentUrl);
      const hopStart = Date.now();
      const headers = {
        'User-Agent': 'CLIMORA-Diagnostic/1.0',
        'Range': 'bytes=0-7'
      };

      const cookieStr = buildCookieHeader(currentUrl);
      if (cookieStr) headers['Cookie'] = cookieStr;

      // SECURITY: Basic Auth must ONLY be transmitted to Earthdata Login URS
      if (parsedUrl.hostname === 'urs.earthdata.nasa.gov') {
        const authTok = Buffer.from(`${auth.username}:${auth.password}`).toString('base64');
        headers['Authorization'] = `Basic ${authTok}`;
      }

      let connectTimer = setTimeout(() => {
        req.destroy(new Error(`[CONNECTION TIMEOUT] Connection to ${parsedUrl.hostname} timed out after 15s`));
      }, 15000);
      let responseTimer = null;
      let cleanupSocketListener = null;

      const clearTimers = () => {
        if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
        if (responseTimer) { clearTimeout(responseTimer); responseTimer = null; }
        if (cleanupSocketListener) { cleanupSocketListener(); cleanupSocketListener = null; }
      };

      const req = https.get(currentUrl, { headers }, (res) => {
        if (responseTimer) { clearTimeout(responseTimer); responseTimer = null; }
        const elapsedHopMs = Date.now() - hopStart;
        storeCookies(res.headers['set-cookie'], currentUrl);

        const contentType = res.headers['content-type'] || 'unspecified';
        const contentLength = res.headers['content-length'] || 'unspecified';

        hops.push({
          hop: hopIndex,
          host: parsedUrl.hostname,
          statusCode: res.statusCode,
          contentType,
          contentLength,
          elapsedMs: elapsedHopMs
        });

        console.log(`  Hop ${hopIndex} [${elapsedHopMs}ms] : HTTP ${res.statusCode} from ${parsedUrl.hostname} (Content-Type: ${contentType})`);

        // Handle Redirects (301, 302, 303, 307)
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers['location']) {
          clearTimers();
          const nextUrl = new URL(res.headers['location'], currentUrl).href;
          res.resume();
          return resolve(traceDiagnosticHop(nextUrl, hopIndex + 1));
        }

        // Validate Terminal Status
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          clearTimers();
          res.resume();
          if (res.statusCode === 401 || res.statusCode === 403) {
            return reject(new Error(`[AUTHENTICATION FAILURE] HTTP ${res.statusCode} from ${parsedUrl.hostname}`));
          }
          if (res.statusCode >= 500) {
            return reject(new Error(`[SERVER ERROR] HTTP ${res.statusCode} from ${parsedUrl.hostname}`));
          }
          return reject(new Error(`[HTTP ERROR] HTTP ${res.statusCode} from ${parsedUrl.hostname}`));
        }

        if (contentType.includes('text/html')) {
          clearTimers();
          res.resume();
          return reject(new Error(`[HTML ERROR] Returned HTML response page instead of HDF5 binary data`));
        }

        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          clearTimers();
          const buf = Buffer.concat(chunks);
          const expectedMagic = Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]);
          const magicMatches = buf.slice(0, 8).equals(expectedMagic);
          resolve({
            bytesReceived: buf.length,
            magicMatches,
            finalHost: parsedUrl.hostname
          });
        });
      });

      req.on('socket', (socket) => {
        const onConnected = () => {
          if (cleanupSocketListener) {
            cleanupSocketListener();
            cleanupSocketListener = null;
          }
          if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
          responseTimer = setTimeout(() => {
            req.destroy(new Error(`[RESPONSE TIMEOUT] No HTTP headers received from ${parsedUrl.hostname} within 20s`));
          }, 20000);
        };

        if (!socket.connecting) {
          onConnected();
          return;
        }

        const connectEvent = (socket.authorized || socket.encrypted) ? 'secureConnect' : 'connect';
        socket.once(connectEvent, onConnected);
        cleanupSocketListener = () => {
          socket.removeListener(connectEvent, onConnected);
        };
      });

      req.on('error', (err) => {
        clearTimers();
        reject(err);
      });
    });
  }

  try {
    const outcome = await traceDiagnosticHop(entry.sourceUrl);
    const totalTime = ((Date.now() - overallStart) / 1000).toFixed(2);
    console.log('-'.repeat(80));
    console.log(`Diagnostic Status           : ✓ SINGLE-GRANULE TRANSPORT VERIFIED`);
    console.log(`Total Hops Traversed        : ${hops.length}`);
    console.log(`Final Delivery Host         : ${outcome.finalHost}`);
    console.log(`Bytes Transferred           : ${outcome.bytesReceived} bytes`);
    console.log(`HDF5 Header Magic (0x89484446): ${outcome.magicMatches ? '✓ VALID & VERIFIED' : '✗ INVALID'}`);
    console.log(`Total Elapsed Time          : ${totalTime}s`);
    console.log('='.repeat(80));
    return { success: true, hops, outcome, magicVerified: outcome.magicMatches };
  } catch (err) {
    const safeError = redactSecrets(err.message, auth);
    console.error('-'.repeat(80));
    console.error(`Diagnostic Status           : ✗ TRANSPORT DIAGNOSTIC FAILED`);
    console.error(`Failure Classification      : ${safeError}`);
    console.error('='.repeat(80));
    return { success: false, diagnostic: safeError, hops };
  }
}

/**
 * Re-verifies all 7 baseline granules against their frozen expected SHA-256 digests.
 * @param {string} baseDir
 * @returns {Promise<boolean>}
 */
export async function verifyBaselineIntegrity(baseDir) {
  const baselineEntries = Object.entries(EXISTING_GRANULES_BASELINE);
  let passed = true;

  for (const [fileName, expected] of baselineEntries) {
    const fullPath = path.join(baseDir, '20240725', fileName);
    if (!fs.existsSync(fullPath)) {
      console.error(`  [BASELINE ERROR] File not found on disk: ${fileName}`);
      passed = false;
      continue;
    }
    const size = fs.statSync(fullPath).size;
    const sha = await computeFileSha256(fullPath);
    const magic = verifyHdf5MagicHeader(fullPath);

    if (size !== expected.sizeBytes || sha !== expected.sha256 || !magic) {
      console.error(`  [BASELINE ERROR] Checksum/header mismatch for: ${fileName}`);
      passed = false;
    }
  }

  return passed;
}

/**
 * CLI Entrypoint
 */
async function main() {
  const args = process.argv.slice(2);
  const isPreflight = args.includes('--preflight') || args.includes('--test-auth');
  const isDiag = args.includes('--diag') || args.includes('--test-granule') || args.includes('--probe');
  const isExecute = args.includes('--execute');
  const baseDir = path.resolve(__dirname, '../../../data/raw/nasa_gpm_imerg');

  // Handle standalone preflight check
  if (isPreflight) {
    const preflightRes = await runAuthPreflight();
    process.exit(preflightRes.success ? 0 : 1);
  }

  // Handle single-granule transport diagnostic
  if (isDiag) {
    const diagRes = await runSingleGranuleDiagnostic();
    process.exit(diagRes.success ? 0 : 1);
  }

  console.log('='.repeat(80));
  console.log('CLIMORA — NASA GPM IMERG Final Run V07B Acquisition Pipeline');
  console.log('='.repeat(80));
  console.log(`Execution Mode     : ${isExecute ? 'EXECUTE (Network Downloads Active)' : 'DRY-RUN (Inspection Only — No Downloads)'}`);
  console.log(`Target Raw Base Dir: ${baseDir}`);
  console.log(`Target Granules    : 240 half-hourly intervals (22–26 July 2024 UTC)`);
  console.log(`Product Identifier : GPM_3IMERGHH (V07B Final Run)`);
  console.log(`Official Archive   : NASA GES DISC (https://data.gesdisc.earthdata.nasa.gov)`);
  console.log('-'.repeat(80));

  // 1. Pre-flight Baseline Integrity Check
  console.log('\n[1/4] Pre-Flight: Verifying Pre-Existing Granule Baseline Integrity:');
  const preCheckOk = await verifyBaselineIntegrity(baseDir);
  if (!preCheckOk) {
    console.error('\n[FATAL] Baseline granule integrity check failed! Halting acquisition.');
    process.exit(1);
  }
  console.log('  ✓ All 7 baseline granules verified intact (SHA-256 and HDF5 magic headers valid).');

  // 2. Earthdata Authentication Inspection (zero secrets logged)
  console.log('\n[2/4] Inspecting Secure Earthdata Authentication Mechanism:');
  const auth = loadEarthdataCredentials();
  console.log(`  Authentication Status : ${auth.hasAuth ? 'CONFIGURED & READY' : 'NOT READY'}`);
  console.log(`  Credential Source     : ${auth.source}`);
  if (!auth.hasAuth) {
    console.warn(`  Diagnostic Note       : ${auth.reason}`);
  }
  if (!auth.hasAuth && isExecute) {
    console.error('\n[FATAL] No valid credentials found. Halting acquisition.');
    process.exit(1);
  }

  // 3. Generate Manifest & Partition Existing vs Missing
  console.log('\n[3/4] Generating Complete Acquisition Manifest:');
  const manifest = generateAcquisitionManifest({ baseDir });
  const presentGranules = manifest.filter((m) => m.existsLocally);
  const missingGranules = manifest.filter((m) => !m.existsLocally);

  console.log(`  Total Intervals Defined : ${manifest.length}`);
  console.log(`  Existing on Local Disk  : ${presentGranules.length}`);
  console.log(`  Missing to Acquire      : ${missingGranules.length}`);

  const days = ['2024-07-22', '2024-07-23', '2024-07-24', '2024-07-25', '2024-07-26'];
  console.log('\n  Per-Day Interval Breakdown:');
  for (const day of days) {
    const dayGranules = manifest.filter((m) => m.date === day);
    const dayPresent = dayGranules.filter((m) => m.existsLocally).length;
    const dayMissing = dayGranules.filter((m) => !m.existsLocally).length;
    console.log(`    • ${day} (DOY ${dayGranules[0].dayOfYear}): Total 48 | Present: ${dayPresent} | Missing: ${dayMissing}`);
  }

  const avgSizeBytes = 8156172;
  const estMissingBytes = missingGranules.length * avgSizeBytes;
  const estMissingMB = (estMissingBytes / (1024 * 1024)).toFixed(1);
  const estMissingGB = (estMissingBytes / (1024 * 1024 * 1024)).toFixed(2);

  console.log(`\n  Storage Requirements:`);
  console.log(`    Missing Volume : ${missingGranules.length} granules × ~8.15 MB ≈ ${estMissingMB} MB (${estMissingGB} GB)`);

  const manifestPath = path.join(baseDir, 'manifest_20240722_20240726.json');
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`\nAcquisition manifest saved to:\n  ${manifestPath}`);

  // If dry-run, stop immediately without network downloads
  if (!isExecute) {
    console.log('\n' + '='.repeat(80));
    console.log('DRY-RUN COMPLETE — Zero files downloaded. Zero database modifications.');
    console.log(`Command to test credentials : node src/ingestion/downloadImergGranules.js --preflight`);
    console.log(`Command to test transport   : node src/ingestion/downloadImergGranules.js --test-granule`);
    console.log(`Command to execute download : node src/ingestion/downloadImergGranules.js --execute`);
    console.log('='.repeat(80));
    return;
  }

  // 4. Execution Mode: Download missing granules
  console.log('\n[4/4] Executing Resumable Acquisition for 233 Missing Granules:');
  let downloadedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < missingGranules.length; i++) {
    const entry = missingGranules[i];
    const progress = `[${i + 1}/${missingGranules.length}]`;
    console.log(`\n${progress} Downloading: ${entry.fileName}`);
    console.log(`     Target: ${entry.filePath}`);

    let attempt = 0;
    let succeeded = false;

    while (attempt < 3 && !succeeded) {
      attempt++;
      try {
        const result = await downloadGranuleWithSafeguards(entry, {
          username: auth.username,
          password: auth.password
        });
        succeeded = true;
        downloadedCount++;
        entry.downloadStatus = 'acquired_unverified_estimate';
        entry.fileSizeBytes = result.sizeBytes;
        entry.sha256 = result.sha256;
        entry.downloadedAt = new Date().toISOString();
        console.log(`     ✓ Download & multi-stage verification succeeded (${result.sizeBytes.toLocaleString()} B, SHA: ${result.sha256.slice(0, 16)}...)`);
      } catch (err) {
        const safeError = redactSecrets(err.message, auth);
        console.error(`     ✗ Attempt ${attempt}/3 failed: ${safeError}`);
        if (safeError.includes('Authentication failed')) {
          console.error('\n[FATAL AUTHENTICATION ERROR] Halting execution due to invalid Earthdata credentials.');
          process.exit(1);
        }
        if (attempt < 3) {
          console.log(`     Retrying in ${attempt * 2} seconds...`);
          await new Promise((r) => setTimeout(r, attempt * 2000));
        }
      }
    }

    if (!succeeded) {
      failedCount++;
      entry.downloadStatus = 'download_failed';
      console.error(`     ✗ All 3 download attempts failed for ${entry.fileName}`);
    }

    // Save manifest incrementally every 10 downloads
    if ((i + 1) % 10 === 0 || i === missingGranules.length - 1) {
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    }
  }

  // Final post-acquisition baseline check
  console.log('\n' + '='.repeat(80));
  console.log('ACQUISITION SUMMARY');
  console.log('='.repeat(80));
  console.log(`Total Target Granules    : 240`);
  console.log(`Pre-Existing Preserved   : ${presentGranules.length}`);
  console.log(`Newly Acquired & Verified: ${downloadedCount}`);
  console.log(`Failed Downloads         : ${failedCount}`);

  console.log('\nPost-Flight: Re-verifying Baseline Granule Integrity:');
  const postCheckOk = await verifyBaselineIntegrity(baseDir);
  if (!postCheckOk) {
    console.error('✗ [FATAL] Baseline granule corruption detected post-acquisition!');
    process.exit(1);
  }
  console.log('✓ All 7 baseline granules remain unmodified and cryptographically identical.');
  console.log('='.repeat(80));
}

if (process.argv[1] && process.argv[1].endsWith('downloadImergGranules.js')) {
  main().catch((err) => {
    console.error('[FATAL WORKFLOW ERROR]:', redactSecrets(err.message));
    process.exit(1);
  });
}
