"""The models. X is forward, metres."""
import math, random
from kit import *

mat("yellow", "#f0b000", 0.32, coat=0.5)
mat("ink", "#1b1d1a", 0.45)
mat("graphite", "#3a3e3f", 0.42, coat=0.2)
mat("rubber", "#151515", 0.8, bump=0.15, scale=60)
mat("steel", "#b9bcbd", 0.28, metal=1.0)
mat("steeldark", "#6d7172", 0.38, metal=1.0)
mat("rackblue", "#1f4f8c", 0.4, coat=0.2)
mat("beam", "#e4661c", 0.4, coat=0.2)
mat("wood", "#b98d57", 0.8, noise=0.22, scale=5, bump=0.3, vary=0.12)
mat("carton", "#bd9160", 0.78, noise=0.05, scale=3, vary=0.07)
mat("carton2", "#a87c4d", 0.78, noise=0.05, scale=3, vary=0.07)
mat("tape", "#d8bd8c", 0.25, coat=0.4)
mat("label", "#f7f7f4", 0.5)
mat("wrap", "#dfe7ea", 0.12, coat=0.8, vary=0.06)
mat("white", "#eeeeea", 0.4, coat=0.2)
mat("panel", "#e6e7e3", 0.5)
mat("grey", "#a4a8a6", 0.45)
mat("beltm", "#2a2d2d", 0.6, bump=0.1, scale=80)
mat("glass", "#0f1a20", 0.06, coat=1.0)
mat("hivis", "#f26a12", 0.7, bump=0.2, scale=30)
mat("reflect", "#eef0ee", 0.3)
mat("denim", "#2f3d52", 0.85, bump=0.2, scale=60)
mat("skin", "#b57f5f", 0.55)
mat("hatwhite", "#f4f4f1", 0.3, coat=0.6)
mat("totegreen", "#1f7a76", 0.45)
mat("toteblue", "#2f6ea8", 0.45)
mat("red", "#b3261e", 0.4)
mat("lampgreen", "#36d06a", 0.4, emit=3)
mat("lampamber", "#ffb31a", 0.4, emit=3)
mat("ledblue", "#7ad0ff", 0.4, emit=4)
mat("screen", "#9fd2e8", 0.3, emit=0.8)
mat("curtain", "#22262a", 0.7)
mat("asphalt", "#a9aaa3", 0.9, noise=0.1, scale=2)


def pallet():
    p = Part("pallet")
    for y in (-0.35, 0, 0.35):
        for x in (-0.55, 0, 0.55):
            p.box((x, y, 0.061), (0.1, 0.1, 0.078), "wood", 0.004)
        p.box((0, y, 0.011), (1.2, 0.1, 0.022), "wood", 0.003)
    for x in (-0.5275, 0, 0.5275):
        p.box((x, 0, 0.111), (0.145, 0.8, 0.022), "wood", 0.003)
    for i in range(5):
        p.box((0, -0.35 + i * 0.175, 0.133), (1.2, 0.12, 0.022), "wood", 0.003)
    return p.mesh()


PH = 0.144


def carton(sx=0.58, sy=0.385, sz=0.34, m="carton"):
    p = Part("carton")
    p.box((0, 0, sz / 2), (sx, sy, sz), m, 0.008)
    p.box((0, 0, sz + 0.0005), (sx * 0.995, 0.055, 0.0015), "tape")
    for s in (-1, 1):
        p.box((s * (sx / 2 + 0.0005), 0, sz - 0.05), (0.0015, 0.055, 0.1), "tape")
    p.box((sx * 0.18, -sy / 2 - 0.0008, sz * 0.55), (0.16, 0.0015, 0.11), "label")
    p.box((sx * 0.18, -sy / 2 - 0.0018, sz * 0.58), (0.12, 0.0015, 0.03), "ink")
    p.box((-sx / 2 - 0.0008, 0.05, sz * 0.45), (0.0015, 0.13, 0.1), "label")
    return p.mesh()


