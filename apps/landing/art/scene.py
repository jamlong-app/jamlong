"""The floor, and what happens on it. Every motion repeats after T seconds, and
nothing appears without a cause: trailer, forklift, conveyor, crane, rack; and
pick area, carton line, waiting line, robot, wrapper, trailer.

blender -b --factory-startup -P scene.py -- OUT FIRST LAST STEP WIDTH SAMPLES
"""
import json, math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector
from bpy_extras.object_utils import world_to_camera_view
from kit import *
import assets as A

out, first, last, step, width, samples = (sys.argv[sys.argv.index("--") + 1 :] + [None] * 6)[:6]
first, last, step, width, samples = (int(v) for v in (first, last, step, width, samples))
T, FPS = 16.0, 24
N = int(T * FPS)

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
sc = bpy.context.scene
R = random.Random(11)

# ---------------------------------------------------------------- floor
FLOOR = mat("floor", "#c9c9c0", 0.42)
m = bpy.data.materials["floor"]
n, l = m.node_tree.nodes, m.node_tree.links
b = n["Principled BSDF"]
tc = n.new("ShaderNodeTexCoord")
big, fine = n.new("ShaderNodeTexNoise"), n.new("ShaderNodeTexNoise")
big.inputs["Scale"].default_value, big.inputs["Detail"].default_value = 0.22, 5
fine.inputs["Scale"].default_value, fine.inputs["Detail"].default_value = 9, 8
for t in (big, fine):
    l.new(tc.outputs["Object"], t.inputs["Vector"])
mix = n.new("ShaderNodeMath")
mix.operation = "MULTIPLY_ADD"
mix.inputs[1].default_value = 0.35
l.new(fine.outputs["Fac"], mix.inputs[0])
l.new(big.outputs["Fac"], mix.inputs[2])
mr = n.new("ShaderNodeMapRange")
mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = 0.4, 0.95
mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = 0.94, 1.05
l.new(mix.outputs[0], mr.inputs["Value"])
hs = n.new("ShaderNodeHueSaturation")
hs.inputs["Color"].default_value = srgb("#c9c9c0")
l.new(mr.outputs["Result"], hs.inputs["Value"])
l.new(hs.outputs["Color"], b.inputs["Base Color"])
rr = n.new("ShaderNodeMapRange")
rr.inputs["To Min"].default_value, rr.inputs["To Max"].default_value = 0.3, 0.55
l.new(big.outputs["Fac"], rr.inputs["Value"])
l.new(rr.outputs["Result"], b.inputs["Roughness"])
mat("joint", "#a5a59c", 0.8)
mat("lineW", "#f1f1ec", 0.6, noise=0.05, scale=6)
mat("lineY", "#eab308", 0.55, noise=0.08, scale=6)
mat("lineB", "#1f5a94", 0.6, noise=0.08, scale=6)
mat("lineG", "#2c6b3b", 0.6, noise=0.08, scale=6)

f = Part("ground")
f.box((24.3 - 300, 0, -0.25), (600, 900, 0.5), "floor")
f.box((24.3 + 300, 0, -1.5), (600, 900, 0.5), "asphalt")
for d in (-9.4, -4.2, 1.0, 6.2, 11.4, 16.6, 21.8, 27.0):
    f.box((32.5, d, -1.2485), (15.0, 0.12, 0.003), "lineW")
for i in range(-30, 5):
    f.box((i * 6 - 0.9, 0, 0.0004), (0.022, 500, 0.0008), "joint")
for i in range(-20, 41):
    f.box((-125.7, i * 6 + 0.8, 0.0004), (300, 0.022, 0.0008), "joint")


def stripe(a, b, m="lineY", w=0.1, dash=None):
    a, b = Vector((*a, 0)), Vector((*b, 0))
    d = b - a
    ang = math.degrees(math.atan2(d.y, d.x))
    if not dash:
        f.box((*((a + b) / 2).xy, 0.0015), (d.length + w, w, 0.002), m, rot=[(ang, "Z")])
        return
    k = max(1, round(d.length / dash))
    for i in range(k):
        c = a + d * ((i + 0.5) / k)
        f.box((c.x, c.y, 0.0015), (d.length / k * 0.62, w, 0.002), m, rot=[(ang, "Z")])


def zone(x0, y0, x1, y1, m="lineY", w=0.09, dash=None):
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        stripe(a, b, m, w, dash)


# lanes of the forklifts
stripe((10.0, 5.9), (23.0, 5.9))
stripe((10.0, 0.15), (16.9, 0.15))
for i in range(5):  # crossing
    f.box((10.6 + 0.0 * i, 0.75 + i * 1.05, 0.0015), (2.0, 0.5, 0.002), "lineW")
