/* Made by Basit · © Basit */
const OPTION_IDS = [
  'removeStyles',
  'removeSvg',
  'removeCanvas',
  'removeIframes',
  'removeHidden',
  'stripTrackingAttributes',
  'keepFormValues',
  'minifyWhitespace',
  'preserveLinks',
  'includeDomMetaComment',
  'stripClassesAndIds',
  'removeComments'
];

const DEFAULT_OPTIONS = {
  removeStyles: true,
  removeSvg: true,
  removeCanvas: true,
  removeIframes: false,
  removeHidden: false,
  stripTrackingAttributes: true,
  keepFormValues: true,
  minifyWhitespace: false,
  preserveLinks: true,
  includeDomMetaComment: true,
  stripClassesAndIds: false,
  removeComments: true
};

const PRESETS = {
  balanced: {
    ...DEFAULT_OPTIONS,
    stripClassesAndIds: false,
    removeComments: true
  },
  aggressive: {
    removeStyles: true,
    removeSvg: true,
    removeCanvas: true,
    removeIframes: true,
    removeHidden: true,
    stripTrackingAttributes: true,
    keepFormValues: false,
    minifyWhitespace: true,
    preserveLinks: true,
    includeDomMetaComment: true,
    stripClassesAndIds: true,
    removeComments: true
  },
  preserve: {
    removeStyles: false,
    removeSvg: false,
    removeCanvas: false,
    removeIframes: false,
    removeHidden: false,
    stripTrackingAttributes: false,
    keepFormValues: true,
    minifyWhitespace: false,
    preserveLinks: true,
    includeDomMetaComment: true,
    stripClassesAndIds: false,
    removeComments: false
  }
};

const PROMPT_TEMPLATES = {
  raw: '',
  summarize: 'Provide a concise summary of the key information in the following content:\n\n{CONTENT}',
  extract_data: 'Extract all main lists, tables, key entities, and data structures from the following content as structured details:\n\n{CONTENT}',
  custom: ''
};

let estimateDebounceTimer = null;
let lastExportedText = null;   // stores full text from last successful extraction
let lastEstimateKey = '';      // cache key to avoid redundant estimations

async function loadState() {
  const { 
    options, 
    selectedPreset, 
    selectedScope, 
    selectedFormat, 
    shortcutAction,
    promptWrapperEnabled,
    selectedPromptPreset,
    customPromptText,
    history
  } = await chrome.storage.local.get([
    'options',
    'selectedPreset',
    'selectedScope',
    'selectedFormat',
    'shortcutAction',
    'promptWrapperEnabled',
    'selectedPromptPreset',
    'customPromptText',
    'history'
  ]);

  const mergedOptions = { ...DEFAULT_OPTIONS, ...(options || {}) };
  applyOptionsToUi(mergedOptions);
  setActivePreset(selectedPreset || inferPreset(mergedOptions) || 'balanced');
  setScope(selectedScope || 'page');
  setFormat(selectedFormat || 'html');
  setShortcutAction(shortcutAction || 'download');

  // Load Prompt Wrapper State
  const promptEnableCheck = document.getElementById('promptWrapperEnabled');
  promptEnableCheck.checked = Boolean(promptWrapperEnabled);
  
  const templateSelect = document.getElementById('promptTemplateSelect');
  templateSelect.value = selectedPromptPreset || 'raw';
  
  const textarea = document.getElementById('promptTextarea');
  if (selectedPromptPreset === 'custom') {
    textarea.value = customPromptText || '';
  } else {
    textarea.value = PROMPT_TEMPLATES[selectedPromptPreset || 'raw'] || '';
  }

  togglePromptBuilderPanel(Boolean(promptWrapperEnabled));
  renderHistory(history || []);
  triggerEstimateUpdate();
}

function applyOptionsToUi(options) {
  for (const id of OPTION_IDS) {
    const el = document.getElementById(id);
    if (el) el.checked = Boolean(options[id]);
  }
}

