#!/usr/bin/env python
"""Scrape Amazon or Etsy listing via Patchright + Edge browser.
Edge fresh launch + warmup bypasses Amazon CAPTCHA and Etsy DataDome.
"""
import sys, json, re, logging, os, subprocess, time, random
logging.disable(logging.CRITICAL)
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')

EDGE = r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
WARP_CLI = r'C:\Program Files\Cloudflare\Cloudflare WARP\warp-cli.exe'

def disconnect_warp():
    if not os.path.exists(WARP_CLI): return False
    try:
        status = subprocess.check_output([WARP_CLI, 'status'], timeout=5, text=True)
        if 'Connected' in status:
            subprocess.run([WARP_CLI, 'disconnect'], timeout=10, capture_output=True)
            time.sleep(2); return True
    except: pass
    return False

def reconnect_warp(was):
    if was:
        try: subprocess.run([WARP_CLI, 'connect'], timeout=10, capture_output=True)
        except: pass

def detect_platform(url):
    if 'amazon.' in url: return 'amazon'
    if 'etsy.com' in url: return 'etsy'
    return None

def get_browser_exe():
    if os.path.exists(EDGE): return EDGE
    if os.path.exists(CHROME): return CHROME
    raise Exception('No Edge or Chrome found')

# ═══════════════════════════════════════
# JS extraction (runs in browser context)
# ═══════════════════════════════════════
EXTRACT_AMAZON = r'''() => {
    const d = {};
    const t = document.querySelector('#productTitle');
    d.title = t ? t.textContent.trim() : '';

    d.bullets = [];
    // Try multiple bullet containers (Amazon has different layouts)
    const bulletContainers = [
        document.querySelector('#feature-bullets ul'),
        document.querySelector('[data-feature-name="featurebullets"] ul'),
        document.querySelector('ul.a-unordered-list.a-vertical.a-spacing-small'),
    ];
    for (const bc of bulletContainers) {
        if (!bc || d.bullets.length) continue;
        bc.querySelectorAll(':scope > li .a-list-item, :scope > li > span').forEach(el => {
            const txt = el.textContent.trim();
            if (txt.length > 20 && txt.length < 600
                && !txt.toLowerCase().startsWith('see more')
                && !txt.match(/^#[\d,]/)
                && !txt.includes('Best Sellers Rank')
                && !txt.includes('Date First Available')
                && !txt.includes('Customer Reviews')
                && !txt.includes('ASIN')
                && !txt.includes('Manufacturer')
                && !txt.includes('Department')
                && !txt.includes('function(')
                && !txt.includes('window.ue')
                && !d.bullets.includes(txt))
                d.bullets.push(txt);
        });
    }

    // Description: try multiple locations
    let desc = '';
    const descEl = document.querySelector('#productDescription p')
        || document.querySelector('#productDescription');
    if (descEl) desc = descEl.textContent.trim();
    // Fallback: product description within aplus
    if (!desc) {
        const aplusDesc = document.querySelector('#aplus .aplus-v2 p, #aplus .aplus-module p, [data-feature-name="productDescription"] p');
        if (aplusDesc) desc = aplusDesc.textContent.trim();
    }
    // Fallback: detail bullets as description
    if (!desc) {
        const details = [];
        document.querySelectorAll('#detailBullets_feature_div li span.a-text-bold').forEach(el => {
            const label = el.textContent.trim().replace(/[:\s]+$/, '');
            const val = el.nextElementSibling ? el.nextElementSibling.textContent.trim() : '';
            if (val && !label.includes('ASIN') && !label.includes('Best Sellers') && !label.includes('Customer Reviews'))
                details.push(label + ': ' + val);
        });
        desc = details.join('\n');
    }
    d.description = desc;

    // A+ text — exclude brand story
    d.aplus_text = [];
    const brandTexts = new Set();
    document.querySelectorAll('#aplusBrandStory *, #aplusBrandStory_feature_div *').forEach(el => {
        const t = el.textContent.trim();
        if (t) brandTexts.add(t);
    });
    // Broad A+ text search: #aplus, #aplus_feature_div, #productDescription, #productDescription_feature_div, .aplus-v2, .apm-* containers
    const textContainers = document.querySelectorAll([
      '#aplus', '#aplus_feature_div',
      '#productDescription', '#productDescription_feature_div',
      '.aplus-v2', '[class*="aplus-module"]',
      '[id*="aplus-premium-module"]'
    ].join(','));
    textContainers.forEach(container => {
      container.querySelectorAll('h1,h2,h3,h4,h5,p,span,strong,em,div').forEach(el => {
        // Skip if this node has child elements with text (to avoid grabbing container text)
        if (el.children.length > 2) return;
        const t = (el.textContent || '').trim();
        // Clean whitespace and strip HTML artifacts
        const clean = t.replace(/\s+/g, ' ').trim();
        if (clean.length > 10 && clean.length < 500 && !brandTexts.has(clean) && !d.aplus_text.includes(clean)
            && !clean.match(/^(Product description|From the brand|Previous page|Next page|See more|See less)$/i)
            && !clean.includes('function(') && !clean.includes('window.ue')
            && !clean.startsWith('<') && !clean.startsWith('{')
            && !clean.match(/^<img[\s>]/i))
          d.aplus_text.push(clean);
      });
    });
    d.aplus_text = d.aplus_text.slice(0, 40);

    // A+ images — exclude brand story
    const brandImgs = new Set();
    document.querySelectorAll('#aplusBrandStory img, #aplusBrandStory_feature_div img, [class*="brand-story"] img').forEach(img => {
      const s = (img.src || '').replace(/\._[^.]+_\./, '.');
      if (s.includes('media-amazon.com')) brandImgs.add(s);
    });
    d.aplus_images = [];
    const imgContainers = document.querySelectorAll([
      '#aplus', '#aplus_feature_div',
      '#productDescription', '#productDescription_feature_div',
      '.aplus-v2', '[class*="aplus-module"]',
      '[id*="aplus-premium-module"]'
    ].join(','));
    imgContainers.forEach(container => {
      container.querySelectorAll('img').forEach(img => {
        let s = (img.src || img.dataset.src || img.getAttribute('data-a-hires') || '').replace(/\._[^.]+_\./, '.');
        // Include both media-amazon.com and aplus-media-library-service-media
        if ((s.includes('media-amazon.com') || s.includes('aplus-media'))
            && !brandImgs.has(s) && !d.aplus_images.includes(s)
            && !s.includes('sprite') && !s.includes('grey-pixel'))
          d.aplus_images.push(s);
      });
    });
    d.aplus_images = d.aplus_images.slice(0, 25);

    return d;
}'''

# ─── EXPAND "See all options" / "See more" inside customize popover ───
# Returns { clicked: N, candidates: [...] }. Run in a loop until clicked==0.
# Works in both main page (Gestalt popover) and inside /customization/form iframe.
EXPAND_SEE_MORE = r'''() => {
    const out = { clicked: 0, candidates: [], root_kind: '' };

    // Locate the customize popover root (same logic as EXTRACT_CUSTOMIZE)
    let root = null;
    const rawCandidates = [];
    ['[role="dialog"]','[role="dialog"][aria-modal="true"]',
     '[role="region"][aria-label*="ustomize" i]',
     '[id*="gestalt-popover"]:not([id*="announce"])',
     '[data-testid*="ustomize" i]',
     '#customize-root','#customize-tm-container','.customize-tm-container-content',
     '#customizationContainer','#customize-feature-div'].forEach(sel => {
        document.querySelectorAll(sel).forEach(el => {
            if (rawCandidates.indexOf(el) < 0) rawCandidates.push(el);
        });
    });
    const CUSTOMIZE_RX = /customize|personali[sz]e|size option|color option|font option|background|pattern|charm|engraving/i;
    const visibleRoots = [];
    for (const el of rawCandidates) {
        const r = el.getBoundingClientRect();
        if (r.width < 200 || r.height < 200) continue;
        const txt = (el.textContent || '').substring(0, 3000);
        if (!CUSTOMIZE_RX.test(txt)) continue;
        visibleRoots.push({ el, area: r.width * r.height });
    }
    if (!visibleRoots.length) {
        const u = (location && location.href || '').toLowerCase();
        if (/\/customization\/form/.test(u) || /\/customization\/view/.test(u)) {
            root = document.body;
            out.root_kind = 'iframe_body';
        } else {
            return out;
        }
    } else {
        visibleRoots.sort((a, b) => a.area - b.area);
        root = visibleRoots[0].el;
        out.root_kind = root.tagName + '#' + (root.id || '');
    }

    // Pattern that identifies an EXPAND button. Must match BOTH "See all options"
    // and "See all 7 options" / "See more options" / "Show all" / "+5 more" / "Load more".
    // Anchored at start with \b at end — accepts trailing text like " options".
    const SEE_RX = /^\s*(see\s+(all|more)|view\s+(all|more)|show\s+(all|more)|load\s+more|\+\s*\d+\s+(more|options?))\b/i;
    // Explicit collapse pattern — never click these
    const COLLAPSE_RX = /^\s*(see|show|view)\s+less\b|collapse/i;

    // Collect clickables. Cast a wide net — Amazon Gestalt uses div[role=button], span[role=button], buttons, and anchors.
    // Also catch Gestalt's gc-toggle-list-toggle-button (the actual class used for "See all N options").
    const clickables = root.querySelectorAll(
        'button, a, [role="button"], input[type="button"], input[type="submit"], ' +
        '[class*="a-expander-prompt"], [class*="see-more"], [class*="see-all"], ' +
        '[class*="toggle-list-toggle"], [class*="gc-toggle"], [data-action*="expand"]'
    );

    const isVisible = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.pointerEvents !== 'none';
    };

    const seen = new Set();
    clickables.forEach(el => {
        if (seen.has(el)) return;
        seen.add(el);
        const txt = (el.textContent || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g,' ');
        if (!txt || txt.length > 80) return;
        if (COLLAPSE_RX.test(txt)) return;
        if (!SEE_RX.test(txt)) return;
        if (!isVisible(el)) return;
        // Skip if already expanded (aria-expanded="true")
        if (el.getAttribute('aria-expanded') === 'true') return;
        const r = el.getBoundingClientRect();
        // Scroll into view first so the click lands inside the popover viewport
        try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch(_) {}
        try {
            el.click();
            out.clicked++;
            out.candidates.push({
                txt: txt.substring(0, 60),
                rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
                tag: el.tagName,
                cls: (el.className || '').toString().substring(0, 80)
            });
        } catch(e) {
            out.candidates.push({ txt: txt.substring(0, 60), err: String(e).substring(0, 100) });
        }
    });
    return out;
}'''


# ─── PROGRESSIVE DISCLOSURE: click first unselected option in each section ───
# Amazon POD products often gate later sections behind earlier selections
# (e.g. Material must be chosen before Eyes Color, Color, Cap Color appear).
# This function picks the first available option in each section that has no
# selection yet. Returns { clicked: [...], skipped: [...] }.
SELECT_FIRST_OPTION = r'''() => {
    const out = { clicked: [], skipped: [] };

    // Locate the customize popover root (same logic as EXTRACT_CUSTOMIZE)
    let root = null;
    const rawCandidates = [];
    ['[role="dialog"]','[role="dialog"][aria-modal="true"]',
     '[role="region"][aria-label*="ustomize" i]',
     '[id*="gestalt-popover"]:not([id*="announce"])',
     '#customize-tm-container','.customize-tm-container-content',
     '#customizationContainer','#customize-feature-div'].forEach(sel => {
        document.querySelectorAll(sel).forEach(el => {
            if (rawCandidates.indexOf(el) < 0) rawCandidates.push(el);
        });
    });
    const CUSTOMIZE_RX = /customize|personali[sz]e|size option|color option|font option|background|pattern|charm|engraving|material/i;
    const visibleRoots = [];
    for (const el of rawCandidates) {
        const r = el.getBoundingClientRect();
        if (r.width < 200 || r.height < 200) continue;
        const txt = (el.textContent || '').substring(0, 3000);
        if (!CUSTOMIZE_RX.test(txt)) continue;
        visibleRoots.push({ el, area: r.width * r.height });
    }
    if (!visibleRoots.length) {
        const u = (location && location.href || '').toLowerCase();
        if (/\/customization\/(form|view)/.test(u)) root = document.body;
        else return out;
    } else {
        visibleRoots.sort((a, b) => a.area - b.area);
        root = visibleRoots[0].el;
    }

    const isVisible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden';
    };

    // Document-order walk of section headings
    const headingSel = 'h2,h3,h4,h5,.a-section-heading,legend,[class*="section-title"]';
    const headings = [...root.querySelectorAll(headingSel)];
    const SKIP_RX = /^(customize|customization|options?|product|hmm|something|error|added|cart|by clicking|terms|preview|quantity|qty|loading)/i;

    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    const walkerOrder = [];
    let cur;
    while ((cur = tw.nextNode())) walkerOrder.push(cur);
    const indexOf = (el) => walkerOrder.indexOf(el);

    const validHeadings = headings.filter(h => {
        const t = (h.textContent || '').trim();
        if (!t || t.length < 3 || t.length > 100) return false;
        if (SKIP_RX.test(t)) return false;
        return isVisible(h);
    });
    validHeadings.sort((a, b) => indexOf(a) - indexOf(b));

    // For each section, click the first unselected option if no selection exists
    validHeadings.forEach((h, idx) => {
        const startIdx = indexOf(h);
        const nextH = validHeadings[idx + 1];
        const endIdx = nextH ? indexOf(nextH) : walkerOrder.length;
        const slice = walkerOrder.slice(startIdx + 1, endIdx);
        const label = (h.textContent || '').trim().replace(/\s+/g,' ').substring(0, 80);

        const rawOpts = slice.filter(el => {
            if (!el.matches) return false;
            return el.matches(
                '[role="radio"], [role="option"], '
              + '.gc-toggle-list-option, .gc-swatch-text, .gc-swatch-image, '
              + 'li.swatch, label.swatch, [class*="swatch-tile"]'
            );
        });
        // Dedupe wrapped duplicates (outer [role=radio] + inner .gc-toggle-list-option)
        const rawSet = new Set(rawOpts);
        const opts = rawOpts.filter(el => {
            let p = el.parentElement;
            while (p) { if (rawSet.has(p)) return false; p = p.parentElement; }
            return true;
        });
        if (opts.length === 0) return;

        // Skip if any option already selected
        const hasSelected = opts.some(o =>
            o.getAttribute('aria-checked') === 'true'
         || o.getAttribute('aria-selected') === 'true'
         || /\bselected\b|\bchecked\b|\bgc-.*-selected\b/i.test((o.className || '').toString())
        );
        if (hasSelected) { out.skipped.push({ label, reason: 'already_selected' }); return; }

        // Pick first clickable option that is not disabled / out-of-stock
        const candidate = opts.find(o => {
            if (o.getAttribute('aria-disabled') === 'true') return false;
            if (o.hasAttribute('disabled')) return false;
            const al = (o.getAttribute('aria-label') || o.textContent || '').toLowerCase();
            if (/out\s+of\s+stock|unavail/i.test(al)) return false;
            const cls = (o.className || '').toString().toLowerCase();
            if (/disabled|unavail|gc-.*-disabled/i.test(cls)) return false;
            return isVisible(o);
        });
        if (!candidate) { out.skipped.push({ label, reason: 'no_clickable' }); return; }

        try {
            candidate.scrollIntoView({ block: 'center' });
            candidate.click();
            const optLabel = (candidate.getAttribute('aria-label')
                          || candidate.textContent
                          || (candidate.querySelector('img') ? candidate.querySelector('img').alt : '')
                          || '').trim().replace(/\s+/g, ' ').substring(0, 60);
            out.clicked.push({ section: label, option: optLabel });
        } catch (e) {
            out.skipped.push({ label, reason: 'click_failed:' + String(e).substring(0, 80) });
        }
    });
    return out;
}'''


