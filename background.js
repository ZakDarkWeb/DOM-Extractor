/* Made by Basit · © Basit */
try { console.log('%cMade by Basit', 'color:#98a2b3;font-size:10px'); } catch (e) {}
const MENU_EXTRACT_PAGE = 'domharvest_extract_page';
const MENU_EXTRACT_ELEMENT = 'domharvest_extract_element';
const MENU_DOWNLOAD_PAGE = 'domharvest_download_page';
const MENU_DOWNLOAD_ELEMENT = 'domharvest_download_element';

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
  removeComments: true
};

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: MENU_EXTRACT_PAGE, title: 'Extract Full Page DOM for AI', contexts: ['page', 'selection', 'editable', 'image', 'video', 'audio', 'link'] });
  chrome.contextMenus.create({ id: MENU_EXTRACT_ELEMENT, title: 'Extract Element DOM for AI', contexts: ['page', 'selection', 'editable', 'image', 'video', 'audio', 'link'] });
  chrome.contextMenus.create({ id: MENU_DOWNLOAD_PAGE, title: 'Extract & Download Full Page File', contexts: ['page', 'selection', 'editable', 'image', 'video', 'audio', 'link'] });
  chrome.contextMenus.create({ id: MENU_DOWNLOAD_ELEMENT, title: 'Extract & Download Element File', contexts: ['page', 'selection', 'editable', 'image', 'video', 'audio', 'link'] });

  const stored = await chrome.storage.local.get(['options', 'stats', 'selectedFormat', 'shortcutAction']);
  if (!stored?.options) await chrome.storage.local.set({ options: DEFAULT_OPTIONS });
  if (!stored?.stats) await chrome.storage.local.set({ stats: { copies: 0, downloads: 0 } });
  if (!stored?.selectedFormat) await chrome.storage.local.set({ selectedFormat: 'html' });
  if (!stored?.shortcutAction) await chrome.storage.local.set({ shortcutAction: 'download' });
});

const PROMPT_TEMPLATES = {
  raw: '',
  summarize: 'Provide a concise summary of the key information in the following content:\n\n{CONTENT}',
  extract_data: 'Extract all main lists, tables, key entities, and data structures from the following content as structured details:\n\n{CONTENT}'
};

