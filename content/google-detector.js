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

  function findInsertionTarget(panelRoot, titleEl, subtitleEl) {
    const watchAction =
      panelRoot.querySelector('[data-attrid*="watchlist"]') ||
      panelRoot.querySelector('button[aria-label*="Want to watch" i]') ||
      panelRoot.querySelector('[role="button"][aria-label*="Want to watch" i]');

    if (watchAction) {
      const actionBar = watchAction.closest('[data-attrid], .kp-header, div') || watchAction.parentElement;
      if (actionBar) {
        return { anchorEl: actionBar, position: 'after' };
      }
    }

    if (subtitleEl && subtitleEl.parentElement) {
      return { anchorEl: subtitleEl, position: 'after' };
    }

    if (titleEl && titleEl.parentElement) {
      return { anchorEl: titleEl, position: 'after' };
    }

    return { anchorEl: panelRoot, position: 'prepend' };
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

    // Extract film identifiers from Knowledge Panel links first, then targeted organic film links (title-guarded)
    const panelIds = extractIdentifiersFromAnchors(
      panelRoot.querySelectorAll('a[href]'),
      title,
      false
    );
    const searchAnchors = doc.querySelectorAll(
      '#search a[href*="letterboxd.com/film/"], #search a[href*="imdb.com/title/tt"], #search a[href*="themoviedb.org/movie/"], #rso a[href*="letterboxd.com/film/"], #rso a[href*="imdb.com/title/tt"], #rso a[href*="themoviedb.org/movie/"]'
    );
    const searchIds = extractIdentifiersFromAnchors(searchAnchors, title, true);

    const letterboxdSlug = panelIds.letterboxdSlug || searchIds.letterboxdSlug;
    const imdbId = panelIds.imdbId || searchIds.imdbId;
    const tmdbId = panelIds.tmdbId || searchIds.tmdbId;

    const hasFilmAttrid = hasAttridPrefix(panelRoot, ['kc:/film/']);
    const hasFilmSubtitle =
      POSITIVE_FILM_SUBTITLE_RE.test(subtitleText) ||
      (YEAR_RE.test(subtitleText) && RUNTIME_PATTERN_RE.test(subtitleText));
    const hasPanelFilmLink = Boolean(
      panelIds.letterboxdSlug ||
        panelIds.imdbId ||
        panelIds.tmdbId ||
        panelRoot.querySelector('a[href*="rottentomatoes.com/m/"], a[href*="metacritic.com/movie/"]')
    );
    const hasWatchlistControl = Boolean(
      panelRoot.querySelector('button[aria-label*="Want to watch" i], [role="button"][aria-label*="Want to watch" i]')
    );

    // Require at least one positive movie signal to prevent injecting on unrelated Knowledge Panels
    if (!hasFilmAttrid && !hasFilmSubtitle && !hasPanelFilmLink && !hasWatchlistControl) {
      return null;
    }

    const year = extractReleaseYear(panelRoot, subtitleText) ?? headingYear;
    const director = extractDirector(panelRoot);
    const insertion = findInsertionTarget(panelRoot, titleEl, subtitleEl);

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
