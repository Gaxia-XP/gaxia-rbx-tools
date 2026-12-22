"""Runs the Gaxia RBX Tools add-on in a Blender without a window.

Started by blender/lib/headless.mjs:
    blender --background --factory-startup --python headless_runner.py -- --addon GaxiaRbxTools_Blender.py

Background mode runs no timers, so this loop runs the add-on's commands. It ends when
stdin does: the server that started it closes it, or died.
"""
import importlib.util
import sys
import threading
import time

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
spec = importlib.util.spec_from_file_location("gaxia_blender_addon", args[args.index("--addon") + 1])
addon = importlib.util.module_from_spec(spec)
spec.loader.exec_module(addon)

ended = threading.Event()


def _watch_stdin():
    while sys.stdin.buffer.read(1):
        pass
    addon._running = False  # stop asking for commands now, also while one runs
    ended.set()


bpy.ops.wm.read_factory_settings(use_empty=True)
addon.view_dummy({"show": True})
addon._start()
threading.Thread(target=_watch_stdin, daemon=True).start()
while not ended.is_set():
    time.sleep(addon._drain())
addon._stop()
sys.exit(0)
