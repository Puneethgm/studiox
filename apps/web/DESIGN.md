---
name: 1herosocial
description: Multi-studio lead/messaging command center — marketing site in Attio's own shipped SaaS visual grammar
colors:
  chrome-accent: "#0f172a"
  chrome-accent-hover: "#1e293b"
  near-white: "#ffffff"
  slate-ground-tint: "#f8fafc"
  ink: "#0f172a"
  ink-secondary: "#334155"
  body-text: "#475569"
  muted-text: "#94a3b8"
  hairline-border: "#e2e8f0"
  hairline-border-soft: "#f1f5f9"
  status-success: "#047857"
  status-success-soft: "#ecfdf5"
  status-info: "#1d4ed8"
  status-info-soft: "#eff6ff"
  status-warn: "#b45309"
  status-warn-soft: "#fffbeb"
  status-social-fuchsia: "#a21caf"
  status-social-fuchsia-soft: "#fdf4ff"
  status-booked-purple: "#7e22ce"
  status-booked-purple-soft: "#faf5ff"
  status-neutral-dark: "#0f172a"
typography:
  display:
    fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 5vw, 3.75rem)"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
  title:
    fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    letterSpacing: "0.04em"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  full: "9999px"
spacing:
  xs: "8px"
  sm: "10px"
  md: "16px"
  lg: "20px"
  section-y: "56px-80px"
components:
  button-primary:
    backgroundColor: "{colors.chrome-accent}"
    textColor: "{colors.near-white}"
    rounded: "{rounded.md}"
    padding: "12px 24px"
  button-primary-hover:
    backgroundColor: "{colors.chrome-accent-hover}"
  chip-status:
    textColor: "{colors.status-success}"
    rounded: "{rounded.md}"
    padding: "2px 8px"
  icon-tile:
    backgroundColor: "{colors.hairline-border-soft}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.md}"
    size: "40px"
---

# Design System: 1herosocial

## Overview

**Creative North Star: "The Operating Record"**

This marketing page reads as a SaaS product's own shipped UI, not a marketing page performing one. It is a deliberate pin of Attio's *actual public marketing site* (attio.com), which is itself almost entirely black/white/gray chrome — black text, black buttons, no colored accent anywhere in the nav, hero, or copy — with color appearing only inside the screenshot of Attio's own colorful in-app UI that the marketing page embeds. This page follows the same split: every piece of marketing chrome (nav, CTA buttons, headline, checkmarks, feature-grid icons/tags, footer links) is monochrome black/slate/white, while the two "live app" surfaces — the hero's "Studio Command Hub" window-chrome card and the unified "Real-Time Lead & AI Activity" panel — keep their full color (channel brand colors, status pills, the sparkline) because they represent the product's own colorful UI, exactly as Attio's hero embeds a colorful screenshot inside an otherwise monochrome page. The build refuses the saturated-gradient/glassmorphism hero that this same codebase's admin chrome (`globals.css`, a separate warm-paper/glass system — see Do's and Don'ts) uses elsewhere; the two are intentionally different worlds and this file documents only the one shipped at `src/app/(home)/page.tsx`.

Density is low-chrome and precise: borders and flat fills do the structural work, shadow is rationed to a handful of floating panels, and every status/channel distinction is carried by small color-coded pills rather than illustration or iconography size.

The page currently ships two content sections after the hero — live lead simulator and platform features — plus header and footer. An ROI-calculator section, a client-reviews/testimonial module (with a floating "Write a Review" trigger), a closing CTA band ("Supercharge Your Lead Pipeline"), a FAQ accordion, and an About/company block were all removed by explicit request; none of that content, state, or markup exists on this page. The live lead simulator's random generator was also fixed to stop producing back-to-back duplicate-looking entries (same name + same message landing twice in a row); it now re-rolls when that would happen.

