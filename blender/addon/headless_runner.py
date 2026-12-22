"""Runs the Gaxia RBX Tools add-on in a Blender without a window.

Started by blender/lib/headless.mjs:
    blender --background --factory-startup --python headless_runner.py -- --addon GaxiaRbxTools_Blender.py --scene windowless.blend

Background mode runs no timers, so this loop runs the add-on's commands. It ends when
stdin does: the server that started it closes it, or died. The scene lives in --scene:
saved after each command that changed it, opened again at the next start and after a
command that failed.
"""
import contextlib
import glob
import importlib.util
import os
import sys
import threading
import time

import bpy

LAST_GOOD = "The scene is as the last good command left it."
LAST_SAVED = "The scene is as the last command that could be saved left it: the changes after that one are lost."
LOST = "The last good scene can't be opened again. The scene is empty now."
# In the add-on's READ_ONLY (no undo step), but they change the scene.
ALSO_CHANGE = {("blender_scene", "undo"), ("blender_view", "dummy")}


def _move(src, dst):
    for wait in (0.05, 0.1, 0.2, 0.4, None):
        try:
            os.replace(src, dst)
            return
        except PermissionError:  # a virus scanner or indexer may have it open for a moment
            if wait is None:
                raise
            time.sleep(wait)


class SceneKeeper:
    """Runs the add-on's commands and keeps the last good scene in `path`.
    Results never show the path: they also go to cloud sessions."""

    def __init__(self, addon, path, ended):
        self.addon = addon
        self.path = path
        self.stem = os.path.splitext(path)[0]
        self.ended = ended  # set once this Blender must end: the file is the next one's then
        self.scene = None  # how the scene began: "restored" | "empty" | "unreadable"
        self.tell = False  # the next result says so
        self.kept = False  # the file holds the last good scene
        self.unsaved = False  # good changes after it aren't in the file
        self.bad = False  # the file didn't open and is still in its place

    def start(self):
        with contextlib.suppress(OSError):  # each save says so when it can't write there
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
        for left in glob.glob(glob.escape(self.stem) + ".saving-*"):  # by a Blender that was killed
            with contextlib.suppress(OSError):
                os.remove(left)
        self._begin(self._load())

    def run(self, ctype, payload):
        """dispatch, then the save or the way back."""
        result = self.addon.dispatch(ctype, payload)
        if ctype == "__info":
            result["scene"] = self.scene
            return result
        action = None if ctype == "blender_python" else payload.get("action")
        if ctype != "blender_python" and action not in self.addon.HANDLERS.get(ctype, {}):
            return result  # an unknown command
        if (ctype, action) not in self.addon.READ_ONLY or (ctype, action) in ALSO_CHANGE:
            if action == "undo" and not result["undone"]:
                result["error"] = ("Nothing to undo: without a window, Blender's undo history starts again each time "
                                   "the saved scene is opened (when Blender starts, and after a command that failed).")
            elif "error" in result or result.get("ok") is False:
                self._go_back(result)
            else:
                self._keep(result)
        if self.tell:
            self.tell = False
            result["scene"] = self.scene
        return result

    def _begin(self, scene):
        self.scene = scene
        self.tell = True
        self.kept = scene == "restored"

    def _load(self):
        """Open the last good scene, else an empty one with the dummy. Returns which."""
        self.unsaved = False
        scene = "empty"
        if os.path.exists(self.path) and not self.bad:
            if self._open():
                scene = "restored"
            else:
                scene = "unreadable"
                self.bad = True
                with contextlib.suppress(OSError):  # _save tries again before it writes
                    self._set_aside()
        if scene != "restored":
            bpy.ops.wm.read_factory_settings(use_empty=True)
            self.addon.view_dummy({"show": True})
        bpy.ops.ed.undo_push(message="MCP scene opened")  # so that undo can take back the first command
        return scene

    def _open(self):
        """False when the file doesn't open. One that takes Blender down with it never gets
        that far: the marker counts the tries that didn't come back, and two are enough."""
        marker = self.stem + ".opening"
        tries = 0
        with contextlib.suppress(OSError):
            tries = os.path.getsize(marker)
        try:
            if tries >= 2:
                return False
            with contextlib.suppress(OSError), open(marker, "a") as f:
                f.write("x")
            bpy.ops.wm.open_mainfile(filepath=self.path, load_ui=False, use_scripts=False)
            return True
        except RuntimeError as e:
            print(f"[Gaxia RBX Tools Blender] scene not opened: {e}")
            return False
        finally:
            with contextlib.suppress(OSError):
                os.remove(marker)

    def _set_aside(self):
        _move(self.path, self.stem + ".bad.blend")
        self.bad = False

    def _save(self):
        """Write a file beside the last good one, then put it in its place."""
        if self.bad:
            self._set_aside()
        for image in bpy.data.images:  # pixels painted or baked here are in no file yet
            if image.is_dirty and image.source in {"GENERATED", "FILE"}:
                with contextlib.suppress(RuntimeError):
                    image.pack()
        temp = f"{self.stem}.saving-{os.getpid()}.blend"
        try:
            bpy.ops.wm.save_as_mainfile(filepath=temp, copy=True)
            if self.ended.is_set():
                raise RuntimeError("Blender is quitting")
            _move(temp, self.path)
        finally:
            with contextlib.suppress(OSError):
                os.remove(temp)

    def _keep(self, result):
        try:
            self._save()
            self.kept = True
            self.unsaved = False
        except (OSError, RuntimeError) as e:
            self.unsaved = True
            print(f"[Gaxia RBX Tools Blender] scene not saved: {e}")
            # Blender's own text names the file; the reason comes last.
            why = e.strerror if isinstance(e, OSError) else str(e).strip().rsplit(": ", 1)[-1]
            if not why or os.path.dirname(self.path) in why:
                why = "Blender couldn't write the file"
            warning = (f"This change is made but isn't saved ({why}): it is lost if a later command fails or Blender "
                       "ends before one can be saved.")
            result["warning"] = f"{result['warning']} {warning}" if result.get("warning") else warning

    def _go_back(self, result):
        kept, unsaved = self.kept, self.unsaved
        scene = self._load()
        if scene == "unreadable" or (kept and scene == "empty"):
            self._begin(scene)
            text = LOST
        else:
            text = LAST_SAVED if unsaved else LAST_GOOD
        if "error" in result:
            result["error"] = f"{result['error'].rstrip().rstrip('.')}. {text}"
        else:  # a modifier with a bad setting: its note says the modifier is there
            result["note"] = text


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    spec = importlib.util.spec_from_file_location("gaxia_blender_addon", args[args.index("--addon") + 1])
    addon = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(addon)
    ended = threading.Event()

    def watch_stdin():
        while sys.stdin.buffer.read(1):
            pass
        ended.set()
        addon._running = False  # stop asking for commands now, also while one runs

    keeper = SceneKeeper(addon, args[args.index("--scene") + 1], ended)
    keeper.start()
    addon.run_command = keeper.run
    addon._start()
    threading.Thread(target=watch_stdin, daemon=True).start()
    while not ended.is_set():
        time.sleep(addon._drain())
    addon._stop()
    sys.exit(0)


if __name__ == "__main__":
    main()