# waiting zones in the colours of the app
zone(8.6, -3.95, 13.45, -2.45, "lineB", 0.08, 0.5)
zone(16.1, -7.75, 22.9, -5.85, "lineG", 0.08, 0.5)
# staging lanes by dock 2
for i in range(4):
    stripe((19.4, -4.6 + i * 1.25), (22.7, -4.6 + i * 1.25))
put(f.mesh())

# ---------------------------------------------------------------- racks
RY, LV, BY = 9.6, 4, 5
rackme = A.rack(BY, LV)
kinds = ["cartons", "cartons", "wrapped", "wrapped", "totes", "drums"]
loads = [A.load(k, i) for i, k in enumerate(("cartons", "cartons", "cartons", "cartons", "wrapped", "wrapped",
                                             "wrapped", "totes", "totes", "drums"))]
palme = A.pallet()
racks = [5.0, 8.0, 9.2, 12.3, 13.5, 16.6]
HIDDEN = (0, 3, 2)  # rack, bay, level of the crane's target
for i, x in enumerate(racks):
    put(rackme, (x, RY, 0))
    for bay in range(BY):
        for lv in range(LV + 1):
            for s in (-1, 1):
                if (i, bay, lv) == HIDDEN and s == 1 or R.random() < 0.1:
                    continue
                y = RY + (bay + 0.5) * A.BAY + s * 0.63 + R.uniform(-0.03, 0.03)
                z = lv * A.LEVEL + (0.0 if lv else 0.0)
                if lv:
                    z -= 0.0
                me = R.choice(loads)
                put(me, (x + R.uniform(-0.03, 0.03), y, z + 0.005), 180 if R.random() < 0.4 else 0)
                put(palme, (x, y, z + 0.005))

# ---------------------------------------------------------------- crane aisles
AX = [6.5, 10.75, 15.05]
aisle = Part("rails")
for x in AX:
    aisle.box((x, RY + 7, 0.04), (0.08, 15.5, 0.08), "steel")
    aisle.box((x, RY + 7, LV * A.LEVEL + 1.55), (0.1, 15.5, 0.1), "steeldark")
put(aisle.mesh())
CH = LV * A.LEVEL + 1.4
mastme, carme = A.crane_mast(CH), A.crane_carriage()
masts = [put(mastme, (x, RY + 2, 0)) for x in AX]
cars = [put(carme, (0, 0, 0.7), parent=q) for q in masts]

# infeed for pallets
CPH = 0.5
o = put(A.roller_conveyor(7.0, 1.3, CPH, 0.16, r=0.045), (AX[0], 3.2, 0), 90)
for x in AX[1:]:
    put(A.roller_conveyor(2.6, 1.3, CPH, 0.16, r=0.045), (x, RY - 2.1, 0), 90)
put(R.choice(loads[:4]), (AX[1], RY - 1.2, CPH))
put(palme, (AX[1], RY - 1.2, CPH))

# ---------------------------------------------------------------- pick area and carton line
LH, LW, LX, LY, BR = 0.6, 0.5, 0.0, -3.2, 1.2
END = 13.12
put(A.roller_conveyor(11.0, LW, LH, 0.095), (LX, 9.0, 0), -90)
put(A.roller_curve(BR, LW, LH), (LX + BR, LY + BR, 0), 180)
put(A.roller_conveyor(END - BR, LW, LH, 0.095), (LX + BR, LY, 0))
stop = Part("stop")
stop.box((END + 0.03, LY, LH + 0.1), (0.05, 0.5, 0.24), "yellow", 0.01)
stop.tube((8.6, LY - 0.36, LH - 0.02), (8.6, LY - 0.36, LH + 0.22), 0.025, "ink", 12)
stop.tube((11.9, LY - 0.36, LH - 0.02), (11.9, LY - 0.36, LH + 0.22), 0.025, "ink", 12)
put(stop.mesh())
put(A.tunnel(), (3.6, LY, 0))
for i in range(3):
    put(A.flow_rack(), (2.1, 0.7 + i * 2.75, 0))
ben = A.bench()
for x in (6.4, 9.0):
    put(ben, (x, -0.35, 0))
pstand, parm = A.person(), A.arm()


def worker(x, y, rz):
    g = put(pstand, (x, y, 0), rz)
    arms = [put(parm, (0.0, s * 0.24, 1.4), parent=g) for s in (-1, 1)]
    return g, arms


workers = [worker(6.35, -1.18, 90), worker(9.0, -1.18, 90), worker(0.98, 3.1, 0), worker(0.98, 7.2, 0),
           worker(11.5, -5.6, 30)]

