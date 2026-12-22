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
import itertools
import os
import re
import sys
import threading
import time

import bpy

LAST_GOOD = "The scene is as the last good command left it."
NOT_BACK = ("The scene could not be put back, because earlier work isn't saved: what this command did before it "
            "failed is still there. blender_scene undo takes it back.")
# Blender tells of no change, so there may be no undo step for it either.
MAY_REMAIN = ("The scene could not be put back, because earlier work isn't saved: if the script changed something "
              "before it failed, that is still there. Look before going on.")
NOT_SAVED = ("This change is made but isn't saved yet: it is lost if Blender ends before a later command can save it. "
             "The server's log says why.")
# In the add-on's READ_ONLY (no undo step), but they change the scene.
ALSO_CHANGE = {("blender_scene", "undo"), ("blender_view", "dummy")}


def _log(text):
    """For the server's log (blender/lib/headless.mjs knows the prefix), never for a result."""
    print("Gaxia scene: " + " ".join(str(text).split()), file=sys.stderr, flush=True)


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
        self.tell = True  # the next result says so
        self.kept = False  # the file holds a scene of this Blender, or the one it began with
        self.unsaved = False  # finished work isn't in the file: the scene must not be reloaded
        self.bad = False  # the file didn't open and is still in its place

    def start(self):
        for kind in ("saving", "open"):  # left by a Blender that was killed
            for left in glob.glob(f"{glob.escape(self.stem)}.{kind}-*"):
                with contextlib.suppress(OSError):
                    os.remove(left)
        if not os.path.exists(self.path):
            self.scene = "empty"
        else:
            self.kept = self._open()
            self.scene = "restored" if self.kept else "unreadable"
        if not self.kept:
            self._empty()

    def run(self, ctype, payload):
        """dispatch, then the save or the way back. Always answers."""
        try:
            return self._run(ctype, payload)
        except Exception as e:
            _log(f"{type(e).__name__}: {e}")
            return {"error": f"Blender without a window couldn't finish this command ({type(e).__name__}): blender_scene list before trying again."}

    def _run(self, ctype, payload):
        action = None if ctype == "blender_python" else payload.get("action")
        changes = ((ctype == "blender_python" or action in self.addon.HANDLERS.get(ctype, {}))
                   and ((ctype, action) not in self.addon.READ_ONLY or (ctype, action) in ALSO_CHANGE))
        refused = self._refuse(payload.get("code")) if ctype == "blender_python" else None
        if refused:
            return {"ok": False, "error": f"Blocked: {refused}"}
        if changes and self.unsaved:
            self._save()
        self.addon.left_halfway = False
        try:
            result = self.addon.dispatch(ctype, payload)
        except (Exception, SystemExit) as e:
            result = {"error": f"{type(e).__name__}: {e}"}
        if ctype == "__info":
            result["scene"] = self.scene
            return result
        if changes:
            if action == "undo" and result.get("undone") == 0:
                result["error"] = ("Nothing to undo: without a window, Blender's undo history starts again each time "
                                   "the saved scene is opened (when Blender starts, and after a command that failed).")
            elif "error" in result or result.get("ok") is False:
                # A script can also change what Blender doesn't tell of, such as a custom property.
                ran = ctype == "blender_python" and not result.get("error", "").startswith("Blocked: ")
                self._go_back(result, ran or self.addon.left_halfway)
            elif not self._save():
                result["warning"] = f"{result['warning']} {NOT_SAVED}" if result.get("warning") else NOT_SAVED
        if self.tell and (changes or (ctype, action) in self.addon.READ_ONLY):
            self.tell = False
            result["scene"] = self.scene
        return result

    def _refuse(self, code):
        """Python must not write the kept file: a command that fails after that couldn't go back."""
        if isinstance(code, str) and (re.search(r"\bsave_mainfile\b", code)
                                      or os.path.basename(self.path).lower() in code.lower()):
            return ("the scene of a Blender without a window is saved by itself after each command, and nothing else "
                    "may write that file. For a copy of your own use blender_scene save.")
        return None

    def _empty(self):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.addon.view_dummy({"show": True})

    def _open(self):
        """Open the kept scene. False when it doesn't open: the scene is unchanged then, and
        the file is set aside. One that takes Blender down with it never gets that far: the
        marker counts the tries that didn't come back, and two are enough."""
        marker = self.stem + ".opening"
        tries = 0
        with contextlib.suppress(OSError):
            tries = os.path.getsize(marker)
        name = None
        try:
            if tries >= 2:
                raise RuntimeError("it ended Blender twice")
            with contextlib.suppress(OSError), open(marker, "a") as f:
                f.write("x")
            # Opened under a second name that is gone after: a save to "the open file" misses the
            # kept one, but leaves a file with that name, so each open takes a free one.
            for n in itertools.count(1):
                name = f"{self.stem}.open-{os.getpid()}-{n}.blend"
                try:
                    os.link(self.path, name)
                    break
                except FileExistsError:
                    continue
                except OSError:  # a disk without links
                    name = self.path
                    break
            bpy.ops.wm.open_mainfile(filepath=name, load_ui=False, use_scripts=False)
            return True
        except RuntimeError as e:
            _log(f"not opened: {e}")
            self.bad = os.path.exists(self.path)
            try:
                self._set_aside()
            except OSError as e:  # _save tries again before it writes
                _log(f"not set aside: {e}")
            return False
        finally:
            for left in (marker, name):
                if left and left != self.path:
                    with contextlib.suppress(OSError):
                        os.remove(left)

    def _set_aside(self):
        if not self.bad:
            return
        name, n = self.stem + ".bad.blend", 1
        while os.path.exists(name):
            n += 1
            name = f"{self.stem}.bad-{n}.blend"
        _move(self.path, name)
        self.bad = False

    def _save(self):
        """Write a file beside the last good one, then put it in its place. False when it can't."""
        temp = f"{self.stem}.saving-{os.getpid()}.blend"
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            self._set_aside()
            for image in bpy.data.images:  # pixels painted or baked here are in no file yet
                if image.is_dirty and image.source in {"GENERATED", "FILE"}:
                    with contextlib.suppress(RuntimeError):
                        image.pack()
            bpy.ops.wm.save_as_mainfile(filepath=temp, copy=True)
            with open(temp, "rb+") as f:
                os.fsync(f.fileno())  # on the disk before the old one goes
            if self.ended.is_set():
                raise RuntimeError("Blender is quitting")
            _move(temp, self.path)
            self.kept, self.unsaved = True, False
        except (OSError, RuntimeError) as e:
            _log(f"not saved: {e}")
            self.unsaved = True
        finally:
            with contextlib.suppress(OSError):
                os.remove(temp)
        return not self.unsaved

    def _go_back(self, result, changed):
        text = LAST_GOOD
        if not changed:  # as it was, with its undo history
            pass
        elif not self.kept and not self.unsaved:  # nothing was made yet
            self._empty()
        elif self.unsaved or not self._open():
            self.unsaved = True
            text = NOT_BACK if self.addon.left_halfway else MAY_REMAIN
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
