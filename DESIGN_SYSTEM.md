# UYENUYENLA Dashboard — Design System

> Rules for all UI/UX changes. Follow these strictly to avoid inconsistency.

---

## 1. Color Tokens

### Existing CSS Variables (ALWAYS use these)
```
--bg: #0f1117        /* Page background */
--bg2: #1a1d2e       /* Card/panel background */
--bg3: #242842       /* Hover/active background */
--text: #e2e8f0      /* Primary text */
--text2: #94a3b8     /* Secondary text */
--text3: #64748b     /* Muted/tertiary text */
--accent: #6366f1    /* Primary brand (indigo) */
--accent2: #818cf8   /* Secondary brand */
--green: #22c55e     /* Success / positive */
--red: #ef4444       /* Error / danger */
--yellow: #eab308    /* Warning / caution */
--blue: #3b82f6      /* Info / neutral-action */
--border: rgba(255,255,255,.06)
--border2: rgba(255,255,255,.1)
--rad: 12px          /* Default radius for cards */
```

### Extended Palette (hardcode OK for these specific roles)
| Token           | Value     | Use for                              |
|-----------------|-----------|--------------------------------------|
| Match Exact     | `#22c55e` | Exact match badges, indicators       |
| Match Phrase    | `#eab308` | Phrase match badges                  |
| Match Broad     | `#f97316` | Broad match badges                   |
| Match Targeting | `#a78bfa` | ASIN/product targeting badges        |
| Up&Down strat   | `#fb923c` | Up&Down bid strategy                 |
| Down Only strat | `#fbbf24` | Down Only bid strategy               |
| Fixed strat     | `#93c5fd` | Fixed bid strategy                   |
| Danger bg       | `#dc2626` | Danger button backgrounds            |
| Danger overlay  | `rgba(127,29,29,.3)` | Confirmation danger backgrounds |
| Light blue      | `#7dd3fc` | Bid values in targeting section      |
| ASIN link       | `#c084fc` | ASIN target links (purple)           |

### Rules
- **NEVER** invent new hex colors. Pick from this palette.
- Use `var(--green)` not `#22c55e` when in CSS. Inline styles may hardcode from palette.
- For opacity variants: use the base color + rgba, e.g. `rgba(34,197,94,.12)` for green bg.
- Badge status colors: GOOD=`var(--green)`, OK=`var(--yellow)`, HIGH/BAD=`var(--red)`, neutral=`var(--text3)`.

---

## 2. Typography

### Font Size Scale (use ONLY these)
| Name    | Size   | Use for                                     |
|---------|--------|---------------------------------------------|
| hero    | `28px` | KPI metric values only                      |
| h1      | `24px` | Page title only                             |
| h2      | `16px` | Section headings, ASIN IDs                  |
| body    | `14px` | Body text, form inputs, tab labels          |
| sm      | `12px` | Table cells, badges, secondary info         |
| xs      | `11px` | Buttons, labels, inline editors             |
| xxs     | `10px` | Table headers, small badges, helper text    |
| micro   | `9px`  | Status labels, keyword tags, compact data   |
| nano    | `8px`  | Type indicators, very small labels          |
| pico    | `7px`  | Extra-tiny ASIN title previews (rare)       |

### Rules
- **NEVER** use font sizes outside this scale.
- Table headers: always `10px`, uppercase, `font-weight:700`.
- Buttons: `11px` for small actions, `12-13px` for main actions.
- Inline editor inputs: `11px`.
- Badge text: `9-10px`.

---

## 3. Spacing Scale

### Standard Scale (4px base)
| Token | Value  | Use for                          |
|-------|--------|----------------------------------|
| xs    | `2px`  | Minimal gaps between tags/badges |
| sm    | `4px`  | Tight inline spacing, small gaps |
| md    | `6px`  | Button padding-y, badge gaps     |
| base  | `8px`  | Section padding, component gaps  |
| lg    | `10px` | Form bar gaps, panel padding     |
| xl    | `12px` | Card padding, grid gaps          |
| 2xl   | `16px` | Major section padding            |
| 3xl   | `20px` | Page-level spacing               |