# ---------------------------------------------------------------- robot cell
RB = Vector((14.3, -4.85, 0))
PX, PY = 14.95, -6.8
*rm, L1, L2 = A.robot_parts()
rbase = put(rm[0], RB)
rtur = put(rm[1], RB + Vector((0, 0, 0.6)))
rlow = put(rm[2], (0, 0, 0.35), parent=rtur)
rup = put(rm[3], (0, 0, 0.35), parent=rtur)
rwri = put(rm[4], (0, 0, 0), parent=rtur)
rgrip = put(rm[5], (0, 0, 0))
put(A.roller_conveyor(11.0, 0.95, CPH, 0.14, r=0.04), (12.9, PY, 0))
fen = A.fence(4)
put(fen, (11.6, -1.95, 0))
put(A.fence(2), (17.6, -4.95, 0), 90)
disp = Part("dispenser")
for x in (12.62, 13.98):
    for y in (PY - 0.62, PY + 0.62):
        disp.box((x, y, 0.95), (0.09, 0.09, 1.9), "yellow", 0.008)
for y in (PY - 0.62, PY + 0.62):
    disp.box((13.3, y, 1.88), (1.4, 0.07, 0.09), "yellow", 0.008)
disp.box((16.2, -3.0, 0.8), (0.8, 0.45, 1.6), "white", 0.02)  # its cabinet
disp.box((16.2, -3.23, 1.2), (0.4, 0.01, 0.25), "screen")
disp.tube((16.45, -3.0, 1.6), (16.45, -3.0, 1.9), 0.035, "lampgreen", 14)
put(disp.mesh())
for k in range(5):
    put(palme, (13.3, PY, CPH + 0.02 + 0.15 * (k + 1)))

# wrapper with a turning arm
WX = 20.0
wr = Part("wrapper")
for x in (WX - 0.9, WX + 0.9):
    for y in (PY - 1.0, PY + 1.0):
        wr.box((x, y, 1.35), (0.12, 0.12, 2.7), "white", 0.012)
        wr.box((x, y, 0.01), (0.26, 0.26, 0.02), "steeldark")
    wr.box((x, PY, 2.65), (0.12, 2.1, 0.16), "white", 0.012)
for y in (PY - 1.0, PY + 1.0):
    wr.box((WX, y, 2.65), (1.9, 0.12, 0.16), "white", 0.012)
wr.box((WX, PY, 2.72), (0.4, 2.0, 0.14), "graphite", 0.012)
wr.tube((WX, PY, 2.4), (WX, PY, 2.7), 0.2, "yellow", 28)
wr.box((WX - 0.9, PY - 1.1, 1.3), (0.3, 0.12, 0.45), "graphite", 0.01)
put(wr.mesh())
wa = Part("warm")
wa.box((0.42, 0, 0), (1.05, 0.1, 0.09), "yellow", 0.01)
wa.box((0.9, 0, -0.72), (0.08, 0.1, 1.5), "yellow", 0.01)
wa.tube((0.86, 0.14, -1.35), (0.86, 0.14, -0.85), 0.1, "wrap", 24)
warm = put(wa.mesh(), (WX, PY, 2.38))

# ---------------------------------------------------------------- docks
DOORS = [-6.8, -1.6, 3.6, 8.8, 14.0]
W0 = -10.2
put(A.dock_wall(27.5, [d - W0 for d in DOORS]), (24.0, W0, 0))
cd = Part("closed")  # closed door at dock 4, which has no trailer
for k in range(8):
    cd.box((24.02, 8.8, 0.2 + k * 0.385), (0.06, 2.84, 0.37), "white", 0.012)
put(cd.mesh())
trl = A.trailer()
for d in (-6.8, -1.6, 3.6, 14.0):
    put(trl, (24.75, d, 0))
trc = A.tractor()
for d in (-1.6, 14.0):
    put(trc, (24.75 + 11.6, d, -1.25))
for i, d in enumerate(DOORS):
    text(str(i + 1), 0.8, "ink", (23.985, d - 2.1, 3.35), (90, 0, -90))
staged = [(19.95, 0, 0), (21.3, 0, 4), (19.95, 1, 5), (21.3, 1, 1), (22.6, 1, 6), (21.3, 2, 7), (22.6, 2, 2)]
for x, i, k in staged:
    y = -4.6 + 1.25 * (i + 0.5)
    put(loads[k], (x, y, 0))
    put(palme, (x, y, 0))
for i in range(3):  # freight inside trailer 2 and 5
    for y in (-0.55, 0.55):
        for d in (-1.6, 14.0):
            put(R.choice(loads), (26.5 + i * 1.3, d + y, 0))

# ---------------------------------------------------------------- forklifts


