// Content script — runs in MAIN world (page's JS context).
// Has access to React fiber, page globals, and can bypass isTrusted checks
// by calling React event handlers directly.

(function () {
  if (window.__flowBatchLoaded) return;
  window.__flowBatchLoaded = true;

  // ───────────────────────────────────────────────────────────────────────
  // Utilities
  // ───────────────────────────────────────────────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function emit(type, data) {
    window.postMessage({
      from: 'flowbatch-content',
      payload: { type, ...data },
    }, '*');
  }

  function progress(text) { emit('progress', { text }); console.log('[FlowBatch]', text); }
  function done(pairs_done) { emit('done', { pairs_done }); console.log('[FlowBatch] DONE', pairs_done); }
  function error(err) { emit('error', { error: String(err).substring(0, 200) }); console.error('[FlowBatch]', err); }

  // ───────────────────────────────────────────────────────────────────────
  // React fiber helpers — direct state update for contenteditable inputs
  // ───────────────────────────────────────────────────────────────────────
  function getReactProps(el) {
    if (!el) return null;
    const key = Object.keys(el).find((k) => k.startsWith('__reactProps$') || k.startsWith('__reactInternalInstance$'));
    return key ? el[key] : null;
  }

  function getReactFiber(el) {
    if (!el) return null;
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    return key ? el[key] : null;
  }

  // ───────────────────────────────────────────────────────────────────────
  // Element finders (semantic, not coordinate-based)
  // ───────────────────────────────────────────────────────────────────────
  function findPromptInput() {
    // Bottom-most visible role=textbox contenteditable inside Flow's prompt bar.
    const inputs = Array.from(document.querySelectorAll('[role="textbox"][contenteditable="true"]'));
    const visible = inputs.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 100 && r.height > 10;
    });
    if (!visible.length) return null;
    visible.sort((a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y);
    return visible[0];
  }

  function findPromptBarButtons() {
    const prompt = findPromptInput();
    if (!prompt) return { add: null, submit: null };
    // Walk up to smallest ancestor with ≥2 buttons
    let container = prompt.parentElement;
    for (let i = 0; i < 8 && container; i++) {
      if (container.querySelectorAll('button').length >= 2) break;
      container = container.parentElement;
    }
    if (!container) return { add: null, submit: null };
    const btns = Array.from(container.querySelectorAll('button'));
    const find = (kws) => btns.find((b) => {
      const t = (b.textContent || '').toLowerCase();
      return kws.some((kw) => t.includes(kw));
    }) || null;
    return {
      add: find(['add_2', 'add_circle']),
      submit: find(['arrow_forward', 'arrow_upward', 'send']),
    };
  }

  function findDialog() {
    const dlgs = Array.from(document.querySelectorAll('[role="dialog"]'));
    return dlgs.find((d) => {
      const r = d.getBoundingClientRect();
      return r.width > 100 && r.height > 100;
    }) || null;
  }

  // ───────────────────────────────────────────────────────────────────────
  // File upload — set DataTransfer files on the file input
  // ───────────────────────────────────────────────────────────────────────
  async function dataUrlToFile(dataUrl, name) {
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    return new File([blob], name, { type: blob.type });
  }

  function setFilesOnInput(input, files) {
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ───────────────────────────────────────────────────────────────────────
  // Prompt typing — call React's onInput handler DIRECTLY via fiber props
  // ───────────────────────────────────────────────────────────────────────
  function reactSetPromptText(el, text) {
    if (!el) return false;
    el.focus();
    // Set DOM text (no children — direct textNode)
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(document.createTextNode(text));

    // Place cursor at end
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    // Direct call React's onInput / onChange handler with synthetic event shape
    const props = getReactProps(el);
    let invoked = false;
    if (props) {
      const nativeEvent = new InputEvent('input', {
        inputType: 'insertText', data: text, bubbles: true, composed: true,
      });
      const syntheticBase = {
        target: el,
        currentTarget: el,
        type: 'input',
        bubbles: true,
        cancelable: false,
        defaultPrevented: false,
        timeStamp: Date.now(),
        nativeEvent,
        inputType: 'insertText',
        data: text,
        preventDefault: () => {},
        stopPropagation: () => {},
        isDefaultPrevented: () => false,
        isPropagationStopped: () => false,
        persist: () => {},
      };
      for (const handlerName of ['onInput', 'onBeforeInput', 'onChange', 'onKeyUp']) {
        if (typeof props[handlerName] === 'function') {
          try {
            props[handlerName]({ ...syntheticBase, type: handlerName.slice(2).toLowerCase() });
            invoked = true;
          } catch (err) {
            console.warn('[FlowBatch]', handlerName, err);
          }
        }
      }
    }

    // Also dispatch a real InputEvent — some libraries listen to that instead of props
    el.dispatchEvent(new InputEvent('input', {
      inputType: 'insertText', data: text, bubbles: true, composed: true,
    }));
    el.dispatchEvent(new Event('change', { bubbles: true }));

    return invoked;
  }

  // ───────────────────────────────────────────────────────────────────────
  // Asset picker dialog — pick a file by basename + click "Thêm vào câu lệnh"
  // ───────────────────────────────────────────────────────────────────────
  async function pickFileInDialog(basename) {
    // Wait for dialog
    let dlg = null;
    for (let i = 0; i < 20; i++) {
      dlg = findDialog();
      if (dlg) break;
      await sleep(150);
    }
    if (!dlg) throw new Error('picker_dialog_not_open');

    // Type basename in search box if present
    const searchInput = dlg.querySelector('input[type="text"]') ||
                        dlg.querySelector('input:not([type="file"]):not([type="hidden"])');
    if (searchInput) {
      searchInput.focus();
      searchInput.select && searchInput.select();
      // Use native setter so React picks up the change
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      nativeInputValueSetter.call(searchInput, basename);
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(700);
    }

    // Find file row in dialog
    let row = null;
    const walker = document.createTreeWalker(dlg, NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = walker.nextNode())) {
      if (n.children.length > 0) continue;
      const t = (n.textContent || '').trim();
      if (t === basename) {
        // Walk up to find clickable ancestor
        let p = n;
        for (let i = 0; i < 6 && p; i++) {
          const r = p.getBoundingClientRect();
          if (r.height > 30 && r.width > 100 &&
              (p.tagName === 'BUTTON' || p.getAttribute('role') === 'button' ||
               p.getAttribute('role') === 'option' || p.onclick ||
               p.getAttribute('tabindex') !== null)) {
            row = p; break;
          }
          p = p.parentElement;
        }
        if (!row) row = n;
        break;
      }
    }
    if (!row) throw new Error('file_row_not_found:' + basename);
    row.click();
    await sleep(700);

    // Click "Thêm vào câu lệnh"
    const wanted = ['Thêm vào câu lệnh', 'Add to prompt'];
    const buttons = Array.from(dlg.querySelectorAll('button, [role="button"]'));
    let addBtn = null;
    for (const b of buttons) {
      const t = (b.textContent || '').trim();
      if (wanted.includes(t) || t.includes('Thêm vào câu lệnh') || t.includes('Add to prompt')) {
        addBtn = b; break;
      }
    }
    if (!addBtn) throw new Error('add_button_not_found_in_dialog');
    addBtn.click();
    await sleep(1200);
  }

  // ───────────────────────────────────────────────────────────────────────
  // Click "+ Dự án mới" (= New project)
  // ───────────────────────────────────────────────────────────────────────
  async function clickNewProject() {
    const buttons = Array.from(document.querySelectorAll('button, [role="button"], a'));
    const wanted = /^\s*\+?\s*(Dự án mới|New project|New Project|Tạo dự án)/i;
    const btn = buttons.find((b) => wanted.test((b.textContent || '').trim()));
    if (!btn) throw new Error('new_project_button_not_found');
    btn.click();
    await sleep(3000);
  }

  // ───────────────────────────────────────────────────────────────────────
  // Wait for upload to reach 100% (no more "NN%" indicators in project)
  // ───────────────────────────────────────────────────────────────────────
  async function waitUploadComplete(timeoutMs = 120000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const pcts = [];
      const all = document.querySelectorAll('span, div, p');
      for (const el of all) {
        if (el.children.length > 0) continue;
        const m = (el.textContent || '').trim().match(/^(\d{1,3})%$/);
        if (m) pcts.push(parseInt(m[1]));
      }
      if (!pcts.length || Math.min(...pcts) >= 100) return true;
      await sleep(1500);
    }
    return false;
  }

  // ───────────────────────────────────────────────────────────────────────
  // Main orchestration
  // ───────────────────────────────────────────────────────────────────────
  async function runBatch(job) {
    const { product, listings, prompt } = job;
    if (!product || !listings || !listings.length) throw new Error('empty_inputs');

    // Verify we're in Flow
    if (!/labs\.google/.test(location.href)) {
      throw new Error('not_on_flow_page');
    }

    // 1. Click "+ Dự án mới"
    progress('Clicking + Dự án mới...');
    await clickNewProject();

    // 2. Wait for project page (file input to appear)
    progress('Waiting for project page...');
    let fileInput = null;
    const fiDeadline = Date.now() + 30000;
    while (Date.now() < fiDeadline) {
      fileInput = document.querySelector('input[type="file"]');
      if (fileInput) break;
      await sleep(500);
    }
    if (!fileInput) throw new Error('file_input_not_found');

    // 3. Upload product + listings together
    progress('Uploading images...');
    const productFile = await dataUrlToFile(product.dataUrl, 'product_' + (product.name || '001.png'));
    const listingFiles = await Promise.all(listings.map((l, i) =>
      dataUrlToFile(l.dataUrl, 'listing_' + String(i + 1).padStart(3, '0') + '_' + (l.name || 'item.jpg'))
    ));
    setFilesOnInput(fileInput, [productFile, ...listingFiles]);

    // 4. Wait for upload completion
    progress('Waiting for upload to complete...');
    await waitUploadComplete();

    // 5. For each listing → pick product + listing + type prompt + submit
    const productBasename = productFile.name;
    let pairsDone = 0;
    for (let i = 0; i < listingFiles.length; i++) {
      const listingFile = listingFiles[i];
      progress(`Pair ${i + 1}/${listingFiles.length} — adding refs...`);
      try {
        // Click "+" attach
        const { add: addBtn } = findPromptBarButtons();
        if (!addBtn) throw new Error('add_button_not_found');
        addBtn.click();
        await sleep(800);

        // Pick product
        await pickFileInDialog(productBasename);

        // Click "+" again for listing
        const { add: addBtn2 } = findPromptBarButtons();
        if (!addBtn2) throw new Error('add_button_not_found_for_listing');
        addBtn2.click();
        await sleep(800);

        // Pick listing
        await pickFileInDialog(listingFile.name);

        // Type prompt via React fiber
        progress(`Pair ${i + 1}/${listingFiles.length} — typing prompt...`);
        const promptEl = findPromptInput();
        if (!promptEl) throw new Error('prompt_not_found');
        reactSetPromptText(promptEl, prompt);
        await sleep(1500);

        // Submit
        progress(`Pair ${i + 1}/${listingFiles.length} — submitting...`);
        const { submit: submitBtn } = findPromptBarButtons();
        if (!submitBtn) throw new Error('submit_button_not_found');
        submitBtn.click();
        await sleep(3500);
        pairsDone++;
      } catch (err) {
        console.error('[FlowBatch] Pair', i + 1, 'failed:', err);
        progress(`Pair ${i + 1} error: ${err.message || err}`);
        // Try to close any open dialog
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(500);
      }
    }

    done(pairsDone);
  }

  // ───────────────────────────────────────────────────────────────────────
  // Message bridge — listen to bridge.js (ISOLATED world) postMessages
  // ───────────────────────────────────────────────────────────────────────
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window) return;
    const data = ev.data;
    if (!data || data.from !== 'flowbatch-bridge') return;
    const msg = data.payload;
    if (!msg || msg.type !== 'start_batch') return;
    try {
      await runBatch(msg);
    } catch (err) {
      error(err.message || String(err));
    }
  });

  console.log('[FlowBatch] content.js ready (MAIN world)');
})();