### Rules
- **Padding for buttons**: `4px 12px` (small) or `6px 14px` (medium).
- **Padding for cards/panels**: `8px` to `12px`.
- **Padding for badges**: `2px 6px` (small) or `3px 8px` (medium).
- **Gap for flex rows**: `6px` (tight) or `10px` (normal).
- **NEVER** use `18px`, `14px`, or `9px` for spacing — they break the 2/4px grid.

---

## 4. Border Radius

| Token  | Value  | Use for                              |
|--------|--------|--------------------------------------|
| none   | `0`    | Table cells                          |
| sm     | `3px`  | Keyword tags, micro elements         |
| md     | `4px`  | Buttons, inline editors, small cards |
| lg     | `8px`  | Panels, dialogs, inputs              |
| xl     | `12px` | Major cards (`var(--rad)`)           |
| full   | `50%`  | Circles (dot indicators)             |
| pill   | `20px` | Pill-shaped tags                     |

### Rules
- Cards: `var(--rad)` (12px).
- Buttons: `4px`.
- Dialogs/modals: `8px`.
- Badges: `4px` to `6px` depending on size.
- **NEVER** use `5px` or `10px` radius — they're not in the scale.

---

## 5. Component Patterns

### 5.1 Buttons
```
/* Small action button */
padding: 4px 12px;
font-size: 11px;
font-weight: 700;
border-radius: 4px;
border: none;
cursor: pointer;

/* Variants */
Primary:   background: var(--accent); color: #fff;
Danger:    background: #dc2626; color: #fff;
Success:   background: var(--green); color: #fff;
Ghost:     background: rgba(255,255,255,.1); color: var(--text); border: 1px solid var(--text3);
```

### 5.2 Badges
```
/* Standard badge */
padding: 2px 8px;
border-radius: 5px;
font-size: 10px;
font-weight: 700;
text-transform: uppercase;

/* Status colors */
GOOD:    background: var(--gbg); color: var(--green);
OK:      background: var(--ybg); color: var(--yellow);
HIGH:    background: var(--rbg); color: var(--red);
NO SALE: background: var(--rbg); color: var(--red);
```

### 5.3 Inline Confirmation (Negative/Actions)
```
/* Container */
background: rgba(127,29,29,.3);
border: 2px solid #ef4444;
border-radius: 8px;
padding: 10px 12px;

/* Title */
font-size: 12px; font-weight: 800; color: #fca5a5;

/* Term tags */
display: inline-block;
background: rgba(0,0,0,.3);
padding: 2px 6px;
border-radius: 3px;
font-size: 10px;

/* MUST use DOM createElement, NOT inline onclick strings */
/* NEVER use insertAdjacentHTML with onclick handlers — use addEventListener */
```

### 5.4 Progress/Result Indicator (inline)
```
/* Processing state */
background: rgba(15,23,42,.9);
border: 2px solid var(--accent);
border-radius: 8px;
padding: 10px 14px;

/* Completed terms: strikethrough in green */
<span style="color:#22c55e;text-decoration:line-through">term</span>

/* Failed terms: red with X */
<span style="color:#ef4444">term ✗</span>

/* Result — change border color to green/yellow */
border-color: #22c55e (success) or #eab308 (partial);
/* Auto-fade after 3s with opacity transition */
```

### 5.5 Targeting/Keyword Section
```
/* Container */
padding: 5px 8px;
background: rgba(59,130,246,.06);
border-left: 3px solid #3b82f6;
border-radius: 4px;
margin-bottom: 6px;

/* Header */
font-size: 10px; font-weight: 700; color: #93c5fd;

/* Keyword tags — grouped by type */
font-size: 9px;
padding: 1px 4px;
border-radius: 3px;
background: rgba(30,41,59,.6);
border: 1px solid {type-color}33;
line-height: 1.4;

/* Type label prefix */
font-size: 8px; font-weight: 800; color: {type-color};
```