def bez(p, k=40):
    p = [Vector(q) for q in p]
    return [p[0] * (1 - t) ** 3 + p[1] * 3 * t * (1 - t) ** 2 + p[2] * 3 * t * t * (1 - t) + p[3] * t**3
            for t in (i / k for i in range(k + 1))]


def line(*bs):
    pts = []
    for b in bs:
        q = bez(b)
        pts += q if not pts else q[1:]
    s = [0]
    for a, b in zip(pts, pts[1:]):
        s.append(s[-1] + (b - a).length)
    return pts, s


def at(L, d):
    pts, s = L
    d = min(max(d, 0), s[-1])
    for i in range(1, len(s)):
        if d <= s[i]:
            break
    u = (d - s[i - 1]) / (s[i] - s[i - 1])
    p = pts[i - 1].lerp(pts[i], u)
    i0, i1 = max(i - 2, 0), min(i + 1, len(pts) - 1)
    t0 = (pts[min(i, len(pts) - 1)] - pts[i - 1]).normalized()
    a = (pts[i - 1] - pts[max(i - 2, 0)]).normalized() if i > 1 else t0
    c = (pts[i1] - pts[i]).normalized() if i < len(pts) - 1 else t0
    d = (a + t0).lerp(t0 + c, u)
    return p, math.atan2(d.y, d.x)


DY = 3.6
S1 = line([(25.4, DY), (22.6, DY), (21.9, DY), (21.0, DY)], [(21.0, DY), (19.2, DY), (18.4, 2.6), (18.4, -0.6)])
S2 = line([(18.4, -0.6), (18.4, 1.0), (17.6, 1.7), (15.8, 1.7)], [(15.8, 1.7), (12.6, 1.7), (11.6, 4.0), (7.62, 4.0)])
S3 = line([(7.62, 4.0), (8.6, 4.0), (9.2, 4.0), (10.0, 4.0)], [(10.0, 4.0), (12.0, 4.0), (13.2, 4.6), (13.2, 6.5)])
S4 = line([(13.2, 6.5), (13.2, 5.0), (14.2, 4.5), (16.4, 4.5)], [(16.4, 4.5), (20.2, 4.5), (20.2, DY), (25.4, DY)])
plan = [("pick", 0, 1.8), (S1, 1.8, 6.2, -1), (S2, 6.2, 12.8, 1), ("drop", 12.8, 15.0), (S3, 15.0, 18.8, -1),
        (S4, 18.8, 25.6, 1), ("rest", 25.6, 32.0)]


def trap(u, a=0.22):
    """Speed up, cruise, slow down."""
    v = 1 / (1 - a)
    if u < a:
        return v * u * u / (2 * a)
    if u > 1 - a:
        return 1 - v * (1 - u) ** 2 / (2 * a)
    return v * (u - a / 2)


TR = 0.32  # fork height for driving
CARRY = CPH + 0.14


def fork_state(t):
    t %= 32.0
    p, h, z, loaded = Vector((25.4, DY)), 0.0, 0.05, False
    for s in plan:
        if not s[1] <= t < s[2]:
            continue
        u = (t - s[1]) / (s[2] - s[1])
        if s[0] == "pick":
            z, loaded = lerp(0.05, TR, smooth(u * 1.4 - 0.2)), True
        elif s[0] == "drop":
            p, h = Vector((7.62, 4.0)), math.pi
            z, loaded = lerp(CARRY + 0.16, CARRY - 0.03, smooth(u * 1.6)), u < 0.62
        elif s[0] == "rest":
            z = 0.05
        else:
            L = s[0]
            p, h = at(L, trap(u) * L[1][-1])
            if s[3] < 0:
                h += math.pi
            if L is S1:
                z, loaded = TR, True
            elif L is S2:
                z, loaded = lerp(TR, CARRY + 0.16, smooth(u * 2.2 - 1.05)), True
            elif L is S3:
                z = lerp(CARRY - 0.03, 0.12, smooth(u * 2 - 0.9))
            else:
                z = lerp(0.12, 0.05, smooth(u * 3 - 2))
        break
    return p, h, z, loaded


for i in range(320):  # both share the lanes, so they must never meet
    t = i / 10
    a, b_ = fork_state(t), fork_state(t + 16)
    c = [Vector((q[0].x, q[0].y)) + Vector((math.cos(q[1]), math.sin(q[1]))) * o for q in (a, b_) for o in (-1.3, 0, 1.1)]
    dmin = min((x - y).length for x in c[:3] for y in c[3:])
    if dmin < 1.75:
        print("CLOSE", t, round(dmin, 2))

