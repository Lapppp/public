// Popup script — handles file uploads + sends batch job to content script.
const PROMPT_DEFAULT = 'Thay sản phẩm ở ảnh 1 vào sản phẩm ở ảnh 2';
let productImg = null;        // {name, dataUrl}
let listingImgs = [];          // [{name, dataUrl}]
let activeTabId = null;
let isRunning = false;

const $ = (id) => document.getElementById(id);

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
}

function setStatus(msg, level) {
  const el = $('status');
  el.textContent = msg;
  el.className = 'status' + (level ? ' ' + level : '');
}

function render() {
  $('productCount').textContent = productImg ? 1 : 0;
  $('listingCount').textContent = listingImgs.length;
  const pairs = (productImg ? 1 : 0) * listingImgs.length;
  $('pairCount').textContent = pairs + ' pair' + (pairs === 1 ? '' : 's');
  $('runBtn').disabled = !productImg || listingImgs.length === 0 || !activeTabId || isRunning;

  const pt = $('productThumbs');
  pt.innerHTML = '';
  if (productImg) {
    const d = document.createElement('div');
    d.className = 'thumb';
    d.innerHTML = `<img src="${productImg.dataUrl}"><button class="x" data-kind="product">×</button>`;
    pt.appendChild(d);
  }
  const lt = $('listingThumbs');
  lt.innerHTML = '';
  listingImgs.forEach((it, i) => {
    const d = document.createElement('div');
    d.className = 'thumb';
    d.innerHTML = `<img src="${it.dataUrl}"><button class="x" data-kind="listing" data-idx="${i}">×</button>`;
    lt.appendChild(d);
  });
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('.x');
  if (!btn) return;
  if (btn.dataset.kind === 'product') productImg = null;
  else listingImgs.splice(parseInt(btn.dataset.idx, 10), 1);
  render();
});

$('productInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  if (files.length) {
    productImg = { name: files[0].name, dataUrl: await fileToDataUrl(files[0]) };
    render();
  }
  e.target.value = '';
});

$('listingInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  for (const f of files) {
    listingImgs.push({ name: f.name, dataUrl: await fileToDataUrl(f) });
  }
  render();
  e.target.value = '';
});

// Find active Flow tab
async function detectFlowTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (tab && tab.url && tab.url.startsWith('https://labs.google/')) {
    activeTabId = tab.id;
    $('tabPill').textContent = 'Tab: ' + (tab.title || 'Flow').substring(0, 28);
    $('tabPill').style.color = '#22c55e';
  } else {
    activeTabId = null;
    $('tabPill').textContent = 'Mở tab labs.google/flow';
    $('tabPill').style.color = '#ef4444';
  }
  render();
}

document.addEventListener('DOMContentLoaded', () => {
  detectFlowTab();
});

// Listen for progress events from content script
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.from !== 'content') return;
  if (msg.type === 'progress') {
    setStatus(msg.text || 'Running...', 'warn');
  } else if (msg.type === 'done') {
    isRunning = false;
    setStatus(`✓ Done — ${msg.pairs_done || 0} pairs submitted`, 'ok');
    render();
  } else if (msg.type === 'error') {
    isRunning = false;
    setStatus(`Error: ${msg.error || 'unknown'}`, 'err');
    render();
  }
});

$('runBtn').addEventListener('click', async () => {
  if (!activeTabId) {
    setStatus('Cần mở tab labs.google/flow trước.', 'err');
    return;
  }
  if (!productImg || listingImgs.length === 0) {
    setStatus('Cần ít nhất 1 product + 1 listing.', 'err');
    return;
  }
  isRunning = true;
  setStatus('Sending job to Flow tab...', 'warn');
  render();
  try {
    await chrome.tabs.sendMessage(activeTabId, {
      from: 'popup',
      type: 'start_batch',
      product: productImg,
      listings: listingImgs,
      prompt: $('promptText').textContent.trim() || PROMPT_DEFAULT,
    });
  } catch (e) {
    isRunning = false;
    setStatus('Cannot reach content script. Refresh Flow tab?', 'err');
    render();
  }
});