def load(kind, seed):
    """A pallet with goods on it."""
    r = random.Random(seed)
    p = Part(f"load{kind}{seed}")
    if kind == "cartons":
        n = r.choice((3, 4, 4))
        for k in range(n):
            for ix in range(3 if k % 2 else 2):
                for iy in range(2):
                    w = 1.18 / (3 if k % 2 else 2)
                    c = (-0.59 + w * (ix + 0.5), -0.2 + 0.4 * iy, PH + 0.32 * (k + 0.5))
                    p.box(c, (w - 0.012, 0.388, 0.314), "carton" if r.random() > 0.3 else "carton2", 0.008)
                    p.box((c[0], c[1], c[2] + 0.1575), (w - 0.02, 0.05, 0.001), "tape")
                    if iy == 0:
                        p.box((c[0] + 0.05, -0.3952, c[2]), (0.14, 0.001, 0.1), "label")
                    if ix == 0:
                        p.box((-0.5862, c[1] + 0.06, c[2]), (0.001, 0.12, 0.09), "label")
    elif kind == "wrapped":
        h = r.uniform(1.05, 1.5)
        p.box((0, 0, PH + h / 2), (1.17, 0.78, h), "wrap", 0.03, seg=3)
        for i in range(int(h / 0.12)):
            p.box((0, 0, PH + 0.08 + i * 0.12), (1.176, 0.786, 0.012), "wrap", 0.004)
        p.box((-0.5895, -0.1, PH + h * 0.6), (0.002, 0.2, 0.28), "label")
        p.box((0.2, -0.3945, PH + h * 0.6), (0.2, 0.002, 0.28), "label")
    elif kind == "totes":
        for k in range(4):
            for ix in range(2):
                for iy in range(2):
                    m = "toteblue" if r.random() > 0.35 else "totegreen"
                    c = (-0.3 + 0.6 * ix, -0.2 + 0.4 * iy, PH + 0.29 * (k + 0.5))
                    p.box(c, (0.55, 0.36, 0.26), m, 0.02)
                    p.box((c[0], c[1], c[2] + 0.125), (0.585, 0.39, 0.035), m, 0.01)
    elif kind == "drums":
        for ix in (-0.3, 0.3):
            for iy in (-0.2, 0.2):
                p.tube((ix, iy, PH), (ix, iy, PH + 0.62), 0.19, "toteblue", 24)
                for z in (0.02, 0.21, 0.41, 0.6):
                    p.tube((ix, iy, PH + z), (ix, iy, PH + z + 0.02), 0.198, "toteblue", 24)
    return p.mesh()


BAY, LEVEL = 2.7, 1.75


def rack(bays, levels, depth=1.1):
    """Runs along Y from 0. Loads go in from +X or -X."""
    p = Part("rack")
    H = levels * LEVEL + 0.35
    for b in range(bays + 1):
        y = b * BAY
        for x in (-depth / 2, depth / 2):
            p.box((x, y, H / 2), (0.1, 0.09, H), "rackblue", 0.008)
            p.box((x, y, 0.01), (0.18, 0.15, 0.02), "steeldark")
        z = 0.2
        k = 0
        while z + 0.9 < H:
            s = 1 if k % 2 else -1
            p.tube((-s * depth / 2, y, z), (s * depth / 2, y, z + 0.9), 0.018, "rackblue", 8)
            z += 0.9
            k += 1
    for b in range(bays):
        y = (b + 0.5) * BAY
        for lv in range(1, levels + 1):
            z = lv * LEVEL - 0.07
            for x in (-depth / 2, depth / 2):
                p.box((x, y, z), (0.05, BAY - 0.09, 0.12), "beam", 0.006)
                for e in (-1, 1):
                    p.box((x, y + e * (BAY / 2 - 0.06), z), (0.07, 0.03, 0.2), "beam")
            for d in (-0.75, 0, 0.75):
                p.box((0, y + d, z + 0.05), (depth, 0.05, 0.03), "steel")
    for x in (-depth / 2, depth / 2):  # guards at the front
        p.box((x, -0.14, 0.2), (0.16, 0.06, 0.4), "yellow", 0.01)
    p.box((0, -0.17, 0.3), (depth + 0.16, 0.05, 0.12), "yellow", 0.01)
    return p.mesh()


def crane_mast(h):
    p = Part("crane")
    for y in (-0.95, 0.95):
        p.box((0, y, h / 2 + 0.3), (0.26, 0.2, h - 0.5), "yellow", 0.015)
        p.box((0, y - 0.105 * (1 if y > 0 else -1), h / 2 + 0.3), (0.08, 0.02, h - 0.6), "steel")
    p.box((0, 0, 0.2), (0.34, 3.0, 0.26), "yellow", 0.02)
    p.box((0, 0, h), (0.3, 2.3, 0.22), "yellow", 0.02)
    for y in (-1.35, 1.35):
        p.wheel((0, y, 0.15), 0.15, 0.09, "steeldark", "steel", "X")
    p.box((0, -1.25, 0.95), (0.5, 0.4, 1.15), "white", 0.02)
    p.box((-0.255, -1.25, 1.2), (0.01, 0.24, 0.2), "screen")
    p.tube((0, 1.22, 0.5), (0, 1.22, 0.9), 0.14, "graphite", 20)
    return p.mesh()


def crane_carriage():
    p = Part("carriage")
    p.box((0, 0, -0.1), (0.9, 1.7, 0.1), "graphite", 0.01)
    for y in (-0.82, 0.82):
        p.box((0, y, 0.35), (0.5, 0.06, 1.0), "yellow", 0.01)
    for y in (-0.28, 0.28):
        p.box((0, y, -0.02), (1.1, 0.14, 0.06), "steel", 0.006)
    return p.mesh()