function getOptions() {
  const options = {};
  for (const id of OPTION_IDS) {
    const el = document.getElementById(id);
    if (el) options[id] = el.checked;
  }
  return options;
}

function getSelectedScope() {
  return document.querySelector('input[name="scope"]:checked')?.value || 'page';
}

function getSelectedFormat() {
  return document.querySelector('input[name="format"]:checked')?.value || 'html';
}

function getShortcutAction() {
  return document.querySelector('input[name="shortcutAction"]:checked')?.value || 'download';
}

async function saveState(extra = {}) {
  const customVal = document.getElementById('promptTemplateSelect').value === 'custom' 
    ? document.getElementById('promptTextarea').value 
    : (await chrome.storage.local.get('customPromptText')).customPromptText || '';
    
  await chrome.storage.local.set({
    options: getOptions(),
    selectedPreset: document.querySelector('.preset-chip.active')?.dataset.preset || 'balanced',
    selectedScope: getSelectedScope(),
    selectedFormat: getSelectedFormat(),
    shortcutAction: getShortcutAction(),
    promptWrapperEnabled: document.getElementById('promptWrapperEnabled').checked,
    selectedPromptPreset: document.getElementById('promptTemplateSelect').value,
    customPromptText: customVal,
    ...extra
  });
}

function setScope(scope) {
  const input = document.querySelector(`input[name="scope"][value="${scope}"]`);
  if (input) input.checked = true;
  updateScopeCards();
}

function setFormat(format) {
  const input = document.querySelector(`input[name="format"][value="${format}"]`);
  if (input) input.checked = true;
  updateFormatCards();
}

function setShortcutAction(action) {
  const input = document.querySelector(`input[name="shortcutAction"][value="${action}"]`);
  if (input) input.checked = true;
  updateShortcutCards();
  document.getElementById('shortcutModeLabel').textContent = action === 'copy' ? 'Copy result' : 'Download file';
}

function updateScopeCards() {
  const active = getSelectedScope();
  document.querySelectorAll('[data-scope-card]').forEach((card) => {
    card.classList.toggle('active', card.dataset.scopeCard === active);
  });
}

function updateFormatCards() {
  const active = getSelectedFormat();
  document.querySelectorAll('[data-format-card]').forEach((card) => {
    card.classList.toggle('active', card.dataset.formatCard === active);
  });
}

function updateShortcutCards() {
  const active = getShortcutAction();
  document.querySelectorAll('[data-shortcut-card]').forEach((card) => {
    card.classList.toggle('active', card.dataset.shortcutCard === active);
  });
}

function setActivePreset(name) {
  document.querySelectorAll('.preset-chip').forEach((button) => {
    button.classList.toggle('active', button.dataset.preset === name);
  });
}

function inferPreset(options) {
  for (const [name, preset] of Object.entries(PRESETS)) {
    const same = OPTION_IDS.every((id) => Boolean(options[id]) === Boolean(preset[id]));
    if (same) return name;
  }
  return null;
}

function getPayload() {
  const opts = getOptions();
  // Include format in extraction payload options
  opts.format = getSelectedFormat();
  return {
    type: 'popup-extract',
    payload: { scope: getSelectedScope(), options: opts }
  };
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

function formatNumber(num) {
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const text = doc.body?.textContent || doc.documentElement?.textContent || '';
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function buildExport(result, format) {
  const base = result.filename.replace(/\.[^.]+$/, '');
  if (format === 'txt') {
    return {
      text: htmlToText(result.html),
      filename: `${base}.txt`,
      mime: 'text/plain;charset=utf-8'
    };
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
    return {
      text: result.html, // content.js returns markdown in html parameter when format=md
      filename: `${base}.md`,
      mime: 'text/markdown;charset=utf-8'
    };
  }
  return {
    text: result.html,
    filename: `${base}.html`,
    mime: 'text/html;charset=utf-8'
  };
}

function applyPromptWrapper(text) {
  const enabled = document.getElementById('promptWrapperEnabled').checked;
  if (!enabled) return text;
  
  const template = document.getElementById('promptTextarea').value;
  if (!template) return text;
  
  if (template.includes('{CONTENT}')) {
    return template.replaceAll('{CONTENT}', text);
  }
  return template + '\n\n' + text;
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'readonly');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    if (!ok) throw new Error('Clipboard copy failed. Use Save File instead.');
    return true;
  }
}

