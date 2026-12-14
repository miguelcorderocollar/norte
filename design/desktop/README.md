# Norte on a desktop

The layout system for windows 1024px and wider (issue #105). Below 1024px nothing changes: the phone app is the same code it was.

It borrows from four apps. Linear: one sidebar, a dense list, a detail that follows the cursor. Things 3: calm, few lines, lots of air. Superhuman: every action has a key, and the key is shown where the action is. Height: filters that stay in the address.

## The frame

| Width | Sidebar | List | Detail |
| --- | --- | --- | --- |
| under 1024 | phone app, unchanged | | |
| 1024 to 1279 | icon rail, 56px | 360px | the rest (about 600px) |
| 1280 to 1535 | names and projects, 224px | 360px | the rest (about 700 to 850px) |
| 1536 and up | 224px | 416px | the rest |

- **Sidebar.** Search, then Home, Focus, Cards and Notes. Under them the projects. At the bottom: New note, Keyboard, Settings. In the rail each row is its icon, with the name in a tooltip.
- **Projects are a filter.** Click one and Cards shows that project. Click it again, or the cross by the title, to see everything. The word "Projects" opens the Projects page.
- **List pane.** A title, one row of tabs, then flat rows with a hairline between them. No boxes. Group labels stick to the top as you scroll.
- **Detail pane.** A thin bar with what you can do (each with its key in the tooltip), then the content at reading width.
- **Card and context side by side.** When the detail pane is at least 832px wide (a 1440px window), the card's facts and history move to a column on its right. Narrower, they sit under the card, as on the phone. It is a container query, so it follows the pane and not the window.
- **Surfaces.** The sidebar and the detail are `background`. The list is `card`. The selected row is `accent` with a `primary` bar. Same tokens as the phone (docs/brand.md), in light and dark.
- **No counts.** A dot says "something is waiting" or "new replies". Norte never shows a number going up.

## Keyboard

Keys never fire while you type, with a modifier held, or inside a dialog. `Esc` leaves a text box.

| Key | What it does |
| --- | --- |
| `J` / `K` (or the arrows) | Next and previous in the list. The detail follows. |
| `Enter` | Send the picked choice. In Notes: go to the composer. On a focused button, link or tab it does that control's own action. |
| `1` to `4` | Pick a choice. The number shows on each choice. |
| `1` / `2` on a task | Done, at once. Can't do opens a small note box under the buttons: Enter sends (the note is optional), Esc cancels. In the list, a task row's hover buttons do the same without opening it. |
| `E` | Write an answer (cursor in the reply box). |
| `S` | Snooze for a day. |
| `X` | Skip to the next card. |
| `/` | Search and commands. |
| `N` | New note. In a thread it goes to the composer; elsewhere it opens a quick note that Norte files. |
| `V` | Voice note: start recording. `V` again sends it. The mic button floats bottom right; while it records it is a small pill there, with no scrim, so the page stays usable. It sits above a thread's composer and under toasts. |
| `⌘K` | Search and commands. Works while you type. |
| `?` | The list of shortcuts. |

`2` then `Enter` answers a card and moves to the next one. That is the whole loop.

Shortcuts press the same buttons a click would (`data-kbd` on the choices and the send button), so there is one code path for answering.

## The pages

| Page | Desktop layout | State |
| --- | --- | --- |
| **Cards** | List on the left (tabs for Waiting, Tasks, Answered, Done, All; filters behind one button). The chosen card on the right. `/cards` opens the first card. After an answer the next card opens. | Built |
| **Card detail** | The phone's card, with its facts and history beside it when there is room. Snooze, previous and next in the bar. | Built |
| **Notes** | Threads on the left, grouped by project. The thread on the right, oldest note first, with the composer pinned at the bottom. Opens where something is new. | Built |
| **Focus** | No list: one card in the middle at reading width, as calm as on the phone. `X` skips, `S` snoozes until tomorrow (with an undo), `E` writes, `1` to `4` and `Enter` answer. | Built |
| **Home** | Two columns: the ways in on the left (what is blocking, then the doors), what has been happening on the right (tasks, replies, recently acted on). | Built |
| **Projects** | Projects on the left, the project (its cards, decisions, notes and settings) on the right. `/projects` opens the first one. | Built |
| **Settings** | Groups on the left (Notifications, Cards, Voice, Agents, Appearance and account, Stats), one group on the right. `/settings?section=voice` links to a group. | Built |
| **Stats** | A group in Settings (`/settings/stats`). The charts sit two across when the pane is wide enough. | Built |
| **Command palette** | `⌘K` or `/`: the search box also runs commands. Before you type it lists the pages and New note. Typing matches commands first (pages, each project's cards and page, theme, shortcuts), then search results. | Built |

The phone gets none of this: commands only show on a desktop-sized window, and each two-pane screen is its own chunk.

## How it is built

- `app/src/lib/use-desktop.ts`: one media query, `(min-width: 1024px)`.
- `app/src/components/desktop/`: `shell.tsx` (the frame), `panes.tsx` (list, rows, empty state), `cards.tsx`, `notes.tsx`, `projects.tsx`, `settings.tsx`, `keys.tsx` (shortcuts and the `?` overlay), `commands.ts` (the palette's list), `routes.tsx` (phone or desktop for a route).
- The same hooks as the phone: `useCards`, `useCard`, `useThreads`, `useThread`, `useCardActions`, `useFeedbackActions`. Every action is still optimistic.
- The same pieces: `CardView`, `CardContext`, `CardHistory`, `FeedbackItemView`, `StatusFilter`, `NewThread`, `VoiceInput`.
- The desktop screens are their own chunks. A phone never downloads them.

Screenshots are in `design/desktop/screenshots/`.
