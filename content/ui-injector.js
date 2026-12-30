/**
 * Shadow DOM UI card injector for Letterboxd QuickAdd.
 * Renders a minimal dark Letterboxd-inspired card inside Google's Knowledge Panel,
 * reuses core DOM controls across state transitions (preserving focus and CSS transitions),
 * isolates all styles via Shadow DOM, and enforces verification & confirmation safeguards.
 */
(function initUiInjector(root) {
  'use strict';

  root.LBQA = root.LBQA || {};
  const { STATUS } = root.LBQA;

  const HOST_ATTR = 'data-lbqa-host';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const DEFAULT_TOAST_DISMISS_MS = 4500;
  const ERROR_TOAST_DISMISS_MS = 6000;

  const STYLES = `
    :host {
      display: block;
      width: 100%;
      box-sizing: border-box;
      margin: 12px 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      --lbqa-surface: #161b20;
      --lbqa-surface-inner: #1d242b;
      --lbqa-border: rgba(255, 255, 255, 0.11);
      --lbqa-text: #eef2f6;
      --lbqa-muted: #93a6b8;
      --lbqa-subtle: #788b9c;
      --lbqa-green: #00e054;
      --lbqa-green-bg: #13281b;
      --lbqa-green-bg-hover: #193725;
      --lbqa-green-border: rgba(0, 224, 84, 0.44);
      --lbqa-amber: #ffae42;
      --lbqa-amber-border: rgba(255, 174, 66, 0.45);
      --lbqa-red: #ff7b7b;
      --lbqa-red-border: rgba(255, 123, 123, 0.45);
    }

    :host([data-theme="light"]) {
      --lbqa-surface: #191f25;
      --lbqa-surface-inner: #212931;
      --lbqa-border: rgba(20, 24, 28, 0.18);
    }

    :host([data-theme="dark"]) {
      --lbqa-surface: #161b20;
      --lbqa-surface-inner: #1e252c;
      --lbqa-border: rgba(255, 255, 255, 0.11);
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    [hidden] {
      display: none !important;
    }

    .lbqa-card {
      position: relative;
      width: 100%;
      background: var(--lbqa-surface);
      border: 1px solid var(--lbqa-border);
      border-radius: 12px;
      padding: 12px 14px;
      color: var(--lbqa-text);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .lbqa-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    }

    .lbqa-brand-group {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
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

    .lbqa-titles {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }

    .lbqa-brand {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--lbqa-muted);
      line-height: 1.2;
    }

    .lbqa-subtitle {
      font-size: 11.5px;
      color: var(--lbqa-subtle);
      line-height: 1.25;
    }

    .lbqa-body {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      min-height: 34px;
    }

    .lbqa-movie {
      display: flex;
      align-items: baseline;
      gap: 6px;
      min-width: 0;
      flex: 1 1 120px;
      flex-wrap: wrap;
    }

    .lbqa-movie-title {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--lbqa-text);
      line-height: 1.3;
      word-break: break-word;
    }

    .lbqa-movie-year {
      font-size: 12px;
      font-weight: 500;
      color: var(--lbqa-muted);
      flex-shrink: 0;
    }

    .lbqa-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      height: 32px;
      min-width: 156px;
      max-width: 100%;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--lbqa-border);
      background: var(--lbqa-surface-inner);
      color: var(--lbqa-text);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      flex-shrink: 0;
      transition:
        background-color 180ms ease,
        border-color 180ms ease,
        color 180ms ease,
        opacity 180ms ease,
        transform 90ms ease;
    }

    .lbqa-btn:hover:not(:disabled) {
      background: #27303a;
      border-color: rgba(255, 255, 255, 0.25);
    }

    .lbqa-btn:active:not(:disabled) {
      transform: translateY(0.5px) scale(0.99);
    }

    .lbqa-btn:focus-visible,
    .lbqa-mini-btn:focus-visible,
    .lbqa-link:focus-visible,
    .lbqa-toast-close:focus-visible {
      outline: 2px solid var(--lbqa-green);
      outline-offset: 2px;
    }

    .lbqa-btn:disabled {
      cursor: default;
      opacity: 0.82;
    }

    .lbqa-btn[aria-busy="true"]:disabled {
      cursor: wait;
    }

    .lbqa-btn[data-state="ready"] {
      background: var(--lbqa-green-bg);
      border-color: var(--lbqa-green-border);
      color: #e2ffec;
    }

    .lbqa-btn[data-state="ready"]:hover:not(:disabled) {
      background: var(--lbqa-green-bg-hover);
      border-color: var(--lbqa-green);
    }

    .lbqa-btn[data-state="in_watchlist"],
    .lbqa-btn[data-state="added"] {
      background: #112419;
      border-color: var(--lbqa-green);
      color: #8cf2b0;
    }

    .lbqa-btn[data-state="in_watchlist"]:hover:not(:disabled),
    .lbqa-btn[data-state="added"]:hover:not(:disabled) {
      background: #163021;
    }

    .lbqa-btn[data-state="watched"] {
      background: #1a242c;
      border-color: rgba(64, 188, 244, 0.42);
      color: #cdeafd;
    }

    .lbqa-btn[data-state="watched"]:hover:not(:disabled) {
      background: #202d37;
      border-color: var(--lbqa-green-border);
    }

    .lbqa-btn[data-state="auth_required"],
    .lbqa-btn[data-state="challenge_required"],
    .lbqa-btn[data-state="low_confidence"] {
      border-color: var(--lbqa-amber-border);
      color: #ffd599;
    }

    .lbqa-btn[data-state="auth_required"]:hover:not(:disabled),
    .lbqa-btn[data-state="challenge_required"]:hover:not(:disabled),
    .lbqa-btn[data-state="low_confidence"]:hover:not(:disabled) {
      background: #28231c;
      border-color: var(--lbqa-amber);
    }

    .lbqa-btn[data-state="error"] {
      border-color: var(--lbqa-red-border);
      color: #ffb8b8;
    }

    .lbqa-btn[data-state="error"]:hover:not(:disabled) {
      background: #2a1d20;
      border-color: var(--lbqa-red);
    }

    .lbqa-btn[data-state="not_found"] {
      color: var(--lbqa-muted);
    }

    .lbqa-icon-slot {
      width: 14px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .lbqa-icon {
      width: 14px;
      height: 14px;
      display: block;
    }

    .lbqa-spinner {
      width: 13px;
      height: 13px;
      border-radius: 50%;
      border: 1.75px solid rgba(255, 255, 255, 0.16);
      border-top-color: var(--lbqa-green);
      animation: lbqa-spin 0.7s linear infinite;
      display: block;
    }

    @keyframes lbqa-spin {
      to { transform: rotate(360deg); }
    }

    .lbqa-confirm-slot:empty,
    .lbqa-toast-slot:empty {
      display: none;
    }

    .lbqa-confirm {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--lbqa-surface-inner);
      border: 1px solid var(--lbqa-amber-border);
      font-size: 12px;
    }

    .lbqa-confirm-title {
      font-weight: 600;
      color: #ffd599;
      line-height: 1.3;
    }

    .lbqa-confirm-sub {
      color: var(--lbqa-muted);
      font-size: 11.5px;
      line-height: 1.35;
    }

    .lbqa-confirm-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .lbqa-mini-btn {
      appearance: none;
      border-radius: 6px;
      padding: 5px 10px;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--lbqa-border);
      background: rgba(255, 255, 255, 0.05);
      color: var(--lbqa-text);
      transition: background-color 150ms ease, border-color 150ms ease;
    }

    .lbqa-mini-btn--primary {
      background: var(--lbqa-green);
      border-color: var(--lbqa-green);
      color: #0b140e;
    }

    .lbqa-mini-btn--primary:hover {
      background: #14eb65;
    }

    .lbqa-mini-btn:hover:not(.lbqa-mini-btn--primary) {
      background: rgba(255, 255, 255, 0.12);
    }

    .lbqa-toast-slot {
      position: absolute;
      left: 0;
      right: 0;
      top: calc(100% + 6px);
      z-index: 20;
    }

    .lbqa-toast {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 11px;
      border-radius: 9px;
      background: #182128;
      border: 1px solid var(--lbqa-green-border);
      color: var(--lbqa-text);
      font-size: 12px;
      line-height: 1.35;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.34);
      animation: lbqa-toast-in 160ms ease-out;
    }

    .lbqa-toast[data-kind="error"] {
      background: #23191c;
      border-color: var(--lbqa-red-border);
      color: #ffd0d0;
    }

    .lbqa-toast-msg {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      flex: 1 1 auto;
    }

    .lbqa-toast-text {
      min-width: 0;
      word-break: break-word;
    }

    .lbqa-toast-actions {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .lbqa-link {
      color: var(--lbqa-green);
      font-family: inherit;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      background: none;
      border: none;
      padding: 2px 4px;
      border-radius: 4px;
      font-size: inherit;
    }

    .lbqa-link:hover {
      text-decoration: underline;
    }

    .lbqa-toast-close {
      appearance: none;
      background: none;
      border: none;
      color: var(--lbqa-muted);
      cursor: pointer;
      padding: 2px 4px;
      border-radius: 4px;
      font-size: 14px;
      line-height: 1;
    }

    .lbqa-toast-close:hover {
      color: var(--lbqa-text);
    }

    @keyframes lbqa-toast-in {
      from {
        opacity: 0;
        transform: translateY(-3px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    @media (max-width: 340px) {
      .lbqa-btn {
        width: 100%;
        min-width: 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .lbqa-btn,
      .lbqa-mini-btn,
      .lbqa-toast {
        transition: none !important;
        animation: none !important;
      }
      .lbqa-btn:active:not(:disabled) {
        transform: none;
      }
      .lbqa-spinner {
        animation: none !important;
        border-color: var(--lbqa-green);
        opacity: 0.78;
      }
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
          icon: 'spinner',
          disabled: true,
          busy: true,
          title: 'Checking Letterboxd status',
        };
      case STATUS.READY:
        return {
          label: 'Add to Watchlist',
          icon: 'plus',
          disabled: false,
          busy: false,
          title: filmLabel ? `Add ${filmLabel} to your Letterboxd watchlist` : 'Add to Letterboxd watchlist',
        };
      case STATUS.ADDING:
        return {
          label: 'Adding...',
          icon: 'spinner',
          disabled: true,
          busy: true,
          title: 'Adding film to Letterboxd watchlist',
        };
      case STATUS.IN_WATCHLIST:
      case STATUS.ADDED:
        return {
          label: 'In Watchlist',
          icon: 'check',
          disabled: false,
          busy: false,
          title: filmLabel ? `${filmLabel} is in your watchlist (click to open)` : 'Open on Letterboxd',
        };
      case STATUS.WATCHED:
        return {
          label: 'Watched',
          icon: 'eye',
          disabled: false,
          busy: false,
          title: filmLabel
            ? `${filmLabel} is marked watched — click to add to watchlist anyway`
            : 'Watched on Letterboxd — click to add to watchlist',
        };
      case STATUS.AUTH_REQUIRED:
        return {
          label: 'Sign in to Letterboxd',
          icon: 'external',
          disabled: false,
          busy: false,
          title: message || 'Sign in to Letterboxd in Chrome, then return here',
        };
      case STATUS.CHALLENGE_REQUIRED:
        return {
          label: 'Verify on Letterboxd',
          icon: 'external',
          disabled: false,
          busy: false,
          title: filmLabel
            ? `Open ${filmLabel} on Letterboxd to verify your browser session`
            : message || 'Open this Letterboxd film page to complete browser verification',
        };
      case STATUS.NOT_FOUND:
        return {
          label: 'Film not found',
          icon: 'search',
          disabled: false,
          busy: false,
          title: 'Click to search on Letterboxd',
        };
      case STATUS.LOW_CONFIDENCE:
        return {
          label: filmLabel ? `Confirm: ${filmLabel}` : 'Confirm movie match',
          icon: 'alert',
          disabled: false,
          busy: false,
          title: 'Low-confidence match requires confirmation',
        };
      case STATUS.ERROR:
      default:
        return {
          label: 'Retry',
          icon: 'refresh',
          disabled: false,
          busy: false,
          title: message || 'Could not reach Letterboxd. Click to retry.',
        };
    }
  }

  function createSvgIcon(doc, iconName) {
    const create = (tag) =>
      typeof doc.createElementNS === 'function' ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag);

    const svg = create('svg');
    svg.setAttribute('class', 'lbqa-icon');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');

    const addPath = (d) => {
      const path = create('path');
      path.setAttribute('d', d);
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.75');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
    };

    switch (iconName) {
      case 'plus':
        addPath('M8 3.2v9.6M3.2 8h9.6');
        break;
      case 'check':
        addPath('M3.2 8.4l3.1 3.1L12.8 4.6');
        break;
      case 'eye':
        addPath('M1.6 8s2.4-4 6.4-4 6.4 4 6.4 4-2.4 4-6.4 4-6.4-4-6.4-4z');
        addPath('M8 9.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z');
        break;
      case 'external':
        addPath('M6.5 3.5H3.8a1.3 1.3 0 0 0-1.3 1.3v7.4a1.3 1.3 0 0 0 1.3 1.3h7.4a1.3 1.3 0 0 0 1.3-1.3V9.5');
        addPath('M9.5 2.5h4v4M13.3 2.7L7.5 8.5');
        break;
      case 'search':
        addPath('M7.2 12a4.8 4.8 0 1 0 0-9.6 4.8 4.8 0 0 0 0 9.6zM11 11l2.8 2.8');
        break;
      case 'alert':
        addPath('M8 2.6l5.6 10.2H2.4L8 2.6zM8 6.8v2.8M8 11.4h.01');
        break;
      case 'refresh':
      default:
        addPath('M13.2 8a5.2 5.2 0 1 1-1.3-3.4M13.2 2.8v2.6h-2.6');
        break;
    }

    return svg;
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

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  /**
   * Create a controller that manages at most one Shadow DOM card host in the Google Search document.
   */
  function createUiController({ doc = root.document, onAction = () => {} } = {}) {
    let hostEl = null;
    let shadowRoot = null;
    let cardEl = null;
    let movieTitleEl = null;
    let movieYearEl = null;
    let btnEl = null;
    let iconSlotEl = null;
    let btnLabelEl = null;
    let confirmSlotEl = null;
    let toastSlotEl = null;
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
      if (position === 'before' && anchorEl.parentElement) {
        anchorEl.parentElement.insertBefore(host, anchorEl);
        return true;
      }
      if (position === 'after' && anchorEl.parentElement) {
        anchorEl.parentElement.insertBefore(host, anchorEl.nextSibling);
        return true;
      }
      if (position === 'append') {
        anchorEl.appendChild(host);
        return true;
      }
      if (typeof anchorEl.prepend === 'function') {
        anchorEl.prepend(host);
        return true;
      }
      anchorEl.appendChild(host);
      return true;
    }

    function buildCardSkeleton() {
      cardEl = doc.createElement('section');
      cardEl.className = 'lbqa-card';
      cardEl.setAttribute('aria-label', 'Letterboxd QuickAdd');

      const header = doc.createElement('div');
      header.className = 'lbqa-header';

      const brandGroup = doc.createElement('div');
      brandGroup.className = 'lbqa-brand-group';
      brandGroup.appendChild(createLogoDots(doc));

      const titles = doc.createElement('div');
      titles.className = 'lbqa-titles';

      const brandEl = doc.createElement('div');
      brandEl.className = 'lbqa-brand';
      brandEl.textContent = 'LETTERBOXD QUICKADD';

      const subtitleEl = doc.createElement('div');
      subtitleEl.className = 'lbqa-subtitle';
      subtitleEl.textContent = 'Save movies to your watchlist';

      titles.appendChild(brandEl);
      titles.appendChild(subtitleEl);
      brandGroup.appendChild(titles);
      header.appendChild(brandGroup);
      cardEl.appendChild(header);

      const body = doc.createElement('div');
      body.className = 'lbqa-body';

      const movieInfo = doc.createElement('div');
      movieInfo.className = 'lbqa-movie';

      movieTitleEl = doc.createElement('span');
      movieTitleEl.className = 'lbqa-movie-title';
      movieInfo.appendChild(movieTitleEl);

      movieYearEl = doc.createElement('span');
      movieYearEl.className = 'lbqa-movie-year';
      movieInfo.appendChild(movieYearEl);

      btnEl = doc.createElement('button');
      btnEl.type = 'button';
      btnEl.className = 'lbqa-btn';

      iconSlotEl = doc.createElement('span');
      iconSlotEl.className = 'lbqa-icon-slot';
      iconSlotEl.setAttribute('aria-hidden', 'true');

      btnLabelEl = doc.createElement('span');
      btnLabelEl.className = 'lbqa-btn-label';

      btnEl.appendChild(iconSlotEl);
      btnEl.appendChild(btnLabelEl);

      // Single persistent click listener reads latest currentView so focus & CSS transitions survive updates
      btnEl.addEventListener('click', () => {
        if (!currentView || btnEl.disabled) {
          return;
        }
        onAction({
          type: 'primary_click',
          state: currentView.state,
          film: currentView.film || null,
        });
      });

      body.appendChild(movieInfo);
      body.appendChild(btnEl);
      cardEl.appendChild(body);

      confirmSlotEl = doc.createElement('div');
      confirmSlotEl.className = 'lbqa-confirm-slot';
      cardEl.appendChild(confirmSlotEl);

      toastSlotEl = doc.createElement('div');
      toastSlotEl.className = 'lbqa-toast-slot';
      cardEl.appendChild(toastSlotEl);
    }

    function ensureMounted(panelRoot, insertionTarget, signature) {
      const mountContainer = insertionTarget.containerEl || panelRoot;
      removeExistingHosts(hostEl);

      if (!hostEl || !hostEl.isConnected || !mountContainer.contains(hostEl)) {
        if (hostEl) {
          hostEl.remove();
        }
        hostEl = doc.createElement('div');
        hostEl.setAttribute(HOST_ATTR, 'true');
        hostEl.setAttribute('data-lbqa-signature', signature || '');
        hostEl.setAttribute('data-lbqa-placement', insertionTarget.placement || '');
        hostEl.setAttribute('data-theme', detectGoogleTheme(doc));

        shadowRoot = hostEl.attachShadow({ mode: 'open' });
        const styleEl = doc.createElement('style');
        styleEl.textContent = STYLES;
        buildCardSkeleton();
        shadowRoot.appendChild(styleEl);
        shadowRoot.appendChild(cardEl);

        insertHost(insertionTarget, hostEl);
      } else {
        hostEl.setAttribute('data-lbqa-signature', signature || '');
        hostEl.setAttribute('data-lbqa-placement', insertionTarget.placement || '');
        hostEl.setAttribute('data-theme', detectGoogleTheme(doc));
      }
    }

    function renderButton(state, film, message) {
      const pres = getButtonPresentation(state, film, message);
      btnEl.setAttribute('data-state', state);
      btnEl.disabled = pres.disabled;
      if (pres.busy) {
        btnEl.setAttribute('aria-busy', 'true');
      } else {
        btnEl.removeAttribute('aria-busy');
      }
      btnEl.title = pres.title;
      btnEl.setAttribute('aria-label', pres.label);

      if (iconSlotEl.getAttribute('data-icon') !== pres.icon) {
        clearNode(iconSlotEl);
        iconSlotEl.setAttribute('data-icon', pres.icon);
        if (pres.icon === 'spinner') {
          const spinner = doc.createElement('span');
          spinner.className = 'lbqa-spinner';
          iconSlotEl.appendChild(spinner);
        } else {
          iconSlotEl.appendChild(createSvgIcon(doc, pres.icon));
        }
      }

      if (btnLabelEl.textContent !== pres.label) {
        btnLabelEl.textContent = pres.label;
      }
    }

    function renderConfirmation(state, film, confirmationDismissed) {
      clearNode(confirmSlotEl);
      if (state !== STATUS.LOW_CONFIDENCE || confirmationDismissed) {
        return;
      }

      const confirmBox = doc.createElement('div');
      confirmBox.className = 'lbqa-confirm';
      confirmBox.setAttribute('role', 'region');
      confirmBox.setAttribute('aria-label', 'Confirm Letterboxd movie match');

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

      confirmBox.appendChild(titleEl);
      confirmBox.appendChild(subEl);
      confirmBox.appendChild(actionsEl);
      confirmSlotEl.appendChild(confirmBox);
    }

    function clearToastTimer() {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
    }

    function renderToast(toast) {
      clearNode(toastSlotEl);
      if (!toast || !toast.text) {
        return;
      }

      const toastEl = doc.createElement('div');
      toastEl.className = 'lbqa-toast';
      toastEl.setAttribute('data-kind', toast.kind || 'info');
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');

      const msgWrap = doc.createElement('div');
      msgWrap.className = 'lbqa-toast-msg';
      msgWrap.appendChild(createSvgIcon(doc, toast.kind === 'error' ? 'alert' : 'check'));

      const msgSpan = doc.createElement('span');
      msgSpan.className = 'lbqa-toast-text';
      msgSpan.textContent = toast.text;
      msgWrap.appendChild(msgSpan);
      toastEl.appendChild(msgWrap);

      const actionsEl = doc.createElement('div');
      actionsEl.className = 'lbqa-toast-actions';

      if (toast.linkUrl && toast.linkLabel) {
        const linkBtn = doc.createElement('button');
        linkBtn.type = 'button';
        linkBtn.className = 'lbqa-link';
        linkBtn.textContent = toast.linkLabel;
        linkBtn.addEventListener('click', () => {
          onAction({ type: 'open_url', url: toast.linkUrl });
        });
        actionsEl.appendChild(linkBtn);
      }

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'lbqa-toast-close';
      closeBtn.setAttribute('aria-label', 'Dismiss notification');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => {
        clearToastTimer();
        if (currentView) {
          currentView = { ...currentView, toast: null };
        }
        renderToast(null);
      });
      actionsEl.appendChild(closeBtn);

      toastEl.appendChild(actionsEl);
      toastSlotEl.appendChild(toastEl);
    }

    function render(view) {
      if (!cardEl) {
        return;
      }
      currentView = view;

      const {
        state,
        film = null,
        query = null,
        message = '',
        toast = null,
        confirmationDismissed = false,
      } = view;

      const displayTitle = film?.title || query?.title || 'Movie';
      const displayYear = film?.year ?? query?.year ?? null;
      if (movieTitleEl.textContent !== displayTitle) {
        movieTitleEl.textContent = displayTitle;
      }
      if (displayYear) {
        movieYearEl.textContent = String(displayYear);
        movieYearEl.hidden = false;
      } else {
        movieYearEl.textContent = '';
        movieYearEl.hidden = true;
      }

      renderButton(state, film, message);
      renderConfirmation(state, film, confirmationDismissed);

      const effectiveToast =
        toast && toast.text
          ? toast
          : state === STATUS.ERROR && message
            ? { kind: 'error', text: message, autoDismissMs: ERROR_TOAST_DISMISS_MS }
            : null;

      renderToast(effectiveToast);

      clearToastTimer();
      if (effectiveToast && effectiveToast.text) {
        const dismissMs =
          typeof effectiveToast.autoDismissMs === 'number'
            ? effectiveToast.autoDismissMs
            : effectiveToast.kind === 'error'
              ? ERROR_TOAST_DISMISS_MS
              : DEFAULT_TOAST_DISMISS_MS;

        if (dismissMs > 0) {
          toastTimer = setTimeout(() => {
            toastTimer = null;
            if (currentView) {
              currentView = { ...currentView, toast: null };
            }
            if (toastSlotEl) {
              renderToast(null);
            }
          }, dismissMs);
          toastTimer.unref?.();
        }
      }
    }

    function mountOrUpdate(detection, view) {
      if (!detection || !detection.panelRoot || !detection.insertion) {
        unmount();
        return;
      }
      ensureMounted(detection.panelRoot, detection.insertion, detection.signature);
      render(view);
    }

    function unmount() {
      clearToastTimer();
      removeExistingHosts(null);
      hostEl = null;
      shadowRoot = null;
      cardEl = null;
      movieTitleEl = null;
      movieYearEl = null;
      btnEl = null;
      iconSlotEl = null;
      btnLabelEl = null;
      confirmSlotEl = null;
      toastSlotEl = null;
      currentView = null;
    }

    function getStateSnapshot() {
      return {
        mounted: Boolean(hostEl && hostEl.isConnected),
        view: currentView,
        shadowRoot,
        hostEl,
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