def roller_conveyor(length, width, h=0.55, pitch=0.1, frame="graphite", r=0.03, legs=1.6):
    """Along +X from 0. The top of the rollers is at h."""
    p = Part("conveyor")
    for s in (-1, 1):
        y = s * (width / 2 + 0.03)
        p.box((length / 2, y, h - 0.035), (length, 0.04, 0.14), frame, 0.006)
        p.box((length / 2, y + s * 0.022, h - 0.035), (length - 0.05, 0.006, 0.035), "yellow")
    n = int(length / pitch)
    for i in range(n):
        x = (i + 0.5) * length / n
        p.tube((x, -width / 2, h - r), (x, width / 2, h - r), r, "steel", 14, cap=False)
    k = max(2, int(length / legs) + 1)
    for i in range(k):
        x = 0.15 + (length - 0.3) * i / (k - 1)
        for s in (-1, 1):
            y = s * (width / 2 + 0.03)
            p.box((x, y, (h - 0.1) / 2), (0.06, 0.05, h - 0.1), frame, 0.005)
            p.box((x, y, 0.008), (0.13, 0.12, 0.016), "steeldark")
        p.box((x, 0, h * 0.35), (0.04, width, 0.04), frame)
    return p.mesh()


def roller_curve(R, width, h, ang=90, frame="graphite"):
    """Quarter bend about the origin, from angle 0."""
    p = Part("curve")
    n = 26
    for i in range(n):
        a = math.radians(ang * (i + 0.5) / n)
        c, s = math.cos(a), math.sin(a)
        r0, r1 = R - width / 2, R + width / 2
        p.tube((r0 * c, r0 * s, h - 0.03), (r1 * c, r1 * s, h - 0.03), 0.026, "steel", 12, 0.034, False)
    for rr in (R - width / 2 - 0.03, R + width / 2 + 0.03):
        for i in range(18):
            a0, a1 = (math.radians(ang * (i + d) / 18) for d in (0, 1))
            am = (a0 + a1) / 2
            L = rr * (a1 - a0) * 1.03
            p.box((rr * math.cos(am), rr * math.sin(am), h - 0.035), (0.04, L, 0.14), frame,
                  rot=[(math.degrees(am), "Z")])
    for d in (8, 45, 82):
        a = math.radians(d)
        for rr in (R - width / 2 - 0.03, R + width / 2 + 0.03):
            p.box((rr * math.cos(a), rr * math.sin(a), (h - 0.1) / 2), (0.05, 0.05, h - 0.1), frame)
    return p.mesh()


def tunnel():
    """Case sealer and scanner over the carton line, along X."""
    p = Part("tunnel")
    for y in (-0.52, 0.52):
        p.box((0, y, 0.75), (1.7, 0.16, 1.5), "white", 0.03, seg=3)
        p.box((0, y * 1.165, 0.85), (1.2, 0.01, 0.7), "graphite", 0.004)
    p.box((0, 0, 1.52), (1.7, 1.2, 0.34), "white", 0.04, seg=3)
    p.box((0, -0.603, 1.52), (1.1, 0.008, 0.07), "yellow")
    p.box((0.45, -0.61, 1.0), (0.34, 0.03, 0.26), "ink", 0.01)
    p.box((0.45, -0.627, 1.0), (0.29, 0.004, 0.21), "screen")
    for x in (-0.853, 0.853):
        for i in range(7):
            p.box((x, -0.39 + 0.13 * i, 1.16), (0.006, 0.12, 0.42), "curtain")
    p.tube((-0.6, 0.4, 1.68), (-0.6, 0.4, 1.95), 0.02, "steel", 10)
    p.tube((-0.6, 0.4, 1.95), (-0.6, 0.4, 2.03), 0.045, "lampgreen", 16)
    p.tube((-0.6, 0.4, 2.03), (-0.6, 0.4, 2.11), 0.045, "yellow", 16)
    p.tube((-0.6, 0.4, 2.11), (-0.6, 0.4, 2.19), 0.045, "red", 16)
    return p.mesh()