# ─── Capture the main preview image inside the customize popover ───
# Many POD products show a single large image that swaps to match the current
# selection (e.g. "Number of Kids = 6" shows a 6-hands preview, "= 3" shows
# 3-hands). The preview is NOT one of the swatch thumbnails — it's the
# largest visible non-swatch <img> in the popover/iframe. We capture it after
# each option click so per-option previews can be linked.
CAPTURE_PREVIEW_IMAGE = r'''() => {
    // SCOPE: only look inside the customize popover/dialog — the main product page
    // image is irrelevant and would mask the per-option preview we actually want.
    let root = null;
    const inIframe = /\/customization\/(form|view)/.test((location.href||'').toLowerCase());
    if (inIframe) {
        root = document.body;
    } else {
        // Main page: take LARGEST visible dialog/popover (no text filter — popover may
        // not yet contain "customize" text when probed; rely on size+role only).
        const cands = [];
        ['[role="dialog"]','[role="dialog"][aria-modal="true"]',
         '[id*="gestalt-popover"]:not([id*="announce"])',
         '#customize-tm-container','.customize-tm-container-content'].forEach(sel => {
            document.querySelectorAll(sel).forEach(el => {
                const r = el.getBoundingClientRect();
                if (r.width >= 300 && r.height >= 300) cands.push({el, area: r.width*r.height});
            });
        });
        if (!cands.length) return null;
        cands.sort((a, b) => b.area - a.area);
        root = cands[0].el;
    }

    // CANVAS-FIRST strategy: Amazon's customize iframe renders the per-option
    // preview to a <canvas>. Capture it via toDataURL() — the bytes change per
    // option click, even though no <img> src changes.
    const canvases = [...root.querySelectorAll('canvas')].map(c => {
        const r = c.getBoundingClientRect();
        return { el: c, area: r.width * r.height, w: Math.round(r.width), h: Math.round(r.height) };
    }).filter(o => o.w >= 200 && o.h >= 200)
      .sort((a, b) => b.area - a.area);
    let canvas_data_url = null, canvas_w = 0, canvas_h = 0;
    if (canvases.length) {
        const c = canvases[0].el;
        try {
            canvas_data_url = c.toDataURL('image/png');
            canvas_w = c.width || canvases[0].w;
            canvas_h = c.height || canvases[0].h;
        } catch (e) {
            // toDataURL throws SecurityError if canvas tainted (cross-origin draw)
            canvas_data_url = null;
        }
    }

    // Look for the preview image: prioritize images with LARGE size tokens
    // (._SS200_, ._SS400_, ._SS500_ etc.) — those are Amazon's preview-quality
    // renders. Smaller tokens (_SS40_, _SS75_, _SS120_) are swatch thumbnails.
    const imgs = [...root.querySelectorAll('img')];
    let best = null, bestScore = 0;
    for (const img of imgs) {
        const nw = img.naturalWidth || 0, nh = img.naturalHeight || 0;
        if (nw < 200 || nh < 200) continue;
        const src = (img.src || img.dataset.src || '');
        if (!src) continue;
        if (/sprite|grey-pixel|transparent-pixel|sash\//i.test(src)) continue;
        if (!/media-amazon|aplus-media|images-[na]/.test(src)) continue;
        // Detect size token to identify previews vs swatches
        const sizeMatch = src.match(/\._SS(\d+)_/);
        const sizeToken = sizeMatch ? parseInt(sizeMatch[1]) : 0;
        const isSwatchSize = sizeToken > 0 && sizeToken <= 150;  // _SS120_, _SS75_, etc.
        // Skip if clearly a swatch by URL size token, regardless of parent
        if (isSwatchSize) continue;
        // For images without size token (natural large), exclude swatch CONTAINERS.
        // But for images with LARGE size token (_SS200_+), accept even inside swatch
        // areas (Amazon sometimes places previews next to swatches).
        if (sizeToken < 200 && img.closest('.gc-toggle-list-option, .gc-swatch-image, .gc-swatch-text, [role="radio"], [role="option"], li.swatch, label.swatch, [class*="swatch-tile"]')) continue;
        if (img.closest('.gc-component-instructions-text')) continue;
        const isPreview = /gestalt-seller-images|seller-content|customization/i.test(src);
        const isGallery = /\/images\/I\//.test(src);
        // Score: prefer large-token preview URLs heavily (e.g. _SS400_ wins over plain natural-large)
        const score = (nw * nh)
                    + (sizeToken >= 200 ? 5e7 : 0)
                    + (isPreview ? 1e7 : 0)
                    - (isGallery ? 5e6 : 0);
        if (score > bestScore) { bestScore = score; best = img; }
    }
    // Return BOTH img URL and canvas dataURL — caller picks the one that
    // CHANGED vs baseline. Real per-option image URLs (e.g. ._SS400_ previews)
    // are preferred over canvas dataURLs when they differ between options.
    let img_src = '';
    if (best) {
        img_src = best.src || best.dataset.src || best.getAttribute('data-a-hires') || '';
        // Keep size token stripped for max-res
        img_src = img_src.replace(/\._[A-Za-z0-9_,]+_\./g, '.');
    }
    return {
        img_src: img_src,
        img_w: best ? (best.naturalWidth || 0) : 0,
        img_h: best ? (best.naturalHeight || 0) : 0,
        canvas_data: canvas_data_url,
        canvas_w: canvas_w,
        canvas_h: canvas_h
    };
}'''


# ─── Click the option at a specific INDEX inside the section whose heading
# matches `sectionLabel`. Used to enumerate every variant of a pick (e.g. each
# Material value) so we can capture sections that are only visible under one
# variant. Returns { ok, clicked_label, error }.
SELECT_OPTION_AT_INDEX = r'''(args) => {
    const sectionLabel = (args && args.sectionLabel || '').toLowerCase().trim();
    const optionIdx = (args && typeof args.optionIdx === 'number') ? args.optionIdx : 0;
    const targetLabel = (args && args.optionLabel || '').toString().trim();
    const out = { ok: false, clicked_label: '', error: '', section_found: false };

    // Locate the customize popover root (same as other functions)
    let root = null;
    const rawCandidates = [];
    ['[role="dialog"]','[role="dialog"][aria-modal="true"]',
     '[role="region"][aria-label*="ustomize" i]',
     '[id*="gestalt-popover"]:not([id*="announce"])',
     '#customize-tm-container','.customize-tm-container-content',
     '#customizationContainer','#customize-feature-div'].forEach(sel => {
        document.querySelectorAll(sel).forEach(el => {
            if (rawCandidates.indexOf(el) < 0) rawCandidates.push(el);
        });
    });
    const CUSTOMIZE_RX = /customize|personali[sz]e|size option|color option|font option|background|pattern|charm|engraving|material/i;
    const visibleRoots = [];
    for (const el of rawCandidates) {
        const r = el.getBoundingClientRect();
        if (r.width < 200 || r.height < 200) continue;
        const txt = (el.textContent || '').substring(0, 3000);
        if (!CUSTOMIZE_RX.test(txt)) continue;
        visibleRoots.push({ el, area: r.width * r.height });
    }
    if (!visibleRoots.length) {
        const u = (location && location.href || '').toLowerCase();
        if (/\/customization\/(form|view)/.test(u)) root = document.body;
        else { out.error = 'no_root'; return out; }
    } else {
        visibleRoots.sort((a, b) => a.area - b.area);
        root = visibleRoots[0].el;
    }

    const isVisible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden';
    };

    const normLabel = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const wantNorm = normLabel(sectionLabel);

    // IMPORTANT: heading selector + skip rules MUST match EXTRACT_CUSTOMIZE so
    // section→slice boundaries stay identical (else option order drifts).
    const headings = [...root.querySelectorAll('h2,h3,h4,h5,.a-section-heading,[class*="title"],[class*="heading"]')];
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    const walkerOrder = [];
    let cur;
    while ((cur = tw.nextNode())) walkerOrder.push(cur);
    const indexOf = (el) => walkerOrder.indexOf(el);

    // Same SKIP filter as EXTRACT_CUSTOMIZE
    const SKIP_RX = /^(customize|customization|customizer|options?|product|about this item|product details|customer reviews|from the manufacturer|compare with similar|looking for specific|brand story|videos|frequently bought|added|added to cart|add to cart|add to list|cart|added to your cart|hmm|something|error|try again|sorry|please try|oops|loading|please wait|thank you|preview|by clicking|terms and conditions|quantity|qty|invalid quantity)$/i;
    const validHeadings = headings.filter(h => {
        const t = (h.textContent || '').trim().replace(/\s+/g,' ');
        if (!t || t.length < 3 || t.length > 100) return false;
        if (SKIP_RX.test(t)) return false;
        return isVisible(h);
    });
    validHeadings.sort((a, b) => {
        const cmp = a.compareDocumentPosition(b);
        if (cmp & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (cmp & Node.DOCUMENT_POSITION_PRECEDING) return 1;
        return 0;
    });

    const targetH = validHeadings.find(h => {
        const t = (h.textContent || '').trim().replace(/\s+/g,' ').replace(/^\*\s*/, '');
        const tn = normLabel(t);
        return tn === wantNorm || tn.includes(wantNorm) || wantNorm.includes(tn);
    });
    if (!targetH) { out.error = 'section_not_found'; return out; }
    out.section_found = true;

    // Skip headings that are nested INSIDE another validHeading (would corrupt slice)
    const headingSet = new Set(validHeadings);
    const startIdx = indexOf(targetH);
    const hIdx = validHeadings.indexOf(targetH);
    const nextH = validHeadings[hIdx + 1];
    const endIdx = nextH ? indexOf(nextH) : walkerOrder.length;
    let slice = walkerOrder.slice(startIdx + 1, endIdx);
    // Drop elements that contain ANOTHER heading (would belong to that one)
    slice = slice.filter(el => {
        for (const h2 of headingSet) {
            if (h2 !== targetH && el !== h2 && el.contains && el.contains(h2)) return false;
        }
        return true;
    });

    const rawOpts = slice.filter(el => {
        if (!el.matches) return false;
        return el.matches(
            '[role="radio"], [role="option"], '
          + '.gc-toggle-list-option, .gc-swatch-text, .gc-swatch-image, '
          + 'li.swatch, label.swatch, [class*="swatch-tile"]'
        );
    });
    // DEDUPE: Amazon Gestalt wraps each visual option in BOTH a [role="radio"] div
    // AND a .gc-toggle-list-option child — so a 6-option pick yields 12 entries.
    // Keep only the OUTERMOST element per visual option (one whose ancestor is not in rawOpts).
    // Then also dedupe by label so same-text matches still collapse.
    const optSet = new Set(rawOpts);
    const opts = [];
    const seenLabels = new Set();
    rawOpts.forEach(el => {
        // Skip if any ancestor is also a candidate (this is a nested duplicate)
        let p = el.parentElement;
        let hasAncestor = false;
        while (p) {
            if (optSet.has(p)) { hasAncestor = true; break; }
            p = p.parentElement;
        }
        if (hasAncestor) return;
        const lbl = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g,' ').substring(0, 80);
        if (lbl && seenLabels.has(lbl)) return;
        if (lbl) seenLabels.add(lbl);
        opts.push(el);
    });
    // FALLBACK 1 (preferred): search for an element matching the EXACT label.
    // This bypasses slice boundary issues when Amazon's Mantine layout puts
    // option buttons in a sibling subtree the heading→next-heading slice misses.
    if (opts.length === 0 && targetLabel) {
        const tNorm = targetLabel.toLowerCase().replace(/\s+/g, ' ').trim();
        const allClickable = [...root.querySelectorAll(
            '[role="radio"], [role="option"], '
          + '.gc-toggle-list-option, .gc-swatch-text, .gc-swatch-image, '
          + 'li.swatch, label.swatch, [class*="swatch-tile"], '
          + 'button[class*="gc-"], div[role="button"][class*="gc-"], '
          + '[class*="gc-button-row"], [class*="gc-toggle"], '
          + '[class*="mantine"][role="button"], [class*="mantine"][role="radio"], '
          + 'input[type="radio"] + label'
        )];
        const matches = [];
        allClickable.forEach(el => {
            const al = (el.getAttribute('aria-label') || '').trim();
            const tc = (el.textContent || '').trim().replace(/\s+/g, ' ');
            const alN = al.toLowerCase();
            const tcN = tc.toLowerCase();
            // Strong match: aria-label exactly equals OR textContent equals (or contains as one of comma-sep parts)
            if (alN === tNorm || tcN === tNorm
                || (tcN.startsWith(tNorm) && tcN.length < tNorm.length + 30)) {
                matches.push(el);
            }
        });
        // Dedupe: prefer outermost (smallest text wrapper that exactly matches)
        const matchSet = new Set(matches);
        const filtered = matches.filter(el => {
            let p = el.parentElement;
            while (p) { if (matchSet.has(p)) return false; p = p.parentElement; }
            return true;
        });
        if (filtered.length > 0) {
            // Take the first match (closest to heading in document order would be ideal,
            // but for now first one — these labels are unique per section)
            opts.push(filtered[0]);
        }
    }
    if (opts.length === 0) { out.error = 'no_options'; return out; }
    // If we came in via label-match fallback (opts has just 1 element that matches
    // targetLabel exactly), click that element regardless of the requested optionIdx.
    let effectiveIdx = optionIdx;
    if (opts.length === 1 && targetLabel && optionIdx > 0) effectiveIdx = 0;
    if (effectiveIdx >= opts.length) { out.error = 'idx_out_of_range:' + opts.length; return out; }

    const target = opts[effectiveIdx];
    if (!target) { out.error = 'option_invisible'; return out; }
    // Scroll FIRST — Amazon's customize iframe is scrollable; later sections
    // may be off-screen but still clickable once brought into view. We rely on
    // JS .click() which works on offscreen elements too.
    try { target.scrollIntoView({ block: 'center', inline: 'center' }); } catch(_) {}
    if (target.getAttribute('aria-disabled') === 'true' || target.hasAttribute('disabled')) {
        out.error = 'disabled'; return out;
    }
    // Sanity: check the element is in DOM (not detached) — skip strict isVisible
    // since scrollIntoView may not have completed before getBoundingClientRect.
    if (!target.isConnected) { out.error = 'detached'; return out; }
    try {
        target.click();
        out.ok = true;
        out.clicked_label = (target.getAttribute('aria-label')
                          || target.textContent
                          || (target.querySelector('img') ? target.querySelector('img').alt : '')
                          || '').trim().replace(/\s+/g, ' ').substring(0, 80);
    } catch (e) {
        out.error = 'click_failed:' + String(e).substring(0, 80);
    }
    return out;
}'''


