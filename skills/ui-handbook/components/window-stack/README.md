# WindowStack

The one owner of every window: open, close, toggle, which is on top, "any window open", close all on
a game event, gamepad Back. Uses a sibling `Motion` for the pop when present.

**Use it for** every menu, shop, inventory, settings page, dialog, reward popup.

## API

| Call | What |
|---|---|
| `WindowStack.new(spec)` | a window; `spec = { name, root, panel?, modal?, exclusive?, closeOnEvent?, onOpen?, onClose? }` |
| `win:open()` / `close()` / `toggle()` / `isOpen()` | — |
| `WindowStack.adopt(name, isOpen, close, modal?)` | include a window another script controls; call `WindowStack.refresh()` after it toggles |
| `WindowStack.closeAll(except?)` | closes every open window with `closeOnEvent` (each in its own thread) |
| `WindowStack.closeAllWhenAttribute(inst, {attrs}, except?)` | closeAll when any attribute turns truthy (fires on the change only) |
| `WindowStack.hideWhileModal({objects})` | hides action buttons, bars (and the side menu on phones) while a window is open; shows only what it hid |
| `WindowStack.bindBackKey(extraKey?)` | gamepad B (and an extra key) closes the top window |
| `WindowStack.top()` / `get(name)` / `anyOpen()` / `onChanged(fn)` | — |
| `WindowStack.MODAL_ATTRIBUTE` | LocalPlayer attribute kept true while a modal window is open (`"ModalOpen"`) |

- `root`: a ScreenGui (Enabled) or a GuiObject (Visible). `panel`: what pops (give it no other UIScale).
- `exclusive` (default true): opening it closes the other exclusive windows. Set false for small
  popups that sit on top of a window (a confirm dialog).
- `closeOnEvent` (default true): false for a window that must survive a round start (a tutorial).

## Use cases

- Round / match start closes everything: the server sets `player:SetAttribute("InRound", true)`, the
  client calls `closeAllWhenAttribute(player, {"InRound"})`.
- Cutscene or death screen: `WindowStack.closeAll()` when it begins.
- Confirm dialog over the shop: `exclusive = false`, `closeOnEvent = true`.
- Hide the hotbar / joystick hints while any window is open: listen to the `ModalOpen` attribute.
- A decision popup closed by an event should close like its "No" (send the decline): do it in `onClose`
  or in the adopted `close`.

## Bugs it prevents

- Windows left open over gameplay; two windows stacked; HUD bars covering a window on phones.