def forklift_body():
    p = Part("forklift")
    W = 0.56
    # chassis, with a rounded counterweight
    p.profile([(0.28, 0.16), (0.28, 0.5), (0.02, 0.62), (-0.42, 0.62), (-0.5, 0.92), (-1.45, 0.98), (-1.78, 0.9),
               (-1.9, 0.62), (-1.88, 0.3), (-1.72, 0.18), (-1.0, 0.14)], -W, W, "yellow", 0.045)
    p.box((-0.75, 0, 0.36), (1.0, 1.135, 0.32), "graphite", 0.02)
    p.profile([(-1.42, 0.96), (-1.8, 0.88), (-1.93, 0.6), (-1.91, 0.3), (-1.78, 0.2), (-1.5, 0.2)], -0.5, 0.5,
              "graphite", 0.04)
    for i in range(6):
        p.box((-1.925, 0, 0.42 + i * 0.05), (0.02, 0.6, 0.02), "ink")
    p.box((-0.12, 0, 0.64), (0.55, 1.0, 0.03), "ink", 0.005)  # floor plate
    p.profile([(0.2, 0.6), (0.3, 0.6), (0.24, 1.08), (0.1, 1.12)], -0.42, 0.42, "graphite", 0.03)
    p.box((0.12, 0.2, 1.17), (0.03, 0.24, 0.16), "ink", 0.01, rot=[(-20, "Y")])
    p.box((0.102, 0.2, 1.17), (0.004, 0.2, 0.12), "screen", rot=[(-20, "Y")])
    p.tube((0.1, 0, 1.1), (-0.04, 0, 1.24), 0.022, "ink", 10)
    for i in range(16):
        a, b = i * math.tau / 16, (i + 1) * math.tau / 16
        q = lambda t: (-0.05 + 0.1 * math.cos(t), 0.165 * math.sin(t), 1.25 + 0.13 * math.cos(t))
        p.tube(q(a), q(b), 0.014, "ink", 8)
    p.box((-0.72, 0, 1.02), (0.5, 0.5, 0.14), "ink", 0.05, seg=3)  # seat
    p.box((-0.97, 0, 1.33), (0.13, 0.48, 0.58), "ink", 0.05, rot=[(-10, "Y")], seg=3)
    # overhead guard
    for y in (-0.47, 0.47):
        p.tube((0.24, y, 0.55), (0.02, y, 2.1), 0.032, "ink", 12)
        p.tube((-1.3, y, 0.95), (-1.12, y, 2.1), 0.032, "ink", 12)
        p.tube((0.02, y, 2.1), (-1.12, y, 2.1), 0.032, "ink", 12)
    for x in (0.02, -0.17, -0.36, -0.55, -0.74, -0.93, -1.12):
        p.box((x, 0, 2.1), (0.045, 0.94, 0.03), "ink", 0.005)
    p.tube((-1.12, 0.3, 2.12), (-1.12, 0.3, 2.24), 0.055, "lampamber", 16)
    for y in (-0.36, 0.36):
        p.tube((0.03, y, 1.95), (0.1, y, 1.95), 0.06, "label", 16)
    for y in (-0.48, 0.48):
        p.wheel((0, y, 0.33), 0.33, 0.22, "rubber", "white")
        p.wheel((-1.45, y * 0.94, 0.25), 0.25, 0.18, "rubber", "white")
        for i in range(5):  # mudguards
            a = math.radians(20 + i * 35)
            p.box((0.38 * math.cos(a), y, 0.33 + 0.38 * math.sin(a)), (0.03, 0.25, 0.25), "yellow", 0.006,
                  rot=[(-math.degrees(a), "Y")])
    # outer mast
    for y in (-0.36, 0.36):
        p.box((0.42, y, 1.12), (0.13, 0.075, 2.0), "graphite", 0.008)
        p.tube((0.38, y * 0.66, 0.4), (0.38, y * 0.66, 1.9), 0.035, "steel", 12)
    for z in (0.3, 1.15, 2.08):
        p.box((0.38, 0, z), (0.06, 0.72, 0.1), "graphite", 0.008)
    for dx, dy in ((-1.7, 0),):
        p.box((dx - 0.235, 0.25, 0.78), (0.02, 0.09, 0.05), "red")
        p.box((dx - 0.235, -0.25, 0.78), (0.02, 0.09, 0.05), "red")
    return p.mesh()


def forklift_inner():
    p = Part("inner")
    for y in (-0.29, 0.29):
        p.box((0.43, y, 1.15), (0.1, 0.06, 1.95), "steeldark", 0.006)
    p.box((0.43, 0, 2.08), (0.06, 0.6, 0.07), "steeldark", 0.006)
    return p.mesh()


def forklift_forks():
    """The top of the forks is at z = 0."""
    p = Part("forks")
    for z in (0.08, 0.42):
        p.box((0.52, 0, z), (0.05, 1.0, 0.1), "graphite", 0.008)
    for y in (-0.48, -0.24, 0, 0.24, 0.48):
        p.box((0.53, y, 0.75), (0.03, 0.03, 0.75), "graphite", 0.004)
    p.box((0.53, 0, 1.12), (0.04, 1.0, 0.04), "graphite", 0.005)
    for y in (-0.25, 0.25):
        p.box((0.57, y, 0.22), (0.045, 0.12, 0.48), "ink", 0.006)
        p.profile([(0.55, 0), (0.55, -0.045), (1.1, -0.045), (1.68, -0.014), (1.7, 0)], y - 0.06, y + 0.06, "ink", 0.004, 1)
    return p.mesh()


