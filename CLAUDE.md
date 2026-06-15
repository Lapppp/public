# Project Rules — MANDATORY

This project is an **image-creation tool** (the Amazon PPC/Ads system was removed). It has three feature areas, all served by `amazon-ads-mcp-v4.js` at `http://localhost:3456/dashboard`:

1. **Listing Images** workflow — competitor/supplier/review scraping, Person A/B generation, product image generation, A+ content (B1–B5 steps), gallery.
2. **Custom Image** — free-form image generation/editing with reference images, Amazon-listing scrape + form builder.
3. **Bulk file** — Amazon listing flat-file (Excel/XLSX) filler.

Image generation goes through OpenAI (GPT Image / DALL·E), Google (Gemini / Imagen), ByteDance Seedream (BytePlus ARK proxy), and v98store (GPT Image 2 proxy). Scraping uses the Python scripts (`scrape_listing.py`); batch generation uses Google Flow automation (`flow_automation.py`, `flow_extension/`).

## Rule 1: NEVER Remove Existing Image Features

When building new features or fixing bugs, all previously working image-tool features MUST be preserved. This includes:
- Image model config + API keys (OpenAI, Gemini, BytePlus ARK, v98store) and Test Connection
- The full Listing Image workflow (B1 scrape/script → B2 person → B3 product → B4 A+ → B5 generate → gallery)
- Before/After modes, person role assignment, reference-image handling, variant generation
- Custom Image gen/edit, bulk redesign, Amazon scrape + form builder
- Bulk file XLSX filler
- API cost tracking, gallery save/list/load

Only remove a feature if the user EXPLICITLY requests removal in their message.

### Protected image server endpoints (amazon-ads-mcp-v4.js)
Do not break these without user approval — the dashboard depends on them:
- Static serving: `/dashboard`, `/dashboard.js`, `/health`
- Image gen proxies: `/api/seedream_proxy`, `/api/v98_proxy`, `/api/proxy_image`
- Scraping: `/api/scrape_listing`, `/api/scrape_supplier`, `/api/scrape_customize` (+ async job variants)
- Gallery: `/api/gallery/save`, `/api/gallery/list`, `/api/gallery/run`
- Flow automation: `/api/flow/profiles`, `/api/flow/jobs`
- Claude proxy: `/api/claude`; SSE: `/api/sse`, `/api/force_reload`

## Rule 2: ALWAYS Verify UI/UX Before Responding

After completing any code change that affects the dashboard HTML or JS:
1. Reload the page in preview (`window.location.reload()`)
2. Check for console errors (`preview_console_logs` with level `error`)
3. Verify the new/changed feature works correctly
4. Spot-check that existing features still render (tabs switch, config loads, model dropdowns populate, etc.)
5. Only respond to the user AFTER verification passes

If verification fails, fix the issue before responding.

## Rule 3: ALWAYS Apply UI/UX Pro Max Skill

Every time you create or modify UI/UX code, you MUST apply the UI/UX Pro Max design system:

1. **Typography**: `Fira Sans` for body text, `Fira Code` for numbers/data values (monospace, tabular-nums)
2. **No Emojis as Icons**: Replace emojis with inline SVGs (Heroicons/Lucide style). Emojis are for text content only, never as UI icons
3. **Dark Mode OLED**: subtle text-shadow glow (`0 0 10px`) on important values. High contrast, deep blacks
4. **Transitions**: all interactive elements `transition: all .2s ease-out`. Duration 150–300ms
5. **Cursor**: `cursor-pointer` on ALL clickable/hoverable elements
6. **Focus States**: `focus-visible` outline (2px accent) for keyboard navigation
7. **Hover Feedback**: color/shadow/border changes on hover — never layout-shifting scale transforms
8. **Accessibility**: include `prefers-reduced-motion`. Min touch target 44×44px
9. **Colors**: Primary `#6366f1`, Secondary `#3b82f6`, CTA `#F59E0B`, Green `#22c55e`, Red `#ef4444`, Accent `#a78bfa`
10. **Table Design**: sticky headers, uppercase labels, alternating rows, hover highlight, monospace numbers

Run the design system search when starting a new UI component:
```bash
py .claude/skills/ui-ux-pro-max/scripts/search.py "<context>" --design-system
```
