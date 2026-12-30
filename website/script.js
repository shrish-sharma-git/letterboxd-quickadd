(() => {
  'use strict';

  // Mobile navigation toggle
  const navToggle = document.querySelector('.nav-toggle');
  const siteNav = document.getElementById('site-nav');

  if (navToggle && siteNav) {
    navToggle.addEventListener('click', () => {
      const next = navToggle.getAttribute('aria-expanded') !== 'true';
      navToggle.setAttribute('aria-expanded', String(next));
      siteNav.classList.toggle('is-open', next);
    });

    siteNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        navToggle.setAttribute('aria-expanded', 'false');
        siteNav.classList.remove('is-open');
      });
    });
  }

  // Copy chrome://extensions/ helper button
  const copyBtn = document.getElementById('copy-ext-url');
  const copyLabel = document.getElementById('copy-ext-label');
  if (copyBtn && copyLabel) {
    let resetTimer = null;

    copyBtn.addEventListener('click', async () => {
      const text = copyBtn.getAttribute('data-copy') || 'chrome://extensions/';
      try {
        await navigator.clipboard.writeText(text);
        copyLabel.textContent = 'Copied';
      } catch {
        copyLabel.textContent = 'Select & copy:';
      }

      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        copyLabel.textContent = 'Copy';
      }, 2200);
    });
  }

  // Accessible screenshot lightbox
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxCaption = document.getElementById('lightbox-caption');
  let lastTrigger = null;

  function openLightbox(trigger) {
    if (!lightbox || !lightboxImg || !lightboxCaption) return;
    const src = trigger.getAttribute('data-lightbox-src');
    const caption = trigger.getAttribute('data-lightbox-caption') || '';
    const img = trigger.querySelector('img');
    if (!src) return;

    lastTrigger = trigger;
    lightboxImg.src = src;
    lightboxImg.alt = img?.alt || caption;
    lightboxCaption.textContent = caption;
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';

    const closeBtn = lightbox.querySelector('.lightbox-close');
    closeBtn?.focus();
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.style.overflow = '';
    if (lightboxImg) lightboxImg.src = '';
    if (lastTrigger && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus();
    }
    lastTrigger = null;
  }

  document.querySelectorAll('[data-lightbox-src]').forEach((trigger) => {
    trigger.addEventListener('click', () => openLightbox(trigger));
  });

  document.querySelectorAll('[data-lightbox-close]').forEach((el) => {
    el.addEventListener('click', closeLightbox);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (lightbox && !lightbox.hidden) {
        closeLightbox();
        return;
      }
      if (navToggle && siteNav && siteNav.classList.contains('is-open')) {
        navToggle.setAttribute('aria-expanded', 'false');
        siteNav.classList.remove('is-open');
        navToggle.focus();
      }
    }

    if (event.key === 'Tab' && lightbox && !lightbox.hidden) {
      const closeBtn = lightbox.querySelector('.lightbox-close');
      if (closeBtn) {
        event.preventDefault();
        closeBtn.focus();
      }
    }
  });
  // Subtle pointer spotlight for bento/feature cards on pointer-fine devices
  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasFinePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  if (hasFinePointer && !prefersReducedMotion) {
    document.querySelectorAll('.step-card, .feature-card, .privacy-card').forEach((card) => {
      card.addEventListener('pointermove', (event) => {
        const rect = card.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        card.style.setProperty('--mx', `${x}px`);
        card.style.setProperty('--my', `${y}px`);
      });
    });
  }
})();