EXTRACT_CUSTOMIZE = r'''() => {
    // Extract Amazon product customization options from the OPEN customize popover ONLY.
    const out = { sections: [], title: '', platform: 'amazon', container_found: false, root_info: null };
    const t = document.querySelector('#productTitle') || document.querySelector('h1');
    out.title = t ? t.textContent.trim() : '';

    // Strip Amazon size/format tokens. Amazon uses chains like
    //   ._SS120_FMpng_FMpng_.png  ._SL1500_.jpg  ._SX300_FMjpg_.jpg
    // Each "_XXX_" segment is one token; chains end with `_.` before the extension.
    // Must accept lowercase too ("FMpng" / "FMjpg") — older [A-Z0-9_,] missed those.
    const normSrc = s => (s || '').replace(/\._[A-Za-z0-9_,]+_\./g, '.');

    // Collect ALL candidate popover roots, then pick the one that (a) is visible and
    // (b) contains text identifying it as the customize panel. Hidden dialogs
    // (shipping popover, coupon popover, etc.) must be ignored.
    const rawCandidates = [];
    ['[role="dialog"]',
     '[role="dialog"][aria-modal="true"]',
     '[role="region"][aria-label*="ustomize" i]',
     '[id*="gestalt-popover"]:not([id*="announce"])',
     '[data-testid*="ustomize" i]',
     '#customize-root',
     '#customize-tm-container',
     '.customize-tm-container-content',
     '#customizationContainer',
     '#customize-feature-div',
     '[data-feature-name="customize"]',
     '[data-feature-name="customizeNow"]'].forEach(sel => {
        document.querySelectorAll(sel).forEach(el => {
            if (rawCandidates.indexOf(el) < 0) rawCandidates.push(el);
        });
    });

    // Filter: element must be visible AND have customize-like content inside.
    // Prefer the SMALLEST visible container so we don't grab the whole page.
    const CUSTOMIZE_RX = /customize|personali[sz]e|size option|color option|font option|thread color|bag color|pattern option|add.*charm|engraving/i;
    const visibleRoots = [];
    for (const el of rawCandidates) {
        const r = el.getBoundingClientRect();
        if (r.width < 200 || r.height < 200) continue;
        const txt = (el.textContent || '').substring(0, 3000);
        if (!CUSTOMIZE_RX.test(txt)) continue;
        visibleRoots.push({ el, area: r.width * r.height });
    }
    if (!visibleRoots.length) {
        // If we're inside Amazon's customization form iframe, body IS the root
        const u = (location && location.href || '').toLowerCase();
        if (/\/customization\/form/.test(u) || /\/customization\/view/.test(u)) {
            visibleRoots.push({ el: document.body, area: document.body.getBoundingClientRect().width * document.body.getBoundingClientRect().height });
            out.container_found = true;
            out.iframe_mode = true;
        } else {
            return out;
        }
    }
    visibleRoots.sort((a, b) => a.area - b.area);
    const root = visibleRoots[0].el;
    const roots = [root];
    out.container_found = true;
    out.root_info = {
        tag: root.tagName,
        id: root.id || '',
        role: root.getAttribute('role') || '',
        cls: (root.className || '').toString().substring(0, 120),
        area: Math.round(visibleRoots[0].area),
        textHead: (root.textContent || '').substring(0, 200).replace(/\s+/g, ' ').trim()
    };

    const seenLabels = new Set();
    const pushSection = (label, options, kind) => {
        const rawLabel = (label || '').trim().replace(/\s+/g,' ');
        // Amazon uses leading "*" to mark required sections (e.g. "* Photo Of Dad" required,
        // "Kid's Name + Clothes 1" optional). Strip it for display but record as required.
        const required = /^\*\s/.test(rawLabel);
        label = rawLabel.replace(/^\*\s*/, '');
        if (!label || label.length > 100) return;
        if (seenLabels.has(label)) return;
        if (!options || !options.length) return;
        seenLabels.add(label);
        const sec = { label, kind: kind || 'options', options };
        if (required) sec.required = true;
        out.sections.push(sec);
    };

    // 1) Scan headings (h2/h3/h4/h5 and .a-section-heading) for section titles — scoped to the customize panel
    const headingSel = 'h2,h3,h4,h5,.a-section-heading,[class*="title"],[class*="heading"]';
    const headings = [];
    roots.forEach(r => {
        r.querySelectorAll(headingSel).forEach(h => {
            if (headings.indexOf(h) < 0) headings.push(h);
        });
    });

    // Skip headings that are the popover's own top-level title (usually "Customize")
    // or generic page-level headings or Amazon UI noise (error messages, cart confirmations).
    const SKIP_LABEL_RX = /^(customize|customization|customizer|options?|product|about this item|product details|customer reviews|from the manufacturer|compare with similar|looking for specific|brand story|videos|frequently bought|added|added to cart|add to cart|add to list|cart|added to your cart|hmm|hmm\.+something.*|something.*not right|something went wrong|error|try again|retry|sorry|we.?re sorry|please try|oops|loading|please wait|thank you|preview|display.*approximate preview|by clicking.*customize|terms and conditions|quantity|qty|invalid quantity)$/i;
    const SKIP_LABEL_CONTAINS_RX = /hmm.+something|something.+not right|something went wrong|added to (your )?cart|please try again|we.?re sorry|terms and conditions|by clicking .customize|added to (list|registry|wish|your list)|your customization may not|customization may not be added|invalid quantity|registry list|add to (list|registry|wish)/i;

    // Is this options list just a pure quantity picker (1,2,3,...,11+)?
    const isQuantityOptions = (opts) => {
        if (!opts || opts.length < 2 || opts.length > 20) return false;
        return opts.every(o => /^\d+\+?$/.test(String(o.label || '').trim()));
    };
    const isQuantityPlaceholder = (s) => /type a quantity|enter quantity|enter a number/i.test(String(s || ''));

    // Helper: check if an element is actually visible (not display:none / visibility:hidden)
    const isVisible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const cs = window.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    };

    // Normalize label for comparison: lowercase, strip non-alphanumerics
    const normLabel = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const productTitleNorm = normLabel(out.title);

    // STEP 1: filter headings down to the real "section labels" inside the popover,
    // sorted by DOCUMENT ORDER (not DOM-tree order — actual visual/source order).
    const validHeadings = [];
    headings.forEach(h => {
        const label = (h.textContent || '').trim().replace(/\s+/g,' ');
        if (!label || label.length < 3 || label.length > 100) return;
        if (SKIP_LABEL_RX.test(label)) return;
        if (SKIP_LABEL_CONTAINS_RX.test(label)) return;
        if (!isVisible(h)) return;
        const labelNorm = normLabel(label);
        if (productTitleNorm && labelNorm && (labelNorm === productTitleNorm || productTitleNorm.includes(labelNorm) || labelNorm.includes(productTitleNorm))) return;
        validHeadings.push({ el: h, label });
    });
    // Sort by document position so "between heading[i] and heading[i+1]" works correctly.
    validHeadings.sort((a, b) => {
        const cmp = a.el.compareDocumentPosition(b.el);
        if (cmp & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (cmp & Node.DOCUMENT_POSITION_PRECEDING) return 1;
        return 0;
    });

    // STEP 2: build a TreeWalker over the popover root in document order.
    // For each section heading, collect option-like elements that appear AFTER this heading
    // and BEFORE the next heading. This guarantees no cross-section bleeding.
    const headingSet = new Set(validHeadings.map(v => v.el));
    const walkerOrder = [];
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let cur;
    while ((cur = tw.nextNode())) walkerOrder.push(cur);
    const indexOf = (el) => walkerOrder.indexOf(el);

    // Globally-seen image src → keep only the FIRST occurrence across sections
    // (so style images don't bleed into "Size" / "Printing Method" sections too).
    const seenImageSrc = new Set();

    validHeadings.forEach((vh, vIdx) => {
        const startIdx = indexOf(vh.el);
        const nextHeading = validHeadings[vIdx + 1];
        const endIdx = nextHeading ? indexOf(nextHeading.el) : walkerOrder.length;
        if (startIdx < 0 || endIdx <= startIdx) return;

        // Slice of elements between this heading (exclusive) and next heading (exclusive).
        const slice = walkerOrder.slice(startIdx + 1, endIdx);
        // Drop elements that contain ANOTHER heading (would belong to that heading instead).
        const candidates = slice.filter(el => {
            for (const h2 of headingSet) {
                if (h2 !== vh.el && el !== h2 && el.contains && el.contains(h2)) return false;
            }
            return true;
        });

        const label = vh.label;
        const options = [];

        // Image-based options
        const optElsSet = new Set();
        candidates.forEach(el => {
            if (el.matches && el.matches('li, label, .a-tile, [role="radio"], [role="option"]')) {
                optElsSet.add(el);
            }
        });
        optElsSet.forEach(el => {
            const img = el.querySelector('img');
            if (!img) return;
            const src = normSrc(img.src || img.dataset.src || img.getAttribute('data-a-hires') || '');
            if (!src || !/(media-amazon|images-[na])/.test(src)) return;
            if (src.includes('sprite') || src.includes('grey-pixel') || /transparent-pixel/i.test(src)) return;
            if (seenImageSrc.has(src)) return;
            let optLabel = '';
            const altText = img.alt || '';
            const nearby = el.querySelector('.a-color-base, .a-color-secondary, .a-size-small, [class*="label"], span:not(:empty)');
            optLabel = (nearby ? nearby.textContent : el.textContent || '').trim().replace(/\s+/g,' ');
            if (!optLabel && altText) optLabel = altText;
            optLabel = optLabel.substring(0, 80);
            if (/^(see (more|less)|feedback|click|image of|\d+\+|\d+ videos?)$/i.test(optLabel)) return;
            if (options.find(o => o.image === src)) return;
            const opt = { label: optLabel, image: src };
            // Price modifier: Amazon shows "+ $3.99" etc. either inside the swatch
            // or in a sibling node. Try a few locations.
            const priceEl = el.querySelector('[class*="price"], [class*="Price"], [class*="cost"], [class*="Cost"]');
            if (priceEl) {
                const p = (priceEl.textContent || '').trim().replace(/\s+/g, ' ');
                if (p && p.length < 40 && /[\$€£¥]/.test(p)) opt.price_modifier = p;
            }
            // Sometimes price is in aria-label, e.g. "Wooden plaque, plus $5.00"
            if (!opt.price_modifier) {
                const al = (el.getAttribute('aria-label') || img.alt || '').trim();
                const m = al.match(/(?:plus|\+)\s*([\$€£¥][\d.,]+)/i);
                if (m) opt.price_modifier = '+ ' + m[1];
            }
            // Out-of-stock / disabled
            const stockTxt = ((el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '')).toLowerCase();
            if (/out\s+of\s+stock|unavailable/.test(stockTxt)) opt.out_of_stock = true;
            if (el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('disabled')) opt.disabled = true;
            options.push(opt);
            seenImageSrc.add(src);
        });

        // Radio / text-swatch options (e.g. Size: 6 oz, 11 OZ, 15 OZ) — no <img>, aria-label only.
        // These come from Gestalt's gc-toggle-list-option / gc-swatch-text components.
        candidates.forEach(el => {
            if (!(el.matches && el.matches('[role="radio"], [role="option"], .gc-toggle-list-option, .gc-swatch-text'))) return;
            // Skip video.js / captions / aria selection widgets — only customize panel items
            const elCls = (el.className || '').toString().toLowerCase();
            if (/vjs|captions|menuitem|select-language/.test(elCls)) return;
            // Skip if this element already has an <img> (handled by the image-based branch)
            if (el.querySelector && el.querySelector('img')) return;
            const al = (el.getAttribute('aria-label') || '').trim();
            const textOnly = (el.textContent || '').trim().replace(/\s+/g,' ');
            const raw = al || textOnly;
            if (!raw || raw.length > 120) return;
            // Strip stock/price annotations from label, keep clean name
            const lbl = raw.replace(/\s+/g, ' ').substring(0, 100);
            if (SKIP_LABEL_CONTAINS_RX.test(lbl) || SKIP_LABEL_RX.test(lbl)) return;
            // Avoid duplicating an option already added by the image branch
            if (options.find(o => o.label === lbl)) return;
            const opt = { label: lbl };
            // Capture price modifier if present (e.g. "+ $3.99")
            const priceEl = el.querySelector && el.querySelector('[class*="price"], [class*="Price"]');
            if (priceEl) {
                const p = (priceEl.textContent || '').trim();
                if (p && p.length < 40) opt.price_modifier = p;
            }
            if (/out\s+of\s+stock/i.test(lbl)) opt.out_of_stock = true;
            if (el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('disabled')) opt.disabled = true;
            options.push(opt);
        });

        // Dropdown (font, etc.)
        candidates.forEach(el => {
            if (!(el.matches && el.matches('select'))) return;
            const sel = el;
            const opts = [];
            sel.querySelectorAll('option').forEach(o => {
                const v = (o.textContent || '').trim();
                if (v && !/^select|^--$|^$/i.test(v)) opts.push({ label: v.substring(0, 80), value: o.value });
            });
            if (isQuantityOptions(opts)) return;
            const selName = (sel.name || '') + ' ' + (sel.getAttribute('aria-label') || '') + ' ' + (sel.id || '');
            if (/quantity|qty/i.test(selName)) return;
            if (opts.length) pushSection(label + ' (dropdown)', opts, 'select');
        });

        // Text input (full metadata: placeholder, maxLength, helper text, required, default value)
        candidates.forEach(el => {
            if (!(el.matches && el.matches('input[type="text"], input:not([type]), textarea'))) return;
            const inp = el;
            const ph = inp.placeholder || inp.getAttribute('aria-label') || '';
            if (SKIP_LABEL_CONTAINS_RX.test(ph) || SKIP_LABEL_RX.test(ph.trim())) return;
            if (/search|zip code|postal code|email/i.test(ph)) return;
            if (isQuantityPlaceholder(ph)) return;
            const inpName = (inp.name || '') + ' ' + (inp.id || '') + ' ' + (inp.getAttribute('aria-label') || '');
            if (/quantity|qty/i.test(inpName)) return;

            const maxLen = inp.getAttribute('maxlength') || '';
            const minLen = inp.getAttribute('minlength') || '';
            const required = inp.hasAttribute('required') || inp.getAttribute('aria-required') === 'true';
            const defVal = (inp.value || inp.getAttribute('value') || '').trim();

            // Helper / instruction text near the input (e.g. "Up to 9 names", "Max 12 characters")
            let helperText = '';
            try {
                const parent = inp.closest('div, fieldset, label, form, [class*="customization"]') || inp.parentElement;
                if (parent) {
                    const hs = parent.querySelectorAll(
                        '.a-color-secondary, .a-size-small, .a-size-mini, small, ' +
                        '[class*="helper"], [class*="instruction"], [class*="hint"], [class*="char-count"]'
                    );
                    for (const h of hs) {
                        const t = (h.textContent || '').trim().replace(/\s+/g,' ');
                        if (!t || t.length < 3 || t.length > 240) continue;
                        if (t === ph) continue;
                        if (SKIP_LABEL_CONTAINS_RX.test(t)) continue;
                        helperText = t;
                        break;
                    }
                }
            } catch(_) {}

            const opt = {
                label: ph || '(text)',
                placeholder: ph,
                input: true
            };
            if (maxLen) opt.maxLength = maxLen;
            if (minLen) opt.minLength = minLen;
            if (required) opt.required = true;
            if (defVal) opt.defaultValue = defVal;
            if (helperText) opt.helperText = helperText;
            if (inp.tagName.toLowerCase() === 'textarea') opt.multiline = true;
            pushSection(label + ' (text input)', [opt], 'text');
        });

        // Photo / file upload (Amazon POD products often need image uploads —
        // Photo Of Dad, Photo Of Kid 1, etc. — that appear conditionally
        // after selecting a quantity option in an earlier section).
        candidates.forEach(el => {
            if (!el.matches) return;
            const isFileInput = el.matches('input[type="file"]');
            const isUploadWidget = el.matches(
                '[class*="gc-image-upload"], [class*="gc-file-upload"], '
              + '[class*="image-uploader"], [class*="photo-uploader"], '
              + '[class*="file-uploader"], [data-feature*="upload" i], '
              + '[data-testid*="upload" i], [data-component*="upload" i]'
            );
            if (!isFileInput && !isUploadWidget) return;
            // Find the actual <input type=file> inside, if widget
            const fileInp = isFileInput ? el : el.querySelector('input[type="file"]');
            const accept = (fileInp && fileInp.getAttribute('accept')) || 'image/*';
            const multiple = !!(fileInp && fileInp.multiple);
            const required = !!(fileInp && (fileInp.required || fileInp.getAttribute('aria-required') === 'true'));
            const maxSizeAttr = (el.getAttribute && (el.getAttribute('data-max-size') || el.getAttribute('data-max-file-size'))) || '';

            // Helper / instruction text near the uploader (e.g. "Max 5MB, JPG/PNG")
            let helperText = '';
            try {
                const parent = el.closest('div, fieldset, form, [class*="customization"]') || el.parentElement;
                if (parent) {
                    const hs = parent.querySelectorAll(
                        '.a-color-secondary, .a-size-small, .a-size-mini, small, ' +
                        '[class*="helper"], [class*="instruction"], [class*="hint"], [class*="requirement"]'
                    );
                    for (const h of hs) {
                        const t = (h.textContent || '').trim().replace(/\s+/g,' ');
                        if (!t || t.length < 3 || t.length > 240) continue;
                        if (SKIP_LABEL_CONTAINS_RX.test(t)) continue;
                        helperText = t; break;
                    }
                }
            } catch(_) {}

            const opt = {
                label: label || '(photo)',
                upload: true,
                accept: accept
            };
            if (multiple) opt.multiple = true;
            if (required) opt.required = true;
            if (maxSizeAttr) opt.maxSize = maxSizeAttr;
            if (helperText) opt.helperText = helperText;
            pushSection(label + ' (photo upload)', [opt], 'file');
        });

        if (options.length) pushSection(label, options, 'options');
    });

    return out;
}'''

