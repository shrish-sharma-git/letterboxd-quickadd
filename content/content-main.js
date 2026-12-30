/**
 * Content script orchestrator for Letterboxd QuickAdd.
 * Connects Google Search detection, Shadow DOM UI, and background service worker messaging.
 */
(function initContentMain(root) {
  'use strict';

  root.LBQA = root.LBQA || {};

  function defaultSendMessage(message) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, error: 'Extension messaging unavailable.' });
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
        resolve({ ok: false, error: err?.message || 'Failed to message extension.' });
      }
    });
  }

  function createContentController({
    doc = root.document,
    win = root,
    sendMessage = defaultSendMessage,
    detector = root.LBQA.detector,
    uiFactory = root.LBQA.ui?.createUiController,
    constants = root.LBQA,
    storageSync = typeof chrome !== 'undefined' ? chrome.storage?.sync : null,
    storageOnChanged = typeof chrome !== 'undefined' ? chrome.storage?.onChanged : null,
  } = {}) {
    const {
      MSG,
      STATUS,
      URLS,
      STORAGE_KEYS = { ENABLED: 'lbqa_enabled' },
      debugLog = () => {},
    } = constants;
    const enabledKey = STORAGE_KEYS.ENABLED || 'lbqa_enabled';

    let currentDetection = null;
    let currentView = null;
    let requestCounter = 0;
    let debounceTimer = null;
    let observer = null;
    let started = false;
    let enabled = true;
    let enabledLoaded = !storageSync || typeof storageSync.get !== 'function';
    let enabledLoadPromise = null;

    function loadEnabledState() {
      if (enabledLoaded) {
        return Promise.resolve(enabled);
      }
      if (!storageSync || typeof storageSync.get !== 'function') {
        enabled = true;
        enabledLoaded = true;
        return Promise.resolve(true);
      }
      if (enabledLoadPromise) {
        return enabledLoadPromise;
      }

      enabledLoadPromise = new Promise((resolve) => {
        try {
          let settled = false;
          const finish = (items) => {
            if (settled) return;
            settled = true;
            enabled = items?.[enabledKey] !== false;
            enabledLoaded = true;
            enabledLoadPromise = null;
            resolve(enabled);
          };

          const maybePromise = storageSync.get({ [enabledKey]: true }, (items) => {
            finish(items);
          });
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(finish, () => finish({ [enabledKey]: true }));
          }
        } catch {
          enabled = true;
          enabledLoaded = true;
          enabledLoadPromise = null;
          resolve(true);
        }
      });

      return enabledLoadPromise;
    }

    function unmountAndReset() {
      requestCounter++;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      currentDetection = null;
      currentView = null;
      ui.unmount();
    }

    function applyEnabledState(nextEnabled) {
      const normalized = nextEnabled !== false;
      const changed = normalized !== enabled || !enabledLoaded;
      enabled = normalized;
      enabledLoaded = true;

      if (!enabled) {
        unmountAndReset();
        return;
      }

      if (changed && started) {
        evaluatePage({ force: true }).catch((err) => {
          console.error('[Letterboxd QuickAdd] Evaluation error after enable:', err);
        });
      }
    }

    function handleStorageChange(changes, areaName) {
      if (areaName && areaName !== 'sync') {
        return;
      }
      if (!changes || !(enabledKey in changes)) {
        return;
      }
      applyEnabledState(changes[enabledKey]?.newValue !== false);
    }

    const ui = uiFactory({
      doc,
      onAction(action) {
        handleUiAction(action).catch((err) => {
          console.error('[Letterboxd QuickAdd] Action handler error:', err);
        });
      },
    });

    function buildViewFromResponse(res, query = currentDetection?.query || null) {
      if (!res) {
        return {
          state: STATUS.ERROR,
          film: null,
          query,
          message: 'No response from Letterboxd QuickAdd background worker.',
        };
      }

      if (res.status === STATUS.AUTH_REQUIRED) {
        return {
          state: STATUS.AUTH_REQUIRED,
          film: res.film || null,
          query,
          message: res.message || 'Please sign in to Letterboxd.',
        };
      }

      if (res.status === STATUS.CHALLENGE_REQUIRED) {
        if (!res.film?.url) {
          return {
            state: STATUS.ERROR,
            film: null,
            query,
            message:
              res.message ||
              'Could not verify film on Letterboxd. Click Retry to try again.',
          };
        }
        return {
          state: STATUS.CHALLENGE_REQUIRED,
          film: res.film,
          query,
          message: res.message || 'Verify your browser session on this Letterboxd film page.',
        };
      }

      if (res.status === STATUS.NOT_FOUND) {
        return {
          state: STATUS.NOT_FOUND,
          film: res.film || null,
          query,
          message: res.message || 'Film not found on Letterboxd.',
        };
      }

      if (res.status === STATUS.LOW_CONFIDENCE) {
        return {
          state: STATUS.LOW_CONFIDENCE,
          film: res.film || null,
          query,
          message: res.message || '',
          confirmationDismissed: false,
        };
      }

      if (res.status === STATUS.IN_WATCHLIST) {
        return {
          state: STATUS.IN_WATCHLIST,
          film: res.film || null,
          query,
          message: res.message || '',
          toast: res.alreadyInWatchlist
            ? {
                kind: 'info',
                text: res.message || 'Already in your watchlist.',
                linkUrl: res.film?.url,
                linkLabel: 'View',
                autoDismissMs: 4500,
              }
            : null,
        };
      }

      if (res.status === STATUS.ADDED) {
        return {
          state: STATUS.ADDED,
          film: res.film || null,
          query,
          message: res.message || '',
          toast: {
            kind: 'success',
            text: res.message || 'Added to your Letterboxd watchlist.',
            linkUrl: res.film?.url,
            linkLabel: 'Open',
            autoDismissMs: 5000,
          },
        };
      }

      if (res.status === STATUS.WATCHED) {
        return {
          state: STATUS.WATCHED,
          film: res.film || null,
          query,
          message: res.message || '',
        };
      }

      if (res.status === STATUS.READY) {
        return {
          state: STATUS.READY,
          film: res.film || null,
          query,
          message: '',
        };
      }

      return {
        state: STATUS.ERROR,
        film: res.film || null,
        query,
        message: res.message || res.error || 'Could not reach Letterboxd.',
      };
    }

    async function runMovieCheck(detection) {
      const token = ++requestCounter;
      currentDetection = detection;
      currentView = {
        state: STATUS.CHECKING,
        film: { title: detection.query.title, year: detection.query.year },
        query: detection.query,
        message: '',
      };
      ui.mountOrUpdate(detection, currentView);

      debugLog('content-main', 'sending CHECK_MOVIE', {
        title: detection.query.title,
        year: detection.query.year,
      });

      const response = await sendMessage({
        type: MSG.CHECK_MOVIE,
        payload: { query: detection.query },
      });

      debugLog('content-main', 'received CHECK_MOVIE', {
        ok: Boolean(response?.ok),
        status: response?.status ?? null,
        filmSlug: response?.film?.slug ?? null,
      });

      if (token !== requestCounter) {
        return;
      }

      if (response?.disabled || response?.reason === 'extension_disabled' || !enabled) {
        unmountAndReset();
        return;
      }

      currentView = buildViewFromResponse(response, detection.query);
      ui.mountOrUpdate(detection, currentView);
    }

    async function performAdd(film, { confirmedLowConfidence = false } = {}) {
      if (!currentDetection || !film?.slug || currentView?.state === STATUS.ADDING) {
        return;
      }
      const token = ++requestCounter;
      const previousView = currentView;

      currentView = {
        state: STATUS.ADDING,
        film,
        query: currentDetection.query,
        message: '',
      };
      ui.mountOrUpdate(currentDetection, currentView);

      const response = await sendMessage({
        type: MSG.ADD_TO_WATCHLIST,
        payload: {
          slug: film.slug,
          productionUid: film.productionUid,
          lid: film.lid ?? null,
          title: film.title,
          year: film.year,
          confidence: film.confidence || 'high',
          confirmedLowConfidence,
        },
      });

      if (token !== requestCounter) {
        return;
      }

      if (response?.disabled || response?.reason === 'extension_disabled' || !enabled) {
        unmountAndReset();
        return;
      }

      const nextView = buildViewFromResponse(response, currentDetection.query);
      debugLog('content-main', 'final UI status after add', {
        title: film.title,
        productionUid: film.productionUid,
        status: nextView.state,
      });
      if (nextView.state === STATUS.ERROR && previousView) {
        nextView.toast = {
          kind: 'error',
          text: nextView.message,
          autoDismissMs: 6000,
        };
      }
      currentView = nextView;
      ui.mountOrUpdate(currentDetection, currentView);
    }

    async function handleUiAction(action) {
      if (!action) {
        return;
      }

      if (action.type === 'open_url' && action.url) {
        await sendMessage({ type: MSG.OPEN_URL, payload: { url: action.url } });
        return;
      }

      if (action.type === 'open_film' && action.film?.url) {
        await sendMessage({ type: MSG.OPEN_URL, payload: { url: action.film.url } });
        return;
      }

      if (action.type === 'cancel_low_confidence') {
        if (currentDetection && currentView) {
          currentView = { ...currentView, confirmationDismissed: true };
          ui.mountOrUpdate(currentDetection, currentView);
        }
        return;
      }

      if (action.type === 'confirm_low_confidence') {
        await performAdd(action.film, { confirmedLowConfidence: true });
        return;
      }

      if (action.type === 'primary_click') {
        const { state, film } = action;
        if (state === STATUS.READY || state === STATUS.WATCHED) {
          await performAdd(film, { confirmedLowConfidence: false });
          return;
        }
        if (state === STATUS.LOW_CONFIDENCE) {
          if (currentDetection && currentView) {
            currentView = { ...currentView, confirmationDismissed: false };
            ui.mountOrUpdate(currentDetection, currentView);
          }
          return;
        }
        if (state === STATUS.IN_WATCHLIST || state === STATUS.ADDED) {
          if (film?.url) {
            await sendMessage({ type: MSG.OPEN_URL, payload: { url: film.url } });
          }
          return;
        }
        if (state === STATUS.AUTH_REQUIRED) {
          await sendMessage({ type: MSG.OPEN_URL, payload: { url: URLS.SIGN_IN } });
          return;
        }
        if (state === STATUS.CHALLENGE_REQUIRED) {
          if (film?.url) {
            await sendMessage({ type: MSG.OPEN_URL, payload: { url: film.url } });
          } else if (currentDetection) {
            await runMovieCheck(currentDetection);
          }
          return;
        }
        if (state === STATUS.NOT_FOUND) {
          const title = currentDetection?.query?.title || '';
          if (title) {
            const searchUrl = `${URLS.SEARCH_FILMS_BASE}${encodeURIComponent(title)}/`;
            await sendMessage({ type: MSG.OPEN_URL, payload: { url: searchUrl } });
          }
          return;
        }
        if (state === STATUS.ERROR && currentDetection) {
          await runMovieCheck(currentDetection);
        }
      }
    }

    async function evaluatePage({ force = false } = {}) {
      if (!enabledLoaded) {
        await loadEnabledState();
      }
      if (!enabled) {
        if (currentDetection || ui.getStateSnapshot().mounted) {
          unmountAndReset();
        }
        return;
      }

      const detection = detector.detectMovieFromDocument(doc);
      if (!detection) {
        if (currentDetection) {
          requestCounter++;
          currentDetection = null;
          currentView = null;
          ui.unmount();
        }
        return;
      }

      const snapshot = ui.getStateSnapshot();
      const sameSignature = currentDetection && currentDetection.signature === detection.signature;

      // Avoid repeated network requests when the same Knowledge Panel is still active
      if (!force && sameSignature) {
        if (!snapshot.mounted && currentView) {
          currentDetection = detection;
          ui.mountOrUpdate(detection, currentView);
        }
        return;
      }

      await runMovieCheck(detection);
    }

    function scheduleEvaluate() {
      if (enabledLoaded && !enabled) {
        return;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        evaluatePage().catch((err) => {
          console.error('[Letterboxd QuickAdd] Evaluation error:', err);
        });
      }, 150);
    }

    function onVisibilityOrFocus() {
      if (enabledLoaded && !enabled) {
        return;
      }
      if (doc.visibilityState && doc.visibilityState !== 'visible') {
        return;
      }
      if (
        currentDetection &&
        currentView &&
        (currentView.state === STATUS.AUTH_REQUIRED ||
          currentView.state === STATUS.CHALLENGE_REQUIRED ||
          currentView.state === STATUS.ERROR)
      ) {
        debugLog('content-main', 'rechecking status on return to tab', {
          state: currentView.state,
        });
        evaluatePage({ force: true }).catch(() => {});
      }
    }

    function start() {
      started = true;

      if (storageOnChanged && typeof storageOnChanged.addListener === 'function') {
        storageOnChanged.addListener(handleStorageChange);
      }

      if (enabledLoaded) {
        if (enabled) {
          evaluatePage().catch((err) => {
            console.error('[Letterboxd QuickAdd] Initial evaluation error:', err);
          });
        }
      } else {
        loadEnabledState()
          .then((isEnabled) => {
            if (started && isEnabled) {
              return evaluatePage();
            }
          })
          .catch((err) => {
            console.error('[Letterboxd QuickAdd] Initial evaluation error:', err);
          });
      }

      if (typeof win.MutationObserver === 'function' && doc.body) {
        observer = new win.MutationObserver(() => {
          scheduleEvaluate();
        });
        observer.observe(doc.body, { childList: true, subtree: true });
      }

      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', onVisibilityOrFocus);
      }
      if (typeof win.addEventListener === 'function') {
        win.addEventListener('focus', onVisibilityOrFocus);
      }
    }

    function stop() {
      started = false;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', onVisibilityOrFocus);
      }
      if (typeof win.removeEventListener === 'function') {
        win.removeEventListener('focus', onVisibilityOrFocus);
      }
      if (storageOnChanged && typeof storageOnChanged.removeListener === 'function') {
        storageOnChanged.removeListener(handleStorageChange);
      }
      ui.unmount();
    }

    return {
      start,
      stop,
      evaluatePage,
      handleUiAction,
      onVisibilityOrFocus,
      getSnapshot() {
        return {
          enabled,
          detection: currentDetection,
          view: currentView,
          ui: ui.getStateSnapshot(),
        };
      },
    };
  }

  root.LBQA.createContentController = createContentController;

  // Auto-start only inside the Chrome content script environment
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage && root.document) {
    const controller = createContentController();
    controller.start();
  }
})(globalThis);