async function downloadFile(text, filename, mime) {
  // Use Blob URL — data: URLs have ~2MB browser limit causing blank downloads for large DOMs
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({ url, filename, saveAs: true });
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function showPageToast(payload) {
  try {
    await chrome.runtime.sendMessage({ type: 'popup-toast', payload });
  } catch {
    // no-op
  }
}

async function refreshCounters() {
  const response = await chrome.runtime.sendMessage({ type: 'popup-stats' });
  if (!response?.ok) return;
  document.getElementById('copyCount').textContent = String(response.stats.copies || 0);
  document.getElementById('downloadCount').textContent = String(response.stats.downloads || 0);
}

async function loadActiveSite() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ? new URL(tab.url) : null;
    document.getElementById('activeSite').textContent = url?.hostname || tab?.title || 'Current tab';
  } catch {
    document.getElementById('activeSite').textContent = 'Current tab';
  }
}

// activeBtn: which button triggered the action (for spinner targeting)
function setBusy(isBusy, activeBtn = null) {
  for (const id of ['copyBtn', 'downloadBtn', 'visualSelectBtn']) {
    const button = document.getElementById(id);
    if (!button) continue;
    button.disabled = isBusy;
    // Only show spinner on the active button
    if (id === activeBtn) {
      button.classList.toggle('loading', isBusy);
    } else {
      button.classList.remove('loading');
    }
  }
}

function showPreview(text) {
  const section = document.getElementById('previewSection');
  const content = document.getElementById('previewContent');
  const meta = document.getElementById('previewMeta');
  if (!section || !content) return;

  // Display first 6000 chars for performance, rest truncated
  const MAX = 6000;
  const displayText = text.length > MAX
    ? text.slice(0, MAX) + '\n\n... [preview truncated — use Copy All for full content]'
    : text;

  content.textContent = displayText;
  const lines = text.split('\n').length;
  meta.textContent = `${formatNumber(text.length)} chars · ${formatNumber(lines)} lines`;
  section.style.display = '';
  // Scroll to preview smoothly
  section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function incrementLocalCounter(key) {
  const { stats } = await chrome.storage.local.get('stats');
  const next = { copies: 0, downloads: 0, ...(stats || {}) };
  next[key] = (next[key] || 0) + 1;
  await chrome.storage.local.set({ stats: next });
}

function setStatus(message, tone = 'neutral') {
  const status = document.getElementById('status');
  status.textContent = message;
  
  if (tone === 'error') {
    status.style.borderColor = 'rgba(244, 63, 94, 0.4)';
    status.style.background = 'rgba(244, 63, 94, 0.05)';
  } else if (tone === 'success') {
    status.style.borderColor = 'rgba(16, 185, 129, 0.4)';
    status.style.background = 'rgba(16, 185, 129, 0.05)';
  } else {
    status.style.borderColor = 'rgba(255, 255, 255, 0.03)';
    status.style.background = 'rgba(0, 0, 0, 0.25)';
  }
}

function togglePromptBuilderPanel(enabled) {
  const panel = document.getElementById('promptBuilderPanel');
  if (panel) {
    panel.classList.toggle('active', enabled);
  }
}

// --- Live Token Estimator ---
function triggerEstimateUpdate() {
  if (estimateDebounceTimer) clearTimeout(estimateDebounceTimer);
  estimateDebounceTimer = setTimeout(runEstimate, 180);
}

function getEstimateKey() {
  const promptEnabled = document.getElementById('promptWrapperEnabled')?.checked || false;
  const promptPreset = document.getElementById('promptTemplateSelect')?.value || 'raw';
  const promptText = document.getElementById('promptTextarea')?.value || '';
  return `${getSelectedFormat()}|${getSelectedScope()}|${JSON.stringify(getOptions())}|${promptEnabled}|${promptPreset}|${promptText}`;
}

async function runEstimate() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || tab.url.startsWith('chrome://') || tab.url.startsWith('edge://') || tab.url.startsWith('about:')) {
      document.getElementById('tokenCount').textContent = '—';
      document.getElementById('charCount').textContent = '—';
      document.getElementById('reductionRatio').textContent = '—';
      return;
    }

    // Skip if nothing changed since last estimate (saves CPU + avoids redundant extraction)
    const currentKey = getEstimateKey();
    if (currentKey === lastEstimateKey) return;
    lastEstimateKey = currentKey;

    const format = getSelectedFormat();

    const response = await chrome.runtime.sendMessage(getPayload());
    if (response && response.ok) {
      const exported = buildExport(response, format);
      let finalContentText = exported.text;
      if (format !== 'json') {
        finalContentText = applyPromptWrapper(finalContentText);
      }
      const charSize = finalContentText.length;
      const tokensCount = Math.round(charSize / 4.0);
      document.getElementById('tokenCount').textContent = formatNumber(tokensCount);
      document.getElementById('charCount').textContent = formatBytes(charSize);
      document.getElementById('reductionRatio').textContent = `${response.stats.reduction}%`;
    }
  } catch (err) {
    // quiet estimator error on protected tabs
  }
}

