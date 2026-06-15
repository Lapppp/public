'use strict';
/**
 * Claude OAuth token handler
 * Ported from OpenClaw (@mariozechner/pi-ai/dist/utils/oauth/anthropic.js)
 *
 * Flow: Authorization Code + PKCE → localhost:53692/callback
 * Storage: ~/.openclaw/agents/main/auth-profiles.json (hoặc file local)
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const os = require('os');

// ─── Constants (từ OpenClaw source) ──────────────────────────────────────────
const CLIENT_ID      = Buffer.from('OWQxYzI1MGEtZTYxYi00NGQ5LTg4ZWQtNTk0NGQxOTYyZjVl', 'base64').toString('utf8');
const AUTHORIZE_URL  = 'https://claude.ai/oauth/authorize';
const TOKEN_URL      = 'https://platform.claude.com/v1/oauth/token';
const REDIRECT_URI   = 'http://localhost:53692/callback';
const MANUAL_REDIRECT_URI = 'https://platform.claude.com/oauth/code/callback';
const SCOPES         = 'org:create_api_key user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload';
const CALLBACK_PORT  = 53692;
const CALLBACK_HOST  = '127.0.0.1';

// Đường dẫn auth-profiles.json của OpenClaw (thực tế có folder agent/ bên trong)
const OPENCLAW_AUTH_PATHS = [
  path.join(os.homedir(), '.openclaw', 'agents', 'main', 'agent', 'auth-profiles.json'),
  path.join(os.homedir(), '.openclaw', 'agents', 'amazon-ads-pro', 'agent', 'auth-profiles.json'),
  path.join(os.homedir(), '.openclaw', 'agents', 'main', 'auth-profiles.json'),
  path.join(os.homedir(), '.openclaw', 'auth-profiles.json'),
];

// ─── PKCE ────────────────────────────────────────────────────────────────────
async function generatePKCE() {
  const verifierBytes = crypto.randomBytes(32);
  const verifier = verifierBytes.toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

// ─── HTTP helper ─────────────────────────────────────────────────────────────
async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}: ${text}`);
  return JSON.parse(text);
}

// ─── Token exchange & refresh ─────────────────────────────────────────────────
async function exchangeCode(code, state, verifier, redirectUri) {
  const data = await postJson(TOKEN_URL, {
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    code,
    state,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  return {
    type: 'oauth',
    provider: 'anthropic',
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000 - 5 * 60 * 1000, // 5 phút buffer
  };
}

async function refreshToken(creds) {
  const data = await postJson(TOKEN_URL, {
    grant_type: 'refresh_token',
    client_id: CLIENT_ID,
    refresh_token: creds.refresh,
    scope: SCOPES,
  });
  return {
    ...creds,
    access: data.access_token,
    refresh: data.refresh_token ?? creds.refresh,
    expires: Date.now() + data.expires_in * 1000 - 5 * 60 * 1000,
  };
}

// ─── Callback server (cho login) ─────────────────────────────────────────────
function startCallbackServer(expectedState) {
  return new Promise((resolve, reject) => {
    let result = null;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '', 'http://localhost');
      if (url.pathname !== '/callback') {
        res.writeHead(404); res.end('Not found'); return;
      }
      const code  = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const error = url.searchParams.get('error');
      if (error || !code || !state || state !== expectedState) {
        res.writeHead(400, { 'Content-Type': 'text/html' });
        res.end(`<html><body><h1>Auth failed</h1><p>${error || 'Missing/invalid params'}</p></body></html>`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><p>Authentication successful. Return to your terminal.</p></body></html>');
      result = { code, state };
    });
    server.on('error', reject);
    server.listen(CALLBACK_PORT, CALLBACK_HOST, () => {
      resolve({
        server,
        waitForCode: () => new Promise((r) => {
          const interval = setInterval(() => { if (result) { clearInterval(interval); r(result); } }, 100);
        }),
      });
    });
  });
}

// ─── Login flow (mở browser, chờ callback) ──────────────────────────────────
/**
 * Đăng nhập Claude OAuth qua browser.
 * @param {object} opts
 * @param {(url: string) => void} opts.onUrl  - callback nhận URL để mở browser
 * @returns {Promise<{type,provider,access,refresh,expires}>}
 */
