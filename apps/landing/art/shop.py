"""Supermarket pieces: trolley, shoppers, cashier, checkout, goods."""
import math, random
from kit import *
import assets as A
mat("chrome", "#c4c8ca", 0.22, metal=1.0)
mat("beltblack", "#26292a", 0.55, bump=0.08, scale=70)
mat("counter", "#e9e9e4", 0.35, coat=0.3)
mat("steeltop", "#c9cdce", 0.3, metal=0.9)
mat("apron", "#f0b000", 0.6)
mat("shirt", "#23262a", 0.8)
mat("apple", "#b8322a", 0.35, coat=0.4)
mat("leaf", "#5f9a3c", 0.6, noise=0.2, scale=14)
mat("milk", "#f3f5f4", 0.4)
mat("cereal", "#d98a1f", 0.5)
mat("box2", "#2f6ea8", 0.5)
mat("bread", "#b67a3d", 0.75, noise=0.15, scale=12)
mat("bottle", "#2c7a4c", 0.12, coat=1.0)
mat("juice", "#ec8a1c", 0.2, coat=0.8)
LOOKS = [("#2f6ea8", "#2b2f36", "#33261c"), ("#8a3b4a", "#3b4658", "#1c1916"), ("#e7e3d8", "#4b5a48", "#6b4a2c"),
         ("#3f7d6a", "#2b2f36", "#9a7b4f"), ("#6d6a86", "#54493f", "#8d8d8a")]
for i, (a, b, c) in enumerate(LOOKS):
    mat(f"top{i}", a, 0.8, bump=0.15, scale=40); mat(f"leg{i}", b, 0.85); mat(f"hair{i}", c, 0.7, bump=0.3, scale=50)
SK = [mat("skin1", "#d2a07c", 0.55), mat("skin2", "#8c5b3f", 0.55), "skin", mat("skin3", "#e0b793", 0.55), mat("skin4", "#a87350", 0.55)]

def shopper(i, pose="push", k=0):
    """Faces +X. push: both hands on the bar. reach: one arm out, the other close."""
    p = Part("shopper"); t, l, h, s = f"top{i}", f"leg{i}", f"hair{i}", SK[i]
    for y, d in ((-0.1, 0.12 if pose == "push" else 0), (0.1, -0.12 if pose == "push" else 0)):
        p.capsule((0, y, 0.88), (0.03 + d, y * 1.1, 0.48), 0.085, l, 0.062); p.capsule((0.03 + d, y * 1.1, 0.48), (d, y * 1.15, 0.12), 0.062, l, 0.048)
        p.box((0.05 + d, y * 1.15, 0.05), (0.27, 0.1, 0.1), "ink", 0.035, seg=3)
    p.ball((0, 0, 0.94), 0.16, l, (0.85, 1.1, 0.8)); p.ball((0, 0, 1.19), 0.2, t, (0.7, 1.0, 1.55), 28)
    p.capsule((0, -0.14, 1.39), (0, 0.14, 1.39), 0.092, t); p.tube((0, 0, 1.44), (0.01, 0, 1.55), 0.053, s, 14)
    p.ball((0.02, 0, 1.63), 0.1, s, (1.02, 0.86, 1.2)); p.ball((-0.015, 0, 1.665), 0.112, h, (1.06, 0.98, 0.95), 24)
    if i in (1, 3): p.ball((-0.1, 0, 1.58), 0.085, h, (0.75, 1.1, 1.5))
    for y in (-1, 1):
        far = 0.44 if pose == "push" else (0.62 if (y > 0) == (k == 0) else 0.3); z = 1.04 if pose == "push" else 0.98
        p.capsule((0, y * 0.22, 1.37), (0.1, y * 0.27, 1.1), 0.056, t, 0.046); p.capsule((0.1, y * 0.27, 1.1), (far - 0.05, y * 0.2, z), 0.043, t, 0.034); p.ball((far, y * 0.2, z), 0.042, s)
    return p.mesh()

def cashier(k):
    p = Part("cashier")
    for y in (-0.1, 0.1): p.capsule((0, y, 0.9), (0, y, 0.12), 0.08, "shirt", 0.05); p.box((0.04, y, 0.05), (0.26, 0.1, 0.1), "ink", 0.03)
    p.ball((0, 0, 1.2), 0.2, "shirt", (0.7, 1, 1.55), 28); p.ball((0.035, 0, 1.12), 0.19, "apron", (0.72, 0.92, 1.45), 28)
    p.capsule((0, -0.14, 1.4), (0, 0.14, 1.4), 0.092, "shirt")
    for y in (-0.1, 0.1): p.box((0.01, y, 1.47), (0.2, 0.05, 0.035), "apron", 0.01)
    p.tube((0, 0, 1.45), (0.01, 0, 1.56), 0.053, "skin", 14); p.ball((0.02, 0, 1.64), 0.1, "skin", (1.02, 0.86, 1.2)); p.ball((-0.015, 0, 1.675), 0.112, "hair0", (1.06, 0.98, 0.95), 24)
    p.ball((0.02, 0, 1.72), 0.11, "apron", (1.1, 0.95, 0.6)); p.box((0.13, 0, 1.7), (0.13, 0.17, 0.02), "apron", 0.008)
    for y, a in ((-1, (0.2, -0.45, -0.15, 0.4)[k]), (1, (-0.4, 0.15, 0.45, -0.1)[k])):
        ex, ey = 0.12, y * 0.29; hx, hy = 0.46 - abs(a) * 0.12, y * 0.17 + a * 0.45
        p.capsule((0, y * 0.23, 1.38), (ex, ey, 1.12), 0.056, "shirt", 0.046); p.capsule((ex, ey, 1.12), (hx, hy, 1.03), 0.043, "skin", 0.034); p.ball((hx + 0.03, hy, 1.03), 0.042, "skin")
    return p.mesh()