fb, fi, ff, dr = A.forklift_body(), A.forklift_inner(), A.forklift_forks(), A.person(True, "wheel")
trucks = []
for k in range(2):
    g = empty(f"truck{k}")
    put(fb, parent=g)
    put(dr, (-0.68, 0, 0.13), parent=g)
    inner = put(fi, parent=g)
    forks = put(ff, parent=g)
    ld = empty(f"fl{k}", (1.13, 0, -0.146 + 0.0), forks)
    parts = [put(loads[4 + 0], parent=ld), put(palme, parent=ld)]
    trucks.append((g, inner, forks, parts))

# pallets on the infeed, and the one that the crane takes
INV = 0.5
infeed = []
for k in range(2):
    g = empty(f"in{k}")
    infeed.append((g, [put(loads[4], parent=g), put(palme, parent=g)]))
T_DROP = 12.8 + 0.62 * 2.2  # forks are free
Y0, Y1 = 4.0, RY + 0.75
T_ARR = T_DROP + 0.5 + (Y1 - Y0) / INV
cg = empty("craned")
craned = [put(loads[4], parent=cg), put(palme, parent=cg)]

# ---------------------------------------------------------------- carton line: a small simulation
V, PITCH = 0.65, 0.592
ARC = BR * math.pi / 2
S_END = 11.0 + ARC + (END - BR) - 0.29 - 0.01
arrive = [0.0, 1.2, 2.3, 5.2, 6.3, 9.4, 10.5, 11.6]
RC = 3.2  # seconds for one trip of the robot
grips = [0.75 + RC * k for k in range(4)]
DT = 1 / 240


def simulate():
    """Cartons roll until they touch the one in front. The robot takes two."""
    line_, rec, no = [], {}, 0
    warm = 6
    for i in range(int((warm + 1) * T / DT) + 2):
        t = i * DT
        ph = t % T
        for a in arrive:
            if abs(ph - a) < DT / 2:
                line_.append([0.0, no])
                no += 1
        for g in grips:
            if abs(ph - g) < DT / 2 and t > 3 * T:
                assert len(line_) > 1 and line_[1][0] >= S_END - PITCH - 0.005, ("robot waits", t, line_[:2])
                line_ = line_[2:]
        prev = None
        for c in line_:
            c[0] = min(c[0] + V * DT, S_END if prev is None else prev - PITCH)
            prev = c[0]
        if t >= warm * T - DT / 2:
            j = (t - warm * T) * FPS
            if abs(j - round(j)) < 1e-6 and round(j) <= N:
                rec[round(j)] = [(c[0], c[1]) for c in line_]
    return rec


REC = simulate()
def waits(r):
    k = 1
    while k < len(r) and r[k - 1][0] - r[k][0] < PITCH + 0.02:
        k += 1
    return k


WAIT = {f_: waits(r) for f_, r in REC.items()}
print("cartons", len(REC[0]), len(REC[N]), "waiting", sorted(set(WAIT.values())),
      "loop error", max(abs(a[0] - b[0]) for a, b in zip(REC[0], REC[N])))
cme = [A.carton(), A.carton(m="carton2")]
cartons = [[put(q) for _ in range(34)] for q in cme]


def on_line(s):
    if s < 11:
        return (LX, 9.0 - s, LH), -90
    if s < 11 + ARC:
        a = (s - 11) / BR
        return (LX + BR - BR * math.cos(a), LY + BR - BR * math.sin(a), LH), -90 + math.degrees(a)
    return (LX + BR + s - 11 - ARC, LY, LH), 0


CZ, GH = 0.345, 0.43  # carton height, wrist above the cups
PICK = Vector((END - 0.01 - PITCH, LY, LH + 0.34))
spots = [Vector((PX, PY + s * 0.196, CPH + 0.144 + CZ * k + 0.34)) for k in range(2) for s in (1, -1)]
SAFE = 2.05


def robot_state(ph):
    """Position of the cups, and which pair they hold."""
    for k, g in enumerate(grips):
        a, sp = g - 0.35, spots[k]
        nxt = grips[k + 1] - 0.35 if k < 3 else T + grips[0] - 0.35
        q = ph if ph >= grips[0] - 0.35 else ph + T
        if not a <= q < nxt:
            continue
        t = q - a
        held = k if 0.35 <= t < 1.95 else None
        if t < 0.35:
            return PICK, 0, held
        if t < 0.8:
            return PICK + Vector((0, 0, (SAFE - PICK.z) * smooth((t - 0.35) / 0.62))), 0, held
        if t < 1.95:  # swing over and down
            u = smooth((t - 0.8) / 0.95)
            return None, (u, (t - 0.8) / 1.15, sp), held
        if t < 2.1:
            return sp, 1, held
        u = smooth((t - 2.1) / (RC - 2.1 if k < 3 else 1.6))
        return None, (1 - u, 1 - (t - 2.1) / (RC - 2.1 if k < 3 else 1.6), sp), held


