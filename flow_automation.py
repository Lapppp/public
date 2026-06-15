#!/usr/bin/env python
"""Flow automation worker — processes ONE batch using ONE acquired profile.

Usage (called by Node server):
    py flow_automation.py <job_id> <input_dir>

  <input_dir>/
    job.json              — full manifest (products[], listings[], prompt, pair_count)
    prompt.txt            — prompt text
    products/001.png ...  — all product images
    listings/001.jpg ...  — all listing images

Outputs (written into <input_dir>):
    result.json           — { status, profile, pairs_done, error?, ... }
    screenshot_<step>.png — debug screenshots per step

stdout: NDJSON status events. Node parses each line for live progress.
"""
import sys, os, json, time, traceback
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flow_profile_manager as pool


def _emit(event):
    try:
        sys.stdout.write(json.dumps(event, ensure_ascii=False) + '\n')
        sys.stdout.flush()
    except Exception:
        pass


def _load_manifest(input_dir):
    """Read job.json. Returns dict with products/listings/prompt/pair_count."""
    with open(os.path.join(input_dir, 'job.json'), 'r', encoding='utf-8') as f:
        return json.load(f)


def run_job(job_id, input_dir):
    result_path = os.path.join(input_dir, 'result.json')

    def _write_result(d):
        try:
            with open(result_path, 'w', encoding='utf-8') as f:
                json.dump(d, f, ensure_ascii=False, indent=2)
        except Exception:
            pass

    profile = None
    try:
        # 1) Load manifest
        manifest = _load_manifest(input_dir)
        products = manifest.get('products') or []
        listings = manifest.get('listings') or []
        prompt_text = manifest.get('prompt') or 'Thay sản phẩm ở ảnh 1 vào sản phẩm ở ảnh 2'
        pair_count = manifest.get('pair_count') or (len(products) * len(listings))
        if not products or not listings:
            _write_result({'status': 'error', 'error': 'empty products or listings'})
            _emit({'status': 'error', 'error': 'empty products or listings'})
            return 1

        # 2) Acquire ONE profile from the pool for the entire batch
        _emit({'status': 'running', 'step': 'acquire_profile', 'job_id': job_id})
        profile = pool.acquire(job_id)
        if not profile:
            _write_result({'status': 'error', 'error': 'no_idle_profile'})
            _emit({'status': 'error', 'error': 'no_idle_profile'})
            return 1
        _emit({'status': 'running', 'step': 'profile_acquired', 'profile': profile['name']})

        # Resolve absolute file paths for upload
        product_paths = [os.path.join(input_dir, p['file']) for p in products]
        listing_paths = [os.path.join(input_dir, l['file']) for l in listings]

        # 3) Launch Edge with persistent context (reuses logged-in cookies)
        from patchright.sync_api import sync_playwright
        edge_path = pool._load_config().get('edge_path') or \
            r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'

        screenshots = []

        def _screenshot(page, name):
            try:
                path = os.path.join(input_dir, f'screenshot_{name}.png')
                page.screenshot(path=path, full_page=False)
                screenshots.append(name)
            except Exception:
                pass

        pairs_done = 0
        pairs_errors = []

        # Test mode launches offscreen so the user can keep working
        test_mode = os.environ.get('FLOW_AUTO_TEST') == '1'
        launch_args = (
            ['--window-position=-32000,-32000', '--window-size=1600,1000']
            if test_mode else ['--start-maximized']
        )
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                user_data_dir=profile['user_data_dir'],
                executable_path=edge_path,
                headless=False,
                args=launch_args,
                viewport={'width': 1600, 'height': 1000},
                locale='en-US',
            )
            # Grant clipboard so we can use Ctrl+V paste (isTrusted=true).
            # Lexical/Slate editors reject synthetic paste events (isTrusted=false)
            # but accept real CDP-dispatched keyboard events.
            try:
                ctx.grant_permissions(['clipboard-read', 'clipboard-write'],
                                      origin='https://labs.google')
            except Exception:
                pass
            try:
                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                # Navigate to Flow
                _emit({'status': 'running', 'step': 'navigate_flow'})
                try:
                    page.goto('https://labs.google/fx/tools/flow', wait_until='domcontentloaded', timeout=45000)
                except Exception:
                    page.goto('https://labs.google/flow', wait_until='domcontentloaded', timeout=45000)
                page.wait_for_timeout(3500)
                _screenshot(page, '01_after_navigate')

                # Verify login
                cur_url = (page.url or '').lower()
                if 'accounts.google.com' in cur_url and 'signin' in cur_url:
                    raise Exception('Profile not logged in — re-run flow_profile_login.py for ' + profile['name'])
                _emit({'status': 'running', 'step': 'login_verified', 'profile': profile['name']})

                # ─────────────────────────────────────────────────────────────
                # 4) Click "+ Dự án mới" (= New Project) button
                # ─────────────────────────────────────────────────────────────
                _emit({'status': 'running', 'step': 'click_new_project'})
                new_project_clicked = False
                # Try several selectors / text matches (Flow UI may localize / change)
                for attempt in range(2):
                    try:
                        import re as _re
                        loc = page.get_by_text(_re.compile(r'^\s*\+?\s*(Dự án mới|New project|New Project|Tạo dự án)', _re.I))
                        n = loc.count()
                        if n > 0:
                            loc.first.click(timeout=8000)
                            new_project_clicked = True
                            break
                    except Exception:
                        pass
                    # Fallback: any button containing the text
                    try:
                        btn = page.query_selector('button:has-text("Dự án mới"), button:has-text("New project")')
                        if btn:
                            btn.click(timeout=8000)
                            new_project_clicked = True
                            break
                    except Exception:
                        pass
                    page.wait_for_timeout(1500)
                if not new_project_clicked:
                    _emit({'status': 'running', 'step': 'new_project_not_found',
                           'note': 'UI selector for "+ Dự án mới" needs to be updated'})
                else:
                    page.wait_for_timeout(3000)
                    _screenshot(page, '02_new_project_open')

                # ─────────────────────────────────────────────────────────────
                # 5) Upload all images. After "+ Dự án mới" Flow shows "Đang tải..."
                #    splash for several seconds before the project page (with file
                #    input) is ready. Poll until file input appears.
                # ─────────────────────────────────────────────────────────────
                _emit({'status': 'running', 'step': 'upload_all_images'})
                all_paths = product_paths + listing_paths
                file_input = None
                fi_deadline = time.time() + 30
                while time.time() < fi_deadline:
                    try:
                        file_input = page.query_selector('input[type="file"]')
                        if file_input:
                            break
                    except Exception:
                        pass
                    page.wait_for_timeout(800)
                if file_input:
                    try:
                        file_input.set_input_files(all_paths)
                        _emit({'status': 'running', 'step': 'files_uploaded',
                               'count': len(all_paths)})
                        page.wait_for_timeout(4000)
                    except Exception as e:
                        _emit({'status': 'running', 'step': 'upload_error',
                               'note': str(e)[:160]})
                else:
                    _emit({'status': 'running', 'step': 'no_file_input_found',
                           'note': 'Project page did not load <input type="file"> within 30s'})
                _screenshot(page, '03_after_upload')

                # ─────────────────────────────────────────────────────────────
                # 6) Wait for upload to FINISH — Flow shows % indicators on each
                #    tile while uploading. Poll until ALL % indicators are gone
                #    (or hit a 2-min ceiling).
                # ─────────────────────────────────────────────────────────────
                _emit({'status': 'running', 'step': 'wait_for_project'})
                deadline = time.time() + 30
                while time.time() < deadline:
                    if '/project/' in (page.url or '').lower():
                        break
                    page.wait_for_timeout(500)
                # Now poll until no tile shows uploading % (e.g. "59%", "92%")
                # — only inspect LEAF text nodes so parent textContent doesn't
                #   shadow real percent indicators.
                _emit({'status': 'running', 'step': 'wait_upload_complete'})
                upload_deadline = time.time() + 180
                last_max_pct = 0
                while time.time() < upload_deadline:
                    try:
                        pct_info = page.evaluate(r'''() => {
                            // Walk leaf elements and grab any "NN%" text
                            const pcts = [];
                            const all = document.querySelectorAll('span, div, p');
                            for (const el of all) {
                                if (el.children.length > 0) continue;  // leaf only
                                const t = (el.textContent || '').trim();
                                const m = t.match(/^(\d{1,3})%$/);
                                if (m) pcts.push(parseInt(m[1]));
                            }
                            return pcts;
                        }''') or []
                        if not pct_info:
                            # No % indicators visible → upload done
                            break
                        cur_min = min(pct_info)
                        last_max_pct = max(last_max_pct, max(pct_info))
                        _emit({'status': 'running', 'step': 'uploading',
                               'min_pct': cur_min, 'count': len(pct_info)})
                        if cur_min >= 100:
                            break
                    except Exception:
                        pass
                    page.wait_for_timeout(2500)
                page.wait_for_timeout(2500)
                _screenshot(page, '04_upload_processed')

                # ─────────────────────────────────────────────────────────────
                # 7) DOM PROBE — dump what's actually in the project page so we
                #    can adapt selectors when Flow UI changes. Saved as
                #    dom_probe.json in input_dir for easy inspection.
                # ─────────────────────────────────────────────────────────────
                probe = page.evaluate(r'''() => {
                    const out = {
                        url: location.href,
                        prompt_inputs: [],
                        gallery_tiles: [],
                        buttons: []
                    };
                    // Find any visible textarea / contenteditable that looks like a prompt
                    document.querySelectorAll('textarea, [contenteditable="true"]').forEach(el => {
                        const r = el.getBoundingClientRect();
                        if (r.width < 80 || r.height < 15) return;
                        out.prompt_inputs.push({
                            tag: el.tagName,
                            placeholder: el.getAttribute('placeholder') || '',
                            aria: el.getAttribute('aria-label') || '',
                            cls: ((el.className||'')+'').substring(0, 60),
                            id: el.id || '',
                            role: el.getAttribute('role') || '',
                            rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
                            text: (el.textContent || el.value || '').trim().substring(0, 60)
                        });
                    });
                    // Find draggable gallery tiles (uploaded images)
                    document.querySelectorAll('[draggable="true"], img').forEach(el => {
                        const r = el.getBoundingClientRect();
                        if (r.width < 40 || r.height < 40) return;
                        const img = el.tagName === 'IMG' ? el : el.querySelector('img');
                        if (!img) return;
                        const src = (img.src || img.dataset.src || '').substring(0, 150);
                        // Only items that look like uploaded asset thumbnails
                        if (!/blob:|googleusercontent|aistudio|labs\.google|firebasestorage/.test(src)) return;
                        out.gallery_tiles.push({
                            tag: el.tagName,
                            draggable: el.draggable === true || el.getAttribute('draggable') === 'true',
                            cls: ((el.className||'')+'').substring(0, 60),
                            aria: el.getAttribute('aria-label') || img.getAttribute('alt') || '',
                            src_tail: src.slice(-80),
                            rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
                        });
                    });
                    // Find candidate buttons (Generate / Tạo / submit / send)
                    document.querySelectorAll('button, [role="button"]').forEach(el => {
                        const aria = (el.getAttribute('aria-label') || '').toLowerCase();
                        const txt = (el.textContent || '').trim();
                        if (!aria && !txt) return;
                        if (/generate|create|tạo|submit|send|gửi|run|chạy/i.test(aria+' '+txt)) {
                            const r = el.getBoundingClientRect();
                            out.buttons.push({
                                aria: aria.substring(0, 60),
                                text: txt.substring(0, 40),
                                rect: [Math.round(r.x), Math.round(r.y)]
                            });
                        }
                    });
                    return out;
                }''') or {}
                try:
                    with open(os.path.join(input_dir, 'dom_probe.json'), 'w', encoding='utf-8') as f:
                        json.dump(probe, f, ensure_ascii=False, indent=2)
                except Exception:
                    pass
                _emit({'status': 'running', 'step': 'dom_probed',
                       'prompts': len(probe.get('prompt_inputs') or []),
                       'tiles': len(probe.get('gallery_tiles') or []),
                       'buttons': len(probe.get('buttons') or [])})

                # ─────────────────────────────────────────────────────────────
                # 8) Helpers — Flow UI uses contenteditable + picker-based attach
                # ─────────────────────────────────────────────────────────────
                def _find_prompt_input():
                    """Find the REAL prompt: the BOTTOM-MOST visible role=textbox
                    contenteditable. Flow's prompt bar is bottom-anchored, while
                    the top search bar (also role=textbox) is at the top of viewport.
                    Picking bottom-most reliably gets the prompt input."""
                    try:
                        result = page.evaluate(r'''() => {
                            document.querySelectorAll('[data-flowauto-prompt]').forEach(
                                e => e.removeAttribute('data-flowauto-prompt'));
                            const inputs = [...document.querySelectorAll('[role="textbox"][contenteditable="true"]')];
                            if (!inputs.length) return { found: false, error: 'no_textbox_found' };
                            // Filter visible ones
                            const visible = inputs.filter(el => {
                                const r = el.getBoundingClientRect();
                                return r.width > 100 && r.height > 10;
                            });
                            if (!visible.length) return { found: false, error: 'all_textboxes_hidden' };
                            // Bottom-most
                            visible.sort((a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y);
                            const prompt = visible[0];
                            prompt.setAttribute('data-flowauto-prompt', '1');
                            const r = prompt.getBoundingClientRect();
                            return {
                                found: true,
                                count: visible.length,
                                y: Math.round(r.y),
                                cls: (prompt.className||'').toString().substring(0, 80)
                            };
                        }''') or {}
                    except Exception:
                        result = {}
                    if not result.get('found'):
                        return None, result.get('error', 'unknown_error')
                    el = page.query_selector('[data-flowauto-prompt="1"]')
                    return el, f"y={result.get('y')} count={result.get('count')} cls={(result.get('cls') or '')[:30]}"

                def _get_prompt_bar_buttons():
                    """Find +/submit buttons by walking from prompt textbox UP to the
                    SMALLEST ancestor containing ≥2 buttons (= prompt bar wrapper).
                    Pick first button with 'add_2' / 'arrow_forward' material ligature."""
                    try:
                        result = page.evaluate(r'''() => {
                            document.querySelectorAll('[data-flowauto-role]').forEach(
                                e => e.removeAttribute('data-flowauto-role'));
                            const inputs = [...document.querySelectorAll('[role="textbox"][contenteditable="true"]')];
                            if (!inputs.length) return null;
                            const visible = inputs.filter(el => {
                                const r = el.getBoundingClientRect();
                                return r.width > 100 && r.height > 10;
                            });
                            if (!visible.length) return null;
                            visible.sort((a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y);
                            const prompt = visible[0];
                            // Walk up — first ancestor with 2+ <button> children is prompt bar
                            let container = prompt.parentElement;
                            for (let i = 0; i < 8 && container; i++) {
                                if (container.querySelectorAll('button').length >= 2) break;
                                container = container.parentElement;
                            }
                            if (!container) return null;
                            const btns = [...container.querySelectorAll('button')];
                            const findBy = (keywords) => {
                                for (const b of btns) {
                                    const t = (b.textContent || '').toLowerCase();
                                    for (const kw of keywords) {
                                        if (t.includes(kw)) return b;
                                    }
                                }
                                return null;
                            };
                            const addBtn = findBy(['add_2', 'add_circle']);
                            const submitBtn = findBy(['arrow_forward', 'arrow_upward', 'send']);
                            if (addBtn) addBtn.setAttribute('data-flowauto-role', 'add');
                            if (submitBtn) submitBtn.setAttribute('data-flowauto-role', 'submit');
                            return {
                                has_add: !!addBtn,
                                has_submit: !!submitBtn,
                                total_buttons: btns.length,
                                submit_y: submitBtn ? Math.round(submitBtn.getBoundingClientRect().y) : null,
                                submit_disabled: submitBtn ? !!(submitBtn.disabled || submitBtn.getAttribute('aria-disabled') === 'true') : null
                            };
                        }''') or {}
                    except Exception:
                        result = {}
                    add_el = page.query_selector('[data-flowauto-role="add"]') if result.get('has_add') else None
                    submit_el = page.query_selector('[data-flowauto-role="submit"]') if result.get('has_submit') else None
                    return add_el, submit_el, result

                def _click_add_button():
                    add_el, _, _ = _get_prompt_bar_buttons()
                    if not add_el:
                        return False
                    try:
                        add_el.click(timeout=4000)
                        return True
                    except Exception:
                        return False

                def _click_submit_button():
                    _, submit_el, _ = _get_prompt_bar_buttons()
                    if not submit_el:
                        return False
                    try:
                        submit_el.click(timeout=4000)
                        return True
                    except Exception:
                        return False

                def _pick_file_in_dialog(basename):
                    """In the asset picker dialog: locate `basename` via search box,
                    click the row, click 'Thêm vào câu lệnh'. All operations are
                    scoped to the [role="dialog"] element — no coordinates used."""
                    page.wait_for_timeout(800)

                    # Step 0: wait for picker dialog to be present
                    dlg = None
                    for _ in range(15):
                        dlg = page.query_selector('[role="dialog"]')
                        if dlg:
                            try:
                                if dlg.is_visible():
                                    break
                            except Exception:
                                break
                        page.wait_for_timeout(200)
                    if not dlg:
                        return False, 'picker_dialog_not_open'

                    # Step 1: search box inside dialog → type filename
                    try:
                        search_input = dlg.query_selector('input[type="text"]') or \
                                       dlg.query_selector('input:not([type="file"]):not([type="hidden"])')
                        if search_input:
                            search_input.click(timeout=2000)
                            page.keyboard.press('Control+A')
                            page.keyboard.press('Delete')
                            search_input.type(basename, delay=20)
                            page.wait_for_timeout(900)
                    except Exception:
                        pass

                    # Step 2: find + click the file row by text WITHIN dialog
                    found = False
                    try:
                        # Tag the matching row via JS so we can grab the actual element
                        tagged = dlg.evaluate(r'''(d, name) => {
                            const els = d.querySelectorAll('*');
                            for (const el of els) {
                                if (el.children.length > 0) continue;
                                const t = (el.textContent || '').trim();
                                if (t === name) {
                                    // Walk up to find the clickable row
                                    let row = el;
                                    for (let i = 0; i < 6 && row; i++) {
                                        const r = row.getBoundingClientRect();
                                        if (r.height > 30 && r.width > 100
                                            && (row.tagName === 'BUTTON'
                                                || row.getAttribute('role') === 'button'
                                                || row.getAttribute('role') === 'option'
                                                || row.onclick
                                                || row.getAttribute('tabindex') !== null)) {
                                            row.setAttribute('data-flowauto-row', '1');
                                            return true;
                                        }
                                        row = row.parentElement;
                                    }
                                    // Fallback: tag the text element itself
                                    el.setAttribute('data-flowauto-row', '1');
                                    return true;
                                }
                            }
                            return false;
                        }''', basename)
                        if tagged:
                            row = dlg.query_selector('[data-flowauto-row="1"]')
                            if row:
                                row.click(timeout=5000)
                                found = True
                                # cleanup tag
                                try: dlg.evaluate('(d) => d.querySelectorAll("[data-flowauto-row]").forEach(e => e.removeAttribute("data-flowauto-row"))')
                                except: pass
                    except Exception:
                        pass
                    if not found:
                        return False, 'file_row_not_found:' + basename
                    page.wait_for_timeout(900)

                    # Step 3: click "Thêm vào câu lệnh" button WITHIN dialog
                    added = False
                    # Tag the button via JS — match by exact text or substring
                    try:
                        tagged_btn = dlg.evaluate(r'''(d) => {
                            const candidates = d.querySelectorAll('button, [role="button"]');
                            const wanted = ['Thêm vào câu lệnh', 'Add to prompt', 'Thêm vào câu lệnh '];
                            for (const b of candidates) {
                                const t = (b.textContent || '').trim();
                                for (const w of wanted) {
                                    if (t === w || t.includes(w)) {
                                        b.setAttribute('data-flowauto-addbtn', '1');
                                        return true;
                                    }
                                }
                            }
                            return false;
                        }''')
                        if tagged_btn:
                            btn = dlg.query_selector('[data-flowauto-addbtn="1"]')
                            if btn:
                                btn.click(timeout=4000)
                                added = True
                                try: dlg.evaluate('(d) => d.querySelectorAll("[data-flowauto-addbtn]").forEach(e => e.removeAttribute("data-flowauto-addbtn"))')
                                except: pass
                    except Exception:
                        pass

                    # Fallback: Enter key (Flow's picker often submits on Enter)
                    if not added:
                        try:
                            page.keyboard.press('Enter')
                            page.wait_for_timeout(700)
                            # Verify dialog closed (= action succeeded)
                            dlg_check = page.query_selector('[role="dialog"]')
                            if not dlg_check:
                                added = True
                            else:
                                try:
                                    if not dlg_check.is_visible():
                                        added = True
                                except Exception:
                                    pass
                        except Exception:
                            pass

                    if not added:
                        try: _screenshot(page, f'picker_no_add_btn_{basename}')
                        except Exception: pass
                        return False, 'add_button_not_found'
                    page.wait_for_timeout(1200)
                    return True, 'ok'

                def _clear_prompt(prompt_el):
                    """Clear the contenteditable prompt. Multiple methods because
                    different browsers/Flow versions react differently."""
                    try:
                        prompt_el.click(click_count=3, timeout=3000)
                        page.wait_for_timeout(150)
                        page.keyboard.press('Delete')
                        page.wait_for_timeout(150)
                    except Exception:
                        pass
                    # Verify cleared; if not, force via JS
                    try:
                        text = (prompt_el.text_content() or '').strip()
                        if text:
                            prompt_el.evaluate(r'''(e) => {
                                // Strip all child nodes
                                while (e.firstChild) e.removeChild(e.firstChild);
                                e.textContent = '';
                                e.dispatchEvent(new Event('input', {bubbles: true}));
                            }''')
                            page.wait_for_timeout(150)
                    except Exception:
                        pass

                prompt_el, prompt_sel = _find_prompt_input()
                if not prompt_el:
                    raise Exception('Prompt input not found. Check dom_probe.json.')
                _emit({'status': 'running', 'step': 'prompt_input_found', 'selector': prompt_sel})
                _screenshot(page, '05_before_loop')

                # ─────────────────────────────────────────────────────────────
                # 9) LOOP for each (product × listing) pair:
                #    a. Click "+" → picker opens
                #    b. Click product_NNN.ext row → click "Thêm vào câu lệnh"
                #    c. Click "+" again → picker opens
                #    d. Click listing_NNN.ext row → click "Thêm vào câu lệnh"
                #    e. Focus prompt, clear, type prompt_text
                #    f. Click submit button (rightmost in bottom bar)
                # ─────────────────────────────────────────────────────────────
                # Remember the project URL — if any pair accidentally navigates
                # away (e.g. clicked sidebar 'Thùng rác'), we go back here.
                project_url = page.url

                def _ensure_on_project():
                    """If we navigated away from the project page, go back."""
                    try:
                        cur = page.url or ''
                        if '/project/' not in cur.lower():
                            page.goto(project_url, wait_until='domcontentloaded', timeout=15000)
                            page.wait_for_timeout(2500)
                            return True
                    except Exception:
                        pass
                    return False

                idx = 0
                for li, listing in enumerate(listings):
                    for pi, product in enumerate(products):
                        idx += 1
                        prod_name = product.get('basename') or os.path.basename(product.get('file') or '')
                        list_name = listing.get('basename') or os.path.basename(listing.get('file') or '')
                        _emit({
                            'status': 'running',
                            'step': f'generate_{idx}_of_{pair_count}',
                            'current_pair': idx,
                            'product': prod_name,
                            'listing': list_name,
                        })
                        try:
                            # ── GUARD: ensure we're still on the project page
                            if _ensure_on_project():
                                _emit({'status': 'running', 'step': f'returned_to_project_{idx}'})
                                # Re-find prompt input after nav back
                                prompt_el2, _ = _find_prompt_input()
                                if prompt_el2: prompt_el = prompt_el2

                            # ── ALWAYS clear prompt FIRST (avoid text accumulation)
                            _clear_prompt(prompt_el)

                            # a) Click "+" → picker
                            if not _click_add_button():
                                raise Exception('add_button_not_found')
                            page.wait_for_timeout(800)
                            if idx == 1:
                                _screenshot(page, '06_picker_open_first')

                            # b) Pick product file → add
                            ok, err = _pick_file_in_dialog(prod_name)
                            if not ok:
                                raise Exception(f'pick_product_failed: {err}')
                            _emit({'status': 'running', 'step': f'added_product_{idx}',
                                   'file': prod_name})

                            # c) Click "+" again for listing
                            if not _click_add_button():
                                raise Exception('add_button_not_found_2nd')
                            page.wait_for_timeout(800)

                            # d) Pick listing file → add
                            ok, err = _pick_file_in_dialog(list_name)
                            if not ok:
                                raise Exception(f'pick_listing_failed: {err}')
                            _emit({'status': 'running', 'step': f'added_listing_{idx}',
                                   'file': list_name})

                            if idx <= 2:
                                _screenshot(page, f'07_refs_added_{idx}')

                            # e) TYPE — most robust strategy: force focus + click → slow
                            #    keyboard.type (real key events React listens to) → verify
                            #    text appeared → fire change events as belt-and-suspenders.
                            prompt_el2, prompt_strategy = _find_prompt_input()
                            if not prompt_el2:
                                raise Exception('prompt_input_lost_after_refs')
                            _emit({'status': 'running', 'step': f'prompt_relocated_{idx}',
                                   'strategy': prompt_strategy})

                            # Step 1: clear (preserve ref children) + force focus to THIS element
                            try:
                                prompt_el2.evaluate(r'''(e) => {
                                    // Clear text nodes (keep ref thumbnail children)
                                    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
                                    const tn = [];
                                    let n; while ((n = w.nextNode())) tn.push(n);
                                    tn.forEach(t => t.textContent = '');
                                    e.focus();
                                }''')
                            except Exception:
                                pass
                            # Step 2: click to commit focus (focus() alone sometimes not enough)
                            try:
                                prompt_el2.click(timeout=3000)
                                page.wait_for_timeout(250)
                            except Exception:
                                pass

                            # Step 3: verify activeElement is our prompt (debug signal)
                            try:
                                focus_ok = prompt_el2.evaluate('e => document.activeElement === e')
                                if not focus_ok:
                                    _emit({'status': 'running', 'step': f'focus_lost_{idx}'})
                                    # Re-focus via JS
                                    prompt_el2.evaluate('e => e.focus()')
                                    page.wait_for_timeout(200)
                            except Exception:
                                pass

                            # Step 4: cursor at END of element
                            try:
                                prompt_el2.evaluate(r'''(e) => {
                                    const r = document.createRange();
                                    r.selectNodeContents(e);
                                    r.collapse(false);
                                    const sel = window.getSelection();
                                    sel.removeAllRanges();
                                    sel.addRange(r);
                                }''')
                            except Exception:
                                pass

                            # Step 5: click prompt + use CDP Input.insertText (closer to
                            # native browser text input — different from keyboard.type).
                            try:
                                prompt_el2.click(timeout=3000)
                                page.wait_for_timeout(400)
                            except Exception:
                                pass
                            page.keyboard.insert_text(prompt_text)
                            page.wait_for_timeout(2000)
                            # Trigger an extra input event by typing then deleting a char
                            page.keyboard.type(' ', delay=50)
                            page.wait_for_timeout(300)
                            page.keyboard.press('Backspace')
                            page.wait_for_timeout(2000)
                            try:
                                final_text = (prompt_el2.text_content() or '').strip()
                                if prompt_text[:15] in final_text:
                                    _emit({'status': 'running', 'step': f'typed_ok_{idx}'})
                                else:
                                    _emit({'status': 'running', 'step': f'type_verify_failed_{idx}',
                                           'have': final_text[:80]})
                            except Exception:
                                pass
                            # Probe ALL elements containing our typed text (search whole DOM)
                            try:
                                text_probe = page.evaluate(r'''(text) => {
                                    const matches = [];
                                    const search = text.substring(0, 15);
                                    const walker = document.createTreeWalker(
                                        document.body, NodeFilter.SHOW_ELEMENT);
                                    let n;
                                    while ((n = walker.nextNode())) {
                                        // Direct textContent only (not aggregated)
                                        for (const child of n.childNodes) {
                                            if (child.nodeType === 3 && child.textContent.includes(search)) {
                                                matches.push({
                                                    tag: n.tagName,
                                                    role: n.getAttribute('role') || '',
                                                    cls: (n.className||'').toString().substring(0, 50),
                                                    editable: n.contentEditable === 'true' || n.contentEditable === 'plaintext-only',
                                                    visible: n.getBoundingClientRect().width > 0
                                                });
                                                break;
                                            }
                                        }
                                        if (matches.length >= 8) break;
                                    }
                                    // Also check all inputs/textareas value
                                    document.querySelectorAll('input, textarea').forEach(el => {
                                        if ((el.value || '').includes(search)) {
                                            matches.push({
                                                tag: el.tagName, type: el.type || '',
                                                cls: (el.className||'').toString().substring(0, 50),
                                                value_match: true,
                                                visible: el.getBoundingClientRect().width > 0
                                            });
                                        }
                                    });
                                    return matches;
                                }''', prompt_text)
                                _emit({'status': 'running', 'step': f'text_match_probe_{idx}',
                                       'matches': text_probe})
                            except Exception:
                                pass
                            try:
                                deep_probe = prompt_el2.evaluate(r'''(e) => {
                                    const out = {
                                        own_tag: e.tagName,
                                        own_text: (e.textContent || '').trim().substring(0, 50),
                                        active_tag: document.activeElement ? document.activeElement.tagName : null,
                                        active_matches_prompt: document.activeElement === e,
                                        active_cls: document.activeElement ? (document.activeElement.className||'').toString().substring(0, 60) : null,
                                        children_count: e.children.length,
                                        child_tags: [...e.children].map(c => c.tagName).slice(0, 5),
                                        // Search for hidden textareas/inputs nearby
                                        nearby_hidden_inputs: []
                                    };
                                    let p = e.parentElement;
                                    for (let i = 0; i < 5 && p; i++) {
                                        p.querySelectorAll('textarea, input').forEach(el => {
                                            const r = el.getBoundingClientRect();
                                            out.nearby_hidden_inputs.push({
                                                tag: el.tagName, type: el.type || '',
                                                cls: (el.className||'').toString().substring(0, 60),
                                                hidden: r.width === 0 || r.height === 0,
                                                value_len: (el.value || '').length
                                            });
                                        });
                                        if (out.nearby_hidden_inputs.length > 0) break;
                                        p = p.parentElement;
                                    }
                                    return out;
                                }''')
                                _emit({'status': 'running', 'step': f'deep_probe_{idx}', **deep_probe})
                            except Exception:
                                pass
                            if idx <= 2:
                                _screenshot(page, f'08_after_type_{idx}')

                            # f) Submit. Submit button is disabled until React state has
                            #    prompt text. If state never syncs, force-click bypasses
                            #    actionability but click handler may still reject.
                            submit_clicked = False
                            _, submit_el, btn_info = _get_prompt_bar_buttons()
                            _emit({'status': 'running', 'step': f'submit_state_{idx}',
                                   'disabled': btn_info.get('submit_disabled'),
                                   'y': btn_info.get('submit_y'),
                                   'total_btns': btn_info.get('total_buttons')})
                            if submit_el:
                                try:
                                    submit_el.click(timeout=2000, force=True)
                                    submit_clicked = True
                                    _emit({'status': 'running', 'step': f'submit_force_clicked_{idx}'})
                                except Exception as ex:
                                    _emit({'status': 'running', 'step': f'submit_force_err_{idx}',
                                           'note': str(ex)[:100]})

                            # Wait for submit to actually fire (refs should clear)
                            page.wait_for_timeout(2500)
                            if idx <= 2:
                                _screenshot(page, f'09_after_submit_{idx}')

                            pairs_done += 1
                        except Exception as e:
                            pairs_errors.append({'product': prod_name,
                                                  'listing': list_name,
                                                  'error': str(e)[:160]})
                            _emit({'status': 'running', 'step': f'pair_{idx}_error',
                                   'note': str(e)[:160]})
                            _screenshot(page, f'err_pair_{idx}')
                            # Try to dismiss any open dialog before next iteration
                            try:
                                page.keyboard.press('Escape')
                                page.wait_for_timeout(500)
                            except Exception:
                                pass

                # After last submit, give Flow a chance to start rendering them
                page.wait_for_timeout(3000)
                _screenshot(page, '07_after_all_submits')

                _write_result({
                    'status': 'done',
                    'profile': profile['name'],
                    'pair_count': pair_count,
                    'pairs_done': pairs_done,
                    'pairs_errors': pairs_errors,
                    'screenshots': screenshots,
                    'final_url': page.url,
                    'note': ('All prompts submitted. Edge stays open — seller downloads '
                             'results from Flow then closes Edge manually. Profile releases on close.'),
                })
                _emit({'status': 'done', 'profile': profile['name'], 'pairs_done': pairs_done,
                       'note': 'Edge stays open — close it when done downloading'})

                # TEST MODE: close Edge automatically after submits
                if os.environ.get('FLOW_AUTO_TEST') == '1':
                    # Wait longer so Flow's generation pipeline can render result tiles
                    page.wait_for_timeout(20000)
                    _screenshot(page, '99_test_mode_final')
                    return 0

                # ─────────────────────────────────────────────────────────────
                # KEEP EDGE OPEN — seller downloads results from Flow manually.
                # ─────────────────────────────────────────────────────────────
                try:
                    ctx.wait_for_event('close', timeout=0)
                except Exception:
                    while True:
                        try:
                            page.evaluate('1')
                            time.sleep(3)
                        except Exception:
                            break
            finally:
                # Edge might still be open if we got here via exception — try a graceful close
                try:
                    ctx.close()
                except Exception:
                    pass
        return 0

    except Exception as e:
        err = str(e)[:400] + '\n' + traceback.format_exc()[:600]
        _write_result({
            'status': 'error',
            'profile': profile['name'] if profile else None,
            'error': err,
        })
        _emit({'status': 'error', 'error': str(e)[:200]})
        return 1

    finally:
        if profile:
            try:
                pool.release(profile['user_data_dir'])
            except Exception:
                pass


def main():
    if len(sys.argv) < 3:
        sys.stderr.write('Usage: py flow_automation.py <job_id> <input_dir>\n')
        sys.exit(2)
    job_id = sys.argv[1]
    input_dir = sys.argv[2]
    if not os.path.isdir(input_dir):
        sys.stderr.write(f'Input dir not found: {input_dir}\n')
        sys.exit(2)
    rc = run_job(job_id, input_dir)
    sys.exit(rc)


if __name__ == '__main__':
    main()