// --- History Storage Manager ---
async function saveToHistory(host, scope, format, size, text) {
  try {
    const { history } = await chrome.storage.local.get('history');
    const list = Array.isArray(history) ? history : [];

    const MAX_HISTORY_TEXT = 400_000;
    const storedText = text.length > MAX_HISTORY_TEXT
      ? text.slice(0, MAX_HISTORY_TEXT) + '\n\n... [truncated in history to preserve storage quota]'
      : text;

    const newItem = {
      id: Date.now().toString(),
      host,
      scope,
      format,
      size,
      text: storedText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    list.unshift(newItem);
    if (list.length > 10) list.length = 10;

    await chrome.storage.local.set({ history: list });
    renderHistory(list);
  } catch {
    // ignore history failure
  }
}

function renderHistory(historyList) {
  const container = document.getElementById('historyList');
  if (!container) return;
  if (!historyList || historyList.length === 0) {
    container.innerHTML = `<p class="micro-copy text-center py-4">No recent extractions in history.</p>`;
    return;
  }

  container.innerHTML = historyList.map(item => `
    <div class="history-item" data-id="${item.id}">
      <div class="history-meta">
        <span class="history-host">${escapeHtml(item.host)}</span>
        <div class="history-details">
          <span class="history-badge">${item.scope}</span>
          <span class="history-badge">${item.format}</span>
          <span>${formatBytes(item.size)}</span>
          <span>${item.timestamp}</span>
        </div>
      </div>
      <div class="history-actions">
        <button class="history-btn copy-hist-btn" title="Copy Content">📋</button>
        <button class="history-btn download-hist-btn" title="Download File">⬇</button>
        <button class="history-btn delete delete-hist-btn" title="Delete Log">✕</button>
      </div>
    </div>
  `).join('');

  // Add click events to history items
  container.querySelectorAll('.history-item').forEach(el => {
    const id = el.dataset.id;
    const item = historyList.find(x => x.id === id);
    if (!item) return;

    el.querySelector('.copy-hist-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      await copyToClipboard(item.text);
      setStatus('Copied content from history log!', 'success');
    });

    el.querySelector('.download-hist-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const base = item.host.replace(/[^a-z0-9.-]+/gi, '_');
      const filename = `${base}_history_${item.id}.${item.format}`;
      const mime = item.format === 'md' ? 'text/markdown;charset=utf-8' :
                   item.format === 'txt' ? 'text/plain;charset=utf-8' :
                   item.format === 'json' ? 'application/json;charset=utf-8' : 'text/html;charset=utf-8';
      await downloadFile(item.text, filename, mime);
      setStatus('Downloaded file from history log!', 'success');
    });

    el.querySelector('.delete-hist-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const nextHistory = historyList.filter(x => x.id !== id);
      await chrome.storage.local.set({ history: nextHistory });
      renderHistory(nextHistory);
    });
  });
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// --- Main Execute Extractor ---
async function run(mode, forcedScope = null) {
  const options = getOptions();
  if (forcedScope) setScope(forcedScope);
  await saveState({ options });
  const activeBtn = mode === 'copy' ? 'copyBtn' : 'downloadBtn';
  setBusy(true, activeBtn);
  setStatus('Extracting page content...', 'neutral');

  try {
    const result = await chrome.runtime.sendMessage(getPayload());
    if (!result?.ok) throw new Error(result?.error || 'Extraction failed.');

    const selectedFormat = getSelectedFormat();
    let exported = buildExport(result, selectedFormat);

    // Apply template prompt wrapper
    if (selectedFormat !== 'json') {
      exported.text = applyPromptWrapper(exported.text);
    }

    // Store for preview copy
    lastExportedText = exported.text;
    showPreview(exported.text);

    const host = new URL(result.url).hostname || 'extract';
    const statsLine = `${formatBytes(exported.text.length)} · ${result.stats.reduction}% smaller · ${result.durationMs}ms`;

    if (mode === 'copy') {
      await copyToClipboard(exported.text);
      await incrementLocalCounter('copies');
      await refreshCounters();
      await saveToHistory(host, result.scope, selectedFormat, exported.text.length, exported.text);
      await showPageToast({
        title: 'DOM Harvest — Success',
        message: `${selectedFormat.toUpperCase()} copied to clipboard!`,
        ok: true, action: 'copy', stats: result.stats, durationMs: result.durationMs
      });
      setStatus(`Copied successfully. ${statsLine}`, 'success');
    } else {
      await downloadFile(exported.text, exported.filename, exported.mime);
      await incrementLocalCounter('downloads');
      await refreshCounters();
      await saveToHistory(host, result.scope, selectedFormat, exported.text.length, exported.text);
      await showPageToast({
        title: 'DOM Harvest — Success',
        message: `${selectedFormat.toUpperCase()} file download started!`,
        ok: true, action: 'download', stats: result.stats, durationMs: result.durationMs
      });
      setStatus(`Download started for ${selectedFormat.toUpperCase()}. ${statsLine}`, 'success');
    }
  } catch (error) {
    const message = error?.message || 'Unknown error.';
    setStatus(message, 'error');
    await showPageToast({ title: 'DOM Harvest — Failed', message, ok: false });
  } finally {
    setBusy(false);
  }
}