def good(p, kind, c, rz=0):
    x, y, z = c
    if kind == 0: p.box((x, y, z + 0.12), (0.1, 0.1, 0.2), "milk", 0.008, rot=[(rz, "Z")]); p.box((x, y, z + 0.235), (0.1, 0.02, 0.035), "box2", rot=[(rz, "Z")])
    if kind == 1: p.box((x, y, z + 0.14), (0.2, 0.08, 0.28), "cereal", 0.006, rot=[(rz, "Z")]); p.box((x, y, z + 0.15), (0.15, 0.084, 0.13), "label", 0.004, rot=[(rz, "Z")])
    if kind == 2: p.tube((x, y, z), (x, y, z + 0.19), 0.042, "bottle", 18); p.tube((x, y, z + 0.19), (x, y, z + 0.28), 0.03, "bottle", 14, 0.014); p.tube((x, y, z + 0.28), (x, y, z + 0.3), 0.016, "red", 12)
    if kind == 3:
        p.ball((x, y, z + 0.09), 0.095, "leaf", (1.05, 1, 0.9), 14)
        for a in range(5): p.ball((x + 0.05 * math.cos(a * 1.26), y + 0.05 * math.sin(a * 1.26), z + 0.1), 0.065, "leaf", (1, 1, 0.8), 10)
    if kind == 4: p.box((x, y, z + 0.055), (0.26, 0.11, 0.11), "bread", 0.045, rot=[(rz, "Z")], seg=4)
    if kind == 5:
        for dx, dy in ((-.04, -.04), (.045, -.03), (0, .045)): p.ball((x + dx, y + dy, z + 0.042), 0.044, "apple", seg=14)
    if kind == 6: p.box((x, y, z + 0.05), (0.2, 0.14, 0.1), "box2", 0.01, rot=[(rz, "Z")]); p.box((x, y, z + 0.101), (0.12, 0.08, 0.002), "label", rot=[(rz, "Z")])
    if kind == 7: p.tube((x, y, z), (x, y, z + 0.2), 0.045, "juice", 18); p.tube((x, y, z + 0.2), (x, y, z + 0.235), 0.024, "milk", 12)
def goods(kind):
    p = Part("good"); good(p, kind, (0, 0, 0), 20); return p.mesh()

def trolley(fill):
    """Front at +X, the bar at x = -0.42, wheels on the floor. fill 0 to 3."""
    p = Part("trolley"); w = 0.0055
    def ring(z, grow): return [(-0.36 - grow * 0.03, -0.24 - grow * 0.04, z), (0.4 + grow * 0.1, -0.19 - grow * 0.04, z), (0.4 + grow * 0.1, 0.19 + grow * 0.04, z), (-0.36 - grow * 0.03, 0.24 + grow * 0.04, z)]
    lo, hi = ring(0.55, 0), ring(0.98, 1)
    for z, g, r in ((0.55, 0, 0.009), (0.69, 0.33, w), (0.83, 0.66, w), (0.98, 1, 0.012)):
        q = ring(z, g)
        for i in range(4): p.tube(q[i], q[(i + 1) % 4], r, "chrome", 8)
    for i in range(4):
        a, b, c, d = lo[i], lo[(i + 1) % 4], hi[i], hi[(i + 1) % 4]; n = 14 if i % 2 == 0 else 8
        for j in range(n + 1):
            t = j / n; p.tube([lerp(a[m], b[m], t) for m in range(3)], [lerp(c[m], d[m], t) for m in range(3)], w, "chrome", 6)
    for j in range(1, 9): y = -0.22 + j * 0.049; p.tube((-0.36, y, 0.55), (0.4, y * 0.82, 0.55), w, "chrome", 6)
    for j in range(1, 8): x = -0.36 + j * 0.095; p.tube((x, -0.22, 0.55), (x, 0.22, 0.55), w, "chrome", 6)
    for y in (-1, 1):
        p.tube((-0.36, y * 0.24, 0.55), (-0.45, y * 0.26, 1.04), 0.012, "chrome", 10); p.tube((-0.36, y * 0.22, 0.55), (-0.3, y * 0.23, 0.2), 0.013, "chrome", 10)
        p.tube((-0.3, y * 0.23, 0.2), (0.4, y * 0.17, 0.2), 0.013, "chrome", 10); p.tube((0.4, y * 0.17, 0.2), (0.3, y * 0.18, 0.55), 0.012, "chrome", 10)
        for x, yy in ((-0.28, 0.23), (0.38, 0.17)): p.box((x, y * yy, 0.15), (0.05, 0.05, 0.07), "grey", 0.01); p.tube((x, y * yy - 0.016, 0.062), (x, y * yy + 0.016, 0.062), 0.062, "rubber", 20)
    p.tube((-0.46, -0.27, 1.04), (-0.46, 0.27, 1.04), 0.02, "yellow", 14)
    for y in (-0.27, 0.27): p.ball((-0.46, y, 1.04), 0.024, "ink", seg=12)
    if fill:
        r = random.Random(11)
        for lay in range(fill):
            for a in range(5):
                for b in range(3):
                    if r.random() < 0.88: good(p, r.randrange(8), (-0.27 + a * 0.15 + r.uniform(-.02, .02), -0.14 + b * 0.14 + r.uniform(-.02, .02), 0.56 + lay * 0.14), r.uniform(0, 180))
    return p.mesh()