def polar(p):
    d = p - RB
    a = math.atan2(d.y, d.x)
    return (a if a > 0 else a + math.tau), math.hypot(d.x, d.y)


def cups(ph):
    p, u, held = robot_state(ph)
    if p is not None:
        return p, held
    u, w, sp = u
    w = min(max(w, 0), 1)
    (a0, r0), (a1, r1) = polar(PICK), polar(sp)
    a, r = lerp(a0, a1, u), lerp(r0, r1, u) - 0.35 * math.sin(math.pi * u)
    up = PICK.z + (SAFE - PICK.z) * smooth(0.62 * 0 + min(1, (0.45 / 0.62) + w * 1.2)) if u < 0.5 else None
    if held is None:  # way back
        up = lerp(PICK.z, SAFE, smooth(w * 3.2)) if u < 0.5 else lerp(SAFE, sp.z, smooth((w - 0.72) / 0.28))
    elif u >= 0.5:
        up = lerp(SAFE, sp.z, smooth((w - 0.66) / 0.34))
    return Vector((RB.x + r * math.cos(a), RB.y + r * math.sin(a), up)), held


def pose(p):
    a, r = polar(p)
    h = p.z + GH - 0.95
    d = min(math.hypot(r, h), L1 + L2 - 0.001)
    e = math.atan2(h, r)
    k = math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))
    low = e + k  # above the horizon
    ex, ez = L1 * math.cos(low), L1 * math.sin(low)
    up = math.atan2(h - ez, r - ex)
    rtur.rotation_euler = (0, 0, a)
    rlow.rotation_euler = (0, math.pi / 2 - low, 0)
    rup.location = (ex, 0, 0.35 + ez)
    rup.rotation_euler = (0, -up, 0)
    rwri.location = (r, 0, 0.35 + h)
    rgrip.location = p


held = [put(cme[0]) for _ in range(2)]
# outgoing pallets: k is the age in loops
OV = 0.62
mat("film", "#e9f2f4", 0.08, coat=1.0, alpha=0.3)
fm = Part("film")
fm.box((0, 0, 0.42), (1.19, 0.81, 0.72), "film", 0.02)
fm = fm.mesh()
outp = []
for k in range(3):
    g = empty(f"out{k}")
    put(palme, parent=g)
    cs = [[put(cme[0], (s2 * PITCH / 2, s * 0.196, 0.144 + CZ * lv), parent=g) for s2 in (-1, 1)]
          for lv in range(2) for s in (1, -1)]
    outp.append((g, cs, put(fm, parent=g)))
T_DONE = grips[3] - 0.35 + 2.15
T_NEW = T_DONE + 0.35


def out_state(k, ph):
    """The pallet that is filled in this loop is k = 0."""
    t = ph + k * T
    leave = T_DONE + 0.1
    if t < leave:
        # it came in during the last seconds of the loop before
        return PX, sum(1 for g in grips if t >= g - 0.35 + 1.95)
    return PX + OV * max(0, t - leave - 0.4) + 0.2 * OV * smooth((t - leave) / 0.4) * 0, 4


newp = put(palme, name="newp")

# ---------------------------------------------------------------- small robots
ring = [(-2.2, 9.5), (-2.2, -9.3), (21.6, -9.3), (21.6, -11.3), (-4.4, -11.3), (-4.4, 9.5)]


def rounded(pts, r):
    res = []
    for i, p in enumerate(pts):
        a, c = Vector(pts[i - 1]), Vector(pts[(i + 1) % len(pts)])
        p = Vector(p)
        u, v = (a - p).normalized(), (c - p).normalized()
        p0, p1 = p + u * r, p + v * r
        for j in range(13):
            t = j / 12
            res.append(p0 * (1 - t) ** 2 + p * 2 * t * (1 - t) + p1 * t * t)
    res.append(res[0])
    out_ = [res[0]]
    for q in res[1:]:
        if (q - out_[-1]).length > 1e-4:
            out_.append(q)
    s = [0]
    for a, c in zip(out_, out_[1:]):
        s.append(s[-1] + (c - a).length)
    return out_, s


RING = rounded(ring, 0.95)
lane = Part("lane")
f = lane
for off, r in ((0.62, 1.5), (-0.62, 0.4)):
    pass
NA, KA = 8, 2
ame, she = A.amr(), [A.amr_shelf(1), A.amr_shelf(2)]
amrs = []
for i in range(NA):
    g = empty(f"amr{i}")
    put(ame, parent=g)
    put(she[i % 2], parent=g)
    amrs.append(g)
stripe((-3.3, 8.2), (-3.3, -9.6))
stripe((-3.3, -10.3), (20.4, -10.3))
put(lane.mesh())