async function applyPreset(name) {
  const preset = PRESETS[name];
  if (!preset) return;
  applyOptionsToUi(preset);
  setActivePreset(name);
  await saveState({ options: preset, selectedPreset: name });
  setStatus(`${name[0].toUpperCase() + name.slice(1)} preset applied.`, 'neutral');
  triggerEstimateUpdate();
}

async function resetDefaults() {
  applyOptionsToUi(DEFAULT_OPTIONS);
  setActivePreset('balanced');
  setScope('page');
  setFormat('html');
  setShortcutAction('download');
  
  document.getElementById('promptWrapperEnabled').checked = false;
  document.getElementById('promptTemplateSelect').value = 'raw';
  document.getElementById('promptTextarea').value = '';
  togglePromptBuilderPanel(false);

  await saveState({
    options: DEFAULT_OPTIONS,
    selectedPreset: 'balanced',
    selectedScope: 'page',
    selectedFormat: 'html',
    shortcutAction: 'download',
    promptWrapperEnabled: false,
    selectedPromptPreset: 'raw',
    customPromptText: ''
  });
  
  setStatus('Defaults restored.', 'neutral');
  triggerEstimateUpdate();
}

// --- Event Listeners Wiring ---



// Prompt controls
document.getElementById('promptWrapperEnabled').addEventListener('change', async (e) => {
  const enabled = e.target.checked;
  togglePromptBuilderPanel(enabled);
  await saveState();
  triggerEstimateUpdate();
});