async function applyPromptWrapper(text, format) {
  if (format === 'json') return text;
  const { promptWrapperEnabled, selectedPromptPreset, customPromptText } = await chrome.storage.local.get([
    'promptWrapperEnabled', 'selectedPromptPreset', 'customPromptText'
  ]);
  if (!promptWrapperEnabled) return text;

  const template = selectedPromptPreset === 'custom'
    ? (customPromptText || '')
    : (PROMPT_TEMPLATES[selectedPromptPreset || 'raw'] || '');

  if (!template) return text;
  return template.includes('{CONTENT}')
    ? template.replaceAll('{CONTENT}', text)
    : `${template}\n\n${text}`;
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'extract-page') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const options = await getSavedOptions();
  const format = await getSavedFormat();
  const shortcutAction = await getShortcutAction();
  options.format = format;

  const result = await runExtraction(tab.id, { scope: 'page', options });
  if (!result?.ok) {
    await showCustomToast(tab.id, { title: 'DOM Harvest — Failed', message: result?.error || 'Extraction failed.', ok: false });
    return;
  }

  const exported = buildExport(result, format);
  exported.text = await applyPromptWrapper(exported.text, format);

  if (shortcutAction === 'copy') {
    const copied = await tryCopyInPage(tab.id, exported.text, result, format);
    if (copied) {
      await incrementCounter('copies');
      await appendToLocalHistory(result.url, result.scope, format, exported.text);
      return;
    }
  }

  try {
    await downloadFile(exported.text, exported.filename, exported.mime);
    await appendToLocalHistory(result.url, result.scope, format, exported.text);
    await showCustomToast(tab.id, {
      title: 'DOM Harvest — Success',
      message: `${format.toUpperCase()} file download started!`,
      ok: true,
      action: 'download',
      stats: result.stats,
      durationMs: result.durationMs
    });
    await incrementCounter('downloads');
  } catch (err) {
    await showCustomToast(tab.id, {
      title: 'DOM Harvest — Download Failed',
      message: err?.message || 'Could not start download.',
      ok: false
    });
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  const options = await getSavedOptions();
  const format = await getSavedFormat();
  options.format = format;

  if (info.menuItemId === MENU_EXTRACT_PAGE || info.menuItemId === MENU_EXTRACT_ELEMENT) {
    const scope = info.menuItemId === MENU_EXTRACT_PAGE ? 'page' : 'element';
    const result = await runExtraction(tab.id, { scope, options });
    if (!result?.ok) {
      await showCustomToast(tab.id, { title: 'DOM Harvest — Failed', message: result?.error || 'Extraction failed.', ok: false });
      return;
    }
    const exported = buildExport(result, format);
    exported.text = await applyPromptWrapper(exported.text, format);

    const copied = await tryCopyInPage(tab.id, exported.text, result, format);
    if (copied) {
      await incrementCounter('copies');
      await appendToLocalHistory(result.url, scope, format, exported.text);
    }
    return;
  }

  if (info.menuItemId === MENU_DOWNLOAD_PAGE || info.menuItemId === MENU_DOWNLOAD_ELEMENT) {
    const scope = info.menuItemId === MENU_DOWNLOAD_PAGE ? 'page' : 'element';
    const result = await runExtraction(tab.id, { scope, options });
    if (!result?.ok) {
      await showCustomToast(tab.id, { title: 'DOM Harvest — Failed', message: result?.error || 'Extraction failed.', ok: false });
      return;
    }
    const exported = buildExport(result, format);
    exported.text = await applyPromptWrapper(exported.text, format);

    try {
      await downloadFile(exported.text, exported.filename, exported.mime);
      await appendToLocalHistory(result.url, scope, format, exported.text);
      await showCustomToast(tab.id, {
        title: 'DOM Harvest — Success',
        message: `${format.toUpperCase()} file download started!`,
        ok: true,
        action: 'download',
        stats: result.stats,
        durationMs: result.durationMs
      });
      await incrementCounter('downloads');
    } catch (err) {
      await showCustomToast(tab.id, {
        title: 'DOM Harvest — Download Failed',
        message: err?.message || 'Could not start download.',
        ok: false
      });
    }
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'popup-extract') {
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (!tab?.id) return sendResponse({ ok: false, error: 'No active tab.' });
      const result = await runExtraction(tab.id, message.payload);
      sendResponse(result);
    }).catch(error => sendResponse({ ok: false, error: error?.message || 'Failed to access active tab.' }));
    return true;
  }

  if (message?.type === 'popup-toast') {
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (!tab?.id) return sendResponse({ ok: false, error: 'No active tab.' });
      await showCustomToast(tab.id, message.payload);
      sendResponse({ ok: true });
    }).catch(error => sendResponse({ ok: false, error: error?.message || 'Failed to show toast.' }));
    return true;
  }

  if (message?.type === 'popup-stats') {
    chrome.storage.local.get('stats').then(({ stats }) => sendResponse({ ok: true, stats: stats || { copies: 0, downloads: 0 } }));
    return true;
  }

  if (message?.type === 'visual-selected-extract') {
    handleVisualSelectedExtract();
    return true;
  }

  if (message?.type === 'start-visual-selector') {
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (!tab?.id) return sendResponse({ ok: false, error: 'No active tab.' });
      const ready = await ensureExtractorReady(tab.id);
      if (!ready) {
        return sendResponse({ ok: false, error: 'Protected page. Cannot inject visual selector here.' });
      }
      await chrome.tabs.sendMessage(tab.id, { type: 'start-visual-selector' }, { frameId: 0 });
      sendResponse({ ok: true });
    }).catch(error => sendResponse({ ok: false, error: error?.message || 'Could not start visual selector.' }));
    return true;
  }
});