# ---------------------------------------------------------------- light
w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = srgb("#e9eef2")
w.node_tree.nodes["Background"].inputs[1].default_value = 0.62
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.angle, sun.color = 3.1, math.radians(5), (1, 0.955, 0.88)
so = bpy.data.objects.new("sun", sun)
so.rotation_euler = (math.radians(38), math.radians(-14), math.radians(-62))
sc.collection.objects.link(so)

# ---------------------------------------------------------------- camera
cam = bpy.data.cameras.new("c")
co = bpy.data.objects.new("c", cam)
sc.collection.objects.link(co)
sc.camera = co
CAM = json.loads(os.environ.get("CAM", "[[-17,-30,21],[7.2,1.2,1.0],44]"))
co.location = CAM[0]
co.rotation_euler = (Vector(CAM[1]) - Vector(CAM[0])).to_track_quat("-Z", "Y").to_euler()
cam.lens, cam.clip_end = CAM[2], 500
cam.shift_x, cam.shift_y = (CAM + [0, 0])[3:5]

# ---------------------------------------------------------------- state at a time


def show(o, on):
    o.hide_render = not on


def set_time(fr):
    ph = fr / FPS
    info = {}
    # forklifts
    for k, (g, inner, forks, parts) in enumerate(trucks):
        p, h, z, ld = fork_state(ph + 16 * k)
        g.location, g.rotation_euler = (p.x, p.y, 0), (0, 0, h)
        forks.location = (0, 0, z)
        inner.location = (0, 0, max(0, z - 0.9))
        for q in parts:
            show(q, ld)
        info[f"truck{k}"] = [Vector((p.x, p.y, 2.5)), ld]
    # infeed
    for k, (g, parts) in enumerate(infeed):
        t = ph + k * T
        on = T_DROP <= t < T_ARR
        g.location = (AX[0], Y0 + INV * max(0, t - T_DROP - 0.5), CPH)
        for q in parts:
            show(q, on)
    info["infeed"] = sum(1 for k in range(2) if T_DROP <= ph + k * T < T_ARR)
    # crane 1 takes it to its place
    c0 = T_ARR % T
    q = (ph - c0) % T
    ys, zs = RY + (3 + 0.5) * A.BAY + 0.63, 2 * A.LEVEL
    go, back = smooth((q - 0.7) / 4.0), smooth((q - 6.4) / 4.2)
    u = go - back
    y, z = lerp(Y1, ys, u), lerp(CPH, zs, u)
    masts[0].location.y = y
    cars[0].location.z = z + 0.05 + (0.12 if 0.5 < q < 5.2 else 0) * 0
    ex = -1.5 * smooth((q - 4.8) / 0.9)
    cg.location = (AX[0] + ex, y if q < 6.4 else ys, (z if q < 6.4 else zs) + 0.012)
    for o in craned:
        show(o, True)
    info["crane"] = [Vector((AX[0], y, CH + 0.4)), "Storing" if q < 5.7 else "Coming back" if q < 10.6 else "Waiting"]
    for i, (a, c, e) in enumerate(((4.5, 3.5, 1.1), (7.5, -4.0, 2.6))):
        s = math.sin(math.tau * ph / T + e)
        s = math.copysign(smooth(abs(s) * 1.15), s)
        masts[i + 1].location.y = RY + a + c * s
        cars[i + 1].location.z = 3.4 + 2.2 * s * (1 if i else -1)
    # cartons
    used = [0, 0]
    for s, no in REC[fr % N]:
        k = 1 if no % 8 in (2, 5) else 0
        o = cartons[k][used[k]]
        used[k] += 1
        o.location, rz = on_line(s)
        o.rotation_euler = (0, 0, math.radians(rz))
        show(o, True)
    for k in (0, 1):
        for o in cartons[k][used[k] :]:
            show(o, False)
    info["waiting"] = WAIT[fr % N]
    # robot
    p, hd = cups(ph)
    pose(p)
    for i, o in enumerate(held):
        show(o, hd is not None)
        o.location = p + Vector(((i - 0.5) * PITCH, 0, -0.34))
    # outgoing
    n_out = 0
    for k, (g, cs, film) in enumerate(outp):
        x, full = out_state(k, ph)
        g.location = (x, PY, CPH)
        for i, pr in enumerate(cs):
            for o in pr:
                show(o, i < full)
        show(film, x > WX)
        n_out += 1 if full == 4 and x < 24 else 0
    t = ph - T_NEW
    show(newp, t > 0)
    newp.location = (lerp(13.3, PX, smooth(t / (T - T_NEW - 0.1))), PY, CPH)
    info["out"] = n_out
    info["robot"] = [p.copy(), 2 * out_state(0, ph)[1] if ph < T_DONE + 0.1 else 0]
    warm.rotation_euler = (0, 0, -math.tau * 10 * ph / T)
    # small robots
    for i, g in enumerate(amrs):
        d = (RING[1][-1] * (i / NA + KA / NA * ph / T)) % RING[1][-1]
        q, h = at(RING, d)
        g.location, g.rotation_euler = (q.x, q.y, 0), (0, 0, h)
    # people at work
    for i, (g, arms) in enumerate(workers):
        r0 = g.get("r0")
        if r0 is None:
            r0 = g["r0"] = g.rotation_euler.z
        a = math.tau * ph / T
        g.rotation_euler.z = r0 + 0.35 * math.sin(a * (1 + i % 3) + i) + 0.12 * math.sin(a * 5 + i * 2)
        for s, o in zip((-1, 1), arms):
            o.rotation_euler = (0, -0.25 - 0.35 * math.sin(a * (4 + i % 2) + s * 0.8 + i), -s * 0.22)
    if os.environ.get("FOLLOW"):
        # The camera goes with the first forklift from the trailer to the conveyor, then swings back.
        k = 0.45  # how far behind the forklift the camera is, in seconds
        def spot(t):
            t %= T
            if t < 13.0:
                q = fork_state(t)[0]
            else:
                q = Vector((7.62, 4.0)).lerp(Vector((25.4, DY)), smooth((t - 13.0) / 3.0))
            return Vector((min(q.x, 21.5), q.y))
        ts = [ph + (i - 12) / 12 * 1.1 - k for i in range(25)]
        ws = [math.cos((i - 12) / 12.5 * math.pi / 2) for i in range(25)]
        c = sum((spot(t) * w_ for t, w_ in zip(ts, ws)), Vector((0, 0))) / sum(ws)
        ox, oy, oz, aim = json.loads(os.environ["FOLLOW"])
        eye, look = Vector((c.x * 0.8 + 3.2 + ox, c.y * 0.5 + oy, oz)), Vector((c.x * 0.94 + 0.9, c.y, aim))
        co.location = eye
        co.rotation_euler = (look - eye).to_track_quat("-Z", "Y").to_euler()
    return info