document.getElementById('promptTemplateSelect').addEventListener('change', async (e) => {
  const preset = e.target.value;
  const textarea = document.getElementById('promptTextarea');
  
  if (preset === 'custom') {
    const { customPromptText } = await chrome.storage.local.get('customPromptText');
    textarea.value = customPromptText || '';
  } else {
    textarea.value = PROMPT_TEMPLATES[preset] || '';
  }
  
  await saveState();
  triggerEstimateUpdate();
});

document.getElementById('promptTextarea').addEventListener('input', async () => {
  const preset = document.getElementById('promptTemplateSelect').value;
  if (preset === 'custom') {
    await chrome.storage.local.set({ customPromptText: document.getElementById('promptTextarea').value });
  }
  await saveState();
  triggerEstimateUpdate();
});

// Visual selector initiation
document.getElementById('visualSelectBtn').addEventListener('click', async () => {
  try {
    setStatus('Initializing Visual Selector overlay...', 'neutral');
    const res = await chrome.runtime.sendMessage({ type: 'start-visual-selector' });
    if (res?.ok) {
      window.close();
    } else {
      setStatus(res?.error || 'Protected page. Cannot inject scripts here.', 'error');
    }
  } catch {
    setStatus('Protected page or browser system tab. Reload and try again.', 'error');
  }
});

// General buttons
document.getElementById('copyBtn').addEventListener('click', () => run('copy'));
document.getElementById('downloadBtn').addEventListener('click', () => run('download'));
document.getElementById('resetBtn').addEventListener('click', resetDefaults);

// Preview panel buttons
document.getElementById('copyPreviewBtn').addEventListener('click', async () => {
  if (!lastExportedText) {
    setStatus('No content to copy. Run an extraction first.', 'error');
    return;
  }
  try {
    await copyToClipboard(lastExportedText);
    setStatus(`Preview content copied! (${formatBytes(lastExportedText.length)})`, 'success');
  } catch {
    setStatus('Copy failed. Try the Extract & Copy button instead.', 'error');
  }
});

document.getElementById('closePreviewBtn').addEventListener('click', () => {
  document.getElementById('previewSection').style.display = 'none';
});

// Clear history button
document.getElementById('clearHistoryBtn').addEventListener('click', async () => {
  await chrome.storage.local.set({ history: [] });
  lastExportedText = null;
  document.getElementById('previewSection').style.display = 'none';
  renderHistory([]);
  setStatus('Extraction history cleared.', 'neutral');
});

document.querySelectorAll('.preset-chip').forEach((button) => {
  button.addEventListener('click', () => applyPreset(button.dataset.preset));
});

document.querySelectorAll('input[name="scope"]').forEach((input) => {
  input.addEventListener('change', async () => {
    updateScopeCards();
    await saveState();
    triggerEstimateUpdate();
  });
});

document.querySelectorAll('input[name="format"]').forEach((input) => {
  input.addEventListener('change', async () => {
    updateFormatCards();
    await saveState();
    triggerEstimateUpdate();
  });
});

document.querySelectorAll('input[name="shortcutAction"]').forEach((input) => {
  input.addEventListener('change', async () => {
    updateShortcutCards();
    setShortcutAction(getShortcutAction());
    await saveState();
  });
});

for (const id of OPTION_IDS) {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('change', async () => {
      const inferred = inferPreset(getOptions());
      setActivePreset(inferred || '');
      await saveState({ selectedPreset: inferred || 'custom' });
      triggerEstimateUpdate();
    });
  }
}

// Initializing state
loadState()
  .then(() => Promise.all([refreshCounters(), loadActiveSite()]))
  .catch(() => {
    setStatus('Saved configurations could not be loaded.', 'error');
  });