def person(sit=False, arms="work", vest="hivis"):
    """Stands at the origin and faces +X. The arms are separate when they work."""
    p = Part("person")
    z = 0.0
    if sit:
        z = 0.62 - 0.92 + 0.5
        for y in (-0.1, 0.1):
            p.capsule((0.0, y, 0.93 + z), (0.42, y * 1.3, 0.93 + z), 0.082, "denim", 0.065)
            p.capsule((0.42, y * 1.3, 0.93 + z), (0.5, y * 1.3, 0.52 + z), 0.062, "denim", 0.05)
            p.box((0.56, y * 1.3, 0.47 + z), (0.26, 0.1, 0.09), "ink", 0.03, seg=3)
    else:
        for y in (-0.1, 0.1):
            p.capsule((0, y, 0.9), (0.02, y * 1.15, 0.5), 0.085, "denim", 0.062)
            p.capsule((0.02, y * 1.15, 0.5), (-0.02, y * 1.2, 0.12), 0.062, "denim", 0.048)
            p.box((0.04, y * 1.2, 0.05), (0.27, 0.1, 0.1), "ink", 0.035, seg=3)
    p.ball((0, 0, 0.95 + z), 0.16, "denim", (0.85, 1.1, 0.8))
    p.ball((0, 0, 1.2 + z), 0.2, vest, (0.68, 1.0, 1.55), 28)
    p.capsule((0, -0.13, 1.4 + z), (0, 0.13, 1.4 + z), 0.095, vest)
    for zz, s in ((1.08, 0.98), (1.22, 1.0)):
        p.tube((0, 0, zz + z), (0, 0, zz + 0.045 + z), 0.205, "reflect", 28)
        for v in p.bm.verts[-56:]:
            v.co.x *= 0.7
    p.tube((0, 0, 1.45 + z), (0.01, 0, 1.56 + z), 0.055, "skin", 14)
    p.ball((0.015, 0, 1.64 + z), 0.1, "skin", (1.02, 0.86, 1.2))
    p.ball((0.0, 0, 1.69 + z), 0.125, "hatwhite", (1.1, 0.95, 0.85))
    p.tube((0.02, 0, 1.675 + z), (0.02, 0, 1.69 + z), 0.142, "hatwhite", 24)
    if arms == "wheel":
        for y in (-1, 1):
            p.capsule((0, y * 0.22, 1.4 + z), (0.12, y * 0.27, 1.14 + z), 0.058, vest, 0.045)
            p.capsule((0.12, y * 0.27, 1.14 + z), (0.42, y * 0.15, 1.14 + z), 0.042, "denim", 0.034)
            p.ball((0.45, y * 0.14, 1.15 + z), 0.045, "ink")
    elif arms == "work":
        pass
    return p.mesh()


def arm(vest="hivis"):
    """From the shoulder at the origin, reaching forward."""
    p = Part("arm")
    p.capsule((0, 0, 0), (0.07, 0, -0.27), 0.058, vest, 0.046)
    p.capsule((0.07, 0, -0.27), (0.33, 0, -0.27), 0.042, "denim", 0.034)
    p.ball((0.37, 0, -0.27), 0.046, "ink")
    return p.mesh()


def bench():
    """Packing table: 1.8 along X, 0.8 deep, worker stands at -Y."""
    p = Part("bench")
    p.box((0, 0, 0.88), (1.8, 0.8, 0.045), "wood", 0.006)
    for x in (-0.84, 0.84):
        for y in (-0.35, 0.35):
            p.box((x, y, 0.43), (0.05, 0.05, 0.86), "graphite", 0.005)
        p.box((x, 0.37, 1.35), (0.045, 0.045, 0.95), "graphite", 0.005)
    p.box((0, 0, 0.3), (1.7, 0.7, 0.03), "grey")
    p.box((0, 0.3, 1.45), (1.7, 0.3, 0.025), "grey", 0.004)
    p.box((0, 0.37, 1.8), (1.75, 0.05, 0.06), "graphite", 0.005)
    p.box((0, 0.1, 1.8), (1.3, 0.14, 0.04), "label", 0.01)
    p.box((0.55, 0.22, 1.13), (0.42, 0.035, 0.28), "ink", 0.01, rot=[(18, "Z")])
    p.box((0.545, 0.2, 1.13), (0.37, 0.004, 0.23), "screen", rot=[(18, "Z")])
    p.tube((0.55, 0.24, 0.9), (0.55, 0.24, 1.05), 0.02, "ink", 10)
    for i, m in enumerate(("carton", "toteblue", "carton2", "totegreen")):
        p.box((-0.62 + i * 0.38, 0.3, 1.55), (0.3, 0.22, 0.17), m, 0.01)
    for i in range(6):
        p.box((-0.55, 0, 0.34 + i * 0.03), (0.6, 0.45, 0.02), "carton" if i % 2 else "carton2")
    p.tube((0.2, 0.05, 0.9), (0.2, 0.17, 0.9), 0.001, "tape", 8)
    p.box((0.3, 0, 0.42), (0.6, 0.5, 0.2), "toteblue", 0.02)
    return p.mesh()