The visible brand text was shortened from "1herosocial.ai" to "1herosocial" everywhere it appears on this page (nav wordmark, footer wordmark, copyright line); the actual domain, email address, and metadata elsewhere in the app are unchanged. The logo mark itself was enlarged (nav: `h-10 w-10` → `h-11 w-11` on `md:`; footer: `h-9 w-9` → `h-11 w-11`) so it reads clearly rather than as a small favicon-sized chip. The live lead simulator ("Real-Time Lead & AI Activity") was also restructured from a two-column split (separate text column + separate card column) into one unified bordered panel: heading, description, and stat row all live inside the same card as the lead list below, rather than as two visually distinct pieces side by side. All page containers carry a `2xl:max-w-[1800px]` step above the base `max-w-[1440px]`, verified with zero horizontal overflow at 375px through 3840px viewport widths, so very large/ultra-wide displays get a wider (but still readable, centered) content column instead of either stretching edge-to-edge or staying capped at a laptop-era width.

The sticky header's bottom hairline (`border-b`) and every major section-to-section hairline (`border-t` on the simulator section, the features section, and the footer) were removed by explicit request. The `bg-slate-50/60` tonal alternation between sections was then also removed by a follow-up explicit request: header, hero, simulator, and features are now all plain `bg-white`, identical to one another, with zero visual seam — no rule line and no background-color change anywhere between header/hero/simulator/features/footer. The only surfaces that read as distinct are the floating "window chrome" cards themselves (hero card, simulator panel, bento feature cards), which keep their own `border-slate-200` + `shadow-sm`; that is component-level framing, not a page-level section divider, and was explicitly kept. Internal dividers that structure content *inside* one section or card (the simulator panel's own internal rules between its description/stats/lead-list, the mobile nav drawer's rules, the footer's own rule above its copyright row) were also kept for the same reason. The hero's secondary "Watch Live Simulator" text-link CTA was removed; the hero now carries one single primary CTA ("View Pricing Plans").

The hero copy was rewritten into Attio's own "Welcome to ___." pattern by explicit request: the H1 is now a single line, "Welcome to effortless studio growth." (no second accent-colored line — the prior two-line "One Command Center. / Every Studio Location." structure was replaced, not just recolored), followed by a subheadline sentence mirroring Attio's "X is the platform that builds pipeline, advances deals, and grows accounts around the clock.": "1herosocial is the platform that centralizes leads, automates cross-channel replies, and grows every studio location around the clock."

The hero's right-side "Studio Command Hub" window-chrome card was removed by explicit request, and the hero layout changed from a 7/5 split (copy column + card column) to a single centered column (`max-w-3xl mx-auto text-center`) — headline, subheadline, one CTA, and the checkmark row are all centered, matching Attio's actual hero, which has no side-by-side app screenshot. The window-chrome card pattern itself (traffic-light dots, hairline header, slate-50 nested rows) still exists elsewhere — reused by the simulator panel and the platform-tabs panel — just not in the hero anymore.

