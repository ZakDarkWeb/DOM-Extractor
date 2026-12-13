/* Made by Basit · © Basit */
(() => {
  // Prevent duplicate listeners/state if content.js is already active on this page
  if (window.__DOM_HARVEST__?._isV4) {
    return;
  }

  let lastRightClickedElement = null;
  let lastHoveredElement = null;
  let lastToastTimer = null;

  // Visual Selector state
  let isSelectorModeActive = false;
  let selectorTooltip = null;
  let lastHighlightedElement = null;

  document.addEventListener('contextmenu', (event) => {
    lastRightClickedElement = event.target instanceof Element ? event.target : null;
  }, true);

  document.addEventListener('mouseover', (event) => {
    lastHoveredElement = event.target instanceof Element ? event.target : null;
  }, true);

  const DEFAULT_OPTIONS = {
    removeStyles: true,
    removeSvg: true,
    removeCanvas: true,
    removeIframes: false,
    keepFormValues: true,
    minifyWhitespace: false,
    preserveLinks: true,
    removeHidden: false,
    stripTrackingAttributes: true,
    includeDomMetaComment: true,
    stripClassesAndIds: false,
    removeComments: true,
    format: 'html'
  };

  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const DROP_ATTRS = new Set(['nonce', 'integrity', 'crossorigin', 'fetchpriority', 'referrerpolicy', 'decoding', 'loading']);
  const TRACKING_ATTR_PATTERNS = [/^data-.*(track|analytics|ga|gtm|segment|amplitude|mixpanel)/i, /^(ping|attributionsrc)$/i];
  const ALLOWED_ATTRS = new Set([
    'id', 'class', 'role', 'name', 'type', 'value', 'placeholder', 'title', 'alt',
    'href', 'src', 'srcset', 'for', 'tabindex', 'disabled', 'checked', 'selected',
    'rel', 'target', 'width', 'height',
    'aria-label', 'aria-labelledby', 'aria-describedby', 'aria-hidden', 'aria-expanded',
    'aria-controls', 'aria-current', 'aria-live', 'aria-pressed', 'aria-selected'
  ]);

  function escapeHtml(text) {
    return String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
    }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index += 1;
    }
    return `${value >= 100 ? Math.round(value) : value.toFixed(value >= 10 ? 1 : 2)} ${units[index]}`;
  }

  function sanitizeText(text, minifyWhitespace, preserveWhitespace) {
    if (!text) return '';
    let cleaned = String(text);
    if (minifyWhitespace && !preserveWhitespace) cleaned = cleaned.replace(/\s+/g, ' ').trim();
    return escapeHtml(cleaned);
  }

  // Helper function to count words/tokens
  function countTokens(text) {
    if (!text) return 0;
    // Word boundary estimation: ~ 4 characters per token
    return Math.round(text.length / 4.0);
  }

  function isMeaningfulText(text) {
    return !!text && text.replace(/\s+/g, '').length > 0;
  }

  function isTrackingAttribute(name) {
    return TRACKING_ATTR_PATTERNS.some((pattern) => pattern.test(name));
  }

  function isHiddenElement(el) {
    if (!(el instanceof Element)) return false;
    if (el.hidden || el.getAttribute('hidden') !== null) return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;

    try {
      const style = getComputedStyle(el);
      return style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0';
    } catch {
      return false;
    }
  }

  function shouldSkipElement(el, options) {
    const tag = el.tagName.toLowerCase();
    if (['script', 'noscript', 'template'].includes(tag)) return true;
    if (tag === 'style' && options.removeStyles) return true;
    if (tag === 'link' && el.getAttribute('rel')?.toLowerCase().includes('stylesheet') && options.removeStyles) return true;
    if (tag === 'svg' && options.removeSvg) return true;
    if (tag === 'canvas' && options.removeCanvas) return true;
    if (tag === 'iframe' && options.removeIframes) return true;
    if (tag === 'meta') return true;
    if (options.removeHidden && isHiddenElement(el)) return true;
    return false;
  }

  function serializeAttributes(el, options) {
    const parts = [];
    const emitted = new Set();

    for (const attr of el.attributes) {
      const name = attr.name;
      const value = attr.value ?? '';
      const lowerName = name.toLowerCase();

      if (lowerName.startsWith('on')) continue;
      if (DROP_ATTRS.has(lowerName)) continue;
      if (options.stripTrackingAttributes && isTrackingAttribute(lowerName)) continue;
      if (lowerName === 'style' && options.removeStyles) continue;
      if ((lowerName === 'src' || lowerName === 'href') && !options.preserveLinks) continue;
      if ((lowerName === 'src' || lowerName === 'href' || lowerName === 'srcset') && value.trim().toLowerCase().startsWith('data:')) continue;
      if (options.stripClassesAndIds && (lowerName === 'class' || lowerName === 'id')) continue;

      if (lowerName.startsWith('data-') || lowerName.startsWith('aria-') || ALLOWED_ATTRS.has(lowerName)) {
        parts.push(`${lowerName}="${escapeHtml(value)}"`);
        emitted.add(lowerName);
      }
    }

    if (options.keepFormValues) {
      if (el instanceof HTMLInputElement) {
        if (!emitted.has('value') && el.value && !['password', 'file'].includes(el.type)) parts.push(`value="${escapeHtml(el.value)}"`);
        if ((el.type === 'checkbox' || el.type === 'radio') && el.checked && !emitted.has('checked')) parts.push('checked="checked"');
      } else if (el instanceof HTMLSelectElement) {
        if (!emitted.has('value') && el.value) parts.push(`value="${escapeHtml(el.value)}"`);
      } else if (el instanceof HTMLOptionElement) {
        if (el.selected && !emitted.has('selected')) parts.push('selected="selected"');
      }
    }

    return parts.length ? ' ' + parts.join(' ') : '';
  }

  function serializeNode(node, options, stats, parentTag = '') {
    if (node.nodeType === Node.COMMENT_NODE) {
      if (options.removeComments !== false) {
        stats.removedNodes += 1;
        return '';
      }
      return `<!--${node.textContent}-->`;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const preserveWhitespace = parentTag === 'pre' || parentTag === 'code' || parentTag === 'textarea';
      const text = sanitizeText(node.textContent || '', options.minifyWhitespace, preserveWhitespace);
      if (!isMeaningfulText(text)) return '';
      stats.textNodes += 1;
      return text;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node;
    if (shouldSkipElement(el, options)) {
      stats.removedNodes += 1;
      return '';
    }

    stats.elementsSerialized += 1;
    const tag = el.tagName.toLowerCase();
    const attrs = serializeAttributes(el, options);

    if (tag === 'textarea' && options.keepFormValues) {
      return `<textarea${attrs}>${sanitizeText(el.value || el.textContent || '', options.minifyWhitespace, true)}</textarea>`;
    }

    let inner = '';
    if (el.shadowRoot && el.shadowRoot.mode === 'open') {
      stats.shadowRootsPierced += 1;
      inner += '<template shadowrootmode="open">';
      inner += serializeChildren(el.shadowRoot, options, stats, tag);
      inner += '</template>';
    }

    inner += serializeChildren(el, options, stats, tag);

    if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
    return `<${tag}${attrs}>${inner}</${tag}>`;
  }

  function serializeChildren(parent, options, stats, parentTag = '') {
    let html = '';
    for (const child of parent.childNodes) html += serializeNode(child, options, stats, parentTag);
    return html;
  }

  // --- Article Content Heuristic Extraction ---
  function findMainContentElement() {
    const selectors = [
      'article', 
      'main', 
      '[role="main"]',
      '.post-content', 
      '.article-content', 
      '.entry-content', 
      '.post-body',
      '#article-body',
      '.article-body',
      '#main-content',
      '#content'
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el && el.textContent.trim().length > 250) {
        return el;
      }
    }

    const candidates = Array.from(document.querySelectorAll('div, section, article, main'));
    let bestCandidate = null;
    let maxScore = -1;

    for (const el of candidates) {
      const id = (el.id || '').toLowerCase();
      const className = (typeof el.className === 'string' ? el.className : '').toLowerCase();
      
      if (
        id.includes('comment') || className.includes('comment') ||
        id.includes('footer') || className.includes('footer') ||
        id.includes('header') || className.includes('header') ||
        id.includes('nav') || className.includes('nav') ||
        id.includes('sidebar') || className.includes('sidebar') ||
        id.includes('menu') || className.includes('menu') ||
        id.includes('sharing') || className.includes('share') ||
        id.includes('advertis') || className.includes('advertis') ||
        id.includes('cookie') || className.includes('cookie')
      ) {
        continue;
      }

      const pCount = el.querySelectorAll('p').length;
      const textLen = el.textContent.trim().length;
      if (textLen < 200) continue;

      const score = pCount * 50 + textLen;
      if (score > maxScore) {
        maxScore = score;
        bestCandidate = el;
      }
    }

    return bestCandidate || document.body || document.documentElement;
  }

  function getTargetElement(scope) {
    if (scope === 'element') {
      return lastRightClickedElement || lastHoveredElement || document.activeElement || document.body || document.documentElement;
    }
    if (scope === 'article') {
      return findMainContentElement();
    }
    return document.documentElement;
  }

  // --- HTML to Markdown Serialization ---
  function serializeNodeToMarkdown(node, options, stats, parentTag = '') {
    if (node.nodeType === Node.COMMENT_NODE) {
      stats.removedNodes += 1;
      return '';
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const preserveWhitespace = parentTag === 'pre' || parentTag === 'code' || parentTag === 'textarea';
      let text = node.textContent || '';
      if (options.minifyWhitespace && !preserveWhitespace) {
        text = text.replace(/\s+/g, ' ');
      }
      if (!preserveWhitespace) {
        const hasLeadingSpace = /^\s/.test(text);
        const hasTrailingSpace = /\s$/.test(text);
        text = text.trim();
        if (!text) return '';
        text = (hasLeadingSpace ? ' ' : '') + text + (hasTrailingSpace ? ' ' : '');
      }
      stats.textNodes += 1;
      return text;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node;
    if (shouldSkipElement(el, options)) {
      stats.removedNodes += 1;
      return '';
    }

    stats.elementsSerialized += 1;
    const tag = el.tagName.toLowerCase();

    let shadowContent = '';
    if (el.shadowRoot && el.shadowRoot.mode === 'open') {
      stats.shadowRootsPierced += 1;
      shadowContent += serializeChildrenToMarkdown(el.shadowRoot, options, stats, tag);
    }

    const childrenContent = serializeChildrenToMarkdown(el, options, stats, tag);
    const inner = shadowContent + childrenContent;

    switch (tag) {
      case 'h1': return `\n\n# ${inner.trim()}\n\n`;
      case 'h2': return `\n\n## ${inner.trim()}\n\n`;
      case 'h3': return `\n\n### ${inner.trim()}\n\n`;
      case 'h4': return `\n\n#### ${inner.trim()}\n\n`;
      case 'h5': return `\n\n##### ${inner.trim()}\n\n`;
      case 'h6': return `\n\n###### ${inner.trim()}\n\n`;
      case 'p': return `\n\n${inner.trim()}\n\n`;
      case 'br': return `\n`;
      case 'hr': return `\n\n---\n\n`;
      case 'strong':
      case 'b':
        return inner.trim() ? ` **${inner.trim()}** ` : '';
      case 'em':
      case 'i':
        return inner.trim() ? ` *${inner.trim()}* ` : '';
      case 'code':
        if (parentTag === 'pre') return inner;
        return inner.trim() ? ` \`${inner.trim()}\` ` : '';
      case 'pre':
        return `\n\n\`\`\`\n${inner}\n\`\`\`\n\n`;
      case 'a': {
        const href = el.getAttribute('href');
        if (options.preserveLinks && href && href !== '#' && !href.startsWith('javascript:')) {
          const title = inner.trim() || href;
          return ` [${title}](${href}) `;
        }
        return ` ${inner.trim()} `;
      }
      case 'img': {
        const src = el.getAttribute('src');
        const alt = el.getAttribute('alt') || 'image';
        if (options.preserveLinks && src && !src.startsWith('data:')) {
          return ` ![${alt}](${src}) `;
        }
        return '';
      }
      case 'li': {
        if (parentTag === 'ol') {
          return `\n1. ${inner.trim()}`;
        }
        return `\n- ${inner.trim()}`;
      }
      case 'ul':
      case 'ol':
        return `\n${inner}\n`;
      case 'tr': {
        let res = `\n| ${inner.trim()}`;
        const hasTh = Array.from(el.children).some(child => child.tagName.toLowerCase() === 'th');
        if (hasTh) {
          const sep = '\n|' + Array.from(el.children).map(() => ' --- |').join('');
          res += sep;
        }
        return res;
      }
      case 'th':
      case 'td':
        return ` ${inner.trim()} |`;
      case 'table':
        return `\n${inner}\n`;
      case 'blockquote':
        return `\n\n> ${inner.trim().replace(/\n/g, '\n> ')}\n\n`;
      default: {
        const isBlock = ['div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'form'].includes(tag);
        return isBlock ? `\n${inner}\n` : inner;
      }
    }
  }

  function serializeChildrenToMarkdown(parent, options, stats, parentTag = '') {
    let md = '';
    for (const child of parent.childNodes) md += serializeNodeToMarkdown(child, options, stats, parentTag);
    return md;
  }

  function buildFilename(scope, format) {
    const host = (location.hostname || 'page').replace(/[^a-z0-9.-]+/gi, '_');
    const path = (location.pathname || '/').replace(/[^a-z0-9/_-]+/gi, '_').replaceAll('/', '_').slice(0, 60) || 'root';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const ext = format === 'md' ? 'md' : format === 'txt' ? 'txt' : format === 'json' ? 'json' : 'html';
    return `${host}${path ? '_' + path : ''}_${scope}_${stamp}.${ext}`;
  }

  async function copyText(text) {
    try {
      if (document.hasFocus() && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'readonly');
    textarea.setAttribute('aria-hidden', 'true');
    textarea.style.cssText = [
      'position:fixed',
      'top:0',
      'left:-9999px',
      'opacity:0',
      'pointer-events:none',
      'z-index:-1'
    ].join(';');

    const previousActive = document.activeElement;
    document.documentElement.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const copied = document.execCommand('copy');
    textarea.remove();

    if (previousActive && typeof previousActive.focus === 'function') {
      try { previousActive.focus(); } catch {}
    }

    if (!copied) throw new Error('Copy failed. Use popup copy or Download instead.');
    return true;
  }

  function buildMetaComment(result, request) {
    if (!request.options.includeDomMetaComment) return '';
    const isMarkdown = request.options.format === 'md';
    
    const parts = [
      'DOM Harvest V4 Pro',
      `scope=${request.scope}`,
      `url=${location.href}`,
      `title=${document.title || ''}`,
      `original=${result.stats.originalSize}`,
      `clean=${result.stats.cleanSize}`,
      `reduction=${result.stats.reduction}%`,
      `shadowRoots=${result.stats.shadowRootsPierced}`,
      `removed=${result.stats.removedNodes}`,
      `timeMs=${result.durationMs}`
    ];
    
    if (isMarkdown) {
      return `---\n${parts.map((p) => p.replace('=', ': ')).join('\n')}\n---\n\n`;
    }
    return `<!-- ${parts.map((p) => p.replace(/--/g, '—')).join(' | ')} -->\n`;
  }

  function showExtractionToast({ title = 'DOM Harvest', message = '', ok = true, stats = null, durationMs = null, action = 'copy' } = {}) {
    const existing = document.getElementById('__dom_harvest_toast');
    if (existing) existing.remove();
    if (lastToastTimer) clearTimeout(lastToastTimer);

    const toast = document.createElement('div');
    toast.id = '__dom_harvest_toast';
    toast.className = ok ? 'dom-harvest-toast success' : 'dom-harvest-toast error';

    const icon = ok ? '✓' : '!';
    const size = stats ? formatBytes(stats.cleanSize) : '';
    const reduction = stats ? `${stats.reduction}% smaller` : '';
    const time = Number.isFinite(durationMs) ? `${durationMs}ms` : '';
    const mode = action === 'download' ? '⬇' : '📋';

    toast.innerHTML = `
      <div class="dh-head">
        <div class="dh-title-wrap">
          <span class="dh-icon">${icon}</span>
          <div class="dh-title">${escapeHtml(title)}</div>
        </div>
      </div>
      <div class="dh-line"></div>
      <div class="dh-message">${escapeHtml(message)}</div>
      ${stats ? `<div class="dh-stats"><span>${mode} Size: ${escapeHtml(size)}</span><span>↘ ${escapeHtml(reduction)}</span><span>⏱ ${escapeHtml(time)}</span></div>` : ''}
      <button class="dh-dismiss" type="button">Click to dismiss</button>
    `;

    const removeToast = () => {
      if (toast.isConnected) toast.remove();
      if (lastToastTimer) clearTimeout(lastToastTimer);
      lastToastTimer = null;
    };

    toast.addEventListener('click', removeToast);
    toast.querySelector('.dh-dismiss')?.addEventListener('click', (event) => {
      event.stopPropagation();
      removeToast();
    });

    document.documentElement.appendChild(toast);
    lastToastTimer = setTimeout(removeToast, 5200);
  }

  // --- Visual Selector Implementation ---
  function startVisualSelector() {
    if (window !== window.top) return;
    if (isSelectorModeActive) return;
    isSelectorModeActive = true;

    // Create floating tooltip HUD
    selectorTooltip = document.createElement('div');
    selectorTooltip.id = '__dom_harvest_selector_hud';
    selectorTooltip.style.cssText = `
      position: fixed !important;
      z-index: 2147483647 !important;
      bottom: 24px !important;
      left: 50% !important;
      transform: translateX(-50%) !important;
      background: rgba(14, 28, 22, 0.96) !important;
      border: 1px solid rgba(52, 211, 153, 0.4) !important;
      border-radius: 12px !important;
      padding: 10px 18px !important;
      color: #eefcf4 !important;
      font-family: Inter, system-ui, sans-serif !important;
      font-size: 13px !important;
      font-weight: 600 !important;
      box-shadow: 0 12px 30px rgba(0,0,0,0.5) !important;
      pointer-events: none !important;
      display: flex !important;
      align-items: center !important;
      gap: 12px !important;
      transition: opacity 0.15s ease !important;
    `;
    selectorTooltip.innerHTML = `
      <span style="display:inline-flex; align-items:center; justify-content:center; width:8px; height:8px; border-radius:50%; background:#34d399; box-shadow:0 0 8px #34d399;"></span>
      <span id="__dom_harvest_selector_tag" style="font-family:monospace; color:#34d399;">Hover elements</span>
      <span style="color:rgba(255,255,255,0.4)">|</span>
      <span>Click to Select</span>
      <span style="color:rgba(255,255,255,0.4)">|</span>
      <span style="background:rgba(255,255,255,0.1); padding:2px 6px; border-radius:4px; font-size:11px;">Esc to exit</span>
    `;
    document.documentElement.appendChild(selectorTooltip);
    
    document.addEventListener('mouseover', handleSelectorHover, true);
    document.addEventListener('mouseout', handleSelectorOut, true);
    document.addEventListener('click', handleSelectorClick, true);
    document.addEventListener('keydown', handleSelectorKeydown, true);

    const cursorTarget = document.body || document.documentElement;
    if (cursorTarget) cursorTarget.style.cursor = 'crosshair';
  }

  function stopVisualSelector() {
    if (!isSelectorModeActive) return;
    isSelectorModeActive = false;

    if (selectorTooltip) selectorTooltip.remove();
    selectorTooltip = null;

    if (lastHighlightedElement) {
      lastHighlightedElement.classList.remove('__dom_harvest_highlighted');
      lastHighlightedElement = null;
    }

    document.removeEventListener('mouseover', handleSelectorHover, true);
    document.removeEventListener('mouseout', handleSelectorOut, true);
    document.removeEventListener('click', handleSelectorClick, true);
    document.removeEventListener('keydown', handleSelectorKeydown, true);

    const cursorTarget = document.body || document.documentElement;
    if (cursorTarget) cursorTarget.style.cursor = '';
  }

  function handleSelectorHover(e) {
    if (!isSelectorModeActive) return;
    e.stopPropagation();
    e.preventDefault();

    const target = e.target;
    if (target === selectorTooltip || selectorTooltip?.contains(target)) return;

    if (lastHighlightedElement && lastHighlightedElement !== target) {
      lastHighlightedElement.classList.remove('__dom_harvest_highlighted');
    }

    lastHighlightedElement = target;
    target.classList.add('__dom_harvest_highlighted');

    const tag = target.tagName.toLowerCase();
    const className = target.className && typeof target.className === 'string' 
      ? '.' + target.className.trim().split(/\s+/).join('.')
      : '';
    const cleanClass = className.slice(0, 30) + (className.length > 30 ? '...' : '');
    
    const tagSpan = document.getElementById('__dom_harvest_selector_tag');
    if (tagSpan) {
      tagSpan.textContent = `${tag}${cleanClass}`;
    }
  }

  function handleSelectorOut(e) {
    if (!isSelectorModeActive) return;
    const target = e.target;
    if (target === lastHighlightedElement) {
      target.classList.remove('__dom_harvest_highlighted');
      lastHighlightedElement = null;
    }
  }

  function handleSelectorClick(e) {
    if (!isSelectorModeActive) return;
    e.stopPropagation();
    e.preventDefault();

    const selected = lastHighlightedElement || (e.target instanceof Element ? e.target : null);
    stopVisualSelector();

    if (selected && selected !== selectorTooltip && !selectorTooltip?.contains(selected)) {
      lastRightClickedElement = selected;
      // Trigger background runtime to process extraction
      chrome.runtime.sendMessage({
        type: 'visual-selected-extract',
        payload: { scope: 'element' }
      }).catch(() => {});
    }
  }

  function handleSelectorKeydown(e) {
    if (!isSelectorModeActive) return;
    if (e.key === 'Escape') {
      stopVisualSelector();
    }
  }

  // --- Main Extract Controller ---
  async function extract(payload) {
    const request = {
      scope: payload?.scope || 'page',
      options: { ...DEFAULT_OPTIONS, ...(payload?.options || {}) }
    };

    try {
      const startedAt = performance.now();
      const target = getTargetElement(request.scope);
      const stats = { shadowRootsPierced: 0, removedNodes: 0, textNodes: 0, elementsSerialized: 0 };

      const format = request.options.format || 'html';
      const isMarkdown = format === 'md';

      let rawContent = '';
      if (isMarkdown) {
        rawContent = serializeNodeToMarkdown(target, request.options, stats);
        rawContent = rawContent.replace(/\n{3,}/g, '\n\n').trim();
      } else {
        rawContent = request.scope === 'page'
          ? '<!doctype html>\n' + serializeNode(target, request.options, stats)
          : serializeNode(target, request.options, stats);
      }

      // Calculate sizes safely (XMLSerializer can throw or be slow on malformed/huge DOMs)
      const cleanSize = rawContent.length;
      let originalSize = cleanSize;
      try {
        originalSize = new XMLSerializer().serializeToString(target).length;
      } catch {
        originalSize = target.outerHTML?.length || cleanSize;
      }
      const reduction = originalSize > 0 ? Math.max(0, Math.round((1 - cleanSize / originalSize) * 100)) : 0;
      const durationMs = Math.max(1, Math.round(performance.now() - startedAt));

      const result = {
        ok: true,
        html: rawContent, // return content in html parameter for compatibility
        filename: buildFilename(request.scope, format),
        url: location.href,
        title: document.title || '',
        scope: request.scope,
        stats: { originalSize, cleanSize, reduction, ...stats },
        durationMs,
        summary: `${request.scope === 'page' ? 'Page' : request.scope === 'article' ? 'Article' : 'Element'} extracted · ${formatBytes(cleanSize)} · ${reduction}% smaller · shadow roots: ${stats.shadowRootsPierced}`,
        tokenCount: countTokens(rawContent)
      };

      result.html = buildMetaComment(result, request) + result.html;
      return result;
    } catch (error) {
      showExtractionToast({ title: 'DOM Harvest — Extraction failed', message: error?.message || 'Extraction failed.', ok: false });
      return { ok: false, error: error?.message || 'Extraction failed.' };
    }
  }

  // Add Message listener
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'start-visual-selector') {
      startVisualSelector();
      sendResponse({ ok: true });
    }
  });

  window.__DOM_HARVEST__ = { extract, copyText, showExtractionToast, _isV4: true };
})();
