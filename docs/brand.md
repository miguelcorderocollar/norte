# Norte brand

The source of truth for how Norte looks. Decided on 2026-12-13 (Norte cards #7 and #12, PR #23): the **Bearing** mark in the **Quarters** colours. Applying it to the app is issue #4.

Everything here is generated or measured by files in `design/brand/`. Change the tokens there first, then this page.

## Name

- **Norte.** In running text it has a capital N. The wordmark is lowercase: `norte`.
- It comes from the Spanish *perder el norte* (to lose your bearings). It is only a name: all copy is in English.
- PWA `name` and `short_name`: `Norte`.
- Line: "Agents get lost. This is the direction."

## Logo

The mark is one shape: a compass disc with a four-point sparkle cut out of it. The sparkle's north ray is long enough to break the rim. It says two things at once: AI (the sparkle) and north (the long ray).

The wordmark is `norte` in Overpass 900, converted to outlines.

| File | Use |
| --- | --- |
| `design/brand/logo-light.svg` | Mark and wordmark on light surfaces |
| `design/brand/logo-dark.svg` | Mark and wordmark on dark surfaces |
| `design/brand/mark-light.svg` | Mark alone, sea blue `#0B6A8C` |
| `design/brand/mark-dark.svg` | Mark alone, light blue `#66C7E8` |
| `design/brand/mark-maskable-source.svg` | Full-bleed ink tile with the mark inside the middle 60% (20% safe zone on every side) |
| `design/brand/icons/` | `favicon.svg`, `favicon.ico` (16, 32, 48), `favicon-16/32/48.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-192/512.png`, `apple-touch-icon.png` (180), `icon.svg` |
| `design/brand/social/` | `og.png` (1200 × 630), `social-square.png` (1080 × 1080) |

Rules:

- **Colours.** Sea blue on light, light blue on dark. One-colour versions: ink `#14191C`, white, or the surface's foreground. On a sea-blue fill the mark is white.
- **App icon.** Ink tile `#101416`, light-blue mark. The favicon is the bare mark and follows the browser's colour scheme.
- **Clear space.** Keep a quarter of the mark's width free on every side. In the lockup the gap between mark and wordmark is 22% of the mark's width.
- **Smallest sizes.** Mark: 16 px. Lockup: 20 px tall.
- **The cut is see-through.** Never fill it with another colour.
- Regenerate: `python3 design/brand/build-logo.py`, then `node design/prototypes/final/build.mjs`, then `node design/brand/export.mjs` (see the header of each file).

## Colour

Cool greys, ink and one blue. Light mode uses a deep sea blue; dark mode uses a light blue on near-black. Flat fills only.

Values live in `design/brand/tokens.mjs`. Token names match `app/src/index.css` (the shadcn set plus `brand`, `brand-foreground` and `brand-soft`).

| Token | Light | Dark |
| --- | --- | --- |
| `background` | `#F3F5F6` | `#101416` |
| `foreground` | `#14191C` | `#EDF2F4` |
| `card` | `#FFFFFF` | `#181D20` |
| `card-foreground` | `#14191C` | `#EDF2F4` |
| `popover` | `#FFFFFF` | `#1D2327` |
| `popover-foreground` | `#14191C` | `#EDF2F4` |
| `primary` | `#0B6A8C` | `#66C7E8` |
| `primary-foreground` | `#FFFFFF` | `#04222E` |
| `secondary` | `#E6EAEC` | `#232A2E` |
| `secondary-foreground` | `#14191C` | `#EDF2F4` |
| `muted` | `#E6EAEC` | `#232A2E` |
| `muted-foreground` | `#4F5C64` | `#9AA7AE` |
| `accent` | `#DCEFF6` | `#123442` |
| `accent-foreground` | `#084B64` | `#B6E6F6` |
| `destructive` | `#B5381F` | `#FF8E76` |
| `border` | `#DAE0E3` | `#2A3237` |
| `input` | `#7C8990` | `#6A7880` |
| `ring` | `#0B6A8C` | `#66C7E8` |
| `brand` | `#0B6A8C` | `#66C7E8` |
| `brand-foreground` | `#FFFFFF` | `#04222E` |
| `brand-soft` | `#DCEFF6` | `#123442` |
| `urgent` | `#9A5800` | `#F2B33D` |
| `urgent-soft` | `#FFF4DE` | `#2A2211` |
| `chart-1` | `#0B6A8C` | `#66C7E8` |
| `chart-2` | `#2A8FB5` | `#2F93B8` |
| `chart-3` | `#3D5A80` | `#9DB4E0` |
| `chart-4` | `#5B8291` | `#7BA7B5` |
| `chart-5` | `#14191C` | `#EDF2F4` |
| `sidebar` | `#FFFFFF` | `#181D20` |
| `sidebar-foreground` | `#14191C` | `#EDF2F4` |
| `sidebar-primary` | `#0B6A8C` | `#66C7E8` |
| `sidebar-primary-foreground` | `#FFFFFF` | `#04222E` |
| `sidebar-accent` | `#DCEFF6` | `#123442` |
| `sidebar-accent-foreground` | `#084B64` | `#B6E6F6` |
| `sidebar-border` | `#DAE0E3` | `#2A3237` |
| `sidebar-ring` | `#0B6A8C` | `#66C7E8` |

How to use them:

- **`primary` / `brand`**: the mark, the main button, the active tab pill, the agent's pick, links and focus rings. One main button per screen.
- **`accent` / `brand-soft`**: a selected or highlighted row, a soft status chip.
- **`destructive`**: what is holding work up, errors, and the Decline button. Nothing else is red.
- **`state-open`, `state-merged`, `state-closed`**: the icon and state word on PR and issue link chips (green, violet, rose). A draft PR is `muted-foreground`; no known state stays neutral. They sit apart from `destructive`: a closed PR is not holding anything up.
- **`urgent` / `urgent-soft`**: High priority only (#253): the "High" word and arrow, the amber bar on a High row, the High group's name, and the High chip on the card screen. Blocking stays `destructive` and wins when a card is both.
- **`secondary` / `muted`**: quiet fills: secondary buttons, segmented controls, avatars, neutral chips.
- **`border`**: hairlines: dividers and the edge of cards and lists. Decorative.
- **`input`**: the outline of anything you type in or toggle: fields, checkboxes, the switch's off track. It passes 3:1.
- **`ring`**: the focus ring, 3 px, on every focusable thing.

### Contrast

Measured by `node design/brand/contrast.mjs` (WCAG 2.x). Text pairs need 4.5:1; outlines you need to see to use a control need 3:1. The script exits with an error if any pair fails.

#### Light

| Pair | Colours | Ratio | Min | Result | Use |
| --- | --- | --- | --- | --- | --- |
| foreground on background | `#14191C` on `#F3F5F6` | 16.20:1 | 4.5:1 | pass | body text |
| card-foreground on card | `#14191C` on `#FFFFFF` | 17.71:1 | 4.5:1 | pass | text on cards |
| popover-foreground on popover | `#14191C` on `#FFFFFF` | 17.71:1 | 4.5:1 | pass | text in menus and sheets |
| primary-foreground on primary | `#FFFFFF` on `#0B6A8C` | 6.08:1 | 4.5:1 | pass | main button label |
| secondary-foreground on secondary | `#14191C` on `#E6EAEC` | 14.63:1 | 4.5:1 | pass | secondary button label |
| muted-foreground on background | `#4F5C64` on `#F3F5F6` | 6.30:1 | 4.5:1 | pass | secondary text on the page |
| muted-foreground on card | `#4F5C64` on `#FFFFFF` | 6.89:1 | 4.5:1 | pass | secondary text on cards |
| muted-foreground on muted | `#4F5C64` on `#E6EAEC` | 5.69:1 | 4.5:1 | pass | secondary text on muted fills |
| accent-foreground on accent | `#084B64` on `#DCEFF6` | 8.05:1 | 4.5:1 | pass | selected or hovered item text |
| destructive on background | `#B5381F` on `#F3F5F6` | 5.41:1 | 4.5:1 | pass | holding-up and error text on the page |
| destructive on card | `#B5381F` on `#FFFFFF` | 5.92:1 | 4.5:1 | pass | holding-up and error text on cards |
| primary-foreground on destructive | `#FFFFFF` on `#B5381F` | 5.92:1 | 4.5:1 | pass | label on a destructive button |
| brand on background | `#0B6A8C` on `#F3F5F6` | 5.56:1 | 4.5:1 | pass | brand text and links on the page |
| brand on card | `#0B6A8C` on `#FFFFFF` | 6.08:1 | 4.5:1 | pass | brand text and links on cards (agent's pick) |
| brand-foreground on brand | `#FFFFFF` on `#0B6A8C` | 6.08:1 | 4.5:1 | pass | text on brand fills |
| accent-foreground on brand-soft | `#084B64` on `#DCEFF6` | 8.05:1 | 4.5:1 | pass | text on soft brand fills |
| urgent on background | `#9A5800` on `#F3F5F6` | 5.09:1 | 4.5:1 | pass | High priority label on the page |
| urgent on card | `#9A5800` on `#FFFFFF` | 5.57:1 | 4.5:1 | pass | High priority label and bar on cards |
| urgent on urgent-soft | `#9A5800` on `#FFF4DE` | 5.11:1 | 4.5:1 | pass | High priority label on its soft fill |
| sidebar-foreground on sidebar | `#14191C` on `#FFFFFF` | 17.71:1 | 4.5:1 | pass | sidebar text |
| sidebar-primary-foreground on sidebar-primary | `#FFFFFF` on `#0B6A8C` | 6.08:1 | 4.5:1 | pass | sidebar active item |
| sidebar-accent-foreground on sidebar-accent | `#084B64` on `#DCEFF6` | 8.05:1 | 4.5:1 | pass | sidebar hovered item |
| ring on background | `#0B6A8C` on `#F3F5F6` | 5.56:1 | 3:1 | pass | focus ring on the page |
| ring on card | `#0B6A8C` on `#FFFFFF` | 6.08:1 | 3:1 | pass | focus ring on cards |
| sidebar-ring on sidebar | `#0B6A8C` on `#FFFFFF` | 6.08:1 | 3:1 | pass | focus ring in the sidebar |
| input on background | `#7C8990` on `#F3F5F6` | 3.29:1 | 3:1 | pass | field, checkbox and switch outline on the page |
| input on card | `#7C8990` on `#FFFFFF` | 3.60:1 | 3:1 | pass | field, checkbox and switch outline on cards |
| primary on background | `#0B6A8C` on `#F3F5F6` | 5.56:1 | 3:1 | pass | active tab pill, switch on |
| primary on card | `#0B6A8C` on `#FFFFFF` | 6.08:1 | 3:1 | pass | selected choice outline |
| chart-1 on card | `#0B6A8C` on `#FFFFFF` | 6.08:1 | 3:1 | pass | chart series 1 |
| chart-2 on card | `#2A8FB5` on `#FFFFFF` | 3.69:1 | 3:1 | pass | chart series 2 |
| chart-3 on card | `#3D5A80` on `#FFFFFF` | 7.06:1 | 3:1 | pass | chart series 3 |
| chart-4 on card | `#5B8291` on `#FFFFFF` | 4.16:1 | 3:1 | pass | chart series 4 |
| chart-5 on card | `#14191C` on `#FFFFFF` | 17.71:1 | 3:1 | pass | chart series 5 |
| border on background | `#DAE0E3` on `#F3F5F6` | 1.22:1 | none | n/a | divider and card edge (decorative) |
| sidebar-border on sidebar | `#DAE0E3` on `#FFFFFF` | 1.33:1 | none | n/a | sidebar divider (decorative) |

#### Dark

| Pair | Colours | Ratio | Min | Result | Use |
| --- | --- | --- | --- | --- | --- |
| foreground on background | `#EDF2F4` on `#101416` | 16.41:1 | 4.5:1 | pass | body text |
| card-foreground on card | `#EDF2F4` on `#181D20` | 15.06:1 | 4.5:1 | pass | text on cards |
| popover-foreground on popover | `#EDF2F4` on `#1D2327` | 14.08:1 | 4.5:1 | pass | text in menus and sheets |
| primary-foreground on primary | `#04222E` on `#66C7E8` | 8.56:1 | 4.5:1 | pass | main button label |
| secondary-foreground on secondary | `#EDF2F4` on `#232A2E` | 12.90:1 | 4.5:1 | pass | secondary button label |
| muted-foreground on background | `#9AA7AE` on `#101416` | 7.51:1 | 4.5:1 | pass | secondary text on the page |
| muted-foreground on card | `#9AA7AE` on `#181D20` | 6.89:1 | 4.5:1 | pass | secondary text on cards |
| muted-foreground on muted | `#9AA7AE` on `#232A2E` | 5.90:1 | 4.5:1 | pass | secondary text on muted fills |
| accent-foreground on accent | `#B6E6F6` on `#123442` | 9.80:1 | 4.5:1 | pass | selected or hovered item text |
| destructive on background | `#FF8E76` on `#101416` | 8.28:1 | 4.5:1 | pass | holding-up and error text on the page |
| destructive on card | `#FF8E76` on `#181D20` | 7.59:1 | 4.5:1 | pass | holding-up and error text on cards |
| primary-foreground on destructive | `#04222E` on `#FF8E76` | 7.37:1 | 4.5:1 | pass | label on a destructive button |
| brand on background | `#66C7E8` on `#101416` | 9.61:1 | 4.5:1 | pass | brand text and links on the page |
| brand on card | `#66C7E8` on `#181D20` | 8.82:1 | 4.5:1 | pass | brand text and links on cards (agent's pick) |
| brand-foreground on brand | `#04222E` on `#66C7E8` | 8.56:1 | 4.5:1 | pass | text on brand fills |
| accent-foreground on brand-soft | `#B6E6F6` on `#123442` | 9.80:1 | 4.5:1 | pass | text on soft brand fills |
| urgent on background | `#F2B33D` on `#101416` | 9.96:1 | 4.5:1 | pass | High priority label on the page |
| urgent on card | `#F2B33D` on `#181D20` | 9.14:1 | 4.5:1 | pass | High priority label and bar on cards |
| urgent on urgent-soft | `#F2B33D` on `#2A2211` | 8.46:1 | 4.5:1 | pass | High priority label on its soft fill |
| sidebar-foreground on sidebar | `#EDF2F4` on `#181D20` | 15.06:1 | 4.5:1 | pass | sidebar text |
| sidebar-primary-foreground on sidebar-primary | `#04222E` on `#66C7E8` | 8.56:1 | 4.5:1 | pass | sidebar active item |
| sidebar-accent-foreground on sidebar-accent | `#B6E6F6` on `#123442` | 9.80:1 | 4.5:1 | pass | sidebar hovered item |
| ring on background | `#66C7E8` on `#101416` | 9.61:1 | 3:1 | pass | focus ring on the page |
| ring on card | `#66C7E8` on `#181D20` | 8.82:1 | 3:1 | pass | focus ring on cards |
| sidebar-ring on sidebar | `#66C7E8` on `#181D20` | 8.82:1 | 3:1 | pass | focus ring in the sidebar |
| input on background | `#6A7880` on `#101416` | 4.07:1 | 3:1 | pass | field, checkbox and switch outline on the page |
| input on card | `#6A7880` on `#181D20` | 3.73:1 | 3:1 | pass | field, checkbox and switch outline on cards |
| primary on background | `#66C7E8` on `#101416` | 9.61:1 | 3:1 | pass | active tab pill, switch on |
| primary on card | `#66C7E8` on `#181D20` | 8.82:1 | 3:1 | pass | selected choice outline |
| chart-1 on card | `#66C7E8` on `#181D20` | 8.82:1 | 3:1 | pass | chart series 1 |
| chart-2 on card | `#2F93B8` on `#181D20` | 4.85:1 | 3:1 | pass | chart series 2 |
| chart-3 on card | `#9DB4E0` on `#181D20` | 8.13:1 | 3:1 | pass | chart series 3 |
| chart-4 on card | `#7BA7B5` on `#181D20` | 6.51:1 | 3:1 | pass | chart series 4 |
| chart-5 on card | `#EDF2F4` on `#181D20` | 15.06:1 | 3:1 | pass | chart series 5 |
| border on background | `#2A3237` on `#101416` | 1.42:1 | none | n/a | divider and card edge (decorative) |
| sidebar-border on sidebar | `#2A3237` on `#181D20` | 1.30:1 | none | n/a | sidebar divider (decorative) |


All pairs with a minimum pass. `border` has no minimum: see Open items.

## Type

| Role | Family | Weight | Size on phone |
| --- | --- | --- | --- |
| Screen titles and questions | Overpass | 800 | 28 to 32 px, tracking -0.025em, line height 1.1 |
| Block titles | Overpass | 800 | 20 to 21 px |
| Buttons, labels, row titles | Overpass | 700 | 16 to 16.5 px |
| Body | Overpass | 400 (600 for choices) | 16 to 17 px, line height 1.5 |
| Secondary text | Overpass | 400 | 14 to 14.5 px |
| Code, PR numbers, hashes | Overpass Mono | 500 | 0.92em |

- **Fallbacks:** `"Overpass", system-ui, sans-serif` and `"Overpass Mono", ui-monospace, monospace`.
- **Licence:** both are SIL Open Font Licence 1.1. Self-host them (`@fontsource-variable/overpass`, `@fontsource-variable/overpass-mono`; the prototype copies are in `design/prototypes/fonts/`).
- Sentence case everywhere. No all-caps labels. Numbers that line up use `tabular-nums`.

## Radius

`--radius: 0.5rem` (8 px).

- 8 px: buttons, fields, choices, dropdowns.
- 6 px: badges and the segments inside a segmented control.
- 10 px: the active pill in the bottom bar.
- 12 px: blocks, lists, toasts.
- 16 px: the top corners of sheets.
- Fully round: dots and the switch only.

**Elevation.** Flat. Surfaces are told apart by fill and a hairline. One soft shadow (`0 8px 24px -12px rgb(0 0 0 / 0.35)`) only under things that float: toasts, menus, sheets.

**Motion.** 150 ms ease-out for presses and colour changes; 250 ms for sheets. Nothing moves unless you touched something or something new arrived. Honour `prefers-reduced-motion`.

How it's built (#86):

- **Curves.** `ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)`) for things entering or leaving, `ease-drawer` for sheets. Never `ease-in`. Tokens live in `app/src/index.css`; `app/src/lib/motion.ts` mirrors them for `element.animate()`.
- **Budgets.** Actions 150 to 200 ms, exits shorter than entrances. Sheets 250 ms in, 200 ms out. Toasts 400 ms.
- **Lists.** Wrap a list in `FlipList` (`app/src/components/flip-list.tsx`): new rows fade in, rows that leave fade out of the flow, and the rest slide into place. The screen still changes at once.
- **Keys don't animate.** Every shortcut (J, K, X, the number keys, N, ?, Enter, the go-to keys like G then C, and the rest of the `?` list) changes the screen instantly; the same change by tap animates.
- **Spring.** `ease-spring` (`cubic-bezier(0.3, 1.2, 0.5, 1)`) overshoots a little and settles. Only for a thing that travels to where you tapped: the bottom bar's pill.
- **Reduced motion.** Settings → Motion (system, reduced, full) sets `<html data-motion>`. Reduced fades instead of sliding or scaling. `motion-safe:` follows it.

## Layout rules for the app

These came from Miguel's feedback on rounds 2 and 3 and are part of the brand.

- **One thing per screen.** One main block, one main button.
- **Little by little.** Extra detail opens on tap ("More context"). Rare actions (Not now, Ask for more, Decline) sit in a sheet behind the three dots.
- **Bottom bar:** icons only, no labels, in five equal slots so no icon moves. The active icon sits in a wider pill (72 × 44 px, 10 px corners) filled with `primary`. Other icons are `muted-foreground`. On a tap the pill slides to the new tab (280 ms, `ease-spring`, transform only) and the icon gives a small pop; the page itself changes at once (#203).
- **Lists:** a title and one line under it. No icon tile per row.
- **Switch:** a 40 × 24 px track with a 20 px thumb. Off track is `input`, on track is `primary`.
- **Icons** only where they speed up reading: the bottom bar, the mic, project tiles.
- **Page tops are tight.** `PageHeader` adds no space under itself: the back link sits right on the title, and the page's own gap (16px) is the only space before the content. Small facts that belong to the title (counts, a repository link) go inside the header.
- **On a phone the heading lives in the top bar** (#165). The bar shows the mark, the page's heading, the page's one action and search; a page with a way back gets a back arrow before the heading. The page doesn't repeat the heading below. Home has no heading, so its bar keeps the wordmark. Pages get this by using `PageHeader`.
- **Keys (desktop).** Every main action has a key, and `?` lists them by screen (`app/src/components/desktop/keys.tsx`). Keys show quietly next to the action (a `Kbd` in a tooltip, a menu row or at the end of a button), only from 1024px. A new action gets a key, a line in the `?` list and a hint. Keys never fire while typing.
- **No filler words.** No greetings, no page subtitles, no text that explains what is already on screen. Keep a line only if it changes what Miguel does next (what a setting does, where his audio goes, what happens if he doesn't answer).

## Principles

How the app should feel. The layout rules above are the specifics; these are the reasons.

- **Frictionless.** The fewest taps from opening the app to done. No confirmation for what can be undone, no form where one field will do.
- **Optimistic.** Every action shows its result at once and syncs behind the scenes. Failure rolls back and says why (see AGENTS.md, "Fast, always").
- **Subtle animation.** Motion confirms a touch (a card leaving, a count settling) and is gone in a quarter of a second. Never decoration.
- **Jump to the next thing.** After an answer, show the next card, not a list to pick from. After the last one, rest.
- **Show, don't explain.** If the screen can show it, don't write it. A line of text must change what Miguel does next.
- **Numbers and progress over sentences.** A count or a state is an icon chip (an icon and a number), never words in a sentence (Miguel's note 86, #204). Bars beat paragraphs. They only describe: no streaks, no targets, no count that rewards going up.
- **Only what Miguel acts on.** Don't show agent-side state he can't do anything about (whether agents have read his latest, sync or queue state). New replies for him show; what agents have seen doesn't.

## Do / Don't

**Do**

- Use flat fills and 1 px hairlines.
- Show one main thing per screen and one main button.
- Put extra detail and rare actions one tap away.
- Use blue for the mark, the main button and where you are.
- Use red only for what is holding work up, and for errors.
- Show counts and states as icon chips: an icon and a number, no words, left out when zero (`CountChip`, `app/src/components/count-chip.tsx`). Open is an empty circle on `secondary`, in progress a half circle on `accent`, done a check with no fill, new replies a bubble on `brand`. The words go in the chip's label, for screen readers and hover. Where there is no chip yet, small quiet numbers (`3 cards · 1 task`). Words like "a few waiting" are gone from lists and tiles (Miguel's notes 58 and 70, #165); only the call screen's spoken-style line still uses them.
- Show the agent's pick with the robot icon in `brand`, never the words "Agent's pick" (Miguel, #210): on the choice, on the card's main button and on the swipe in lists (`AgentPick`, `app/src/components/agent-pick.tsx`). The words stay as the label for screen readers and the hover title. The robot also stands for an agent elsewhere (a pickup note, a reply).
- Show the latest update in lists as a compact figure: `now`, `12m`, `2h`, `1d`, `3w` (`agoShort`). In note thread rows it sits after a history clock (`Updated`).
- Write in plain, short sentences.

**Don't**

- No gradients, glass or blur.
- No coloured strips or accent borders on cards.
- No green, yellow, orange, pink or purple.
- No fully rounded buttons or cards.
- No labels under the bottom bar icons.
- No sentences of counts (`26 items · 22 done · 1 in progress`) and no lines about what agents have or haven't read.
- Don't redraw, stretch, recolour or outline the mark, and don't fill its cut.
- Don't add a second accent colour.

## Open items

- **`border` is below 3:1 on purpose** (1.22:1 light, 1.42:1 dark). Issue #2 asked for border and ring at 3:1. `ring` and `input` pass. A 3:1 `border` would draw a heavy grid around every card and row, which is the opposite of the calm look Miguel picked. So `border` stays a decorative hairline, and anything you must see to use a control takes `input`. If Miguel wants heavier borders, change one value in `tokens.mjs`.
- **App icon tile.** Ink with a light-blue mark was chosen over a sea-blue tile with a white mark. It is one line in `export.mjs` to swap.
- **Status colours.** There is no success green or warning yellow. Done and neutral states use `secondary`; in-progress uses `brand-soft`. Revisit if a screen needs more states.
- **Charts and project accents** stay in the blue family: sea blue, sky, steel blue, blue-grey and ink (`chart-1` to `chart-5`).
- **Trademark and domain** checks are not done.
- Applying all of this to the app is issue #4.

## Phone layout notes

- **Home** (#165), top to bottom: what's blocking, two buttons (Something quick, and Talk it through, the call, as the main button), small project tiles, then tasks and replies, then the latest cards. No timeline of what agents picked up, and no links that only repeat the nav.
- **Home projects** are small tiles, two to a row on a phone (three on a wide pane): the project's icon, its name and the number of decisions waiting.
- **Projects** rows show the image, the name, the latest update (`2h`) and counts: cards, tasks, open notes. The project page shows no description.
- **Cards rows swipe** (#177, Norte card #79). Left a little shows Snooze and opens the choices; all the way snoozes for a day. Right all the way goes with the agent's pick, with Undo on the toast for 5 seconds; with no pick it opens the card. Task rows: right is Done, left is snooze. The tabs change by tap only. Touch only (`SwipeRow`, `app/src/components/swipe-row.tsx`).
- **Card rows are one height** (#186, Miguel's note 76). The title is two lines at most, with an ellipsis, and the quiet line under it always takes its height, even when empty. No age on the row (note 59). The same on Home, project pages, the Tasks tab and the desktop list.
- **A selected chip is filled** (#186, note 74). A pressed `Toggle` takes the `primary` fill everywhere (filters, Settings, priority). The Filters button shows its count in a `primary` badge while filters are on.
- **Haptics** (#186, note 75). `haptic(kind)` in `app/src/lib/haptics.ts`: one pulse of 10 to 18 ms when a swipe crosses a threshold, on an answer, a snooze and a task done. Android only (`navigator.vibrate`); it does nothing on iOS. Settings → Haptics turns it off, and the switch shows only where the phone can vibrate.
- **Settings** starts with your profile row (picture, name, email, role), then a short list of sections in groups; the admin's sections sit last under a quiet "Admin" heading (#192). Each opens `/settings/<section>` with a back button; desktop lists the same sections on the left, Profile first.
- **Welcome tour** (#200, Miguel's note 83). Five steps: Norte, cards, notes, projects, connecting an agent. A bottom sheet on a phone, a centred dialog from 768px, both 576px tall on every step: the steps sit side by side in a strip that scrolls sideways, so a step can't change the height. Swipe, the dots, Back and Next, or the arrow keys. It opens once per person (`welcomeSeen` in their settings, on the server) and again from Settings → Welcome tour (`app/src/components/welcome.tsx`).
- **Sheets with a text box sit above the keyboard.** On iOS Safari and Android Chrome (108+) the keyboard shrinks only the *visual* viewport, so `fixed; bottom: 0` ends up behind it. `useKeyboardInset` (`app/src/lib/use-keyboard-inset.ts`) reads `visualViewport` and the typed note (`TypedNoteDialog`) anchors to its bottom edge below 1024px. We don't use `interactive-widget=resizes-content`: iOS ignores it and on Android it would resize the whole layout and lift the tab bar. Checked by faking a 330px keyboard in a desktop browser (sheet bottom landed on the visual viewport's bottom); not yet on a real phone.