async function handleVisualSelectedExtract() {
  let tabId = null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    tabId = tab.id;

    const options = await getSavedOptions();
    const format = await getSavedFormat();
    options.format = format;

    const result = await runExtraction(tabId, { scope: 'element', options });
    if (!result?.ok) {
      await showCustomToast(tabId, { title: 'DOM Harvest — Failed', message: result?.error || 'Extraction failed.', ok: false });
      return;
    }

    const exported = buildExport(result, format);
    exported.text = await applyPromptWrapper(exported.text, format);

    const shortcutAction = await getShortcutAction();
    if (shortcutAction === 'copy') {
      const copied = await tryCopyInPage(tabId, exported.text, result, format);
      if (copied) {
        await incrementCounter('copies');
        await appendToLocalHistory(result.url, 'element', format, exported.text);
        return;
      }
    }

    await downloadFile(exported.text, exported.filename, exported.mime);
    await appendToLocalHistory(result.url, 'element', format, exported.text);

    await showCustomToast(tabId, {
      title: 'DOM Harvest — Success',
      message: `${format.toUpperCase()} file download started!`,
      ok: true,
      action: 'download',
      stats: result.stats,
      durationMs: result.durationMs
    });
    await incrementCounter('downloads');
  } catch (err) {
    if (tabId) {
      await showCustomToast(tabId, {
        title: 'DOM Harvest — Failed',
        message: err?.message || 'Visual extraction failed.',
        ok: false
      });
    }
  }
}

async function appendToLocalHistory(url, scope, format, text) {
  try {
    const host = new URL(url).hostname || 'extract';
    const { history } = await chrome.storage.local.get('history');
    const list = Array.isArray(history) ? history : [];

    // Cap stored text at 400KB per item so chrome.storage.local quota is never exhausted
    const MAX_HISTORY_TEXT = 400_000;
    const storedText = text.length > MAX_HISTORY_TEXT
      ? text.slice(0, MAX_HISTORY_TEXT) + '\n\n... [truncated in history to preserve storage quota]'
      : text;

    const newItem = {
      id: Date.now().toString(),
      host,
      scope,
      format,
      size: text.length,
      text: storedText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    list.unshift(newItem);
    if (list.length > 10) list.length = 10;

    await chrome.storage.local.set({ history: list });
  } catch {
    // skip if storage quota is still exceeded
  }
}

async function getSavedOptions() {
  const stored = await chrome.storage.local.get('options');
  return { ...DEFAULT_OPTIONS, ...(stored?.options || {}) };
}

async function getSavedFormat() {
  const stored = await chrome.storage.local.get('selectedFormat');
  return stored?.selectedFormat || 'html';
}

async function getShortcutAction() {
  const stored = await chrome.storage.local.get('shortcutAction');
  return stored?.shortcutAction || 'download';
}

async function incrementCounter(key) {
  const { stats } = await chrome.storage.local.get('stats');
  const next = { copies: 0, downloads: 0, ...(stats || {}) };
  next[key] = (next[key] || 0) + 1;
  await chrome.storage.local.set({ stats: next });
}

async function ensureExtractorReady(tabId) {
  try {
    const [{ result: alreadyReady }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => Boolean(window.__DOM_HARVEST__?.extract)
    });
    if (alreadyReady) return true;
  } catch {
    return false;
  }

  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['inject.css'] }).catch(() => {});
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    const [{ result: ready }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => Boolean(window.__DOM_HARVEST__?.extract)
    });
    return Boolean(ready);
  } catch {
    return false;
  }
}

async function runExtraction(tabId, payload) {
  try {
    const ready = await ensureExtractorReady(tabId);
    if (!ready) {
      return { ok: false, error: 'Extractor could not be attached to this tab. Reload the page once and try again.' };
    }

    const scriptResults = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (request) => {
        try {
          if (!window.__DOM_HARVEST__?.extract) return { ok: false, error: 'Extractor not available on this page.' };
          const result = await window.__DOM_HARVEST__.extract(request);
          return result || { ok: false, error: 'Extraction returned empty result.' };
        } catch (err) {
          return { ok: false, error: err?.message || 'Extraction threw an error.' };
        }
      },
      args: [payload]
    });

    const result = scriptResults?.[0]?.result;
    if (!result) return { ok: false, error: 'No result from extraction script. Try reloading the page.' };
    return result;
  } catch (error) {
    const message = error?.message || 'Failed to run extraction.';
    if (message.includes('Cannot access') || message.includes('chrome://') || message.includes('edge://') || message.includes('about:') || message.includes('Missing host permission')) {
      return { ok: false, error: 'This page is protected by the browser. Open a normal website tab and try again.' };
    }
    return { ok: false, error: message };
  }
}

