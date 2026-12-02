// REWORK-05 / P0-1: approval is bound to a REAL gateway-issued session result,
// NOT forgeable object fields. REWORK-04's verifyApproval only inspected fields
// a caller could fabricate in sessionStorage. Here the isolated gateway must
// return a session id + remaining seconds; the token records them and the
// verifier requires a live one-time check against the same gateway session.
// No real password is ever put on globalThis: credentials are read from an
// injected isolated host callback at request time and never persisted.
import {R5_PARENT_ACCOUNTS} from './parent-accounts.mjs';

export const APPROVAL_TTL_MS = 5 * 60 * 1000;
const APPROVAL_KEY = 'r5.isolation.parent-approval';

/** Read isolated credentials from a host-provided function, never from a global value. */
function isolatedCredentials() {
  try {
    const fn = globalThis.__R5_PARENT_CREDENTIALS__;
    if (typeof fn !== 'function') return null;
    const c = fn();
    return c && typeof c.account === 'string' && typeof c.password === 'string' ? c : null;
  } catch { return null; }
}

/**
 * Request approval via the isolated gateway's REAL parent-session endpoint.
 * The gateway result (api/authorized/session_id/remaining_seconds) is the
 * authentication result we bind to; a fabricated token cannot reproduce it.
 */
export async function requestParentApproval({account, password, device, familyId, operation,
  baseUrl, fetchImpl = globalThis.fetch, now = Date.now()} = {}) {
  const cred = isolatedCredentials();
  account = cred ? cred.account : account;
  password = cred ? cred.password : password;
  if (!R5_PARENT_ACCOUNTS.some(a => a.id === account)) return {ok: false, reason: 'INVALID_ACCOUNT'};
  if (typeof password !== 'string' || !password) return {ok: false, reason: 'PASSWORD_REQUIRED'};
  if (!device || !familyId || !baseUrl) return {ok: false, reason: 'ISOLATION_CONTEXT_REQUIRED'};
  if (!['replace-with-cloud', 'replay-events'].includes(operation)) return {ok: false, reason: 'INVALID_OPERATION'};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetchImpl(baseUrl.replace(/\/$/, '') + '/v1/parent/session', {
      method: 'POST', headers: {'content-type': 'application/json'}, signal: ctrl.signal,
      body: JSON.stringify({family_id: familyId, device, account, password, operation}),
    });
    if (!res.ok) return {ok: false, reason: 'PARENT_SESSION_HTTP_' + res.status};
    const payload = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
    if (payload?.api !== 'r5_parent_session' || payload?.authorized !== true ||
      !(Number(payload.remaining_seconds) > 0) ||
      !(typeof payload.session_id === 'string' && payload.session_id.length >= 8))
      return {ok: false, reason: 'PARENT_SESSION_DENIED'};
    const ttl = Math.min(APPROVAL_TTL_MS, Number(payload.remaining_seconds) * 1000);
    const token = {v: 2, sessionId: payload.session_id, account, device, familyId, operation,
      at: now, exp: now + ttl, used: false};
    try { globalThis.sessionStorage?.setItem(APPROVAL_KEY, JSON.stringify(token)); } catch {}
    return {ok: true, token};
  } catch (e) {
    return {ok: false, reason: 'PARENT_SESSION_ERROR', error: String(e?.message || e)};
  } finally { clearTimeout(timer); }
}

/**
 * Verify an approval. With a `verifySession` gateway checker present (the real
 * entry always supplies one) the session id must be confirmed live, bound to
 * the same device/family/operation, not used before, and within TTL. Without a
 * checker we FAIL CLOSED — field-only tokens are never sufficient.
 */
export function verifyApproval(token, {device, familyId, operation, now = Date.now(),
  verifySession} = {}) {
  if (!token || typeof token !== 'object' || token.v !== 2) return {ok: false, reason: 'APPROVAL_REQUIRED'};
  if (!R5_PARENT_ACCOUNTS.some(a => a.id === token.account)) return {ok: false, reason: 'INVALID_ACCOUNT'};
  if (token.device !== device || token.familyId !== familyId) return {ok: false, reason: 'APPROVAL_CONTEXT_MISMATCH'};
  if (operation && token.operation !== operation) return {ok: false, reason: 'APPROVAL_OPERATION_MISMATCH'};
  if (token.used === true) return {ok: false, reason: 'APPROVAL_REPLAY_REJECTED'};
  if (!(Number(token.exp) > now)) return {ok: false, reason: 'APPROVAL_EXPIRED'};
  if (typeof verifySession !== 'function') return {ok: false, reason: 'APPROVAL_SESSION_UNVERIFIED'};
  const check = verifySession(token.sessionId);
  if (!check || check.ok !== true || check.device !== device || check.familyId !== familyId ||
    check.account !== token.account || check.operation !== token.operation ||
    !(Number(check.remaining_seconds) > 0)) return {ok: false, reason: 'APPROVAL_SESSION_INVALID'};
  return {ok: true, account: token.account, sessionId: token.sessionId};
}
