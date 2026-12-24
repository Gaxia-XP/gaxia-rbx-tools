"""Example: a desert oasis arena in two pictures. Run: python ../scripts/render.py scene.py"""
from kit import *


def desert():
    """The place itself. Both pictures call it, so the player's view and the plan always agree."""
    for n, c in dict(sand='#e6c07a', stone='#b98255', stone2='#a06c46', trunk='#8a5a35', leaf='#4fae55', leaf2='#78c552').items(): mat(n, c)
    ground(lambda x, y: max(0, math.hypot(x, y) - 70) ** 1.2 * .12 + 2 * noise.noise(V((x * .03, y * .03, 1))) * min(1, math.hypot(x, y) / 60) - .4, mat('sand'), 520, 100)
    cyl((0, 10, -.6), (0, 10, 1), 24, 24, mat('pool', '#35c5d8', emit=.15, rough=.2), n=40)
    for a in range(0, 360, 24):                                                  # stones round the pool
        p = pol(26, a); rock((p.x, p.y + 10, .8), (12, 8, 4.5), mat(R.choice(('stone', 'stone2'))), (0, 0, a + 90))
    for a, r in ((20, 44), (75, 52), (110, 48), (160, 46), (205, 50), (330, 50)):    # palms
        p = pol(r, a); h = R.uniform(20, 27); top = V((p.x + 4, p.y, h)); tube([(p.x, p.y, -1, 1.6), (p.x + 1, p.y, h * .5, 1.2), (*top, .9)], mat('trunk'))
        for k in range(7):
            q = pol(1, k * 51 + a); tube([(*top, .9), (*(top + q * 6 + V((0, 0, 2.5))), 1.5), (*(top + q * 12 - V((0, 0, 2))), .2)], mat(R.choice(('leaf', 'leaf2'))), n=4, steps=3)
    for x in (-1, 1):                                                            # the gate, 58 studs: ten players high
        for k in range(5): box((x * 17, 78, 5 + k * 9.5), (13 - k * .8, 13 - k * .8, 9.4), mat('stone' if k % 2 else 'stone2'), jit=.02)
    box((0, 78, 53), (56, 14, 9), mat('stone')); box((0, 70.6, 53), (8, 1, 6), glow('sign', '#ffd35a', 1.4))
    for a in range(20, 161, 20):                                                 # cliffs behind
        p = pol(165, a); rock((p.x, p.y + 30, 20), (74, 52, R.uniform(70, 110)), mat('stone2'), (0, 0, a), jit=.15)


@picture
def arrival():                                                                   # the first frame after the player spawns
    sky([(-1, '#d9a860'), (0, '#ffe9c4'), (.12, '#a9dcf2'), (1, '#3f8fd8')]); fog('#ffe9c4', 120, 700, .7); desert()
    figure((0, -42, 0)); figure((9, -24, 0), 60, shirt='#2f9bff', pose='run'); ring((0, -6, 1), 4, 5, glow('goal', '#ffd35a', 1.6))
    sun((.6, .55, -.8), '#fff0cf', 4.2); game_camera((0, -42, 0), down=8)


@picture
def plan():                                                                      # the same place from above
    sky([(-1, '#ffffff'), (1, '#ffffff')], .7); desert(); figure((0, -42, 0)); sun((.3, .4, -1), '#fff4e0', 3); top_camera((0, 25), 320)
    way = walk([(0, -38, 1), (-36, 0, 1), (-32, 40, 1), (0, 66, 1)], glow('way', '#ffffff'))
    label('Spawn', (44, -50, 0), pin=(0, -42, 0)); label('Pool', (0, 10, 0)); label(f'Gate: {way:.0f} s on foot', (62, 92, 0), pin=(0, 78, 0), color='#a0522d')
    scale_bar((-150, -55, 0), 50)


run()