function htmlToText(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|header|footer|li|tr|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function buildExport(result, format) {
  const base = result.filename.replace(/\.[^.]+$/, '');
  if (format === 'txt') {
    return { text: htmlToText(result.html), filename: `${base}.txt`, mime: 'text/plain;charset=utf-8' };
  }
  if (format === 'json') {
    return {
      text: JSON.stringify({
        url: result.url,
        title: result.title,
        scope: result.scope,
        extractedAt: new Date().toISOString(),
        summary: result.summary,
        stats: result.stats,
        html: result.html
      }, null, 2),
      filename: `${base}.json`,
      mime: 'application/json;charset=utf-8'
    };
  }
  if (format === 'md') {
    return { text: result.html, filename: `${base}.md`, mime: 'text/markdown;charset=utf-8' };
  }
  return { text: result.html, filename: `${base}.html`, mime: 'text/html;charset=utf-8' };
}

async function tryCopyInPage(tabId, text, result, format) {
  try {
    const [{ result: copied }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (payload) => {
        if (!window.__DOM_HARVEST__?.copyText || !window.__DOM_HARVEST__?.showExtractionToast) return false;
        try {
          await window.__DOM_HARVEST__.copyText(payload.text);
          window.__DOM_HARVEST__.showExtractionToast({
            title: 'DOM Harvest — Success',
            message: `${payload.format.toUpperCase()} copied to clipboard!`,
            ok: true,
            action: 'copy',
            stats: payload.stats,
            durationMs: payload.durationMs
          });
          return true;
        } catch (error) {
          window.__DOM_HARVEST__.showExtractionToast({
            title: 'DOM Harvest — Copy failed',
            message: error?.message || 'Copy failed. File download started instead.',
            ok: false,
            action: 'copy',
            stats: payload.stats,
            durationMs: payload.durationMs
          });
          return false;
        }
      },
      args: [{ text, format, stats: result.stats, durationMs: result.durationMs }]
    });
    return Boolean(copied);
  } catch {
    return false;
  }
}

async function showCustomToast(tabId, payload) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (message) => { window.__DOM_HARVEST__?.showExtractionToast?.(message); },
      args: [payload]
    });
  } catch {
    // Best-effort only.
  }
}

let creatingOffscreen = null;

async function ensureOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL('offscreen.html');
  if (chrome.runtime.getContexts) {
    const existing = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl]
    });
    if (existing.length > 0) return;
  }

  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }

  creatingOffscreen = chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['BLOBS'],
    justification: 'Create Blob URLs for large DOM downloads from the MV3 service worker.'
  });
  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

function textToDataUrl(text, mime) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime || 'text/plain;charset=utf-8'};base64,${btoa(binary)}`;
}

async function downloadFile(text, filename, mime) {
  // MV3 service workers do not expose URL.createObjectURL; use offscreen Blob URL for large files
  if (typeof URL.createObjectURL === 'function') {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    try {
      await chrome.downloads.download({ url, filename, saveAs: true });
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return;
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  if (chrome.offscreen) {
    try {
      await ensureOffscreenDocument();
      const res = await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'create-blob-url',
        text,
        mime
      });
      if (res?.ok && res.url) {
        try {
          await chrome.downloads.download({ url: res.url, filename, saveAs: true });
          setTimeout(() => {
            chrome.runtime.sendMessage({ target: 'offscreen', type: 'revoke-blob-url', url: res.url }).catch(() => {});
          }, 60000);
          return;
        } catch (err) {
          chrome.runtime.sendMessage({ target: 'offscreen', type: 'revoke-blob-url', url: res.url }).catch(() => {});
          throw err;
        }
      }
    } catch {
      // Fall back to data URL below for smaller payloads
    }
  }

  const dataUrl = textToDataUrl(text, mime);
  await chrome.downloads.download({ url: dataUrl, filename, saveAs: true });
}
