// Service worker: bridges messages between popup and content script.
// Mostly transparent — content script messages go to popup directly via
// chrome.runtime.sendMessage, popup → content via chrome.tabs.sendMessage.
chrome.runtime.onInstalled.addListener(() => {
  console.log('Flow Batch extension installed');
});
