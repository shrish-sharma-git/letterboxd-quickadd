/**
 * Google Search movie Knowledge Panel detector for Letterboxd QuickAdd.
 * Anchors on semantic attributes and external film links rather than obfuscated CSS classes.
 */
(function initGoogleDetector(root) {
  'use strict';

  root.LBQA = root.LBQA || {};

  const NEGATIVE_ATTRID_PREFIXES = [
    'kc:/tv/',
    'kc:/people/',
    'kc:/book/',
    'kc:/music/',
    'kc:/video_games/',
    'kc:/organization/',
    'kc:/location/',
    'kc:/sports/',
  ];

  const NEGATIVE_SUBTITLE_RE =
    /\b(tv\s*series|tv\s*show|television\s*series|tv\s*programme|tv\s*program|sitcom|animated\s*series|web\s*series|seasons?|episodes?|actor|actress|filmmaker|screenwriter|musician|singer|band|album|song|novel|book\s+by|video\s+game|author|born\s+\d{4})\b/i;

  const POSITIVE_FILM_SUBTITLE_RE =
    /\b(film|movie|motion\s*picture|documentary|animated\s*film|short\s*film)\b/i;

  const RUNTIME_PATTERN_RE = /\b\d+h(?:\s*\d+m)?\b|\b\d{2,3}\s*min(?:utes?)?\b/i;
  const YEAR_RE = /\b(18\d{2}|19\d{2}|20\d{2})\b/;

  function cleanText(value) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  }

  function normalizeForMatch(value) {
    return cleanText(value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['’`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function titleAppearsInText(title, text) {
    const normTitle = normalizeForMatch(title);
    const normText = normalizeForMatch(text);
    if (!normTitle || !normText) {
      return false;
    }
    return normText.includes(normTitle);
  }

  function findPanelRoot(doc) {
    const titleEl =
      doc.querySelector('#rhs [data-attrid="title"]') ||
      doc.querySelector('[data-attrid="title"]');

    if (titleEl) {
      const container =
        titleEl.closest('.kp-wholepage, #rhs, [role="complementary"]') ||
        titleEl.closest('[data-md], .kp-header, #rcnt') ||
        titleEl.parentElement;
      if (container) {
        return { panelRoot: container, titleEl };
      }
    }

    const rhsHeading = doc.querySelector('#rhs [role="heading"][aria-level="2"], #rhs h2');
    if (rhsHeading) {
      const container =
        rhsHeading.closest('.kp-wholepage, #rhs, [role="complementary"]') ||
        rhsHeading.closest('.kp-header') ||
        rhsHeading.parentElement;
      if (container) {
        return { panelRoot: container, titleEl: rhsHeading };
      }
    }

    return null;
  }

  function extractSubtitleText(panelRoot, titleEl) {
    const subtitleEl =
      panelRoot.querySelector('[data-attrid="subtitle"]') ||
      panelRoot.querySelector('[data-attrid^="kc:/film/"] [data-attrid="subtitle"]');

    if (subtitleEl) {
      return { subtitleText: cleanText(subtitleEl.textContent), subtitleEl };
    }

    // Fallback: inspect immediate sibling after title element
    const sibling = titleEl?.nextElementSibling;
    if (sibling) {
      const siblingText = cleanText(sibling.textContent);
      if (siblingText && siblingText.length <= 120) {
        return { subtitleText: siblingText, subtitleEl: sibling };
      }
    }

    return { subtitleText: '', subtitleEl: null };
  }

  function hasAttridPrefix(panelRoot, prefixes) {
    const attrNodes = panelRoot.querySelectorAll('[data-attrid]');
    for (const node of attrNodes) {
      const attrid = (node.getAttribute('data-attrid') || '').toLowerCase();
      if (prefixes.some((prefix) => attrid.startsWith(prefix))) {
        return true;
      }
    }
    return false;
  }

  function unwrapGoogleHref(rawHref) {
    if (typeof rawHref !== 'string' || !rawHref) {
      return '';
    }
    if (rawHref.startsWith('/url?')) {
      try {
        const parsed = new URL(`https://www.google.com${rawHref}`);
        return parsed.searchParams.get('q') || parsed.searchParams.get('url') || rawHref;
      } catch {
        return rawHref;
      }
    }
    return rawHref;
  }

  function extractIdentifiersFromAnchors(anchors, expectedTitle, requireTitleMatch) {
    let letterboxdSlug = null;
    let imdbId = null;
    let tmdbId = null;

    for (const anchor of anchors) {
      const href = unwrapGoogleHref(anchor.getAttribute('href') || '');
      if (!href) {
        continue;
      }

      if (requireTitleMatch) {
        const anchorContext = cleanText(
          anchor.textContent || anchor.closest('[data-snf], .g, .MjjYud')?.textContent || ''
        );
        if (anchorContext && !titleAppearsInText(expectedTitle, anchorContext)) {
          continue;
        }
      }

      if (!letterboxdSlug) {
        const lbMatch = href.match(/https?:\/\/(?:www\.)?letterboxd\.com\/film\/([a-z0-9-]+)(?:\/|$|\?)/i);
        if (lbMatch) {
          letterboxdSlug = lbMatch[1].toLowerCase();
        }
      }

      if (!imdbId) {
        const imdbMatch = href.match(/https?:\/\/(?:www\.|m\.)?imdb\.com\/title\/(tt\d+)/i);
        if (imdbMatch) {
          imdbId = imdbMatch[1].toLowerCase();
        }
      }

      if (!tmdbId) {
        const tmdbMatch = href.match(/https?:\/\/(?:www\.)?themoviedb\.org\/movie\/(\d+)/i);
        if (tmdbMatch) {
          tmdbId = tmdbMatch[1];
        }
      }
    }

    return { letterboxdSlug, imdbId, tmdbId };
  }

  function extractReleaseYear(panelRoot, subtitleText) {
    const subtitleYear = subtitleText.match(YEAR_RE);
    if (subtitleYear) {
      return Number.parseInt(subtitleYear[1], 10);
    }

    const releaseNodes = panelRoot.querySelectorAll(
      '[data-attrid*="release_date"], [data-attrid*="initial_release"], [data-attrid*="year"]'
    );
    for (const node of releaseNodes) {
      const match = cleanText(node.textContent).match(YEAR_RE);
      if (match) {
        return Number.parseInt(match[1], 10);
      }
    }

    return null;
  }

  function extractDirector(panelRoot) {
    const directorLink = panelRoot.querySelector(
      '[data-attrid*="director"] a, [data-attrid*="directed_by"] a'
    );
    if (directorLink) {
      const text = cleanText(directorLink.textContent).replace(/^director:?\s*/i, '');
      if (text && text.length <= 80) {
        return text;
      }
    }

    const directorSpans = panelRoot.querySelectorAll('[data-attrid*="director"] span');
    for (let i = directorSpans.length - 1; i >= 0; i--) {
      const text = cleanText(directorSpans[i].textContent).replace(/^director:?\s*/i, '');
      if (text && text.length <= 80) {
        return text;
      }
    }

    return null;
  }

  function resolveEffectivePanel(doc, panelRoot) {
    const rhsWhole =
      doc.querySelector('#rhs .kp-wholepage') ||
      doc.querySelector('#rhs [role="complementary"]') ||
      doc.querySelector('#rhs');
    return rhsWhole || panelRoot;
  }

  function findSectionBlock(node, effectivePanel, titleEl, forbiddenSelector) {
    if (!node || node === effectivePanel) {
      return null;
    }

    let cur = node;
    while (cur.parentElement && cur.parentElement !== effectivePanel) {
      const parent = cur.parentElement;
      if (titleEl && parent.contains(titleEl)) {
        break;
      }
      if (forbiddenSelector && typeof parent.querySelector === 'function' && parent.querySelector(forbiddenSelector)) {
        break;
      }
      cur = parent;
    }

    if (cur === effectivePanel || (titleEl && cur.contains(titleEl))) {
      return null;
    }
    return cur;
  }

  function findRatingsAnchor(effectivePanel, titleEl) {
    const explicitRatings =
      effectivePanel.querySelector('[data-attrid="kc:/film/film:reviews"]') ||
      effectivePanel.querySelector('[data-attrid*="reviews"]') ||
      effectivePanel.querySelector('[data-attrid*="rating"]') ||
      effectivePanel.querySelector('[data-attrid*="critic"]');

    const ratingLink =
      effectivePanel.querySelector('a[href*="rottentomatoes.com/m/"]') ||
      effectivePanel.querySelector('a[href*="metacritic.com/movie/"]') ||
      effectivePanel.querySelector('a[href*="imdb.com/title/tt"]');

    const candidate = explicitRatings || ratingLink;
    if (!candidate) {
      return null;
    }

    const forbidden =
      '[data-attrid*="release_date"], [data-attrid*="initial_release"], [data-attrid*="director"], [data-attrid*="directed_by"]';
    return findSectionBlock(candidate, effectivePanel, titleEl, forbidden);
  }

  function findInfoCardsAnchor(effectivePanel, titleEl) {
    const infoNode =
      effectivePanel.querySelector('[data-attrid*="release_date"]') ||
      effectivePanel.querySelector('[data-attrid*="initial_release"]') ||
      effectivePanel.querySelector('[data-attrid*="director"]') ||
      effectivePanel.querySelector('[data-attrid*="directed_by"]');

    if (!infoNode) {
      return null;
    }

    const forbidden =
      '[data-attrid*="reviews"], [data-attrid*="rating"], [data-attrid*="description"], [data-attrid*="watchlist"]';
    return findSectionBlock(infoNode, effectivePanel, titleEl, forbidden);
  }

  function findInsertionTarget(doc, panelRoot, titleEl, subtitleEl) {
    const effectivePanel = resolveEffectivePanel(doc, panelRoot);

    // 1. Preferred: directly below the Ratings section (which sits above Release date / Director)
    const ratingsBlock = findRatingsAnchor(effectivePanel, titleEl);
    if (ratingsBlock && ratingsBlock.parentElement) {
      return { containerEl: effectivePanel, anchorEl: ratingsBlock, position: 'after', placement: 'below_ratings' };
    }

    // 2. Directly above Release date / Director fact cards
    const infoBlock = findInfoCardsAnchor(effectivePanel, titleEl);
    if (infoBlock && infoBlock.parentElement) {
      return { containerEl: effectivePanel, anchorEl: infoBlock, position: 'before', placement: 'above_info_cards' };
    }

    // 3. After Watchlist / About description block inside the right-hand panel (never beside title)
    const watchOrDesc =
      effectivePanel.querySelector('[data-attrid*="watchlist"]') ||
      effectivePanel.querySelector('button[aria-label*="Want to watch" i]') ||
      effectivePanel.querySelector('[role="button"][aria-label*="Want to watch" i]') ||
      effectivePanel.querySelector('[data-attrid="description"]');

    if (watchOrDesc) {
      const block = findSectionBlock(watchOrDesc, effectivePanel, titleEl, null) || watchOrDesc;
      if (block && block !== effectivePanel && block.parentElement && (!titleEl || !block.contains(titleEl))) {
        return { containerEl: effectivePanel, anchorEl: block, position: 'after', placement: 'panel_section_fallback' };
      }
    }

    // 4. Below Knowledge Panel header / subtitle block, or prepended cleanly inside effectivePanel
    const headerBlock =
      (subtitleEl && subtitleEl.closest?.('.kp-header')) ||
      (titleEl && titleEl.closest?.('.kp-header'));
    if (headerBlock && headerBlock.parentElement && effectivePanel.contains(headerBlock)) {
      return { containerEl: effectivePanel, anchorEl: headerBlock, position: 'after', placement: 'below_header' };
    }

    if (subtitleEl && subtitleEl.parentElement && effectivePanel.contains(subtitleEl) && (!titleEl || !subtitleEl.contains(titleEl))) {
      return { containerEl: effectivePanel, anchorEl: subtitleEl, position: 'after', placement: 'below_subtitle' };
    }

    return { containerEl: effectivePanel, anchorEl: effectivePanel, position: 'prepend', placement: 'panel_prepend' };
  }

  /**
   * Inspect the current Google Search document and return either a verified movie candidate
   * with its Knowledge Panel insertion target, or `null` if not a movie search.
   */
  function detectMovieFromDocument(doc = root.document) {
    if (!doc || typeof doc.querySelector !== 'function') {
      return null;
    }

    const found = findPanelRoot(doc);
    if (!found) {
      return null;
    }

    const { panelRoot, titleEl } = found;
    const rawTitle = cleanText(titleEl.textContent);
    if (!rawTitle) {
      return null;
    }

    // Strip trailing "(2010)" if Google embeds year in heading
    const headingYearMatch = rawTitle.match(/^(.*?)\s*\((\d{4})\)\s*$/);
    const title = headingYearMatch ? headingYearMatch[1].trim() : rawTitle;
    const headingYear = headingYearMatch ? Number.parseInt(headingYearMatch[2], 10) : null;

    const { subtitleText, subtitleEl } = extractSubtitleText(panelRoot, titleEl);

    // Exclude TV shows, people, books, music, video games, and other non-film entities
    if (hasAttridPrefix(panelRoot, NEGATIVE_ATTRID_PREFIXES)) {
      return null;
    }
    if (subtitleText && NEGATIVE_SUBTITLE_RE.test(subtitleText)) {
      return null;
    }

    // Extract film identifiers from Knowledge Panel & right-hand panel links first, then targeted organic film links
    const effectivePanel = resolveEffectivePanel(doc, panelRoot);
    const panelIds = extractIdentifiersFromAnchors(
      panelRoot.querySelectorAll('a[href]'),
      title,
      false
    );
    const rhsIds =
      effectivePanel !== panelRoot
        ? extractIdentifiersFromAnchors(effectivePanel.querySelectorAll('a[href]'), title, false)
        : { letterboxdSlug: null, imdbId: null, tmdbId: null };
    const searchAnchors = doc.querySelectorAll(
      '#search a[href*="letterboxd.com/film/"], #search a[href*="imdb.com/title/tt"], #search a[href*="themoviedb.org/movie/"], #rso a[href*="letterboxd.com/film/"], #rso a[href*="imdb.com/title/tt"], #rso a[href*="themoviedb.org/movie/"]'
    );
    const searchIds = extractIdentifiersFromAnchors(searchAnchors, title, true);

    const letterboxdSlug = panelIds.letterboxdSlug || rhsIds.letterboxdSlug || searchIds.letterboxdSlug;
    const imdbId = panelIds.imdbId || rhsIds.imdbId || searchIds.imdbId;
    const tmdbId = panelIds.tmdbId || rhsIds.tmdbId || searchIds.tmdbId;

    const hasFilmAttrid =
      hasAttridPrefix(panelRoot, ['kc:/film/']) ||
      (effectivePanel !== panelRoot && hasAttridPrefix(effectivePanel, ['kc:/film/']));
    const hasFilmSubtitle =
      POSITIVE_FILM_SUBTITLE_RE.test(subtitleText) ||
      (YEAR_RE.test(subtitleText) && RUNTIME_PATTERN_RE.test(subtitleText));
    const hasPanelFilmLink = Boolean(
      panelIds.letterboxdSlug ||
        panelIds.imdbId ||
        panelIds.tmdbId ||
        rhsIds.letterboxdSlug ||
        rhsIds.imdbId ||
        rhsIds.tmdbId ||
        panelRoot.querySelector('a[href*="rottentomatoes.com/m/"], a[href*="metacritic.com/movie/"]') ||
        effectivePanel.querySelector('a[href*="rottentomatoes.com/m/"], a[href*="metacritic.com/movie/"]')
    );
    const hasWatchlistControl = Boolean(
      panelRoot.querySelector('button[aria-label*="Want to watch" i], [role="button"][aria-label*="Want to watch" i]') ||
        effectivePanel.querySelector('button[aria-label*="Want to watch" i], [role="button"][aria-label*="Want to watch" i]')
    );

    // Require at least one positive movie signal to prevent injecting on unrelated Knowledge Panels
    if (!hasFilmAttrid && !hasFilmSubtitle && !hasPanelFilmLink && !hasWatchlistControl) {
      return null;
    }

    const year =
      extractReleaseYear(panelRoot, subtitleText) ??
      (effectivePanel !== panelRoot ? extractReleaseYear(effectivePanel, subtitleText) : null) ??
      headingYear;
    const director =
      extractDirector(panelRoot) || (effectivePanel !== panelRoot ? extractDirector(effectivePanel) : null);
    const insertion = findInsertionTarget(doc, panelRoot, titleEl, subtitleEl);

    const query = {
      title,
      year,
      imdbId,
      tmdbId,
      letterboxdSlug,
      director,
    };

    const signature = [
      normalizeForMatch(title),
      year || '',
      letterboxdSlug || '',
      imdbId || '',
      tmdbId || '',
    ].join('|');

    return {
      panelRoot,
      insertion,
      signature,
      query,
    };
  }

  root.LBQA.detector = {
    detectMovieFromDocument,
    cleanText,
    normalizeForMatch,
  };
})(globalThis);
