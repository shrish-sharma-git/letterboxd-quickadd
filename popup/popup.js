/**
 * Toolbar popup controller for Letterboxd QuickAdd.
 * Communicates with the service worker to inspect verified session state,
 * toggle Google Search integration, and open Letterboxd quick links.
 */
(function initPopup(root) {
  'use strict';

  root.LBQA = root.LBQA || {};

  function defaultSendMessage(message) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, error: 'Extension runtime is unavailable.' });
        return;
      }
      try {
        chrome.runtime.sendMessage(message, (response) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            resolve({ ok: false, error: lastError.message });
            return;
          }
          resolve(response || { ok: false, error: 'Empty response from background worker.' });
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || 'Failed to communicate with extension.' });
      }
    });
  }

  function defaultGetManifest() {
    if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getManifest === 'function') {
      return chrome.runtime.getManifest();
    }
    return { version: '1.0.0', description: '' };
  }

  function setHidden(el, shouldHide) {
    if (!el) return;
    el.hidden = Boolean(shouldHide);
    if (shouldHide) {
      el.setAttribute('hidden', '');
    } else {
      el.removeAttribute('hidden');
    }
  }

  function setPill(el, text, tone = 'neutral') {
    if (!el) return;
    el.textContent = text;
    el.className = `lbqa-pill lbqa-pill--${tone}`;
  }

  /**
   * Maps background bridge status into explicit UI copy.
   * Never reports "Connected" unless session verification explicitly succeeded.
   */
  function describeLetterboxdStatus(letterboxd) {
    if (!letterboxd || typeof letterboxd !== 'object') {
      return {
        label: 'Unverified',
        tone: 'neutral',
        detail: 'Session status has not been verified yet.',
      };
    }

    if (letterboxd.state === 'connected' && letterboxd.verified === true) {
      return {
        label: 'Connected',
        tone: 'good',
        detail: letterboxd.username
          ? `Verified session on Letterboxd (@${letterboxd.username})`
          : letterboxd.message || 'Verified session on an open Letterboxd tab.',
      };
    }

    switch (letterboxd.state) {
      case 'logged_out':
        return {
          label: 'Signed out',
          tone: 'warn',
          detail: letterboxd.message || 'Open Letterboxd tab is not signed in.',
        };
      case 'challenge':
        return {
          label: 'Verify tab',
          tone: 'warn',
          detail: letterboxd.message || 'Complete verification in your Letterboxd tab.',
        };
      case 'loading':
        return {
          label: 'Tab loading',
          tone: 'neutral',
          detail: letterboxd.message || 'Letterboxd tab is still loading.',
        };
      case 'unavailable':
        return {
          label: 'Check failed',
          tone: 'warn',
          detail: letterboxd.message || 'Unable to verify open Letterboxd tab.',
        };
      case 'no_tab':
        return {
          label: 'No open tab',
          tone: 'neutral',
          detail: letterboxd.message || 'No Letterboxd tab open to verify your session.',
        };
      default:
        return {
          label: 'Unverified',
          tone: 'neutral',
          detail: letterboxd.message || 'Session status could not be verified.',
        };
    }
  }

  function extractUsernameFromProfileUrl(profileUrl) {
    if (typeof profileUrl !== 'string' || !profileUrl) return null;
    const match = profileUrl.match(/^https:\/\/letterboxd\.com\/([A-Za-z0-9_.-]+)\/?$/);
    return match ? match[1] : null;
  }

  function createPopupController({
    doc = root.document,
    win = root,
    sendMessage = defaultSendMessage,
    getManifest = defaultGetManifest,
    constants = root.LBQA,
  } = {}) {
    const { MSG, URLS } = constants;

    const els = {
      enabledPill: doc.getElementById('lbqa-enabled-pill'),
      refreshBtn: doc.getElementById('lbqa-refresh-btn'),
      errorBanner: doc.getElementById('lbqa-error-banner'),
      sessionBadge: doc.getElementById('lbqa-session-badge'),
      sessionDetail: doc.getElementById('lbqa-session-detail'),
      googleBadge: doc.getElementById('lbqa-google-badge'),
      googleDetail: doc.getElementById('lbqa-google-detail'),
      extBadge: doc.getElementById('lbqa-ext-badge'),
      toggleBtn: doc.getElementById('lbqa-toggle-btn'),
      linkLetterboxd: doc.getElementById('lbqa-link-letterboxd'),
      linkWatchlist: doc.getElementById('lbqa-link-watchlist'),
      linkProfile: doc.getElementById('lbqa-link-profile'),
      linkProfileMeta: doc.getElementById('lbqa-link-profile-meta'),
      linkSupport: doc.getElementById('lbqa-link-support'),
      version: doc.getElementById('lbqa-version'),
      description: doc.getElementById('lbqa-description'),
    };

    let currentEnabled = true;
    let isUpdatingToggle = false;
    let currentState = null;

    function renderManifest(manifestOverride) {
      const manifest = manifestOverride || getManifest() || {};
      if (els.version && manifest.version) {
        els.version.textContent = `v${manifest.version}`;
      }
      if (els.description && manifest.description) {
        els.description.textContent = manifest.description;
      }
    }

    function showError(message) {
      if (!els.errorBanner) return;
      if (!message) {
        els.errorBanner.textContent = '';
        setHidden(els.errorBanner, true);
        return;
      }
      els.errorBanner.textContent = message;
      setHidden(els.errorBanner, false);
    }

    function renderEnabledState(enabled) {
      currentEnabled = enabled !== false;
      if (els.toggleBtn) {
        els.toggleBtn.setAttribute('aria-checked', currentEnabled ? 'true' : 'false');
      }
      setPill(
        els.enabledPill,
        currentEnabled ? 'Enabled' : 'Disabled',
        currentEnabled ? 'good' : 'neutral'
      );
      setPill(
        els.extBadge,
        currentEnabled ? 'Enabled' : 'Disabled',
        currentEnabled ? 'good' : 'neutral'
      );
      setPill(
        els.googleBadge,
        currentEnabled ? 'Active' : 'Paused',
        currentEnabled ? 'good' : 'neutral'
      );
      if (els.googleDetail) {
        els.googleDetail.textContent = currentEnabled
          ? 'Ready on Google Search movie knowledge panels'
          : 'Disabled for Google Search (Letterboxd.com unchanged)';
      }
    }

    function renderQuickLinks(letterboxd) {
      const homeUrl = `${URLS.ORIGIN}/`;
      const watchlistUrl = letterboxd?.watchlistUrl || URLS.WATCHLIST_GENERIC;
      const profileUrl =
        letterboxd?.state === 'connected' && letterboxd?.verified === true && letterboxd?.profileUrl
          ? letterboxd.profileUrl
          : null;

      if (els.linkLetterboxd) {
        els.linkLetterboxd.setAttribute('data-url', homeUrl);
      }
      if (els.linkWatchlist) {
        els.linkWatchlist.setAttribute('data-url', watchlistUrl);
      }
      if (els.linkSupport && URLS.SUPPORT) {
        els.linkSupport.setAttribute('data-url', URLS.SUPPORT);
      }
      if (els.linkProfile) {
        if (profileUrl) {
          els.linkProfile.setAttribute('data-url', profileUrl);
          const username = letterboxd.username || extractUsernameFromProfileUrl(profileUrl);
          if (els.linkProfileMeta) {
            els.linkProfileMeta.textContent = username ? `@${username}` : '';
          }
          setHidden(els.linkProfile, false);
        } else {
          els.linkProfile.removeAttribute('data-url');
          if (els.linkProfileMeta) {
            els.linkProfileMeta.textContent = '';
          }
          setHidden(els.linkProfile, true);
        }
      }
    }

    function applyStatusResponse(response) {
      currentState = response;
      if (response?.manifest) {
        renderManifest(response.manifest);
      }

      renderEnabledState(response?.enabled !== false);

      const sessionView = describeLetterboxdStatus(response?.letterboxd);
      setPill(els.sessionBadge, sessionView.label, sessionView.tone);
      if (els.sessionDetail) {
        els.sessionDetail.textContent = sessionView.detail;
      }

      if (response?.googleIntegration?.message && els.googleDetail) {
        els.googleDetail.textContent = response.googleIntegration.message;
      }

      renderQuickLinks(response?.letterboxd);
    }

    async function refreshStatus() {
      showError('');
      if (els.refreshBtn) {
        els.refreshBtn.disabled = true;
      }

      try {
        const response = await sendMessage({ type: MSG.GET_POPUP_STATUS });
        if (!response?.ok) {
          const fallback = {
            enabled: currentEnabled,
            letterboxd: {
              state: 'unknown',
              verified: false,
              message: response?.error || 'Unable to reach extension background worker.',
            },
          };
          applyStatusResponse(fallback);
          showError(response?.error || 'Could not refresh status.');
          return response;
        }
        applyStatusResponse(response);
        return response;
      } finally {
        if (els.refreshBtn) {
          els.refreshBtn.disabled = false;
        }
      }
    }

    async function toggleEnabled() {
      if (isUpdatingToggle) return null;
      isUpdatingToggle = true;
      showError('');
      const nextEnabled = !currentEnabled;

      if (els.toggleBtn) {
        els.toggleBtn.disabled = true;
      }

      try {
        const response = await sendMessage({
          type: MSG.SET_ENABLED,
          payload: { enabled: nextEnabled },
        });
        if (!response?.ok) {
          renderEnabledState(currentEnabled);
          showError(response?.error || 'Failed to update extension setting.');
          return response;
        }
        renderEnabledState(response.enabled !== false);
        if (response.googleIntegration?.message && els.googleDetail) {
          els.googleDetail.textContent = response.googleIntegration.message;
        }
        return response;
      } finally {
        isUpdatingToggle = false;
        if (els.toggleBtn) {
          els.toggleBtn.disabled = false;
        }
      }
    }

    async function openQuickLink(buttonEl) {
      const url = buttonEl?.getAttribute?.('data-url');
      if (!url) return null;
      showError('');
      const response = await sendMessage({
        type: MSG.OPEN_URL,
        payload: { url },
      });
      if (!response?.ok) {
        showError(response?.error || 'Unable to open Letterboxd link.');
        return response;
      }
      if (typeof win.close === 'function') {
        win.close();
      }
      return response;
    }

    function bindEvents() {
      if (els.refreshBtn) {
        els.refreshBtn.addEventListener('click', () => {
          refreshStatus().catch(() => {});
        });
      }
      if (els.toggleBtn) {
        els.toggleBtn.addEventListener('click', () => {
          toggleEnabled().catch(() => {});
        });
      }
      for (const linkBtn of [els.linkLetterboxd, els.linkWatchlist, els.linkProfile, els.linkSupport]) {
        if (!linkBtn) continue;
        linkBtn.addEventListener('click', () => {
          openQuickLink(linkBtn).catch(() => {});
        });
      }
    }

    async function init() {
      renderManifest();
      renderQuickLinks(null);
      bindEvents();
      return refreshStatus();
    }

    return {
      init,
      refreshStatus,
      toggleEnabled,
      openQuickLink,
      applyStatusResponse,
      getState() {
        return {
          enabled: currentEnabled,
          status: currentState,
        };
      },
    };
  }

  root.LBQA.createPopupController = createPopupController;
  root.LBQA.describeLetterboxdStatus = describeLetterboxdStatus;

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage && root.document) {
    const startPopup = () => {
      const controller = createPopupController();
      controller.init().catch((err) => {
        console.error('[Letterboxd QuickAdd] Popup init error:', err);
      });
    };

    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', startPopup, { once: true });
    } else {
      startPopup();
    }
  }
})(globalThis);