def flow_rack():
    """Pick shelving: 2.4 along Y, front at -X, with rows of totes."""
    p = Part("flow")
    r = random.Random(3)
    for y in (0, 1.2, 2.4):
        for x in (-0.5, 0.5):
            p.box((x, y, 1.05), (0.05, 0.05, 2.1), "graphite", 0.004)
    for k, z in enumerate((0.3, 0.8, 1.3, 1.8)):
        for y0 in (0, 1.2):
            p.box((0, y0 + 0.6, z), (1.05, 1.15, 0.03), "steel", rot=[(-6, "Y")])
            p.box((-0.53, y0 + 0.6, z - 0.03), (0.03, 1.15, 0.08), "yellow")
            for j in range(3):
                for x in (-0.3, 0.12):
                    if r.random() < 0.9:
                        m = r.choice(("toteblue", "toteblue", "totegreen", "carton", "carton2"))
                        p.box((x, y0 + 0.22 + j * 0.38, z + 0.14 + x * 0.1), (0.38, 0.33, 0.22), m, 0.012,
                              rot=[(-6, "Y")])
    return p.mesh()


def robot_parts():
    """Palletiser with four axes: base, turret, lower arm, upper arm, wrist."""
    b = Part("rbase")
    b.box((0, 0, 0.02), (1.0, 1.0, 0.04), "steeldark", 0.01)
    b.tube((0, 0, 0.04), (0, 0, 0.42), 0.36, "graphite", 40, 0.31)
    for i in range(8):
        a = i * math.tau / 8
        b.tube((0.43 * math.cos(a), 0.43 * math.sin(a), 0.04), (0.43 * math.cos(a), 0.43 * math.sin(a), 0.07), 0.025,
               "steel", 6)
    t = Part("rturret")  # shoulder at z 0.95 (0.35 above its origin, 0.6)
    t.tube((0, 0, -0.18), (0, 0, 0.02), 0.34, "yellow", 40)
    t.box((-0.02, 0, 0.16), (0.62, 0.5, 0.3), "yellow", 0.07, seg=4)
    for y in (-0.21, 0.21):
        t.tube((0, y - 0.05, 0.35), (0, y + 0.05, 0.35), 0.2, "yellow", 32)
    t.tube((0, -0.38, 0.35), (0, 0.38, 0.35), 0.13, "graphite", 28)
    t.tube((-0.28, 0.1, 0.3), (-0.28, 0.1, 0.62), 0.09, "graphite", 24)
    L1, L2 = 1.35, 1.55
    a = Part("rlower")  # along +Z
    a.box((0, 0, L1 / 2), (0.24, 0.2, L1), "yellow", 0.06, seg=4)
    for y in (-0.105, 0.105):
        a.box((0, y, L1 / 2), (0.1, 0.012, L1 * 0.6), "graphite", 0.004)
    a.tube((0, -0.15, 0), (0, 0.15, 0), 0.18, "yellow", 32)
    a.tube((0, -0.17, L1), (0, 0.17, L1), 0.16, "yellow", 32)
    a.tube((0, -0.24, L1), (0, 0.24, L1), 0.09, "graphite", 24)
    a.tube((-0.2, 0.17, 0.05), (-0.2, 0.17, L1), 0.028, "steel", 12)
    u = Part("rupper")  # along +X
    u.profile([(-0.34, -0.12), (-0.38, 0.1), (-0.1, 0.17), (0.5, 0.13), (L2, 0.075), (L2, -0.075), (0.3, -0.13)],
              -0.1, 0.1, "yellow", 0.035)
    u.box((-0.42, 0, 0), (0.2, 0.26, 0.24), "graphite", 0.04, seg=3)
    u.tube((L2, -0.12, 0), (L2, 0.12, 0), 0.1, "graphite", 24)
    for i in range(7):  # hose
        q = lambda k: (-0.1 + k * 0.23, 0.0, 0.19 + 0.07 * math.sin(k / 7 * math.pi))
        u.tube(q(i), q(i + 1), 0.026, "ink", 10)
    w = Part("rwrist")  # hangs down; the cups end at z = -0.42
    w.box((0, 0, -0.06), (0.2, 0.2, 0.16), "graphite", 0.03, seg=3)
    w.tube((0, 0, -0.12), (0, 0, -0.26), 0.07, "steel", 20)
    g = Part("rgrip")
    g.box((0, 0, 0.1), (1.12, 0.34, 0.07), "graphite", 0.012)
    g.box((0, 0, 0.15), (0.5, 0.2, 0.05), "yellow", 0.01)
    for x in (-0.46, -0.28, -0.1, 0.1, 0.28, 0.46):
        for y in (-0.11, 0.11):
            g.tube((x, y, 0.07), (x, y, 0.03), 0.014, "steel", 8)
            g.tube((x, y, 0.03), (x, y, 0), 0.02, "ink", 12, 0.036)
    return [q.mesh() for q in (b, t, a, u, w, g)] + [L1, L2]