def checkout():
    """Along X: belt from -2.1 to -0.3, scanner at 0, packing end to 1.7. Shoppers at +Y, the cashier at -Y."""
    p = Part("checkout")
    p.box((-1.2, 0, 0.42), (1.86, 0.56, 0.78), "counter", 0.02); p.box((-1.2, 0, 0.07), (1.8, 0.5, 0.14), "ink")
    p.box((-1.2, 0, 0.83), (1.86, 0.6, 0.05), "steeltop", 0.01); p.box((-1.22, 0, 0.86), (1.76, 0.42, 0.02), "beltblack", 0.004)
    p.box((-1.2, 0.29, 0.5), (1.8, 0.012, 0.16), "yellow")
    p.box((0, 0, 0.42), (0.56, 0.56, 0.78), "counter", 0.02); p.box((0, 0, 0.07), (0.56, 0.5, 0.14), "ink"); p.box((0, 0, 0.835), (0.58, 0.6, 0.05), "steeltop", 0.01)
    p.box((0, 0.02, 0.863), (0.3, 0.3, 0.012), "glass", 0.004); p.box((0, 0.02, 0.871), (0.2, 0.012, 0.004), "red"); p.box((0, 0.02, 0.871), (0.012, 0.2, 0.004), "red")
    p.box((1.0, 0, 0.42), (1.46, 0.56, 0.72), "counter", 0.02); p.box((1.0, 0, 0.07), (1.4, 0.5, 0.14), "ink"); p.box((1.0, 0, 0.8), (1.46, 0.6, 0.04), "steeltop", 0.01)
    for y in (-0.29, 0.29): p.box((1.0, y, 0.85), (1.46, 0.02, 0.09), "steeltop", 0.006)
    p.box((1.72, 0, 0.85), (0.02, 0.6, 0.09), "steeltop", 0.006); p.box((1.0, 0.29, 0.5), (1.4, 0.012, 0.16), "yellow")
    p.box((0.32, -0.22, 1.12), (0.05, 0.34, 0.24), "ink", 0.01, rot=[(-25, "Z")]); p.box((0.292, -0.232, 1.12), (0.006, 0.29, 0.19), "screen", rot=[(-25, "Z")]); p.tube((0.33, -0.22, 0.85), (0.33, -0.22, 1.02), 0.022, "ink", 12)
    p.tube((0.3, 0.24, 0.84), (0.3, 0.24, 1.02), 0.016, "ink", 10); p.box((0.3, 0.26, 1.06), (0.1, 0.14, 0.04), "ink", 0.012, rot=[(28, "X")]); p.box((0.3, 0.275, 1.085), (0.07, 0.05, 0.006), "screen", rot=[(28, "X")])
    p.tube((-0.36, -0.36, 0), (-0.36, -0.36, 2.0), 0.022, "graphite", 12)
    return p.mesh()
def lamp(on): p = Part("lamp"); p.box((-0.36, -0.36, 2.12), (0.24, 0.24, 0.26), "lampgreen" if on else "grey", 0.04); return p.mesh()
def gate():
    p = Part("gate")
    for y in (-0.36, 0.36): p.tube((0, y, 0), (0, y, 0.95), 0.028, "graphite", 14); p.tube((0, y, 0), (0, y, 0.03), 0.11, "graphite", 20)
    p.box((0, 0, 0.86), (0.045, 0.7, 0.09), "red", 0.01)
    for y in (-0.18, 0.1): p.box((0, y, 0.86), (0.048, 0.1, 0.092), "white", 0.004)
    return p.mesh()
