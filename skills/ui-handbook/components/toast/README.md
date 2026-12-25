# Toast

Short stacking messages that leave by themselves.

## API

| Call | What |
|---|---|
| `Toast.new({ parent, anchor?, max?, duration?, width?, height?, kinds?, font?, modalAttribute? })` | a stack (`ToastStack`) in `parent`; at the top, and at the bottom while a window is open (`ModalOpen`) so it never covers the window's tabs; on short phones it stays at the top, in the window's title bar, because the bottom holds the buy buttons. Put it in a gui above the windows |
| `toast:show(text, kind?, duration?)` | kinds: `info`, `good`, `bad`, `warn` (or your own keys in `kinds`) |
| `toast:clear()` / `destroy()` | — |

- The same text twice in a row refreshes the shown toast (and bumps it) instead of stacking a copy.
- More than `max` (default 3, at least 1): the oldest leaves first.
- Text is never set under 14 px. A message too long for one line at that size gets a two-line toast.
  Keep messages under about 70 characters: past that the end is cut off on a small landscape phone,
  and three long ones reach about halfway down it. Portrait is narrower: raise `width` there.
- Default place: top centre under the top bar (`anchor = "Top"`); `TopRight` / `TopLeft` for HUDs whose
  top centre is taken.

## Use cases

Reward ("+50 coins"), errors ("Not enough gems"), confirmations ("Saved"), state ("Inventory full",
"AFK on"), server notices.

## Rules

- Never in the bottom corners on phones (thumbstick, jump).
- Keep one toast stack per game, so messages don't overlap each other.