EXTRACT_ETSY = r'''() => {
    const d = { title: '', description: '', images: [], debug: {} };
    if (!document.body) { d.debug.no_body = true; return d; }

    // TITLE — try multiple selectors (Etsy A/B tests layouts)
    const titleSels = [
        'h1[data-buy-box-listing-title="true"]',
        'h1.wt-text-body-larger',
        'h1.wt-text-heading',
        'h1[data-listing-title]',
        '[data-component="listing-page-title-component"] h1',
        'h1'
    ];
    for (const s of titleSels) {
        const el = document.querySelector(s);
        if (el && (el.textContent||'').trim().length > 3) {
            d.title = el.textContent.trim().replace(/\s+/g, ' ');
            d.debug.title_sel = s;
            break;
        }
    }

    // DESCRIPTION — multiple fallbacks
    const descSels = [
        '[data-product-details-description-text-content]',
        '[data-id="description-text"]',
        '.wt-content-toggle__body',
        '[data-component="listing-page-description"]',
        '#listing-page-description'
    ];
    for (const s of descSels) {
        const el = document.querySelector(s);
        if (el && (el.textContent||'').trim().length > 20) {
            d.description = el.textContent.trim().replace(/\s+/g, ' ').substring(0, 4000);
            d.debug.desc_sel = s;
            break;
        }
    }

    // IMAGES — etsystatic.com img tags + lazy data-src
    const seen = new Set();
    const collectOne = (src) => {
        if (!src || !src.includes('etsystatic.com')) return;
        if (src.includes('il_75x75') || src.includes('il_170x135') || src.includes('il_340x270')) return;
        if (!src.includes('il_')) return;
        let u = src.replace(/il_\d+x\d+/, 'il_fullxfull').replace(/il_\d+xN/, 'il_fullxfull').split('?')[0];
        if (!seen.has(u)) { seen.add(u); d.images.push(u); }
    };
    // Parse srcset (which is "url1 1x, url2 2x" or "url1 100w, url2 200w") into individual URLs
    const collect = (raw) => {
        if (!raw) return;
        if (raw.indexOf(',') >= 0 && /\b\d+[xw]\b/.test(raw)) {
            raw.split(',').forEach(part => {
                const u = part.trim().split(/\s+/)[0];
                if (u) collectOne(u);
            });
        } else {
            collectOne(raw);
        }
    };
    document.querySelectorAll('img').forEach(img => {
        collect(img.src || '');
        collect(img.dataset.src || '');
        collect(img.getAttribute('data-srcset') || '');
        collect(img.getAttribute('srcset') || '');
    });

    // BACKUP — try JSON-LD if title/desc still empty
    if (!d.title || !d.description) {
        try {
            document.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
                if (d.title && d.description) return;
                let parsed;
                try { parsed = JSON.parse(s.textContent || '{}'); } catch (_) { return; }
                const items = Array.isArray(parsed) ? parsed : [parsed];
                items.forEach(it => {
                    if (it && it['@type'] === 'Product') {
                        if (!d.title && it.name) { d.title = String(it.name).trim(); d.debug.title_sel = 'json-ld'; }
                        if (!d.description && it.description) { d.description = String(it.description).trim().substring(0, 4000); d.debug.desc_sel = 'json-ld'; }
                        if (Array.isArray(it.image)) it.image.forEach(collect);
                        else if (typeof it.image === 'string') collect(it.image);
                    }
                });
            });
        } catch (_) {}
    }

    // Detect challenge/captcha page
    const bodyText = (document.body.textContent || '').substring(0, 1500).toLowerCase();
    if (/captcha|are you a human|verify you are|access denied|datadome|cf-challenge/i.test(bodyText) && !d.title) {
        d.debug.challenge = true;
        d.debug.body_head = bodyText.substring(0, 300);
    }
    d.debug.body_len = (document.body.textContent || '').length;
    d.debug.img_count_total = document.querySelectorAll('img').length;

    return d;
}'''

# ═══════════════════════════════════════
# SCRAPER
# ═══════════════════════════════════════
def scrape_amazon(url):
    from patchright.sync_api import sync_playwright
    exe = get_browser_exe()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=exe, headless=False,
            args=['--start-minimized','--window-position=-32000,-32000','--window-size=1,1'])
        ctx = browser.new_context(viewport={'width':1920,'height':1080}, locale='en-US', color_scheme='light')
        page = ctx.new_page()
        page.goto(url, wait_until='domcontentloaded', timeout=30000)
        time.sleep(3)

        # Handle "Continue shopping" interstitial (anti-bot redirect)
        for attempt in range(3):
            try:
                current_url = page.url.lower()
                title = (page.title() or '').lower()
                # Interstitial indicators
                is_interstitial = (
                    'continue shopping' in page.content().lower()[:5000]
                    and 'productTitle' not in page.content()
                )
                if not is_interstitial:
                    break
                # Try to click the Continue shopping button
                btn = page.query_selector('button[type="submit"], input[type="submit"], .a-button-input, a.a-button')
                if btn:
                    btn.click()
                    page.wait_for_load_state('domcontentloaded', timeout=15000)
                    time.sleep(3)
                else:
                    # Reload the page
                    page.goto(url, wait_until='domcontentloaded', timeout=30000)
                    time.sleep(3)
            except Exception:
                pass

        # Handle captcha/robot-check pages
        try:
            body_text = page.content().lower()[:3000]
            if 'robot check' in body_text or 'captcha' in body_text and 'productTitle' not in page.content():
                # Try reload once more
                page.goto(url, wait_until='domcontentloaded', timeout=30000)
                time.sleep(3)
        except Exception:
            pass

        # Fast lazy-load trigger: jump to bottom in big steps to force IntersectionObserver
        try:
            page.evaluate('''async () => {
                return new Promise(resolve => {
                    let totalScroll = 0;
                    const step = 1500;
                    const timer = setInterval(() => {
                        window.scrollBy(0, step);
                        totalScroll += step;
                        const h = document.body.scrollHeight;
                        if (totalScroll >= h + 1000 || totalScroll > 25000) {
                            clearInterval(timer);
                            setTimeout(resolve, 400);
                        }
                    }, 120);
                });
            }''')
        except Exception:
            pass
        # Short wait for A+ module to finalize (most already rendered)
        try:
            page.wait_for_selector('#aplus, #aplus_feature_div, #productDescription_feature_div, .aplus-v2', timeout=3000)
        except Exception:
            pass

        html = page.content()
        data = page.evaluate(EXTRACT_AMAZON)
        data['platform'] = 'amazon'
        data['url'] = url

        # Images from JSON in HTML (most reliable)
        images = []
        for m in re.findall(r'"hiRes"\s*:\s*"(https://m\.media-amazon\.com/images/I/[^"]+)"', html):
            if m not in images: images.append(m)
        if not images:
            for m in re.findall(r'"large"\s*:\s*"(https://m\.media-amazon\.com/images/I/[^"]+)"', html):
                if m not in images: images.append(m)
        data['images'] = images[:9]

        # Fallback A+ images from regex if JS extraction missed
        if not data.get('aplus_images'):
            for m in re.findall(r'(https://m\.media-amazon\.com/images/S/aplus-media[^"\']+)', html):
                if m not in data.get('aplus_images', []):
                    data.setdefault('aplus_images', []).append(m)

        browser.close()
    return data

def _amzn_cookie_jar_path():
    """File where we persist Amazon cookies between runs (so US ZIP sticks)."""
    base = os.path.join(os.path.expanduser('~'), 'AppData', 'Local', 'amzn-scrape')
    try:
        os.makedirs(base, exist_ok=True)
    except Exception:
        pass
    return os.path.join(base, 'amazon_cookies.json')

def _load_amzn_cookies():
    """Load saved Amazon cookies. Returns list (Playwright cookie format) or [] on miss."""
    p = _amzn_cookie_jar_path()
    try:
        if os.path.exists(p):
            with open(p, 'r', encoding='utf-8') as f:
                cookies = json.load(f)
                if isinstance(cookies, list):
                    return cookies
    except Exception:
        pass
    return []

def _save_amzn_cookies(cookies):
    """Persist Amazon cookies to disk for the next run."""
    if not cookies:
        return
    try:
        # Filter to amazon.com cookies only (avoid leaking unrelated domains)
        amzn = [c for c in cookies if 'amazon.' in (c.get('domain') or '')]
        if not amzn:
            return
        with open(_amzn_cookie_jar_path(), 'w', encoding='utf-8') as f:
            json.dump(amzn, f, ensure_ascii=False)
    except Exception:
        pass