def fence(n):
    """Mesh panels of 1.5 along X, 2 m high."""
    p = Part("fence")
    for i in range(n + 1):
        p.box((i * 1.5, 0, 1.0), (0.06, 0.06, 2.0), "yellow", 0.005)
        p.box((i * 1.5, 0, 0.008), (0.14, 0.14, 0.016), "steeldark")
    for i in range(n):
        for z in (0.15, 1.95):
            p.box((i * 1.5 + 0.75, 0, z), (1.42, 0.025, 0.03), "ink")
        for k in range(1, 15):
            p.box((i * 1.5 + k * 0.1, 0, 1.05), (0.005, 0.005, 1.8), "ink")
        for k in range(1, 9):
            p.box((i * 1.5 + 0.75, 0, 0.15 + k * 0.2), (1.42, 0.005, 0.005), "ink")
    return p.mesh()


def amr():
    p = Part("amr")
    p.box((0, 0, 0.17), (0.98, 0.68, 0.2), "white", 0.07, seg=4)
    p.box((0, 0, 0.1), (1.0, 0.7, 0.09), "ink", 0.04, seg=3)
    p.box((0, 0, 0.285), (0.8, 0.56, 0.035), "graphite", 0.012)
    p.box((0.488, 0, 0.17), (0.02, 0.44, 0.035), "ledblue", 0.005)
    p.box((-0.488, 0, 0.17), (0.02, 0.44, 0.03), "red", 0.005)
    for s in (-1, 1):
        p.box((0, s * 0.338, 0.17), (0.5, 0.012, 0.05), "yellow")
        p.tube((0.42 * s, 0.27 * s, 0.24), (0.42 * s, 0.27 * s, 0.31), 0.045, "ink", 16)
        p.wheel((0, s * 0.29, 0.08), 0.08, 0.05, "rubber", "grey")
    return p.mesh()


def amr_shelf(seed):
    r = random.Random(seed)
    p = Part(f"shelf{seed}")
    for x in (-0.38, 0.38):
        for y in (-0.27, 0.27):
            p.box((x, y, 0.72), (0.035, 0.035, 1.44), "steel", 0.003)
    for z in (0.32, 0.7, 1.08, 1.43):
        p.box((0, 0, z), (0.82, 0.6, 0.025), "steel", 0.004)
    for z in (0.33, 0.71, 1.09):
        for x in (-0.19, 0.19):
            m = r.choice(("toteblue", "totegreen", "toteblue", "carton"))
            p.box((x, 0, z + 0.13), (0.34, 0.5, 0.22), m, 0.015)
            p.box((x, 0, z + 0.235), (0.36, 0.52, 0.025), m, 0.006)
    return p.mesh()


def trailer():
    """Open at x = 0, floor at z = 0, 13 long."""
    p = Part("trailer")
    L, W, H = 13.0, 2.55, 2.75
    p.box((L / 2, 0, -0.08), (L, W, 0.14), "steeldark")
    p.box((L / 2, 0, -0.004), (L - 0.1, W - 0.1, 0.012), "wood")
    for s in (-1, 1):
        p.box((L / 2, s * (W / 2 - 0.02), H / 2), (L, 0.04, H), "white", 0.004)
        for i in range(17):
            p.box((0.4 + i * 0.76, s * (W / 2 + 0.006), H / 2), (0.05, 0.014, H - 0.2), "panel")
        p.box((L / 2, s * W / 2, 0.02), (L, 0.05, 0.12), "steel", 0.005)
        p.box((L / 2, s * W / 2, H - 0.03), (L, 0.05, 0.1), "steel", 0.005)
        p.box((L / 2 - 2.6, s * (W / 2 + 0.014), H * 0.55), (5.2, 0.004, 0.7), "yellow")
    p.box((L / 2, 0, H), (L, W, 0.05), "white", 0.01)
    for i in range(9):
        p.box((0.8 + i * 1.42, 0, H + 0.03), (0.05, W - 0.1, 0.014), "panel")
    p.box((L, 0, H / 2), (0.05, W, H), "white")
    for i in range(3):
        for s in (-1, 1):
            p.wheel((2.2 + i * 1.25, s * 1.02, -0.72), 0.5, 0.34, "rubber", "grey")
    p.box((L / 2, 0, -0.3), (L - 1, 0.9, 0.3), "ink")
    return p.mesh()