async function login(opts = {}) {
  const { verifier, challenge } = await generatePKCE();
  const cbServer = await startCallbackServer(verifier);

  const params = new URLSearchParams({
    code: 'true',
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: verifier,
  });
  const authUrl = `${AUTHORIZE_URL}?${params}`;

  if (opts.onUrl) {
    opts.onUrl(authUrl);
  } else {
    console.log('Mở URL này trong browser để đăng nhập Claude:');
    console.log(authUrl);
  }

  try {
    const result = await cbServer.waitForCode();
    return await exchangeCode(result.code, result.state, verifier, REDIRECT_URI);
  } finally {
    cbServer.server.close();
  }
}

// ─── Storage: đọc/ghi auth-profiles.json ────────────────────────────────────
function loadAuthStore(filePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return raw?.profiles ? raw : null;
  } catch { return null; }
}

function saveAuthStore(filePath, store) {
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), 'utf8');
}

function findCredsInOpenClaw() {
  // Preferred profile IDs, rồi fallback scan tất cả anthropic:*
  const preferredIds = ['anthropic:claude-cli', 'anthropic:default'];
  for (const authPath of OPENCLAW_AUTH_PATHS) {
    const store = loadAuthStore(authPath);
    if (!store) continue;
    // Thử preferred trước
    for (const profileId of preferredIds) {
      const creds = store.profiles[profileId];
      if (creds?.provider === 'anthropic' && (creds.type === 'oauth' || creds.type === 'token')) {
        return { creds, authPath, profileId };
      }
    }
    // Scan tất cả profiles còn lại có provider anthropic
    for (const [profileId, creds] of Object.entries(store.profiles)) {
      if (creds?.provider === 'anthropic' && (creds.type === 'oauth' || creds.type === 'token')) {
        return { creds, authPath, profileId };
      }
    }
  }
  return null;
}

function saveCredsToOpenClaw(creds, authPath, profileId) {
  let store = loadAuthStore(authPath);
  if (!store) store = { version: 1, profiles: {} };
  store.profiles[profileId] = creds;
  saveAuthStore(authPath, store);
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Lấy access token Claude OAuth.
 * - Đọc từ OpenClaw auth-profiles.json
 * - Tự refresh nếu hết hạn
 * - Fallback về env ANTHROPIC_OAUTH_TOKEN hoặc ANTHROPIC_API_KEY
 *
 * @returns {Promise<string>} access token
 */
async function getClaudeToken() {
  // 1. Thử đọc từ OpenClaw
  const found = findCredsInOpenClaw();
  if (found) {
    let { creds, authPath, profileId } = found;
    // type: "token" → long-lived token, dùng thẳng field .token
    if (creds.type === 'token') return creds.token;
    // type: "oauth" → dùng .access, refresh nếu hết hạn
    if (Date.now() < creds.expires) return creds.access;
    try {
      creds = await refreshToken(creds);
      saveCredsToOpenClaw(creds, authPath, profileId);
      return creds.access;
    } catch (err) {
      console.warn('[claude-oauth] Token refresh failed:', err.message);
    }
  }

  // 2. Fallback env vars
  const envToken = process.env.ANTHROPIC_OAUTH_TOKEN?.trim()
    || process.env.ANTHROPIC_API_KEY?.trim();
  if (envToken) return envToken;

  throw new Error(
    'Không tìm thấy Claude OAuth token. ' +
    'Chạy login() hoặc set ANTHROPIC_API_KEY / ANTHROPIC_OAUTH_TOKEN.'
  );
}

/**
 * Lưu credentials mới vào OpenClaw auth store (sau khi login).
 * @param {{type,provider,access,refresh,expires}} creds
 * @param {string} [profileId='anthropic:claude-cli']
 */
function saveClaudeToken(creds, profileId = 'anthropic:claude-cli') {
  const authPath = OPENCLAW_AUTH_PATHS[0]; // Main path
  const dir = path.dirname(authPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  saveCredsToOpenClaw(creds, authPath, profileId);
}

// Header bắt buộc khi gọi API bằng OAuth token
const OAUTH_HEADERS = {
  'anthropic-beta': 'oauth-2025-04-20',
  'anthropic-version': '2023-06-01',
};

/**
 * Trả về headers đầy đủ để gọi Anthropic API với OAuth token.
 * @returns {Promise<Record<string, string>>}
 */
async function getClaudeHeaders() {
  const token = await getClaudeToken();
  return {
    ...OAUTH_HEADERS,
    'Authorization': `Bearer ${token}`,
    'content-type': 'application/json',
  };
}

module.exports = {
  getClaudeToken,
  getClaudeHeaders,
  login,
  saveClaudeToken,
  refreshToken,
  OAUTH_HEADERS,
  TOKEN_URL,
  AUTHORIZE_URL,
  CLIENT_ID,
  SCOPES,
};