ANCH = {"queue": Vector((11.0, LY, 1.35)), "robot": Vector((RB.x, RB.y, 3.35)), "dock": Vector((24, DY, 4.9)),
        "rack": Vector((5.0, RY, 8.2)), "pick": Vector((1.4, 5.5, 2.6)), "out": Vector((WX, PY, 3.0)),
        "amr": Vector((8, -10.3, 0))}

# ---------------------------------------------------------------- render
rd = sc.render
rd.engine = "CYCLES"
cp = bpy.context.preferences.addons["cycles"].preferences
cp.compute_device_type = "CUDA"
cp.get_devices()
for d in cp.devices:
    d.use = d.type == "CUDA"
cy = sc.cycles
cy.device = "GPU"
cy.samples, cy.use_adaptive_sampling, cy.adaptive_threshold = samples, True, 0.015
cy.use_denoising, cy.denoiser = True, "OPENIMAGEDENOISE"
try:
    cy.denoising_use_gpu = True
except Exception:
    pass
cy.seed = 7
cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces = 6, 3, 3, 3
cy.transparent_max_bounces = 6
rd.use_persistent_data = True
rd.resolution_x, rd.resolution_y = width, round(width * 9 / 16)
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = os.environ.get("LOOK", "AgX - Medium High Contrast")
sc.view_settings.exposure = float(os.environ.get("EXPO", "0.35"))
rd.image_settings.file_format = "PNG"
rd.image_settings.compression = 15

os.makedirs(out, exist_ok=True)
track = {}
if first < 0:  # only the labels
    first, last, step = 0, N - 1, 1
    rd.engine = "BLENDER_WORKBENCH"
import time
for fr in range(first, last + 1, step):
    path = f"{out}/f{fr:04d}.png"
    info = set_time(fr)
    bpy.context.view_layer.update()
    v = lambda p: [round(c, 4) for c in (lambda q: (q.x, 1 - q.y))(world_to_camera_view(sc, co, p))]
    track[fr] = {"a": {k: v(p) for k, p in ANCH.items()}, "waiting": info["waiting"], "out": info["out"],
                 "robot": info["robot"][1], "crane": info["crane"][1],
                 "truck": [[*v(info[f"truck{k}"][0]), info[f"truck{k}"][1]] for k in range(2)]}
    if rd.engine == "CYCLES" and not os.path.exists(path):
        t0 = time.time()
        rd.filepath = path
        bpy.ops.render.render(write_still=True)
        print("FRAME", fr, round(time.time() - t0, 2), flush=True)
if last - first + 1 >= N:
    json.dump(track, open(f"{out}/track.json", "w"))
