// REWORK-04 / P0-1: real parent approval for sensitive sync decisions.
// REWORK-03 passed the literal string 'parent-approved' from a button, which is
// not authentication. This module uses the SAME parent-session endpoint the
// production gate.html uses (R5_CONFIG.base + '/v1/parent/session', 3 accounts),
// but always against the injected ISOLATED gateway/family — never production.
// Fail-closed: no account/password -> no approval; server must authorize and
// return remaining_seconds > 0. Approval is a short-lived token, not a string.
import {R5_PARENT_ACCOUNTS} from './parent-accounts.mjs';

export const APPROVAL_TTL_MS = 5 * 60 * 1000;
const APPROVAL_KEY = 'r5.isolation.parent-approval';

/** Request a parent approval token via the isolated gateway's parent session. */
export async function requestParentApproval({account, password, device, familyId,
  baseUrl, fetchImpl = globalThis.fetch, now = Date.now()} = {}) {
  if (!R5_PARENT_ACCOUNTS.some(a => a.id === account)) return {ok: false, reason: 'INVALID_ACCOUNT'};
  if (typeof password !== 'string' || !password) return {ok: false, reason: 'PASSWORD_REQUIRED'};
  if (!device || !familyId || !baseUrl) return {ok: false, reason: 'ISOLATION_CONTEXT_REQUIRED'};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetchImpl(baseUrl.replace(/\/$/, '') + '/v1/parent/session', {
      method: 'POST', headers: {'content-type': 'application/json'}, signal: ctrl.signal,
      body: JSON.stringify({family_id: familyId, device, account, password}),
    });
    if (!res.ok) return {ok: false, reason: 'PARENT_SESSION_HTTP_' + res.status};
    const payload = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
    if (payload?.api !== 'r5_parent_session' || payload?.authorized !== true ||
      !(Number(payload.remaining_seconds) > 0)) return {ok: false, reason: 'PARENT_SESSION_DENIED'};
    const token = {v: 1, account, device, familyId, at: now, exp: now + APPROVAL_TTL_MS};
    try { globalThis.sessionStorage?.setItem(APPROVAL_KEY, JSON.stringify(token)); } catch {}
    return {ok: true, token};
  } catch (e) {
    return {ok: false, reason: 'PARENT_SESSION_ERROR', error: String(e?.message || e)};
  } finally { clearTimeout(timer); }
}

/** Verify a previously issued approval token (never accepts a bare string). */
export function verifyApproval(token, {device, familyId, now = Date.now()} = {}) {
  if (!token || typeof token !== 'object' || token.v !== 1) return {ok: false, reason: 'APPROVAL_REQUIRED'};
  if (!R5_PARENT_ACCOUNTS.some(a => a.id === token.account)) return {ok: false, reason: 'INVALID_ACCOUNT'};
  if (token.device !== device || token.familyId !== familyId) return {ok: false, reason: 'APPROVAL_CONTEXT_MISMATCH'};
  if (!(Number(token.exp) > now)) return {ok: false, reason: 'APPROVAL_EXPIRED'};
  return {ok: true, account: token.account};
}