A new section, "The AI system that never sleeps." (adapted from Attio's own section of the same name/pattern), was added directly after the hero and before the lead-simulator panel. It pairs a vertical tab list (3 tabs: Centralize Leads, Automate AI Replies, Track Conversions — state `activePlatformTab`, in `PLATFORM_TABS`) with a right-hand panel whose content swaps per tab: a "Leads Ready to Book" list (tab 0), an "AI Draft Reply" demo card (tab 1), and a decision-tree/workflow diagram showing "New Lead Captured → AI Scores Lead → Hot Lead?" branching True/False into "Book Trial Class" / "Add to Nurture Sequence" (tab 2). Per the project's craft-floor rule (no eyebrow/kicker above a heading, no exception for a pinned brief), this section's heading has no "Platform"-style eyebrow pill even though Attio's own reference screenshot has one above its equivalent heading — that pill was deliberately not carried over. The tab list itself is chrome (monochrome `border-l-2 border-slate-900` active indicator, `slate-400`/`slate-600` inactive/hover text, no color) per the Monochrome Chrome Rule; the right-hand panel is a live-app-demo surface like the hero card and lead-stream panel, so it keeps color (status/channel chips, the decision-tree's Trigger/Completed/True/False badges).

The decision-tree diagram (tab 2) is animated and laid out as a single top-to-bottom vertical flow at every breakpoint — never a horizontal row that would need to re-flow on mobile. Each node is a `w-fit` bordered box. The connector between nodes is the shared `FlowConnector` component (module-level, in `src/app/(home)/page.tsx`, takes a `delay` prop): a `w-[2px] h-7 bg-emerald-200` vertical line, `ml-6` (indented from the node's left edge, not centered under it), with a filled `emerald-500` dot at its top end, a hollow `emerald-400`-ringed dot at its bottom end, and a small animated `emerald-500` dot that travels top 0%→100% with fading opacity (`.animate-flow-dot-y` in `globals.css`, staggered `animationDelay` per connector) — this three-part (filled-dot / line / ring) connector styling pins the user's own Attio workflow-diagram screenshot (colored line, filled source dot, open destination ring). The True branch continues one step further than False: "Book Trial Class" → `FlowConnector` → "Synced to CRM" (added by explicit request, mirroring Attio's own CRM-routing branch step); "Add to Nurture Sequence" (False) is a terminal node with no further connector, matching the asymmetry in the reference. The True/False branch row renders as two boxes in a `flex flex-wrap` row that wraps to a vertical stack on narrow viewports; there is no responsive axis-switching logic (no "horizontal on desktop, vertical on mobile" variant) because an earlier horizontal-row version broke visually once boxes wrapped on mobile — the always-vertical version is the fix, not a draft.

**Key Characteristics:**
- Plain white grounds throughout (header, hero, simulator, features, footer are all `bg-white`, identical, with no tonal banding or gradient backdrop).
- Marketing chrome (nav, CTA buttons, headline, checkmarks, feature-grid icon tiles/tags, footer links) is monochrome: `slate-900`/`slate-800` for interactive black, `slate-600`/`slate-700` for secondary text — no blue, no saturated hue anywhere in the chrome.
- Color is reserved entirely for the two "live app" surfaces (hero window card, unified lead-simulator panel): channel brand colors (WhatsApp emerald, Facebook blue, Instagram fuchsia, TikTok neutral-dark) and status pills (success/info/warn/booked), mirroring how Attio's own marketing site keeps color inside its embedded app screenshot only.
- Thin 1px slate-200 hairline borders as the primary structuring device inside cards; shadow-sm is secondary and rationed.
- Compact 11–16px type scale, font-semibold/font-medium only; no font-black/extrabold/display serif.
- lucide-react line icons throughout; no emoji, no glyph icon fonts.

## Colors

Plain white grounds carry zero color in the marketing chrome; color exists only inside the two live-app-demo cards, as a small semantic set for channel/status pills.

### Primary (chrome)
- **Chrome Accent** (`#0f172a`, Tailwind `slate-900`): every primary CTA fill (nav "Get Started", hero "View Pricing Plans"), the hero headline's second line (no color — same `slate-900` as the first line), checkmark icons, the lead-stream heading icon. Hover deepens to `slate-800` (`#1e293b`). This is black, not a brand hue — there is no colored brand accent on this page's chrome anymore.
- **Chrome Neutral Tile** (`#f1f5f9`, `slate-100` bg / `#334155`, `slate-700` icon): the bento feature-grid icon tiles and tag chips (Location Mapping, Vector Embeddings, CRM Pipelines, Trial Invoicing, Autopay Schedules, etc.) — all neutral gray, no color, no border on the tag chips.

### Neutral
- **Near-White** (`#ffffff`): page ground, card fills, header/footer.
- **Slate Ground Tint** (`#f8fafc`, `slate-50`): no longer used for page-level section bands (header, hero, simulator, and features are all plain white). It survives only as a nested-element fill inside cards — channel rows in the hero card, the hero's sparkline background, and `hover:bg-slate-50` row states in the mobile nav drawer.
- **Ink** (`#0f172a`, `slate-900`): headings, primary labels, the largest numerals (stat footers).
- **Body Text** (`#475569`, `slate-600`): paragraph copy, secondary labels.
- **Muted Text** (`#94a3b8`, `slate-400`): timestamps, meta captions.
- **Hairline Border** (`#e2e8f0`, `slate-200`): the default 1px border on every card, section divider, input, and nav rule.
- **Hairline Border Soft** (`#f1f5f9`, `slate-100`): secondary internal dividers inside cards (e.g. window-chrome header rule) where a lighter separation is wanted than the card's own outer border.

### Semantic status/channel set (live-app-demo cards only)
- **Status Success** (emerald `#047857` text / `#ecfdf5` bg / `emerald-200` border): "Connected", "Member Sold", WhatsApp channel tile.
- **Status Info** (blue `#1d4ed8` text / `#eff6ff` bg / `blue-200` border): "New Lead", Facebook channel tile, the "Location A" badge, and the hero sparkline bars.
- **Status Warn** (amber `#b45309` text / `#fffbeb` bg / `amber-200` border): "AI Responding".
- **Status Booked Purple** (`#7e22ce` text / `#faf5ff` bg / `purple-200` border): "Trial Booked" — kept out of the blue family on purpose so it never reads as the same signal as "New Lead"/Facebook.
- **Status Social Fuchsia** (`#a21caf` text / `#fdf4ff` bg / `fuchsia-200` border): Instagram channel tile/chip.
- **Status Neutral Dark** (`slate-900` tile / `slate-100`+`slate-800` chip): TikTok channel, the one channel without a saturated hue.
- The "3.4x" and "99%" metric badges inside the lead-stream panel also keep their color (blue and emerald respectively) — they're live-demo metric highlights, not chrome.

### Named Rules
**The Monochrome Chrome Rule.** Every piece of marketing chrome — nav, CTA buttons, headline, checkmarks, feature-grid icon tiles/tags, footer links, hover states — is black/slate/white only. No saturated hue (blue, purple, fuchsia, emerald, amber) ever appears in chrome; those hues are reserved entirely for the two live-app-demo cards (the hero window card and the unified lead-stream panel), where they represent real channel/status identity, not brand color. A saturated color showing up on a button, a nav link, or a feature-grid icon tile is a violation of this rule, wherever it is on the page.

## Typography

**Body/Display Font:** Plus Jakarta Sans (with ui-sans-serif, system-ui fallback) — the project's global `font-sans`, not a marketing-only face.

**Character:** A single compact grotesque carries both display and body duty; weight (not size or face-switching) distinguishes hierarchy. Headings use `font-semibold`, never `font-bold`/`font-black`/`font-extrabold`, keeping even the largest hero line (`text-6xl`) feeling like dense product UI rather than a display headline.

### Hierarchy
- **Display** (600, `text-4xl` → `text-6xl` responsive / 1.08 line-height): hero H1 only, two lines, accent color on the second line.
- **Headline** (600, `text-2xl`/`text-3xl`, tight tracking): section H2s ("Real-Time Lead & AI Activity", "One Workspace. Unlimited Growth.").
- **Title** (600, 15–16px): card/feature H3s, panel headers (e.g. "Central Lead Stream").
- **Body** (400, 13–15px, relaxed leading): paragraph copy, card descriptions.
- **Label** (500–600, 10–13px, some uppercase + tracking-wide): chip text, meta captions, stat captions ("Monthly Conversions"), nav links.

Discrete sizes actually in use on this page span **10px, 10.5px, 11px, 12px, 13px, 15px, 16px**, plus the responsive display clamp (`text-4xl`→`text-6xl`) and the larger numeral step (`text-xl` in the hero stat footer). 13px and 16px are legitimate body/title steps (card descriptions, nav wordmark, feature-card titles) and are part of the documented ramp, not drift.

### Named Rules
**The Weight-Not-Face Rule.** Hierarchy is built from size + weight (semibold vs. medium) on one font, never a face switch or a heavier-than-semibold weight — the system has no `font-bold`/`font-black` anywhere on this page.

## Layout

Centered `max-w-[1440px] 2xl:max-w-[1800px]` container with `px-4 md:px-8` gutters on every section, nav, and footer. Sections alternate `bg-white` and `bg-slate-50/60` bands (no hard section borders beyond the shared `border-t border-slate-200` hairline) to create rhythm without color. The hero keeps a 12-column `7/5` split (copy column + window-chrome card); the live lead simulator is a single full-width panel, not a split column — its internal heading/description/stats/lead-list stack vertically inside one bordered card, with the lead rows themselves laid out as a `grid-cols-1 lg:grid-cols-2` grid inside that card. Section vertical rhythm is `py-14 md:py-20`; card internal padding is `p-4 sm:p-5` (compact) or `p-5 sm:p-6 md:p-8` (the simulator panel) or `p-5 sm:p-6` (bento cards). Grid/flex gaps run `gap-2.5`–`gap-5` for tight component groups and `gap-10`–`gap-12` between major columns.

Page section order: header → hero → "The AI system that never sleeps" tabbed platform section → live lead simulator (`#simulator`, single unified panel) → platform features (`#features`) → footer. There is no calculator, no reviews section, no closing CTA band, no FAQ, and no About/company section.

## Elevation & Depth

Flat by default; depth is conveyed mostly by the hairline border, not shadow. `shadow-sm` is reserved for the floating "window chrome" panel cards (hero card, simulator card) — never for the bento feature grid, which stays border-only even on hover. No colored, large, or multi-layer shadows exist anywhere on this page.

### Shadow Vocabulary
- **Panel** (`shadow-sm`, Tailwind default `0 1px 2px rgba(0,0,0,0.05)`): the one shadow role, applied only to self-contained floating cards.

### Named Rules
**The Border-Does-the-Work Rule.** A 1px `slate-200` border is the default way to separate a surface from its ground. Shadow is additive, used only where the card reads as a floating "window," and is always `shadow-sm` — never a larger or colored shadow.

## Shapes

Radius scale runs `rounded-md` (6px) → `rounded-lg` (8px) → `rounded-xl` (12px); nothing larger. `rounded-md` is the default for buttons, icon tiles, avatar squares, inputs, and small chips; `rounded-lg` is used for inner list rows (lead-stream cards); `rounded-xl` is reserved for the top-level floating panel cards. `rounded-full` appears only for dots (traffic-light, live-pulse indicator). No `rounded-2xl`/`3xl`+ radius appears on this page, even though the shared Tailwind config defines them for the admin app.

## Components

### Buttons
- **Shape:** `rounded-md` (6px).
- **Primary:** `bg-slate-900` / white text, `font-semibold`, 13–15px, padding scales from `px-3.5 py-2` (nav) to `px-6 py-3` (hero); hover lightens to `slate-800`. This is the only button variant on the page — no colored, outlined, or ghost/text-link CTA exists anymore (the hero's former "Watch Live Simulator" text link was removed).

### Chips / Badges
- **Style (live-app-demo cards only):** `bg-{color}-50` fill, `text-{color}-700` text, `border border-{color}-200`, `rounded-md`, 10–11px text, `font-semibold` for status chips / `font-medium` for tag chips.
- **Style (marketing chrome — bento feature-grid tags):** flat `bg-slate-100 text-slate-600`, no border, `rounded-md`, 11px `font-medium`. Never colored.
- **State:** color is the only state signal within the demo-card chips (no filled/outline toggle); uppercase + letter-spacing is reserved for the smallest (10px) meta-style tag chips, sentence case for 11–12px status chips.

### Cards / Containers ("window chrome")
- **Corner Style:** `rounded-xl` (12px).
- **Background:** white, with `bg-slate-50` used for nested rows inside the card (e.g. channel rows).
- **Shadow Strategy:** `shadow-sm` per Elevation & Depth; bento feature cards are the one exception and stay shadow-free.
- **Border:** `border border-slate-200`, with an internal `border-slate-100` hairline separating a card's header strip from its body. Hover state on bento cards and lead-stream rows darkens to `border-slate-300` (neutral, never colored).
- **Internal Padding:** `p-4 sm:p-5` (dense cards) or `p-5 sm:p-6` (bento cards).

### Navigation
- Sticky `bg-white` header with no border or shadow (removed by explicit request — see Overview). Links are 13px `font-medium` `slate-600`, hovering to `slate-900`; no underline or background on hover/active. Nav links: Lead Stream, Platform Features, Pricing Plans, About Us (the last routes to a separate `/about` page — it is not an in-page anchor, since this page's own About section was removed). Mobile collapses to a `Menu`/`X` lucide toggle opening a flush drawer with the same link styling plus `hover:bg-slate-50` row backgrounds.

## Do's and Don'ts

### Do:
- **Do** keep every piece of marketing chrome (buttons, nav, headline, checkmarks, feature-grid icons/tags, footer links) monochrome black/slate/white — no saturated hue (The Monochrome Chrome Rule).
- **Do** keep color confined to the hero window card and the unified lead-stream panel, where it represents real channel/status identity (The Monochrome Chrome Rule).
- **Do** use the 1px `slate-200` border as the default surface separator inside cards; add `shadow-sm` only on floating "window" panels, never on the flat bento grid (The Border-Does-the-Work Rule).
- **Do** build hierarchy from size + `font-semibold`/`font-medium` weight on Plus Jakarta Sans; never switch to a second display face (The Weight-Not-Face Rule).
- **Do** carry channel/status distinctions inside the two demo cards through the `bg-{color}-50 / text-{color}-700 / border-{color}-200` chip pattern rather than icon color or size changes; keep "Trial Booked" on purple, not blue.
- **Do** cap radius at `rounded-xl` (12px) for the largest panels; use `rounded-md`/`rounded-lg` for everything smaller.
- **Do** keep the lead-simulator's random generator re-rolling rather than letting the same name+message pair repeat on consecutive entries.

### Don't:
- **Don't** reintroduce saturated gradients, glassmorphism (`backdrop-blur`, translucent fills), decorative blur blobs, or dot-grid textures on this surface — the direction contract explicitly refuses the prior gradient/glass hero, and none of that appears in the shipped code.
- **Don't** use `font-black`/`font-extrabold`, a serif/display face, or any weight above `font-semibold` — none appears on this page.
- **Don't** use emoji or icon fonts for any UI glyph; this page uses `lucide-react` exclusively (plus hand-authored brand SVGs for social links).
- **Don't** apply a shadow heavier than `shadow-sm`, or a colored shadow, anywhere on this surface.
- **Don't** put any saturated color (blue, violet, purple, fuchsia, emerald, amber) on a CTA button, nav link, headline, checkmark, or feature-grid icon/tag — chrome is monochrome, full stop (The Monochrome Chrome Rule). Violet was removed in favor of blue, and blue itself was then removed from chrome in favor of black; don't reintroduce either as a chrome accent.
- **Don't** add a section-divider border or a `bg-slate-50`/tonal-band background to any top-level section (header/hero/simulator/features/footer) — all five are plain, identical `bg-white` with no line between them.
- **Don't** re-add the ROI/pipeline calculator, the client-reviews/testimonial module, the closing CTA band, the FAQ accordion, or the About/company section — all five were explicitly removed from this page.
