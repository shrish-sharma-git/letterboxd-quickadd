/**
 * Shadow DOM UI injector for Letterboxd QuickAdd.
 * Isolates all styles from Google Search, adapts to light/dark themes,
 * prevents duplicate hosts, and enforces low-confidence confirmation.
 */
(function initUiInjector(root) {
  'use strict';

  root.LBQA = root.LBQA || {};
  const { STATUS } = root.LBQA;

  const HOST_ATTR = 'data-lbqa-host';

  const STYLES = `
    :host {
      display: block;
      margin: 10px 0 6px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      --lbqa-bg: #1c2228;
      --lbqa-bg-hover: #252d36;
      --lbqa-border: rgba(255, 255, 255, 0.14);
      --lbqa-text: #eef2f6;
      --lbqa-muted: #9ab0c2;
      --lbqa-green: #00e054;
      --lbqa-green-soft: rgba(0, 224, 84, 0.14);
      --lbqa-green-border: rgba(0, 224, 84, 0.45);
      --lbqa-amber: #ff9c2a;
      --lbqa-amber-soft: rgba(255, 156, 42, 0.14);
      --lbqa-red: #ff6b6b;
      --lbqa-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
    }

    :host([data-theme="light"]) {
      --lbqa-bg: #1e242b;
      --lbqa-bg-hover: #28303a;
      --lbqa-border: rgba(20, 24, 28, 0.16);
      --lbqa-shadow: 0 2px 6px rgba(20, 24, 28, 0.12);
    }

    :host([data-theme="dark"]) {
      --lbqa-bg: #14181c;
      --lbqa-bg-hover: #1e252c;
      --lbqa-border: rgba(255, 255, 255, 0.16);
      --lbqa-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    }

    .lbqa-wrap {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
      max-width: 100%;
    }

    .lbqa-row {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }

    .lbqa-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 34px;
      padding: 0 13px;
      border-radius: 999px;
      border: 1px solid var(--lbqa-border);
      background: var(--lbqa-bg);
      color: var(--lbqa-text);
      font-size: 13px;
      font-weight: 600;
      line-height: 1;
      letter-spacing: 0.01em;
      cursor: pointer;
      box-shadow: var(--lbqa-shadow);
      transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.08s ease;
    }

    .lbqa-btn:hover:not(:disabled) {
      background: var(--lbqa-bg-hover);
      border-color: var(--lbqa-green-border);
    }

    .lbqa-btn:active:not(:disabled) {
      transform: translateY(1px);
    }

    .lbqa-btn:focus-visible {
      outline: 2px solid var(--lbqa-green);
      outline-offset: 2px;
    }

    .lbqa-btn:disabled {
      cursor: default;
      opacity: 0.85;
    }

    .lbqa-btn[data-state="ready"],
    .lbqa-btn[data-state="watched"] {
      border-color: var(--lbqa-green-border);
    }

    .lbqa-btn[data-state="in_watchlist"],
    .lbqa-btn[data-state="added"] {
      background: #14261c;
      border-color: var(--lbqa-green);
      color: #dfffe9;
    }

    .lbqa-btn[data-state="auth_required"],
    .lbqa-btn[data-state="challenge_required"] {
      border-color: rgba(255, 156, 42, 0.55);
    }

    .lbqa-btn[data-state="error"] {
      border-color: rgba(255, 107, 107, 0.55);
    }

    .lbqa-btn[data-state="not_found"] {
      color: var(--lbqa-muted);
    }

    .lbqa-dots {
      display: inline-flex;
      align-items: center;
      gap: 2.5px;
      flex-shrink: 0;
    }

    .lbqa-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      display: inline-block;
    }

    .lbqa-dot--o { background: #ff8000; }
    .lbqa-dot--g { background: #00e054; }
    .lbqa-dot--b { background: #40bcf4; }

    .lbqa-spinner {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      border: 2px solid rgba(255, 255, 255, 0.22);
      border-top-color: var(--lbqa-green);
      animation: lbqa-spin 0.75s linear infinite;
      flex-shrink: 0;
    }

    @keyframes lbqa-spin {
      to { transform: rotate(360deg); }
    }

    .lbqa-confirm {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding: 9px 12px;
      border-radius: 12px;
      background: var(--lbqa-bg);
      border: 1px solid rgba(255, 156, 42, 0.55);
      color: var(--lbqa-text);
      font-size: 12.5px;
      box-shadow: var(--lbqa-shadow);
      max-width: 320px;
    }

    .lbqa-confirm-title {
      font-weight: 600;
      color: #ffd099;
    }

    .lbqa-confirm-sub {
      color: var(--lbqa-muted);
      font-size: 11.5px;
    }

    .lbqa-confirm-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .lbqa-mini-btn {
      appearance: none;
      border-radius: 999px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--lbqa-border);
      background: rgba(255, 255, 255, 0.06);
      color: var(--lbqa-text);
    }

    .lbqa-mini-btn--primary {
      background: var(--lbqa-green);
      border-color: var(--lbqa-green);
      color: #0d1610;
    }

    .lbqa-mini-btn--primary:hover {
      filter: brightness(1.06);
    }

    .lbqa-mini-btn:hover:not(.lbqa-mini-btn--primary) {
      background: rgba(255, 255, 255, 0.12);
    }

    .lbqa-toast {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: 8px;
      background: var(--lbqa-bg);
      border: 1px solid var(--lbqa-green-border);
      color: var(--lbqa-text);
      font-size: 12px;
      box-shadow: var(--lbqa-shadow);
    }

    .lbqa-toast[data-kind="error"] {
      border-color: rgba(255, 107, 107, 0.55);
    }

    .lbqa-link {
      color: var(--lbqa-green);
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      background: none;
      border: none;
      padding: 0;
      font-size: inherit;
    }

    .lbqa-link:hover {
      text-decoration: underline;
    }
  `;

  function detectGoogleTheme(doc) {
    try {
      const body = doc.body;
      if (body && typeof root.getComputedStyle === 'function') {
        const bg = root.getComputedStyle(body).backgroundColor || '';
        const rgb = bg.match(/\d+/g);
        if (rgb && rgb.length >= 3) {
          const luminance =
            (0.2126 * Number(rgb[0]) + 0.7152 * Number(rgb[1]) + 0.0722 * Number(rgb[2])) / 255;
          return luminance < 0.45 ? 'dark' : 'light';
        }
      }
      if (typeof root.matchMedia === 'function' && root.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {
      // Fallback to light
    }
    return 'light';
  }

  function formatFilmLabel(film) {
    if (!film || !film.title) {
      return '';
    }
    return film.year ? `${film.title} (${film.year})` : `${film.title} (year unknown)`;
  }

  function getButtonPresentation(state, film, message) {
    const filmLabel = formatFilmLabel(film);
    switch (state) {
      case STATUS.CHECKING:
        return {
          label: 'Checking Letterboxd...',
          disabled: true,
          spinner: true,
          title: 'Checking Letterboxd status',
        };
      case STATUS.READY:
        return {
          label: '+ Add to Letterboxd',
          disabled: false,
          spinner: false,
          title: filmLabel ? `Add ${filmLabel} to your Letterboxd watchlist` : 'Add to Letterboxd watchlist',
        };
      case STATUS.ADDING:
        return {
          label: 'Adding...',
          disabled: true,
          spinner: true,
          title: 'Adding film to Letterboxd watchlist',
        };
      case STATUS.IN_WATCHLIST:
      case STATUS.ADDED:
        return {
          label: '✓ In Watchlist',
          disabled: false,
          spinner: false,
          title: filmLabel ? `${filmLabel} is in your watchlist (click to open)` : 'Open on Letterboxd',
        };
      case STATUS.WATCHED:
        return {
          label: 'Watched',
          disabled: false,
          spinner: false,
          title: filmLabel
            ? `${filmLabel} is marked watched — click to add to watchlist anyway`
            : 'Watched on Letterboxd — click to add to watchlist',
        };
      case STATUS.AUTH_REQUIRED:
        return {
          label: 'Sign in to Letterboxd',
          disabled: false,
          spinner: false,
          title: message || 'Sign in to Letterboxd in Chrome, then return here',
        };
      case STATUS.CHALLENGE_REQUIRED:
        return {
          label: 'Verify on Letterboxd',
          disabled: false,
          spinner: false,
          title: filmLabel
            ? `Open ${filmLabel} on Letterboxd to verify your browser session`
            : message || 'Open this Letterboxd film page to complete browser verification',
        };
      case STATUS.NOT_FOUND:
        return {
          label: 'Film not found',
          disabled: false,
          spinner: false,
          title: 'Click to search on Letterboxd',
        };
      case STATUS.LOW_CONFIDENCE:
        return {
          label: filmLabel ? `Confirm: ${filmLabel}` : 'Confirm movie match',
          disabled: false,
          spinner: false,
          title: 'Low-confidence match requires confirmation',
        };
      case STATUS.ERROR:
      default:
        return {
          label: 'Retry',
          disabled: false,
          spinner: false,
          title: message || 'Could not reach Letterboxd. Click to retry.',
        };
    }
  }

  function createLogoDots(doc) {
    const dots = doc.createElement('span');
    dots.className = 'lbqa-dots';
    dots.setAttribute('aria-hidden', 'true');
    for (const mod of ['o', 'g', 'b']) {
      const dot = doc.createElement('span');
      dot.className = `lbqa-dot lbqa-dot--${mod}`;
      dots.appendChild(dot);
    }
    return dots;
  }

  /**
   * Create a controller that manages at most one Shadow DOM host in the Google Search document.
   */
  function createUiController({ doc = root.document, onAction = () => {} } = {}) {
    let hostEl = null;
    let shadowRoot = null;
    let wrapEl = null;
    let currentView = null;
    let toastTimer = null;

    function removeExistingHosts(exceptHost = null) {
      const hosts = doc.querySelectorAll(`[${HOST_ATTR}="true"]`);
      for (const el of hosts) {
        if (el !== exceptHost) {
          el.remove();
        }
      }
    }

    function insertHost(target, host) {
      const { anchorEl, position } = target;
      if (!anchorEl) {
        return false;
      }
      if (position === 'after' && anchorEl.parentElement) {
        anchorEl.parentElement.insertBefore(host, anchorEl.nextSibling);
        return true;
      }
      if (typeof anchorEl.prepend === 'function') {
        anchorEl.prepend(host);
        return true;
      }
      anchorEl.appendChild(host);
      return true;
    }

    function ensureMounted(panelRoot, insertionTarget, signature) {
      removeExistingHosts(hostEl);

      if (!hostEl || !hostEl.isConnected || !panelRoot.contains(hostEl)) {
        if (hostEl) {
          hostEl.remove();
        }
        hostEl = doc.createElement('div');
        hostEl.setAttribute(HOST_ATTR, 'true');
        hostEl.setAttribute('data-lbqa-signature', signature || '');
        hostEl.setAttribute('data-theme', detectGoogleTheme(doc));

        shadowRoot = hostEl.attachShadow({ mode: 'open' });
        const styleEl = doc.createElement('style');
        styleEl.textContent = STYLES;
        wrapEl = doc.createElement('div');
        wrapEl.className = 'lbqa-wrap';
        shadowRoot.appendChild(styleEl);
        shadowRoot.appendChild(wrapEl);

        insertHost(insertionTarget, hostEl);
      } else {
        hostEl.setAttribute('data-lbqa-signature', signature || '');
        hostEl.setAttribute('data-theme', detectGoogleTheme(doc));
      }
    }

    function clearWrap() {
      while (wrapEl.firstChild) {
        wrapEl.removeChild(wrapEl.firstChild);
      }
    }

    function render(view) {
      if (!wrapEl) {
        return;
      }
      currentView = view;
      clearWrap();

      const { state, film = null, message = '', toast = null, confirmationDismissed = false } = view;
      const pres = getButtonPresentation(state, film, message);

      const row = doc.createElement('div');
      row.className = 'lbqa-row';

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'lbqa-btn';
      btn.setAttribute('data-state', state);
      btn.disabled = pres.disabled;
      btn.title = pres.title;
      btn.setAttribute('aria-label', pres.label);

      if (pres.spinner) {
        const spinner = doc.createElement('span');
        spinner.className = 'lbqa-spinner';
        spinner.setAttribute('aria-hidden', 'true');
        btn.appendChild(spinner);
      } else {
        btn.appendChild(createLogoDots(doc));
      }

      const labelSpan = doc.createElement('span');
      labelSpan.textContent = pres.label;
      btn.appendChild(labelSpan);

      btn.addEventListener('click', () => {
        onAction({ type: 'primary_click', state, film });
      });

      row.appendChild(btn);
      wrapEl.appendChild(row);

      // Low-confidence confirmation safeguard card
      if (state === STATUS.LOW_CONFIDENCE && !confirmationDismissed) {
        const card = doc.createElement('div');
        card.className = 'lbqa-confirm';
        card.setAttribute('role', 'region');
        card.setAttribute('aria-label', 'Confirm Letterboxd movie match');

        const titleEl = doc.createElement('div');
        titleEl.className = 'lbqa-confirm-title';
        titleEl.textContent = `Match uncertain: ${formatFilmLabel(film)}`;

        const subEl = doc.createElement('div');
        subEl.className = 'lbqa-confirm-sub';
        subEl.textContent = film?.isInWatchlist
          ? 'This film is already in your watchlist. Verify it is the right movie:'
          : 'Please confirm this is the exact film before adding to your watchlist:';

        const actionsEl = doc.createElement('div');
        actionsEl.className = 'lbqa-confirm-actions';

        if (!film?.isInWatchlist) {
          const confirmBtn = doc.createElement('button');
          confirmBtn.type = 'button';
          confirmBtn.className = 'lbqa-mini-btn lbqa-mini-btn--primary';
          confirmBtn.textContent = 'Confirm & Add';
          confirmBtn.addEventListener('click', () => {
            onAction({ type: 'confirm_low_confidence', film });
          });
          actionsEl.appendChild(confirmBtn);
        }

        if (film?.url) {
          const viewBtn = doc.createElement('button');
          viewBtn.type = 'button';
          viewBtn.className = 'lbqa-mini-btn';
          viewBtn.textContent = 'View on Letterboxd';
          viewBtn.addEventListener('click', () => {
            onAction({ type: 'open_film', film });
          });
          actionsEl.appendChild(viewBtn);
        }

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'lbqa-mini-btn';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => {
          onAction({ type: 'cancel_low_confidence', film });
        });
        actionsEl.appendChild(cancelBtn);

        card.appendChild(titleEl);
        card.appendChild(subEl);
        card.appendChild(actionsEl);
        wrapEl.appendChild(card);
      }

      const effectiveToast =
        toast && toast.text
          ? toast
          : state === STATUS.ERROR && message
            ? { kind: 'error', text: message }
            : null;

      if (effectiveToast && effectiveToast.text) {
        const toastEl = doc.createElement('div');
        toastEl.className = 'lbqa-toast';
        toastEl.setAttribute('data-kind', effectiveToast.kind || 'info');
        toastEl.setAttribute('role', 'status');

        const msgSpan = doc.createElement('span');
        msgSpan.textContent = effectiveToast.text;
        toastEl.appendChild(msgSpan);

        if (effectiveToast.linkUrl && effectiveToast.linkLabel) {
          const linkBtn = doc.createElement('button');
          linkBtn.type = 'button';
          linkBtn.className = 'lbqa-link';
          linkBtn.textContent = effectiveToast.linkLabel;
          linkBtn.addEventListener('click', () => {
            onAction({ type: 'open_url', url: effectiveToast.linkUrl });
          });
          toastEl.appendChild(linkBtn);
        }

        wrapEl.appendChild(toastEl);
      }
    }

    function mountOrUpdate(detection, view) {
      if (!detection || !detection.panelRoot || !detection.insertion) {
        unmount();
        return;
      }
      ensureMounted(detection.panelRoot, detection.insertion, detection.signature);
      render(view);

      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (view?.toast?.autoDismissMs) {
        toastTimer = setTimeout(() => {
          if (currentView && currentView.toast) {
            render({ ...currentView, toast: null });
          }
        }, view.toast.autoDismissMs);
      }
    }

    function unmount() {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      removeExistingHosts(null);
      hostEl = null;
      shadowRoot = null;
      wrapEl = null;
      currentView = null;
    }

    function getStateSnapshot() {
      return {
        mounted: Boolean(hostEl && hostEl.isConnected),
        view: currentView,
        shadowRoot,
      };
    }

    return {
      mountOrUpdate,
      unmount,
      getStateSnapshot,
    };
  }

  root.LBQA.ui = {
    createUiController,
    getButtonPresentation,
    detectGoogleTheme,
  };
})(globalThis);