def scrape_amazon_customize(url, debug=False):
    """Scrape Amazon product's 'Customize now' panel using Scrapling DynamicFetcher
    (Playwright-based, pointed at Edge for Amazon-friendly fingerprint).

    debug=True   → show Edge window full-size, keep it open 90s at the end so you
                   can manually inspect the DOM / open DevTools.
    """
    from scrapling.fetchers import DynamicFetcher

    # Extract ASIN for direct-navigate fallback
    asin_match = re.search(r'/(?:dp|gp/product|ydp/product)/([A-Z0-9]{10})', url)
    asin = asin_match.group(1) if asin_match else None

    exe = get_browser_exe()
    holder = {
        'data': None, 'clicked': False, 'frames_checked': 0,
        'customize_url': None, 'final_url': None, 'iframe_urls': [],
        'debug_html_head': '', 'debug_customize_button_html': '',
        'nav_after_click': False, 'asin': asin, 'zip_changed': False,
        'cookies_reused': False, 'cookies_saved': 0,
    }

    def _set_amazon_zip(page, zip_code='90009'):
        """Switch Amazon delivery location to a US ZIP. Optimized for speed:
        replaces all fixed wait_for_timeout with selector-based waits."""
        rep = {'step': 'init', 'deliver_to_clicked': False, 'zip_input_found': False,
               'zip_filled': False, 'apply_clicked': False, 'done_clicked': False,
               'final_ok': False, 'error': None}
        try:
            rep['step'] = 'find_deliver_to'
            loc_btn = None
            for sel in [
                '#nav-global-location-popover-link',
                '#glow-ingress-block',
                'a[aria-label*="Deliver" i]',
            ]:
                try:
                    el = page.query_selector(sel)
                    if el and el.is_visible():
                        loc_btn = el; rep['deliver_to_sel'] = sel; break
                except Exception:
                    continue
            if not loc_btn:
                rep['error'] = 'Deliver-to button not found'
                return rep
            loc_btn.click(timeout=4000)
            rep['deliver_to_clicked'] = True

            # Wait for ZIP input to appear (replaces 2s fixed sleep)
            rep['step'] = 'find_zip_input'
            try:
                page.wait_for_selector('#GLUXZipUpdateInput', timeout=6000, state='visible')
            except Exception:
                rep['error'] = 'ZIP input did not appear'
                return rep
            zip_input = page.query_selector('#GLUXZipUpdateInput')
            if not zip_input:
                rep['error'] = 'ZIP input #GLUXZipUpdateInput not found'
                return rep
            rep['zip_input_found'] = True

            rep['step'] = 'fill_zip'
            zip_input.fill(zip_code)
            rep['zip_filled'] = True

            rep['step'] = 'click_apply'
            apply_clicked = False
            for sel in [
                '#GLUXZipUpdate input[type="submit"]',
                '#GLUXZipUpdate .a-button-input',
                'input[aria-labelledby="GLUXZipUpdate-announce"]',
            ]:
                try:
                    btn = page.query_selector(sel)
                    if btn and btn.is_visible():
                        btn.click(timeout=3000)
                        apply_clicked = True
                        rep['apply_sel'] = sel
                        break
                except Exception:
                    continue
            if not apply_clicked:
                try:
                    zip_input.press('Enter')
                    apply_clicked = True
                    rep['apply_sel'] = 'Enter'
                except Exception:
                    pass
            rep['apply_clicked'] = apply_clicked
            if not apply_clicked:
                rep['error'] = 'Apply button not clickable'
                return rep

            # Wait for "Done" button to become visible (replaces 3s fixed sleep)
            try:
                page.wait_for_selector(
                    '.a-popover-footer .a-button-primary input, '
                    'input[aria-labelledby="GLUXConfirmClose-announce"]',
                    timeout=4000, state='visible')
            except Exception:
                pass

            rep['step'] = 'click_done'
            for sel in [
                '.a-popover-footer .a-button-primary input',
                'input[aria-labelledby="GLUXConfirmClose-announce"]',
                '.a-popover-footer button',
            ]:
                try:
                    btn = page.query_selector(sel)
                    if btn and btn.is_visible():
                        btn.click(timeout=2000)
                        rep['done_clicked'] = True
                        break
                except Exception:
                    continue

            rep['final_ok'] = True
            return rep
        except Exception as e:
            rep['error'] = 'Exception at step ' + rep.get('step', '?') + ': ' + str(e)[:200]
            return rep

    def page_action(page):
        # ─── NETWORK IMAGE LISTENER ───
        # Capture every image response Amazon loads. Per-option preview images
        # come through here as real HTTP requests (e.g. ".../seller-images/.../<hash>.png").
        # We snapshot the buffer before each option click; new entries after the
        # click are candidates for that option's preview. This beats DOM/canvas
        # inspection because the URL is the ORIGINAL CDN link (no base64 blob).
        network_images = []        # list of {url, size, time}
        network_seen = set()        # dedupe by URL
        # URL allowlist: Amazon CDN paths that host listing-specific images.
        # Skip obvious swatch sizes (._SS40_, ._SS75_, etc.) — those load on
        # popover open, not per-option.
        _IMG_ALLOW_RX = re.compile(r'(media-amazon|aplus-media|gestalt-seller-images|seller-content|images-[na])', re.I)
        _SWATCH_SIZE_RX = re.compile(r'\._SS(?:40|50|60|75|80|100)_')

        def _on_response(resp):
            try:
                ct = (resp.headers.get('content-type') or '').lower()
                if not ct.startswith('image/'):
                    return
                url = resp.url
                if not url or url in network_seen:
                    return
                if not _IMG_ALLOW_RX.search(url):
                    return
                if _SWATCH_SIZE_RX.search(url):
                    return
                # Identify preview-sized URLs (._SS200_+) — accept those even if
                # file is small (e.g. transparent overlay layer = 1-3KB).
                m = re.search(r'\._SS(\d+)_', url)
                size_token = int(m.group(1)) if m else 0
                is_preview_size = size_token >= 200
                cl = 0
                try:
                    cl = int(resp.headers.get('content-length') or 0)
                except Exception:
                    pass
                # Only reject tiny URLs that AREN'T marked as preview size
                if not is_preview_size and 0 < cl < 4000:
                    return
                network_seen.add(url)
                network_images.append({'url': url, 'size': cl, 'time': time.time(),
                                       'is_preview_size': is_preview_size})
            except Exception:
                pass

        try:
            page.on('response', _on_response)
        except Exception:
            pass

        # CDP session for clearing browser cache between clicks. Forces Amazon
        # to re-fetch preview images even when they're in memory cache.
        _cdp_session = None
        try:
            _cdp_session = page.context.new_cdp_session(page)
            _cdp_session.send('Network.enable')
            _cdp_session.send('Network.setCacheDisabled', {'cacheDisabled': True})
        except Exception:
            _cdp_session = None
        def _clear_cache():
            if not _cdp_session: return
            try:
                _cdp_session.send('Network.clearBrowserCache')
            except Exception:
                pass

        # 0) Wait for product page DOM
        try:
            page.wait_for_selector('#productTitle, #title, h1', timeout=12000)
        except Exception:
            pass

        # FAST PATH: probe "Customize now" button (2s). If present skip ZIP.
        CUSTOMIZE_BTN_FN = r'''() => {
            const all = [...document.querySelectorAll('button,input,[role="button"],a')];
            return all.some(el => /^\s*(customize|personalize)\s+now\s*$/i.test(
                (el.value || el.textContent || el.getAttribute('aria-label') || '').trim()
            ));
        }'''
        button_already_visible = False
        try:
            page.wait_for_function(CUSTOMIZE_BTN_FN, timeout=2000)
            button_already_visible = True
        except Exception:
            pass
        holder['skipped_zip'] = button_already_visible

        if not button_already_visible:
            zip_report = _set_amazon_zip(page, '90009')
            holder['zip_report'] = zip_report
            holder['zip_changed'] = bool(zip_report.get('final_ok'))
            if holder['zip_changed']:
                # Reload product page so buy-box re-renders with US context
                try:
                    page.goto(url, wait_until='domcontentloaded', timeout=20000)
                    page.wait_for_selector('#productTitle, #title, h1', timeout=6000)
                except Exception:
                    pass
            # Wait for the Customize button (max 8s after ZIP)
            try:
                page.wait_for_function(CUSTOMIZE_BTN_FN, timeout=8000)
            except Exception:
                pass

        # 1) Bypass "Continue shopping" interstitial
        try:
            html_head = page.content()[:5000].lower()
            if 'continue shopping' in html_head and 'producttitle' not in html_head:
                btn = page.query_selector('button[type="submit"], input[type="submit"], .a-button-input, a.a-button')
                if btn:
                    btn.click()
                    page.wait_for_load_state('domcontentloaded', timeout=15000)
                    page.wait_for_timeout(2500)
        except Exception:
            pass

        # 2) Find the "Customize now" button by TEXT MATCH in JS and collect debug info
        btn_info = {}
        try:
            btn_info = page.evaluate(r'''() => {
                const result = { matches: [], clickedHref: null };
                const all = [...document.querySelectorAll('input,button,a,span,div,label,[role="button"]')];
                const isMatch = (s) => /^\s*(customize|personalize)\s+now\s*$/i.test(s || '');
                all.forEach(el => {
                    const t = (el.value || '').trim();
                    const tc = (el.textContent || '').trim();
                    const al = (el.getAttribute('aria-label') || '').trim();
                    const lbId = el.getAttribute('aria-labelledby');
                    let lb = '';
                    if (lbId) { const n = document.getElementById(lbId); if (n) lb = (n.textContent||'').trim(); }
                    if (isMatch(t) || isMatch(tc) || isMatch(al) || isMatch(lb)) {
                        const r = el.getBoundingClientRect();
                        result.matches.push({
                            tag: el.tagName,
                            id: el.id || '',
                            cls: (el.className || '').toString().substring(0, 120),
                            href: el.tagName === 'A' ? (el.href || '') : '',
                            visible: r.width > 0 && r.height > 0,
                            rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
                            html: (el.outerHTML || '').substring(0, 400)
                        });
                    }
                });
                return result;
            }''') or {}
        except Exception as e:
            btn_info = {'error': str(e)[:200]}

        holder['debug_customize_button_html'] = json.dumps(btn_info, ensure_ascii=False)[:2000]

        # 3) Click via Playwright's native locator.click() — it auto-handles
        # scroll-into-view + real mouse events. No manual scroll.
        import re as _re
        click_report = {'tried': []}

        # Try role-based match first (handles <button> + aria-label correctly)
        try:
            loc = page.get_by_role('button', name=_re.compile(r'^\s*customize now\s*$', _re.I))
            n = loc.count()
            click_report['role_count'] = n
            if n > 0:
                loc.first.click(timeout=15000)
                click_report['tried'].append('role.click')
                holder['clicked'] = True
        except Exception as e:
            click_report['tried'].append('role.click:err:' + str(e)[:150])

        # Fallback: by text selector
        if not holder['clicked']:
            try:
                loc = page.get_by_text(_re.compile(r'^\s*customize now\s*$', _re.I), exact=True)
                n = loc.count()
                click_report['text_count'] = n
                if n > 0:
                    loc.first.click(timeout=15000, force=True)
                    click_report['tried'].append('text.click')
                    holder['clicked'] = True
            except Exception as e:
                click_report['tried'].append('text.click:err:' + str(e)[:150])

        # JS-click fallback: some POD listings render the customize CTA as a
        # Gestalt "fake popover" — a <span id="gestalt-fake-popover-button">
        # wrapping an inner <button id="gestalt-fake-popover-button-announce">.
        # Playwright's locator.click() can fail actionability checks on these
        # (it sees the inner button but reports timeout / not-visible because
        # the click handler is bound to the outer span via Amazon JS). Dispatch
        # a native .click() in page context as a last resort.
        if not holder['clicked']:
            try:
                js_clicked = page.evaluate(r'''() => {
                    const want = /^\s*(customize|personalize)\s+now\s*$/i;
                    const all = [...document.querySelectorAll('button,a,span,div,[role="button"]')];
                    // Prefer the Gestalt fake-popover wrapper (the click handler lives on it),
                    // then the inner announce button, then any text match.
                    const score = (el) => {
                        let s = 0;
                        const id = el.id || '';
                        if (id === 'gestalt-fake-popover-button') s += 100;
                        if (id === 'gestalt-fake-popover-button-announce') s += 90;
                        if (id.includes('customize')) s += 50;
                        if (el.tagName === 'BUTTON') s += 10;
                        return s;
                    };
                    const matches = [];
                    for (const el of all) {
                        const t = (el.textContent || '').trim();
                        if (!want.test(t)) continue;
                        const r = el.getBoundingClientRect();
                        if (r.width < 5 || r.height < 5) continue;
                        matches.push(el);
                    }
                    if (!matches.length) return { ok: false, why: 'no_text_match' };
                    matches.sort((a, b) => score(b) - score(a));
                    const tries = [];
                    for (const el of matches.slice(0, 3)) {
                        try {
                            el.scrollIntoView({ block: 'center' });
                            el.click();
                            tries.push({ tag: el.tagName, id: el.id || '', clicked: true });
                            return { ok: true, tries: tries };
                        } catch (e) {
                            tries.push({ tag: el.tagName, id: el.id || '', err: String(e).substring(0, 120) });
                        }
                    }
                    return { ok: false, tries: tries };
                }''') or {}
                click_report['js_click'] = js_clicked
                if js_clicked.get('ok'):
                    holder['clicked'] = True
                    click_report['tried'].append('js.click')
            except Exception as e:
                click_report['tried'].append('js.click:err:' + str(e)[:150])

        holder['click_report'] = click_report

        # 5) Anchor-href fallback: navigate directly if we found a href but click didn't work
        if not holder['clicked']:
            href_match = next((m for m in matches if m.get('href') and '/customize' in m.get('href', '').lower()), None)
            if href_match:
                try:
                    page.goto(href_match['href'], wait_until='domcontentloaded', timeout=20000)
                    holder['clicked'] = True
                    holder['nav_after_click'] = True
                except Exception:
                    pass

        # Capture the HTML around the customize button for debugging
        try:
            holder['debug_customize_button_html'] = page.evaluate(
                "() => { const el = document.querySelector('#customize-tm-button, [id*=\"customize\"]');"
                " return el ? el.outerHTML.substring(0, 1500) : ''; }"
            ) or ''
        except Exception:
            pass

        pre_click_url = url
        try: pre_click_url = page.url
        except: pass

        # 3) Wait for post-click content. Use one combined wait — no networkidle
        # (Amazon never idles on POD pages — it just wastes 8s).
        if holder['clicked']:
            try:
                page.wait_for_selector(
                    'iframe[src*="customization/form"], '
                    '[role="dialog"], '
                    '[id*="gestalt-popover"]:not([id*="announce"]), '
                    '#customize-tm-container, '
                    '.customize-tm-container-content',
                    timeout=8000, state='attached')
            except Exception:
                pass

            try:
                holder['customize_url'] = page.url
                if holder['customize_url'] != pre_click_url:
                    holder['nav_after_click'] = True
            except Exception:
                pass

            # Wait for /customization/form iframe content. The iframe renders in
            # stages: shell → first sections → "See all N options" buttons → full
            # option grids after expand. We need the SEE-ALL buttons present before
            # EXPAND_SEE_MORE runs, otherwise we exit too early.
            try:
                target_frame = None
                deadline = time.time() + 8.0
                while time.time() < deadline:
                    for frame in page.frames:
                        if '/customization/form' in (frame.url or '').lower():
                            target_frame = frame; break
                    if target_frame:
                        break
                    page.wait_for_timeout(200)
                if target_frame:
                    # Wait for customize panel to be fully painted: headings rendered
                    # AND at least one Gestalt swatch / see-all-button is in DOM.
                    try:
                        target_frame.wait_for_function(
                            r'''() => {
                                const body = document.body;
                                if (!body || !body.textContent) return false;
                                const txt = body.textContent;
                                const hasSection = /(Choose|Select|Pick)\s+(Background|Color|Size|Style|Font|Pattern|Charm)/i.test(txt);
                                const optEls = document.querySelectorAll(
                                    '[role="radio"], [role="option"], '
                                  + '.gc-swatch-image, .gc-swatch-text, '
                                  + '.gc-toggle-list-toggle-button, '
                                  + '.gc-toggle-list-option, '
                                  + 'a[class*="toggle-list-toggle"]'
                                );
                                return hasSection && optEls.length >= 5;
                            }''',
                            timeout=8000
                        )
                    except Exception:
                        pass
            except Exception:
                pass

        # (Note: Amazon's "Customize now" for POD products opens a Gestalt popover on
        # the SAME page — no navigation. Direct-navigate URLs are dead / 404. Skipped.)

        # NOTE: previously did a scroll trigger here. Customize popover renders all sections
        # immediately on open — scrolling the BACKGROUND page does nothing useful and just
        # wastes 1-2s. Removed.

        try:
            holder['final_url'] = page.url
            # Heavy: only grab page HTML head in debug mode
            if debug:
                holder['debug_html_head'] = page.content()[:4000]
        except Exception:
            pass

        # Capture a snapshot of candidate customize container HTML — DEBUG ONLY
        # (this is a heavy DOM walk that's not needed during normal scrapes)
        if debug:
            try:
                holder['debug_popover_html'] = page.evaluate(r'''() => {
                    const candidates = [
                        '[role="dialog"]',
                        '[id*="gestalt-popover"]:not([id*="announce"])',
                        '[data-testid*="ustomize" i]',
                        '#customize-root',
                        '#customize-tm-container',
                        '.customize-tm-container-content'
                    ];
                    const found = [];
                    for (const sel of candidates) {
                        document.querySelectorAll(sel).forEach(el => {
                            const r = el.getBoundingClientRect();
                            found.push({ sel: sel, tag: el.tagName, id: el.id || '', visible: r.width > 0 && r.height > 0, htmlLen: el.outerHTML.length, htmlHead: el.outerHTML.substring(0, 800) });
                        });
                    }
                    return JSON.stringify(found).substring(0, 4000);
                }''') or ''
            except Exception:
                pass

        # 4.5) EXPAND "See all options" buttons. Don't exit on first 0-click attempt —
        # iframe may still be rendering the SEE-ALL buttons on cold start.
        # Strategy: keep running until we get 2 consecutive zero-clicks (means stable).
        expand_log = []
        zero_streak = 0
        for attempt in range(8):
            total_clicked = 0
            try:
                rep = page.evaluate(EXPAND_SEE_MORE) or {}
                clicked = int(rep.get('clicked', 0) or 0)
                total_clicked += clicked
                if clicked:
                    expand_log.append({'frame': 'main', 'attempt': attempt, **rep})
            except Exception as e:
                expand_log.append({'frame': 'main', 'attempt': attempt, 'err': str(e)[:150]})
            try:
                for frame in page.frames:
                    if frame == page.main_frame:
                        continue
                    furl = (frame.url or '').lower()
                    if not furl or furl.startswith('about:'):
                        continue
                    if 'customization' not in furl and 'customize' not in furl:
                        continue
                    try:
                        rep = frame.evaluate(EXPAND_SEE_MORE) or {}
                        clicked = int(rep.get('clicked', 0) or 0)
                        total_clicked += clicked
                        if clicked:
                            expand_log.append({'frame': furl[:80], 'attempt': attempt, **rep})
                    except Exception:
                        continue
            except Exception:
                pass
            if total_clicked == 0:
                zero_streak += 1
                if zero_streak >= 2:
                    break
                # Brief wait — iframe may still be painting buttons
                page.wait_for_timeout(600)
            else:
                zero_streak = 0
                # Give React a tick to render newly-revealed thumbnails
                page.wait_for_timeout(500)
        holder['expand_log'] = expand_log

        # ─── PROGRESSIVE DISCLOSURE LOOP ───
        # Some POD products gate later sections behind earlier selections (e.g. Material
        # must be chosen before Eyes Color / Cap Color / Color appear). Iterate:
        #   1. count current sections
        #   2. auto-select first option in any pick that has no selection
        #   3. re-expand "See all" and re-count
        #   4. if section count increased → repeat (max 5 rounds)
        def _count_sections(frame_or_page):
            try:
                d = frame_or_page.evaluate(EXTRACT_CUSTOMIZE) or {}
                return len(d.get('sections') or [])
            except Exception:
                return 0

        def _run_in_customize_frames(fn):
            """Run fn(page_or_frame) on main page + every customize iframe.
            Returns merged list of per-frame results."""
            results = []
            try:
                results.append(('main', fn(page)))
            except Exception as e:
                results.append(('main', {'err': str(e)[:120]}))
            try:
                for frame in page.frames:
                    if frame == page.main_frame:
                        continue
                    furl = (frame.url or '').lower()
                    if 'customization' not in furl and 'customize' not in furl:
                        continue
                    try:
                        results.append((furl[:60], fn(frame)))
                    except Exception as e:
                        results.append((furl[:60], {'err': str(e)[:120]}))
            except Exception:
                pass
            return results

        disclosure_log = []
        prev_count = -1
        for round_i in range(5):
            # Re-count sections (across all customize frames — take max)
            counts = []
            try:
                counts.append(_count_sections(page))
                for frame in page.frames:
                    if frame == page.main_frame:
                        continue
                    furl = (frame.url or '').lower()
                    if 'customization' in furl or 'customize' in furl:
                        counts.append(_count_sections(frame))
            except Exception:
                pass
            cur_count = max(counts) if counts else 0
            disclosure_log.append({'round': round_i, 'section_count': cur_count})
            if cur_count > 0 and cur_count == prev_count:
                # No progress this round → stop
                break
            prev_count = cur_count

            # Click first unselected option in each section
            select_results = _run_in_customize_frames(lambda fp: fp.evaluate(SELECT_FIRST_OPTION) or {})
            total_clicked = 0
            for (where, r) in select_results:
                if isinstance(r, dict):
                    n = len(r.get('clicked') or [])
                    total_clicked += n
                    if n:
                        disclosure_log.append({'round': round_i, 'where': where, 'clicked': r.get('clicked')[:6]})
            if total_clicked == 0:
                break

            # Wait for newly-disclosed sections to render
            page.wait_for_timeout(900)

            # Re-expand any newly-visible "See all" buttons
            for ea in range(3):
                exp_total = 0
                exp_results = _run_in_customize_frames(lambda fp: fp.evaluate(EXPAND_SEE_MORE) or {})
                for (where, r) in exp_results:
                    if isinstance(r, dict):
                        exp_total += int(r.get('clicked', 0) or 0)
                if exp_total == 0:
                    break
                page.wait_for_timeout(400)

        holder['disclosure_log'] = disclosure_log

        # ─── EXHAUSTIVE DISCLOSURE: try each option of each known section ───
        # Some products only reveal certain sections under specific variants
        # (e.g. "Eyes Color" only appears under one Material option, not the other).
        # For each section's options (capped to first 6), click that option,
        # re-expand, and merge any newly-appearing sections.
        def _extract_all_frames():
            """Run EXTRACT_CUSTOMIZE on main + every customize iframe.
            Return merged sections list (by unique label, keeping richer one)."""
            merged = []
            seen = set()
            def _ingest(payload):
                if not payload or not isinstance(payload, dict):
                    return
                for s in payload.get('sections') or []:
                    lbl = (s.get('label') or '').strip()
                    if not lbl: continue
                    if lbl in seen:
                        # If existing has fewer options than this one, replace
                        existing = next((x for x in merged if x.get('label') == lbl), None)
                        if existing and len(s.get('options') or []) > len(existing.get('options') or []):
                            existing['options'] = s.get('options') or []
                        continue
                    seen.add(lbl)
                    merged.append(s)
            try:
                _ingest(page.evaluate(EXTRACT_CUSTOMIZE))
            except Exception:
                pass
            try:
                for frame in page.frames:
                    if frame == page.main_frame: continue
                    furl = (frame.url or '').lower()
                    if 'customization' not in furl and 'customize' not in furl: continue
                    try:
                        _ingest(frame.evaluate(EXTRACT_CUSTOMIZE))
                    except Exception:
                        continue
            except Exception:
                pass
            return merged

        def _click_option_all_frames(section_label, opt_idx, opt_label=''):
            """Try clicking the Nth option of section in main + each iframe.
            Passes opt_label for label-match fallback when slice-based lookup fails.
            Returns (ok, clicked_label, errs)."""
            args = {'sectionLabel': section_label, 'optionIdx': opt_idx, 'optionLabel': opt_label}
            ok = False
            clicked_label = ''
            errs = []
            try:
                r = page.evaluate(SELECT_OPTION_AT_INDEX, args) or {}
                if r.get('ok'):
                    ok = True; clicked_label = r.get('clicked_label') or ''
                elif r.get('error'):
                    errs.append('main:' + str(r.get('error'))[:80])
            except Exception as e:
                errs.append('main_ex:' + str(e)[:80])
            try:
                for frame in page.frames:
                    if frame == page.main_frame: continue
                    furl = (frame.url or '').lower()
                    if 'customization' not in furl and 'customize' not in furl: continue
                    try:
                        r = frame.evaluate(SELECT_OPTION_AT_INDEX, args) or {}
                        if r.get('ok'):
                            ok = True
                            if not clicked_label: clicked_label = r.get('clicked_label') or ''
                        elif r.get('error'):
                            errs.append('iframe:' + str(r.get('error'))[:80])
                    except Exception as e:
                        errs.append('iframe_ex:' + str(e)[:80])
            except Exception:
                pass
            return ok, clicked_label, errs

        def _capture_preview_image():
            """Return {'img_src', 'canvas_data'} for the largest preview surface
            in the customize popover. Caller decides which to use based on which
            value changed vs baseline."""
            out = {'img_src': '', 'canvas_data': '', 'img_area': 0}
            for caller in [page] + [fr for fr in page.frames if fr != page.main_frame
                                    and ('customization' in (fr.url or '').lower()
                                         or 'customize' in (fr.url or '').lower())]:
                try:
                    r = caller.evaluate(CAPTURE_PREVIEW_IMAGE) or {}
                    if not r: continue
                    img_area = (r.get('img_w') or 0) * (r.get('img_h') or 0)
                    # Prefer larger img across frames
                    if r.get('img_src') and img_area > out['img_area']:
                        out['img_src'] = r['img_src']
                        out['img_area'] = img_area
                    if r.get('canvas_data') and not out['canvas_data']:
                        out['canvas_data'] = r['canvas_data']
                except Exception:
                    continue
            return out

        def _expand_all_frames():
            for _ in range(3):
                total = 0
                try:
                    rep = page.evaluate(EXPAND_SEE_MORE) or {}
                    total += int(rep.get('clicked', 0) or 0)
                except Exception:
                    pass
                try:
                    for frame in page.frames:
                        if frame == page.main_frame: continue
                        furl = (frame.url or '').lower()
                        if 'customization' not in furl and 'customize' not in furl: continue
                        try:
                            rep = frame.evaluate(EXPAND_SEE_MORE) or {}
                            total += int(rep.get('clicked', 0) or 0)
                        except Exception:
                            continue
                except Exception:
                    pass
                if total == 0: break
                page.wait_for_timeout(350)

        exhaustive_log = []
        accumulated = _extract_all_frames()
        accumulated_labels = set((s.get('label') or '') for s in accumulated)

        # Iterate sections DYNAMICALLY: when clicking an option reveals a new
        # section (e.g. Material→Size→Skin Color cascade), the new section is
        # also processed in this same loop. Track which sections we've already
        # iterated via `processed_labels` so we don't redo them.
        processed_labels = set()
        # Safety cap: even with dynamic discovery, don't iterate forever
        SECTION_ITER_CAP = 30
        section_iter_count = 0
        while section_iter_count < SECTION_ITER_CAP:
            # Find next un-processed options section
            sec = next((s for s in accumulated
                        if (s.get('kind') or '') == 'options'
                        and (s.get('label') or '') not in processed_labels
                        and (s.get('label') or '')
                        and len(s.get('options') or []) >= 2), None)
            if not sec:
                break  # all sections processed
            processed_labels.add(sec.get('label') or '')
            section_iter_count += 1
            sec_label = sec.get('label') or ''
            opts = sec.get('options') or []
            # Cap: try up to 50 options per section. Most picks have ≤12 options
            # (quantity, color); some niche listings have 30+ (font styles, hair colors).
            max_opts = min(len(opts), 50)
            # Baselines BEFORE clicking — used to detect what changed per click.
            # We capture BOTH the DOM <img> src and canvas dataURL separately so
            # we can pick whichever value differs per option.
            baseline = _capture_preview_image()
            baseline_img = baseline.get('img_src') or ''
            baseline_canvas = baseline.get('canvas_data') or ''
            # Track already-attached URLs (per section) to avoid duplicates when
            # Amazon serves the same image for different options.
            section_net_taken = set()
            section_img_taken = set()
            for opt_i in range(max_opts):
                # Snapshot network buffer index BEFORE click — anything appended after
                # this point is a candidate for this option's preview image.
                net_before = len(network_images)
                # Pass the expected option label so JS can do exact label match if
                # slice-based DOM walk misses the element.
                expected_label = (opts[opt_i].get('label') if opt_i < len(opts) else '') or ''
                clicked, clicked_label, click_errs = _click_option_all_frames(sec_label, opt_i, expected_label)
                if not clicked:
                    exhaustive_log.append({'section': sec_label, 'opt_i': opt_i, 'clicked': False, 'errors': click_errs[:3]})
                    continue
                # After each click, scroll iframe to bottom so any lazy-rendered
                # photo upload sections (off-screen) get rendered. Amazon sometimes
                # waits for the section to enter the viewport before adding it.
                try:
                    for frame in page.frames:
                        if frame == page.main_frame: continue
                        furl = (frame.url or '').lower()
                        if 'customization' not in furl and 'customize' not in furl: continue
                        try:
                            frame.evaluate('() => window.scrollTo(0, document.body.scrollHeight)')
                        except Exception:
                            pass
                except Exception:
                    pass
                # ADAPTIVE WAIT: long poll (5s) only while new sections might appear
                # (first ~5 sections iterated). After that, network image arrival is
                # the main signal — short fixed wait + early exit when image captured.
                added_total = set()
                discovery_phase = section_iter_count <= 5
                if discovery_phase:
                    # Long poll: 2.5s with extract re-checks for new sections
                    stable_streak = 0
                    deadline = time.time() + 2.5
                    page.wait_for_timeout(500)
                    while time.time() < deadline:
                        # Early exit if we already captured a NEW network image for this option
                        if len(network_images) > net_before:
                            break
                        _expand_all_frames()
                        new_data = _extract_all_frames()
                        new_labels = set((s.get('label') or '') for s in new_data)
                        added_this = new_labels - accumulated_labels
                        if added_this:
                            for ns in new_data:
                                if ns.get('label') in added_this:
                                    accumulated.append(ns)
                                    accumulated_labels.add(ns.get('label'))
                                    added_total.add(ns.get('label'))
                            stable_streak = 0
                        else:
                            stable_streak += 1
                        for ns in new_data:
                            ex = next((x for x in accumulated if x.get('label') == ns.get('label')), None)
                            if ex and len(ns.get('options') or []) > len(ex.get('options') or []):
                                ex['options'] = ns.get('options') or []
                        if stable_streak >= 2:
                            break
                        page.wait_for_timeout(300)
                else:
                    # Past discovery phase: short fixed wait + network early-exit
                    # Wait up to 1.5s in 300ms increments; break as soon as new network image arrives.
                    for _ in range(5):
                        page.wait_for_timeout(300)
                        if len(network_images) > net_before:
                            break
                # ─── PREVIEW PICK (priority: network → DOM img → canvas) ───
                # 1. NETWORK: new image loaded after click (fresh URL, real link)
                # 2. DOM img: <img> src changed from baseline (cached file, real URL)
                # 3. CANVAS dataURL: only if neither URL-based option is available
                # The two URL-based sources are preferred over canvas because user
                # wants the real CDN link (e.g. ._SS400_FMpng_.png), not base64 blob.
                preview_source = None
                preview_url = None
                # ── 1. Network capture
                # Preview-sized URLs (_SS200_+) are accepted regardless of file size
                # (transparent overlay layers can be <2KB). Other images require ≥10KB.
                new_net = network_images[net_before:]
                cand = [n for n in new_net
                        if n['url'] not in section_net_taken
                        and (n.get('is_preview_size')
                             or n.get('size', 0) >= 10000
                             or n.get('size', 0) == 0)]
                if cand:
                    # Prefer preview-sized URLs first; then largest by size; then latest
                    cand.sort(key=lambda n: (
                        not n.get('is_preview_size'),
                        -(n.get('size') or 0),
                        -(n.get('time') or 0)
                    ))
                    chosen = cand[0]
                    preview_url = re.sub(r'\._[A-Za-z0-9_,]+_\.', '.', chosen['url'])
                    section_net_taken.add(chosen['url'])
                    preview_source = 'network'
                # ── 2. DOM img: src changed from baseline (e.g. Eyes Color swaps _SS400_ files)
                snap = _capture_preview_image() if not preview_url else None
                if not preview_url and snap:
                    cur_img = snap.get('img_src') or ''
                    if cur_img and cur_img != baseline_img and cur_img not in section_img_taken:
                        preview_url = cur_img
                        section_img_taken.add(cur_img)
                        preview_source = 'dom_img'
                # ── 3. Canvas dataURL fallback (only if both URL paths failed)
                if not preview_url and snap and snap.get('canvas_data'):
                    cv = snap['canvas_data']
                    if cv != baseline_canvas or opt_i == 0:
                        preview_url = cv
                        preview_source = 'canvas'
                preview_debug = None
                if preview_url and clicked_label:
                    sec_obj = next((s for s in accumulated if (s.get('label') or '') == sec_label), None)
                    if sec_obj:
                        def _normlbl(s):
                            return (s or '').lower().replace('*', '').strip()
                        target_lbl_n = _normlbl(clicked_label)
                        match_opt = None
                        for o in (sec_obj.get('options') or []):
                            if _normlbl(o.get('label')) == target_lbl_n:
                                match_opt = o; break
                        if not match_opt:
                            opts_list = sec_obj.get('options') or []
                            if opt_i < len(opts_list):
                                match_opt = opts_list[opt_i]
                        if match_opt is not None:
                            match_opt['preview_image'] = preview_url
                            if preview_source:
                                match_opt['preview_source'] = preview_source
                log_preview = preview_url
                if log_preview and log_preview.startswith('data:'):
                    log_preview = log_preview[:60] + '...len=' + str(len(preview_url))
                exhaustive_log.append({
                    'section': sec_label, 'opt_i': opt_i, 'clicked': True,
                    'clicked_label': clicked_label,
                    'preview_image': log_preview,
                    'preview_source': preview_source,
                    'net_new_count': len(new_net),
                    'new_sections': list(added_total)[:10]
                })

        holder['exhaustive_log'] = exhaustive_log
        # Stash accumulated for use after final extract
        holder['_accumulated_sections'] = accumulated

        # DEBUG DUMP: capture clickable elements around "Choose Background" — only in --debug mode
        holder['debug_clickables'] = []
        if debug:
            DUMP_BG = r'''() => {
                const out = [];
                const headings = [...document.querySelectorAll('h2,h3,h4,h5,[class*="heading"],[class*="title"],legend,label')];
                let bgH = null;
                for (const h of headings) {
                    if (/background/i.test((h.textContent||'').trim())) { bgH = h; break; }
                }
                if (!bgH) return { err: 'no background heading', heading_count: headings.length, heading_texts: headings.slice(0, 30).map(h=>(h.textContent||'').trim().substring(0,60)) };
                let scope = bgH.parentElement;
                for (let i = 0; i < 5 && scope; i++) {
                    if (scope.querySelectorAll('button,a,[role="button"]').length > 3) break;
                    scope = scope.parentElement;
                }
                if (!scope) scope = document.body;
                scope.querySelectorAll('button, a, [role="button"], [class*="see"], [class*="more"], [class*="all"]').forEach(el => {
                    const r = el.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) return;
                    out.push({
                        tag: el.tagName, cls: (el.className||'').toString().substring(0, 100),
                        id: el.id || '', role: el.getAttribute('role') || '',
                        txt: (el.textContent||el.value||'').trim().substring(0, 80),
                        aria: el.getAttribute('aria-label') || ''
                    });
                });
                return { bg_heading_text: (bgH.textContent||'').trim().substring(0, 80), clickables: out };
            }'''
            dumps = []
            try:
                dumps.append({'frame': 'main', 'data': page.evaluate(DUMP_BG) or {}})
            except Exception as e:
                dumps.append({'frame': 'main', 'err': str(e)[:200]})
            try:
                for frame in page.frames:
                    if frame == page.main_frame:
                        continue
                    furl = (frame.url or '').lower()
                    if not furl or furl.startswith('about:'):
                        continue
                    try:
                        dumps.append({'frame': furl[:80], 'data': frame.evaluate(DUMP_BG) or {}})
                    except Exception:
                        continue
            except Exception:
                pass
            holder['debug_clickables'] = dumps

        # ─── NESTED SUB-POPOVER NAV-PILL TRAVERSAL ───
        # Some POD listings (e.g. B0GMLLY99J Personalized Hairdresser) hide the
        # real per-gender Hair grid behind a sub-popover that opens only after
        # picking Size+Gender in an EARLIER sub-popover ("Custom Product" pill).
        # The flat exhaustive-disclosure loop above visits Size/Gender options
        # inside the first sub-popover but never navigates back+forward to enter
        # the gender-specific Hair sub-popover, so the instruction banner image
        # (e.g. .../957caaf...._SS400_FMpng_.png for Man) is never loaded.
        # This pass:
        #   1. For each gender label found in Custom Product options
        #      a) Click "Custom Product" pill → sub-popover with Size+Gender
        #      b) Pick a size (first in-stock) and that gender
        #      c) Click `<` back → main popover now has "<Gender> *" pill
        #      d) Click that pill → Hair sub-popover with instruction banner
        #      e) Wait for `_SS400_FMpng_` banner image in network
        #      f) Extract hair options + attach banner as section preview
        #      g) Click `<` back twice (Hair → main, no Custom Product change needed)
        def _click_by_text_in_frames(text, prefer_id=None):
            for caller in [page] + [fr for fr in page.frames if fr != page.main_frame
                                    and 'customization' in (fr.url or '').lower()]:
                try:
                    args = {'t': text, 'pid': prefer_id or ''}
                    r = caller.evaluate(r'''(args) => {
                        const wantRaw = String(args.t).replace(/\*/g,'').trim().toLowerCase();
                        // Loose normalization: collapse whitespace, strip currency
                        const norm = (s) => String(s||'').replace(/\*/g,'').replace(/\s+/g,' ').trim().toLowerCase();
                        const want = norm(wantRaw);
                        // Match if text starts-with or equals (handles "6 IN +$4.00" matching "6 IN")
                        const matches = (txt) => {
                            const n = norm(txt);
                            return n === want || n.startsWith(want + ' ') || n.startsWith(want + '+');
                        };
                        const all = [...document.querySelectorAll('button,a,[role="button"],[role="radio"],label')];
                        const vh = window.innerHeight, vw = window.innerWidth;
                        const isVisible = (el) => {
                            const r = el.getBoundingClientRect();
                            if (r.width < 5 || r.height < 5) return false;
                            if (r.bottom < 0 || r.top > vh) return false;
                            if (r.right < 0 || r.left > vw) return false;
                            const cs = getComputedStyle(el);
                            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
                            if (parseFloat(cs.opacity || '1') < 0.1) return false;
                            return true;
                        };
                        let best = null;
                        for (const el of all) {
                            if (!matches(el.textContent || '')) continue;
                            if (!isVisible(el)) continue;
                            const al = (el.getAttribute('aria-label')||'').toLowerCase()
                                     + ' ' + (el.className||'').toString().toLowerCase();
                            if (/out\s*of\s*stock|disabled|unavail/i.test(al)) continue;
                            if (el.getAttribute('aria-disabled') === 'true') continue;
                            if (!best) best = el;
                        }
                        if (!best) return {ok: false, want: want};
                        best.scrollIntoView({block:'center'});
                        try { best.click(); }
                        catch (e) { return {ok: false, err: String(e).substring(0,80)}; }
                        const r = best.getBoundingClientRect();
                        return {ok: true, x: Math.round(r.x), y: Math.round(r.y), tag: best.tagName};
                    }''', args) or {}
                    if r.get('ok'): return True
                except Exception: continue
            return False

        def _click_back_in_frames():
            """Click the `<` back chevron in any sub-popover. Returns dict
            describing what was clicked (ok, x, y, kind)."""
            for caller in [page] + [fr for fr in page.frames if fr != page.main_frame
                                    and 'customization' in (fr.url or '').lower()]:
                try:
                    r = caller.evaluate(r'''() => {
                        const btns = [...document.querySelectorAll('button,a,[role="button"]')];
                        const vh = window.innerHeight, vw = window.innerWidth;
                        const isVisible = (el) => {
                            const r = el.getBoundingClientRect();
                            if (r.width < 16 || r.height < 16) return false;
                            // Must be within viewport bounds (visible to user)
                            if (r.bottom < 0 || r.top >= vh) return false;
                            if (r.right < 0 || r.left >= vw) return false;
                            // Reject elements positioned above visible area
                            if (r.y < 0) return false;
                            const cs = getComputedStyle(el);
                            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
                            if (parseFloat(cs.opacity || '1') < 0.1) return false;
                            return true;
                        };
                        const cands = [];
                        for (const b of btns) {
                            if (!isVisible(b)) continue;
                            const rect = b.getBoundingClientRect();
                            const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                            const txt = (b.textContent || '').trim();
                            const cls = (b.className || '').toString().toLowerCase();
                            // Strong signal #1: aria-label "back" / "previous"
                            if (/^(back|previous|go back)$/.test(aria) || /\bback\b/.test(aria)) {
                                cands.push({el: b, score: 2000 - rect.x*0.1 - rect.y*0.1,
                                            kind: 'aria-back', x: Math.round(rect.x), y: Math.round(rect.y)});
                                continue;
                            }
                            // Strong signal #2: Gestalt nav-bar button (the wide sub-popover
                            // header that doubles as back). Contains chevron-left icon.
                            const hasNavBar = /gc-nav-bar-button/.test(cls);
                            const hasChevronLeft = !!b.querySelector('[class*="chevron-left" i], [class*="arrow-left" i]');
                            if (hasNavBar || (hasChevronLeft && rect.y < 300)) {
                                // Prefer ones at top of viewport (header position)
                                cands.push({el: b, score: 1500 - rect.y,
                                            kind: hasNavBar ? 'nav-bar' : 'chevron-left',
                                            x: Math.round(rect.x), y: Math.round(rect.y)});
                                continue;
                            }
                            // Icon-only chevron at top-left region of sub-popover header
                            if (txt.length > 1) continue;
                            if (!b.querySelector('svg, [class*="chevron" i], [class*="arrow" i]')) continue;
                            if (rect.x < 200 && rect.y < 300) {
                                cands.push({el: b, score: 500 - rect.x - rect.y*0.2,
                                            kind: 'icon-topleft', x: Math.round(rect.x), y: Math.round(rect.y)});
                            }
                        }
                        if (!cands.length) return {ok: false};
                        cands.sort((a,b) => b.score - a.score);
                        try {
                            cands[0].el.click();
                            return {ok: true, kind: cands[0].kind, x: cands[0].x, y: cands[0].y};
                        } catch (e) {
                            return {ok: false, err: String(e).substring(0,100)};
                        }
                    }''') or {}
                    if r.get('ok'): return r
                except Exception: continue
            return {'ok': False}

        def _iterate_subpop_all_sections(gender, already_processed):
            """While inside a gender sub-popover (Man/Woman), reuse the existing
            EXTRACT_CUSTOMIZE + _click_option_all_frames infrastructure to crawl
            every newly-revealed section (Skin, Eyes, Hair, Beard, Glasses, ...).
            For each section's options, click and capture the network preview
            image that loads — same logic the main exhaustive_log uses.
            For Hair sections specifically, iterate up to 30 options to capture
            every hair-style variant. For other sections, just iterate the first
            option (enough to reveal the section's preview banner).

            Returns list of {section, opt_i, opt_label, clicked_label, preview,
            ok, errs}. Mutates accumulated_sections in caller via shared
            references to options' preview_image fields.
            """
            results = []
            # Scroll iframe so lazy-rendered sections (e.g. Hair below the fold)
            # actually exist in DOM before we extract.
            for fr in page.frames:
                if fr == page.main_frame: continue
                if 'customization' not in (fr.url or '').lower(): continue
                try:
                    fr.evaluate(r'''() => {
                        const el = document.scrollingElement || document.documentElement || document.body;
                        el.scrollTo(0, el.scrollHeight);
                    }''')
                except Exception: pass
            page.wait_for_timeout(800)

            # Click any "See all N options" expanders so collapsed Skin/Eyes/etc.
            # picks reveal their full option list (default shows only 3 swatches).
            # Loop until no more expanders found (newly-rendered sub-sections
            # may carry their own "See all").
            _expand_all_frames()

            # Extract sections in current popover state via existing helper
            sections = _extract_all_frames()
            new_secs = []
            for s in sections:
                lbl = (s.get('label') or '').strip()
                if not lbl or lbl in already_processed: continue
                if (s.get('kind') or '') != 'options': continue
                opts = s.get('options') or []
                if not opts: continue
                # Skip the parent gender pill section ("Man *" with single nav-pill option)
                sec_n = lbl.replace('*','').strip().lower()
                if len(opts) == 1 and (opts[0].get('label') or '').replace('*','').strip().lower() == sec_n:
                    continue
                new_secs.append(s)

            for sec in new_secs:
                sec_label = sec.get('label') or ''
                opts = sec.get('options') or []
                # Iterate every option of every section — no cap. Users want
                # the full preview-image set for Skin / Eyes / Hair / Beard /
                # Glasses, regardless of how many variants Amazon exposes.
                max_opts = len(opts)
                for opt_i in range(max_opts):
                    opt_label = (opts[opt_i].get('label') or '') if opt_i < len(opts) else ''
                    n_before = len(network_images)
                    clicked, clicked_label, errs = _click_option_all_frames(sec_label, opt_i, opt_label)
                    if not clicked:
                        results.append({'gender': gender, 'section': sec_label, 'opt_i': opt_i,
                                        'opt_label': opt_label, 'ok': False, 'errs': errs[:2]})
                        continue
                    # Wait for network preview image (prefer _SS400_FMpng_, fallback to any large gestalt img)
                    preview_url = None
                    deadline = time.time() + 3.0
                    while time.time() < deadline:
                        new_net = network_images[n_before:]
                        fmpng = [n['url'] for n in new_net
                                 if 'gestalt-seller-images' in n.get('url','')
                                 and '_SS400_FMpng_' in n.get('url','')]
                        if fmpng:
                            preview_url = re.sub(r'\._[A-Za-z0-9_,]+_\.', '.', fmpng[-1])
                            break
                        page.wait_for_timeout(250)
                    if not preview_url:
                        # Fallback: any large gestalt image arriving after the click
                        large = [n['url'] for n in network_images[n_before:]
                                 if 'gestalt-seller-images' in n.get('url','')
                                 and re.search(r'_SS([2-9]\d{2}|\d{4})_', n.get('url',''))]
                        if large:
                            preview_url = re.sub(r'\._[A-Za-z0-9_,]+_\.', '.', large[-1])
                    # Attach onto the option object (same pattern as main exhaustive_log)
                    target_opt = opts[opt_i] if opt_i < len(opts) else None
                    if target_opt and preview_url and not target_opt.get('preview_image'):
                        target_opt['preview_image'] = preview_url
                        target_opt['preview_source'] = 'nav_iter'
                    results.append({
                        'gender': gender, 'section': sec_label,
                        'opt_i': opt_i, 'opt_label': opt_label,
                        'clicked_label': clicked_label, 'preview': preview_url or '',
                        'ok': True,
                    })
                already_processed.add(sec_label)

            # Merge new_secs into the holder's accumulated list so the final
            # extraction includes their options + preview_images.
            acc = holder.get('_accumulated_sections') or []
            existing = set((s.get('label') or '') for s in acc)
            for ns in new_secs:
                lbl = (ns.get('label') or '')
                if lbl not in existing:
                    acc.append(ns); existing.add(lbl)
                else:
                    ex = next((x for x in acc if x.get('label') == lbl), None)
                    if ex:
                        # Replace options if new has more, else merge by label
                        ns_opts = ns.get('options') or []
                        if len(ns_opts) > len(ex.get('options') or []):
                            ex['options'] = ns_opts
                        else:
                            for no in ns_opts:
                                tn = (no.get('label') or '').strip().lower()
                                m = next((o for o in (ex.get('options') or [])
                                          if (o.get('label') or '').strip().lower() == tn), None)
                                if m:
                                    for k in ('preview_image','preview_source','image'):
                                        if no.get(k) and not m.get(k):
                                            m[k] = no[k]
            holder['_accumulated_sections'] = acc
            return results

        def _extract_hair_grid():
            """Extract Hair sub-popover content. Returns {label, options, banner}.
            Banner = largest `_SS400_FMpng_` image visible in iframe."""
            for fr in page.frames:
                if fr == page.main_frame: continue
                furl = (fr.url or '').lower()
                if 'customization' not in furl: continue
                try:
                    return fr.evaluate(r'''() => {
                        const out = {label: '', options: [], banner: ''};
                        // Banner: largest visible img with _SS400_FMpng_ or naturalW >= 350
                        const imgs = [...document.querySelectorAll('img')];
                        let bestB = null, bestArea = 0;
                        for (const im of imgs) {
                            const src = im.src || im.getAttribute('data-src') || '';
                            if (!src) continue;
                            if (!/gestalt-seller-images|seller-content|aplus-media/i.test(src)) continue;
                            const r = im.getBoundingClientRect();
                            if (r.width < 100 || r.height < 100) continue;
                            const nw = im.naturalWidth || 0, nh = im.naturalHeight || 0;
                            // Banner is a SINGLE large image (instruction grid),
                            // not inside a swatch container
                            if (im.closest('[role="radio"], [role="option"], [class*="swatch"], [class*="toggle-list-option"]')) continue;
                            const isPreview = /_SS400_FMpng_|_SS400_\./i.test(src) || nw >= 350;
                            if (!isPreview) continue;
                            const area = r.width * r.height;
                            if (area > bestArea) { bestArea = area; bestB = im; }
                        }
                        if (bestB) {
                            let bsrc = bestB.src || bestB.getAttribute('data-src') || '';
                            // Strip resize tokens for max-res
                            out.banner = bsrc.replace(/\._[A-Za-z0-9_,]+_\./g, '.');
                        }
                        // Section label: first H heading visible in popover
                        const head = [...document.querySelectorAll('h1,h2,h3,h4,h5')]
                            .filter(h => { const r = h.getBoundingClientRect(); return r.width >= 10 && r.height >= 10; })
                            .map(h => (h.textContent||'').trim()).find(t => t && t.length < 100);
                        out.label = head || '';
                        // Hair options: any radio/option/swatch with an <img>
                        const optEls = [...document.querySelectorAll('[role="radio"], [role="option"], [class*="swatch-image"], [class*="swatch-text"], [class*="toggle-list-option"]')]
                            .filter(el => { const r = el.getBoundingClientRect(); return r.width >= 20 && r.height >= 20; });
                        const seenImgs = new Set();
                        for (const el of optEls) {
                            const im = el.querySelector('img');
                            const isrc = im ? (im.src || im.getAttribute('data-src') || '') : '';
                            const lbl = (el.getAttribute('aria-label') || el.textContent || '').trim().substring(0,40);
                            if (isrc && seenImgs.has(isrc)) continue;
                            if (isrc) seenImgs.add(isrc);
                            // Strip size token for max-res
                            const cleanImg = isrc ? isrc.replace(/\._[A-Za-z0-9_,]+_\./g, '.') : '';
                            out.options.push({label: lbl, image: cleanImg});
                        }
                        return out;
                    }''') or {}
                except Exception:
                    continue
            return {}

        # Build a set of gender-like labels to traverse. Look in the accumulated
        # "Custom Product" section's options for Man/Woman/Boy/Girl/Kid keywords.
        GENDER_RX = re.compile(r'^(man|woman|boy|girl|kid|male|female|husband|wife|dad|mom|father|mother)\b', re.I)
        gender_labels = []
        custom_section = None
        for s in (holder.get('_accumulated_sections') or []):
            for o in (s.get('options') or []):
                lbl = (o.get('label') or '').strip()
                if GENDER_RX.match(lbl) and lbl not in gender_labels:
                    gender_labels.append(lbl)
                    custom_section = s
        # Pick a size to use when re-entering Custom Product (prefer 6 IN, fallback 8 IN)
        size_pref = []
        if custom_section:
            for o in (custom_section.get('options') or []):
                lbl = (o.get('label') or '').strip()
                if re.match(r'^\d+\s*IN\b', lbl, re.I) and 'OUT OF STOCK' not in lbl.upper():
                    size_pref.append(lbl)

        nav_log = []
        gender_previews = {}  # {'Man': banner_url, 'Woman': banner_url, ...}
        gender_hair_sections = {}  # full extracted Hair grid per gender

        for gender in gender_labels:
            entry = {'gender': gender, 'steps': []}
            # Step 1: Click "Custom Product" pill (or whatever first nav-pill is)
            # Find the first nav-pill section (single option matching section label).
            first_pill_label = None
            for s in (holder.get('_accumulated_sections') or []):
                if s.get('kind') != 'options': continue
                opts = s.get('options') or []
                if not opts: continue
                # nav-pill heuristic: first section visible after popover open
                first_pill_label = (s.get('label') or '').replace('*','').strip()
                break
            if not first_pill_label:
                entry['steps'].append({'err': 'no_first_pill'})
                nav_log.append(entry); continue
            ok = _click_by_text_in_frames(first_pill_label)
            entry['steps'].append({'click_first_pill': first_pill_label, 'ok': ok})
            if not ok:
                nav_log.append(entry); continue
            page.wait_for_timeout(1500)
            # Step 2: Pick a size (best-effort; ignore failure if already selected)
            if size_pref:
                size_clicked = False
                for sz in size_pref:
                    if _click_by_text_in_frames(sz):
                        size_clicked = True
                        entry['steps'].append({'click_size': sz})
                        page.wait_for_timeout(400)
                        break
                if not size_clicked:
                    entry['steps'].append({'click_size': 'none_worked', 'tried': size_pref[:3]})
            # Step 3: Pick gender
            ok = _click_by_text_in_frames(gender)
            entry['steps'].append({'click_gender': gender, 'ok': ok})
            if not ok:
                _click_back_in_frames(); page.wait_for_timeout(500)
                nav_log.append(entry); continue
            page.wait_for_timeout(700)
            # Step 4: Click `<` back to return to main popover
            back1 = _click_back_in_frames()
            entry['steps'].append({'back1': back1})
            page.wait_for_timeout(1500)
            # Step 5: Click the gender-named pill that should now appear in main popover
            net_before = len(network_images)
            ok = _click_by_text_in_frames(gender)
            entry['steps'].append({'click_gender_pill': gender, 'ok': ok})
            if not ok:
                nav_log.append(entry); continue
            # Step 6: Wait for hair sub-popover banner image (`_SS400_FMpng_`)
            banner = ''
            deadline = time.time() + 6.0
            while time.time() < deadline:
                new_net = network_images[net_before:]
                for n in new_net:
                    u = n.get('url') or ''
                    if '_SS400_FMpng_' in u and 'gestalt-seller-images' in u:
                        banner = re.sub(r'\._[A-Za-z0-9_,]+_\.', '.', u)
                        break
                if banner: break
                page.wait_for_timeout(350)
            # Iterate every newly-revealed section inside the gender sub-popover
            # using the existing _click_option_all_frames + EXTRACT_CUSTOMIZE
            # infrastructure. This gives us per-section preview URLs the same
            # way the main exhaustive_log does for top-level sections.
            already_processed_subpop = set((s.get('label') or '') for s in (holder.get('_accumulated_sections') or []))
            subpop_iter_results = _iterate_subpop_all_sections(gender, already_processed_subpop)
            entry['subpop_iter'] = subpop_iter_results[:50]
            # Pick the Hair section's preview as the gender banner
            hair_pick = next((p for p in subpop_iter_results
                              if 'hair' in (p.get('section') or '').lower()
                              and p.get('preview')), None)
            if hair_pick:
                banner = hair_pick['preview']

            # Also try DOM extraction (banner img + hair options)
            hair = _extract_hair_grid()
            if not banner and hair.get('banner'):
                banner = hair['banner']
            entry['steps'].append({'banner': banner[:120], 'hair_label': hair.get('label',''),
                                   'hair_opts': len(hair.get('options') or [])})

            if banner:
                gender_previews[gender] = banner
            if hair and (hair.get('options') or hair.get('banner')):
                gender_hair_sections[gender] = hair
            # Step 7: Back out of Hair sub-popover
            back2 = _click_back_in_frames()
            entry['steps'].append({'back2': back2})
            page.wait_for_timeout(700)
            nav_log.append(entry)

        holder['nav_pill_log'] = nav_log
        holder['gender_previews'] = gender_previews
        holder['gender_hair_sections'] = gender_hair_sections

        # 5) Extract from main page
        try:
            data = page.evaluate(EXTRACT_CUSTOMIZE)
        except Exception as e:
            data = {'sections': [], 'title': '', 'error': str(e)[:200]}

        # 6) Also inspect iframes (customize often renders in a child frame)
        try:
            for frame in page.frames:
                if frame == page.main_frame:
                    continue
                holder['frames_checked'] += 1
                try:
                    frame_url = frame.url or ''
                    if frame_url:
                        holder['iframe_urls'].append(frame_url[:300])
                    if not frame_url or frame_url.startswith('about:'):
                        continue
                    sub = frame.evaluate(EXTRACT_CUSTOMIZE)
                    if sub and sub.get('sections'):
                        for s in sub['sections']:
                            existing = next((x for x in data.get('sections', []) if x.get('label') == s.get('label')), None)
                            if existing is None:
                                data.setdefault('sections', []).append(s)
                            else:
                                # Merge options: iframe may have additional options not in main-page DOM
                                existing_keys = set()
                                for o in (existing.get('options') or []):
                                    existing_keys.add(o.get('image') or o.get('value') or o.get('label'))
                                for o in (s.get('options') or []):
                                    k = o.get('image') or o.get('value') or o.get('label')
                                    if k and k not in existing_keys:
                                        existing.setdefault('options', []).append(o)
                                        existing_keys.add(k)
                except Exception:
                    continue
        except Exception:
            pass

        # Merge in accumulated sections from exhaustive disclosure (label-unique).
        # accumulated has richer per-option data (preview_image, etc.) so we
        # always copy those fields back into data['sections'].
        accumulated = holder.get('_accumulated_sections') or []
        if accumulated:
            existing_labels = set((s.get('label') or '') for s in (data.get('sections') or []))
            for s in accumulated:
                lbl = s.get('label') or ''
                if not lbl: continue
                if lbl in existing_labels:
                    ex = next((x for x in data['sections'] if x.get('label') == lbl), None)
                    if not ex: continue
                    # If accumulated has MORE options, replace entirely
                    acc_opts = s.get('options') or []
                    ex_opts = ex.get('options') or []
                    if len(acc_opts) > len(ex_opts):
                        ex['options'] = acc_opts
                    else:
                        # Same/fewer options: per-option merge by label so preview_image
                        # and other accumulated fields aren't lost.
                        for acc_o in acc_opts:
                            acc_lbl = (acc_o.get('label') or '').strip().lower()
                            target = next((o for o in ex_opts if (o.get('label') or '').strip().lower() == acc_lbl), None)
                            if target:
                                for key in ('preview_image', 'preview_source', 'price_modifier', 'out_of_stock', 'disabled', 'image'):
                                    if acc_o.get(key) and not target.get(key):
                                        target[key] = acc_o[key]
                    # Bubble section-level flags
                    if s.get('required') and not ex.get('required'):
                        ex['required'] = True
                else:
                    data.setdefault('sections', []).append(s)
                    existing_labels.add(lbl)

        holder['data'] = data

        # Save Amazon cookies (delivery ZIP, session, etc.) so the next scrape can skip the slow popover.
        try:
            ck = page.context.cookies()
            amzn_count = sum(1 for c in (ck or []) if 'amazon.' in (c.get('domain') or ''))
            if amzn_count:
                _save_amzn_cookies(ck)
                holder['cookies_saved'] = amzn_count
        except Exception:
            pass

        # In debug mode, keep the browser open so the human can inspect the DOM + DevTools
        if debug:
            try:
                print('[DEBUG] Browser will stay open ~120s. Open DevTools (F12) to inspect DOM.', file=sys.stderr, flush=True)
            except Exception:
                pass
            page.wait_for_timeout(120000)
        return page

    # Disable HTTP cache so every option click triggers a fresh network request
    # for its preview image. Without this, Amazon preloads previews on popover
    # open then serves cached responses on click — our network listener can't
    # attribute which URL belongs to which option.
    _CACHE_BUST_FLAGS = ['--disable-application-cache', '--disk-cache-size=1', '--media-cache-size=1']
    if debug:
        flags = [
            '--window-size=1600,1000',
            '--window-position=40,40',
            '--auto-open-devtools-for-tabs',
        ] + _CACHE_BUST_FLAGS
    else:
        flags = [
            '--start-minimized',
            '--window-position=-32000,-32000',
            '--window-size=1,1',
        ] + _CACHE_BUST_FLAGS

    # Load saved cookies (if any) → skips ZIP popover after first successful run
    saved_cookies = _load_amzn_cookies()
    if saved_cookies:
        holder['cookies_reused'] = True
    fetch_kwargs = dict(
        headless=False,
        # network_idle=True on Amazon hangs (page never idles) — let page_action drive waits.
        network_idle=False,
        wait=0,
        # 10-min ceiling — effectively unbounded for normal scrapes. Removed
        # the 75s cap that was killing legitimately-long preview-capture runs.
        timeout=600000,
        page_action=page_action,
        executable_path=exe,
        extra_flags=flags,
        locale='en-US',
    )
    if saved_cookies:
        fetch_kwargs['cookies'] = saved_cookies
    try:
        DynamicFetcher.fetch(url, **fetch_kwargs)
    except Exception as e:
        if holder['data'] is None:
            holder['data'] = {'sections': [], 'title': '', 'error': 'Fetch failed: ' + str(e)[:300]}

    result = holder['data'] or {'sections': [], 'title': ''}
    result['platform'] = 'amazon'
    result['url'] = url
    result['customize_opened'] = holder['clicked']
    result['frames_checked'] = holder['frames_checked']
    result['customize_url'] = holder['customize_url']
    result['final_url'] = holder['final_url']
    result['iframe_urls'] = holder['iframe_urls'][:10]
    result['asin'] = holder['asin']
    result['nav_after_click'] = holder['nav_after_click']
    result['zip_changed'] = holder.get('zip_changed', False)
    result['zip_report'] = holder.get('zip_report', {})
    result['cookies_reused'] = holder.get('cookies_reused', False)
    result['cookies_saved'] = holder.get('cookies_saved', 0)
    result['skipped_zip'] = holder.get('skipped_zip', False)
    result['debug_button_html'] = holder['debug_customize_button_html'][:1500]
    result['debug_html_head'] = holder['debug_html_head'][:4000]
    result['debug_popover_html'] = holder.get('debug_popover_html', '')[:4000]
    result['nav_pill_log'] = holder.get('nav_pill_log', [])
    result['gender_previews'] = holder.get('gender_previews', {})

    # Attach gender banner URLs onto matching Man/Woman options in the
    # accumulated sections so the dashboard can render them next to the
    # gender pick. Also surface the per-gender Hair grid as its own section.
    gp = holder.get('gender_previews') or {}
    if gp:
        for s in (result.get('sections') or []):
            for o in (s.get('options') or []):
                lbl = (o.get('label') or '').strip()
                if lbl in gp and not o.get('hair_preview_image'):
                    o['hair_preview_image'] = gp[lbl]
    ghs = holder.get('gender_hair_sections') or {}
    if ghs:
        existing_labels = set((s.get('label') or '') for s in (result.get('sections') or []))
        for gender, hair in ghs.items():
            sec_lbl = (hair.get('label') or f'{gender} Hair').strip()
            # Avoid duplicate insertion if a section with same label already
            # exists; instead update its preview_image / options.
            if sec_lbl in existing_labels:
                ex = next((x for x in result['sections'] if x.get('label') == sec_lbl), None)
                if ex:
                    if hair.get('banner') and not ex.get('preview_image'):
                        ex['preview_image'] = hair['banner']
                    # Merge hair options by image (avoid dups)
                    seen_imgs = set(o.get('image') for o in (ex.get('options') or []))
                    for ho in (hair.get('options') or []):
                        if ho.get('image') and ho['image'] not in seen_imgs:
                            ex.setdefault('options', []).append(ho)
                            seen_imgs.add(ho['image'])
            else:
                result.setdefault('sections', []).append({
                    'label': sec_lbl,
                    'kind': 'options',
                    'preview_image': hair.get('banner', ''),
                    'options': hair.get('options') or [],
                    'gender': gender,
                })
                existing_labels.add(sec_lbl)
    result['click_report'] = holder.get('click_report', {})
    result['expand_log'] = holder.get('expand_log', [])
    result['disclosure_log'] = holder.get('disclosure_log', [])
    result['exhaustive_log'] = holder.get('exhaustive_log', [])
    result['debug_clickables'] = holder.get('debug_clickables', {})
    result['engine'] = 'scrapling:DynamicFetcher'
    return result