### 5.6 Toast Notifications
```
position: fixed; bottom: 30px; left: 50%; transform: translateX(-50%);
padding: 10px 18px;
border-radius: 8px;
font-size: 13px;
z-index: 10000;
animation: toastIn 0.3s;
/* Auto-remove after 2.5s */
```

### 5.7 Strategy Dropdown
```
font-size: 10px;
border-radius: 4px;
/* Color by strategy type: */
MANUAL:          color: #94a3b8; border-color: #475569;
AUTO_FOR_SALES:  color: #fb923c; border-color: #f97316;
LEGACY_FOR_SALES: color: #fbbf24; border-color: #a16207;
```

---

## 6. Interaction Rules

### Hover
- Buttons: darken background or change border color. Transition `.2s`.
- Table rows: background to `var(--bg3)`.
- Editable values: glow background `var(--glow)`.
- Links: underline or lighter color.

### Disabled
- `opacity: 0.5` + `pointer-events: none`.
- Dropdown: `disabled=true` + `opacity: 0.5`.

### Loading
- Show spinner (`.spinner` class) or `opacity: 0.5` on element.
- Processing text: use hourglass emoji + "Applying..." text.

### Success Feedback
- Toast with green left-border.
- Inline: green border + checkmark text.
- Strikethrough for negated/completed terms.
- Auto-fade after 3s.

### Error Feedback
- Toast with red left-border.
- Inline: keep element visible, revert to old value.
- Show specific error message from API.

---

## 7. Layout Rules

### Tables
- Headers: `sticky`, `10px`, `uppercase`, `700 weight`, `var(--text3)` color.
- Cells: `5px 7px` padding.
- Numeric columns: `text-align: right`, `font-variant-numeric: tabular-nums`.
- Sortable headers: cursor pointer, hover color to accent2.

### Cards (ASIN)
- Background: `var(--bg2)`.
- Border: `1px solid var(--border)`.
- Border-radius: `var(--rad)` (12px).
- Hover: border to `var(--border2)`.

### Flex Layouts
- Use `display: flex; align-items: center;` for horizontal layouts.
- Use `gap` instead of margins between flex children.
- Wrap: `flex-wrap: wrap` for badge/tag lists.

---

## 8. Code Rules

### DOM Creation (CRITICAL)
- **ALWAYS** use `document.createElement()` + `addEventListener` for interactive elements.
- **NEVER** use `insertAdjacentHTML` with inline `onclick` handlers.
- **NEVER** use triple-escaped quotes `\\\'` in HTML strings.
- For static display HTML: `insertAdjacentHTML` or `innerHTML` is fine.
- For buttons/links with actions: create with DOM API.

### API Response Handling
- Always check `res.ok` or `res.errors` before showing success.
- On failure: revert UI to previous state + show error message.
- On success: update in-memory data (META, etc.) + show confirmation.

### Vietnamese Text
- Use Vietnamese for user-facing messages when appropriate.
- Button text can use Vietnamese but keep it short (2-3 words max).
- Error messages: show both Vietnamese context and English API error.

---

## 9. Don'ts

| Don't | Do Instead |
|-------|------------|
| Invent new hex colors | Pick from palette above |
| Use `font-size: 15px` or `13px` (off-scale) | Use nearest scale value (14px or 12px) |
| Use `border-radius: 5px` or `10px` | Use 4px, 8px, or 12px |
| Use `padding: 18px` or `14px` | Use 16px or 12px |
| Put onclick in HTML strings | Use createElement + addEventListener |
| Show progress at bottom of page | Show inline near the action area |
| Use browser `confirm()` / `alert()` | Use inline confirmation with DOM API |
| Update cache without checking API response | Check response codes first |
| Hardcode `position:fixed;bottom:30px` for feedback | Use inline indicators near the trigger |
