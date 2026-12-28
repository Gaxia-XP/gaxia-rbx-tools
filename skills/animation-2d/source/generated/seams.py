"""Checks the joints of a character with a dark outline: `python make.py seams`.
out/seams.jpg: every joint, close up, at both ends of its range. It also measures how much of the character's rim has no outline;
a step, a crumb or a dark arc at a joint is not in that number: look at the picture."""
import sys
from pack import *


def main():
    images = load(); hidden = {b["name"] for b in BONES if b["hidden"]}; tiles = []
    for b in BONES:
        if b["hidden"] or b["parent"] in hidden: continue
        turn = lambda c, t: pose(BONES, c, t)[b["name"]][2] - (0 if b["parent"] == "root" else pose(BONES, c, t)[b["parent"]][2]) - b["angle"]
        turns = sorted((turn(c, t), n, t) for n, c in CLIPS.items() for t in moments(c, 1 / 30))
        for angle, clip, t in turns[:1] + turns[-1:] if turns[-1][0] - turns[0][0] > 3 else turns[-1:]:
            x, y = pose(BONES, CLIPS[clip], t)[b["name"]][:2]; r = CANVAS[1] // 9; a = draw(images, (round(x) - r, round(y) - r, round(x) + r, round(y) + r), clip, t, 300 / (2 * r))
            a = np.ascontiguousarray(((a[..., :3] + (1 - a[..., 3:]) * np.array((.55, .85, .95), np.float32)).clip(0, 1) * 255).astype(np.uint8)); a = cv2.resize(a, (300, 300)); cv2.putText(a, f"{b['name']} {clip} {t:.2f} s, {angle:.0f} deg", (6, 16), cv2.FONT_HERSHEY_SIMPLEX, .45, (0, 0, 0), 1, cv2.LINE_AA); tiles.append(a)
    while len(tiles) % 6: tiles.append(tiles[0] * 0 + 255)
    Image.fromarray(np.vstack([np.hstack(tiles[i:i + 6]) for i in range(0, len(tiles), 6)])).save("out/seams.jpg", quality=92); print("out/seams.jpg")
    area = reach(boxes(images), CLIPS.values()); scale = 840 / CANVAS[1]; bare = []; dark = None      # what is a good deal brighter than the outline is no outline
    for name, clip in CLIPS.items():
        for t in moments(clip, 1 / 12):
            a = draw(images, area, name, t, scale); deep = cv2.distanceTransform((a[..., 3] > .5).astype(np.uint8), cv2.DIST_L2, 5); ring = (deep > 2) & (deep < 4.5)
            light = np.where(a[..., 3] > .5, (a[..., :3] / np.maximum(a[..., 3:], .01)).max(2), 1); dark = dark or min(float(np.median(light[ring])) + .13, .65); bad = ring & (cv2.erode(light.astype(np.float32), np.ones((7, 7))) > dark); bare.append((bad.sum() / ring.sum(), name, t, a, bad))
    worst = max(bare, key=lambda v: v[0]); print(f"rim without outline, {len(bare)} moments: {np.mean([v[0] for v in bare]):.2%} on average, {worst[0]:.2%} at worst ({worst[1]} {worst[2]:.2f} s)")
    if worst[0] > .001:
        a = np.where(worst[4][..., None], np.array((1, 0, 1), np.float32), worst[3][..., :3] + (1 - worst[3][..., 3:])); Image.fromarray((a.clip(0, 1) * 255).astype(np.uint8)).save("out/rim.jpg", quality=92); print("out/rim.jpg: the bare places of that moment in magenta")


if __name__ == "__main__": main()
