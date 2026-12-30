/**
 * Scoped declarativeNetRequest session rules for Letterboxd QuickAdd.
 *
 * Security rationale:
 * - MV3 service worker fetch() sends `Origin: chrome-extension://<id>`, which fails
 *   same-origin CSRF/Origin validation on web-session POST endpoints.
 * - We use ephemeral `updateSessionRules` (never persisted to disk) with `declarativeNetRequestWithHostAccess`.
 * - Rules are locked to:
 *   1) `initiatorDomains: [chrome.runtime.id]` (only requests initiated by this extension)
 *   2) `requestDomains: ['letterboxd.com']`
 *   3) Exact `urlFilter` prefixes for the two Letterboxd POST endpoints
 *   4) `requestMethods: ['post']` and `resourceTypes: ['xmlhttprequest']`
 * - No response headers, cookies, or CORS policies are weakened or stripped; Letterboxd's
 *   HttpOnly session cookies and per-session `__csrf` validation remain fully enforced.
 */

import '../shared/constants.js';

const { URLS } = globalThis.LBQA;

export const DNR_RULE_IDS = Object.freeze({
  METADATA_POST: 1001,
  WATCHLIST_ADD_POST: 1002,
});

const ALL_RULE_IDS = Object.freeze([
  DNR_RULE_IDS.METADATA_POST,
  DNR_RULE_IDS.WATCHLIST_ADD_POST,
]);

/**
 * Build the scoped session DNR rules for a given extension ID.
 * Pure helper so rule constraints can be unit-tested outside Chrome.
 * @param {string} extensionId
 * @returns {chrome.declarativeNetRequest.Rule[]}
 */
export function buildScopedSessionRules(extensionId) {
  if (!extensionId || typeof extensionId !== 'string') {
    throw new Error('Valid extensionId is required to build DNR session rules.');
  }

  const modifyOriginAndReferer = {
    type: 'modifyHeaders',
    requestHeaders: [
      { header: 'Origin', operation: 'set', value: URLS.ORIGIN },
      { header: 'Referer', operation: 'set', value: `${URLS.ORIGIN}/` },
    ],
  };

  return [
    {
      id: DNR_RULE_IDS.METADATA_POST,
      priority: 1,
      action: modifyOriginAndReferer,
      condition: {
        urlFilter: `|${URLS.METADATA_ENDPOINT}`,
        initiatorDomains: [extensionId],
        requestDomains: ['letterboxd.com'],
        requestMethods: ['post'],
        resourceTypes: ['xmlhttprequest'],
      },
    },
    {
      id: DNR_RULE_IDS.WATCHLIST_ADD_POST,
      priority: 1,
      action: modifyOriginAndReferer,
      condition: {
        urlFilter: `|${URLS.ADD_FILMS_ENDPOINT}`,
        initiatorDomains: [extensionId],
        requestDomains: ['letterboxd.com'],
        requestMethods: ['post'],
        resourceTypes: ['xmlhttprequest'],
      },
    },
  ];
}

let ensureInFlight = null;

/**
 * Register or refresh the extension's scoped session rules in Chrome.
 * Serialized so concurrent wakeups do not race on updateSessionRules.
 */
export async function ensureSessionNetRules() {
  if (ensureInFlight) {
    return ensureInFlight;
  }

  ensureInFlight = (async () => {
    const rules = buildScopedSessionRules(chrome.runtime.id);
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [...ALL_RULE_IDS],
      addRules: rules,
    });
    return rules;
  })();

  try {
    return await ensureInFlight;
  } finally {
    ensureInFlight = null;
  }
}

/**
 * Return active session rules owned by this extension for diagnostics/testing.
 */
export async function getNetRulesStatus() {
  const activeRules = await chrome.declarativeNetRequest.getSessionRules({
    ruleIds: [...ALL_RULE_IDS],
  });
  return {
    expectedRuleCount: ALL_RULE_IDS.length,
    activeRuleCount: activeRules.length,
    activeRuleIds: activeRules.map((rule) => rule.id),
    rules: activeRules,
  };
}