def scrape_etsy(url):
    from patchright.sync_api import sync_playwright
    exe = get_browser_exe()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=exe, headless=False,
            args=['--start-minimized','--window-position=-32000,-32000','--window-size=1,1'])
        ctx = browser.new_context(viewport={'width':1920,'height':1080}, locale='en-US', color_scheme='light')
        page = ctx.new_page()
        page.goto(url, wait_until='domcontentloaded', timeout=30000)

        # Wait for actual product H1 to appear (not just empty page).
        # Etsy is heavily JS-rendered; without this we extract empty data.
        try:
            page.wait_for_function(
                r'''() => {
                    const h1 = document.querySelector('h1[data-buy-box-listing-title], h1.wt-text-body-larger, h1.wt-text-heading, h1[data-listing-title], h1');
                    return h1 && (h1.textContent || '').trim().length > 5;
                }''',
                timeout=20000
            )
        except Exception:
            pass
        # Extra small wait for JSON-LD / lazy images to attach
        time.sleep(2)
        # Trigger lazy-loaded images via scroll (gallery thumbnails appear on scroll)
        for _ in range(4):
            page.mouse.wheel(0, 700)
            time.sleep(0.3)
        page.evaluate("() => window.scrollTo(0, 0)")
        time.sleep(1)

        data = page.evaluate(EXTRACT_ETSY)
        data['platform'] = 'etsy'
        data['url'] = url
        data['images'] = data.get('images', [])[:9]
        data['bullets'] = []
        data['aplus_images'] = []
        data['aplus_text'] = []

        browser.close()
    return data