def tractor():
    """The cab, with its nose at +X. The coupling is at x = 0, the road at z = 0."""
    p = Part("tractor")
    p.box((0.9, 0, 0.75), (5.0, 0.9, 0.3), "ink", 0.03)
    p.profile([(1.55, 0.7), (1.55, 3.45), (1.9, 3.75), (2.9, 3.6), (3.5, 2.35), (3.62, 1.5), (3.62, 0.55), (1.9, 0.55)],
              -1.22, 1.22, "yellow", 0.1, 4)
    p.box((3.3, 0, 2.55), (0.06, 2.1, 0.95), "glass", 0.02, rot=[(-25, "Y")])
    for s in (-1, 1):
        p.box((2.75, s * 1.215, 2.45), (0.85, 0.03, 0.75), "glass", 0.02)
        p.box((3.35, s * 1.42, 2.4), (0.12, 0.2, 0.6), "ink", 0.03)
        p.box((3.63, s * 0.85, 0.95), (0.04, 0.4, 0.2), "label", 0.01)
        for x, r in ((2.85, 0.52), (-0.2, 0.52)):
            p.wheel((x, s * 1.02, 0.52), r, 0.34, "rubber", "grey")
        p.tube((0.9, s * 0.95, 0.8), (1.5, s * 0.95, 0.8), 0.3, "steel", 24)
    for i in range(6):
        p.box((3.635, 0, 1.15 + i * 0.12), (0.03, 1.5, 0.05), "ink")
    return p.mesh()


def dock_wall(length, doors, h=4.6):
    """Along Y from 0, inside face at x = 0, outside at +X. Doors at their middle Y."""
    p = Part("wall")
    dw, dh, th = 2.9, 3.1, 0.24
    y = 0.0
    for d in sorted(doors) + [None]:
        e = length if d is None else d - dw / 2
        if e > y:
            p.box((th / 2, (y + e) / 2, h / 2), (th, e - y, h), "panel")
            n = int((e - y) / 0.5)
            for i in range(1, n + 1):
                p.box((-0.004, y + i * (e - y) / (n + 1), h / 2 + 0.2), (0.012, 0.03, h - 0.4), "white")
            p.box((-0.02, (y + e) / 2, 0.12), (0.05, e - y, 0.24), "graphite")
        if d is None:
            break
        p.box((th / 2, d, (h + dh) / 2), (th, dw, h - dh), "panel")
        y = d + dw / 2
        for s in (-1, 1):
            yy = d + s * dw / 2
            p.box((-0.03, yy, dh / 2), (0.1, 0.12, dh), "graphite", 0.01)
            p.box((th + 0.3, yy - s * 0.12, dh / 2), (0.6, 0.35, dh), "ink", 0.04)
            p.tube((-0.7, yy + s * 0.12, 0), (-0.7, yy + s * 0.12, 1.05), 0.085, "yellow", 24)
            p.ball((-0.7, yy + s * 0.12, 1.05), 0.085, "yellow")
            for z in (0.35, 0.65, 0.95):
                p.tube((-0.7, yy + s * 0.12, z), (-0.7, yy + s * 0.12, z + 0.1), 0.087, "ink", 24)
            p.box((-0.1, yy, dh + 0.55), (0.05, 0.06, 1.1), "steel")
        p.box((-0.05, d, dh + 0.06), (0.14, dw + 0.1, 0.14), "graphite", 0.01)
        for k in range(3):  # the rolled-up door
            p.box((-0.16, d, dh + 0.32 + k * 0.3), (0.05, dw - 0.05, 0.28), "white", 0.01)
        p.box((th + 0.3, d, dh + 0.1), (0.6, dw + 0.2, 0.4), "ink", 0.04)
        p.box((-0.55, d, 0.006), (1.9, 2.1, 0.014), "steeldark")  # leveller
        for s in (-1, 1):
            p.box((-0.55, d + s * 1.03, 0.016), (1.9, 0.07, 0.006), "yellow")
        p.box((-0.03, d + dw / 2 + 0.42, 1.45), (0.1, 0.32, 0.5), "graphite", 0.015)
        p.box((-0.085, d + dw / 2 + 0.42, 1.55), (0.01, 0.18, 0.1), "screen")
        p.tube((-0.05, d + dw / 2 + 0.42, 2.0), (-0.09, d + dw / 2 + 0.42, 2.0), 0.08, "lampgreen", 20)
    p.box((th / 2, length / 2, h + 0.04), (th + 0.12, length, 0.1), "graphite", 0.01)
    return p.mesh()
