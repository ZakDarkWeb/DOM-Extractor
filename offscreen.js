/* Made by Basit · © Basit */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== 'offscreen') return;

  if (message.type === 'create-blob-url') {
    try {
      const blob = new Blob([message.text], { type: message.mime || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      sendResponse({ ok: true, url });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Failed to create blob URL.' });
    }
    return true;
  }

  if (message.type === 'revoke-blob-url' && message.url) {
    try {
      URL.revokeObjectURL(message.url);
    } catch {
      // ignore
    }
    sendResponse({ ok: true });
    return true;
  }
});
