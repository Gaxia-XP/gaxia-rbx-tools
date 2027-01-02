"""What to cut from the layers of the fox. Change it with the character: `python make.py cut` runs it and prints the joints for character.py.

Every limb came from the image tool as a layer of its own (prompts.md), so only the joints are cut here. A joint is a rough point on the limb,
in canvas pixels, and the direction outwards along the limb: (0, 1) down, (-1, 0) to the left. The exact joint is found from it."""
from cutter import difference, limb, whole

whole("torso")
whole("head", rim=True)                                   # the tool left the outline open under the chin
whole("shout", rim=True, base="head")
difference("blink", "head", "lid")
limb("arm", ["arm", "fist"], [((561, 639), (.03, 1))])
limb("sword", ["armS", "sword"], [((825, 645), (.52, .85))])
limb("legs", ["thigh", "shin", "foot"], [((761, 803), (.12, 1)), ((757, 886), (.05, 1))], root=((747, 690), (0, 1)))
limb("tail", ["tail1", "tail2", "tail3", "tail4"], [((555, 762), (-1, .45)), ((459, 786), (-1, .12)), ((393, 762), (-1, -.25))])
