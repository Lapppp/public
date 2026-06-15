// Bridge script — runs in ISOLATED world (default), has access to chrome.runtime.
// Forwards messages between popup (chrome.runtime) and main-world content.js
// (which has React fiber access but NO chrome API).

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.from === 'popup') {
    // Post into the page's main world so content.js (world:MAIN) can pick up
    window.postMessage({ from: 'flowbatch-bridge', payload: msg }, '*');
    sendResponse({ ok: true });
  }
  return true;
});

window.addEventListener('message', (ev) => {
  if (ev.source !== window) return;
  const data = ev.data;
  if (!data || data.from !== 'flowbatch-content') return;
  // Forward to popup
  try {
    chrome.runtime.sendMessage({ from: 'content', ...data.payload });
  } catch (e) {
    // Popup might have closed — ignore
  }
});