def main():
    if len(sys.argv) < 2:
        json.dump({'ok': False, 'error': 'No URL provided'}, sys.stdout, ensure_ascii=False)
        sys.exit(1)

    url = sys.argv[1]
    mode = 'listing'
    debug = False
    for arg in sys.argv[2:]:
        if arg.startswith('--mode='):
            mode = arg.split('=', 1)[1]
        elif arg == '--debug':
            debug = True
    platform = detect_platform(url)
    if not platform:
        json.dump({'ok': False, 'error': 'Only Amazon and Etsy links supported.'}, sys.stdout, ensure_ascii=False)
        sys.exit(1)

    warp_was = False
    try:
        if platform == 'etsy':
            warp_was = disconnect_warp()
        if mode == 'customize':
            if platform != 'amazon':
                raise Exception('Customize mode only supports Amazon')
            data = scrape_amazon_customize(url, debug=debug)
        else:
            data = scrape_amazon(url) if platform == 'amazon' else scrape_etsy(url)
        data['ok'] = True
        json.dump(data, sys.stdout, ensure_ascii=False)
    except Exception as e:
        json.dump({'ok': False, 'error': str(e)[:500], 'platform': platform}, sys.stdout, ensure_ascii=False)
        sys.exit(1)
    finally:
        reconnect_warp(warp_was)

if __name__ == '__main__':
    main()
