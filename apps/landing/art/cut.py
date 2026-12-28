"""Cut-out pieces for the live scenes: each model once per view and heading, and its shadow apart.
blender -b --factory-startup -P cut.py -- OUT [only,these]
View "top" looks straight down, "iso" at an angle. The floor point (0, 0, 0) of each piece is in the list."""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector
from kit import *
import assets as A
out = sys.argv[sys.argv.index("--") + 1]
only = (sys.argv + [""])[sys.argv.index("--") + 2]
os.makedirs(out, exist_ok=True)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
sc = bpy.context.scene
mat("floor", "#c9c9c0", 0.45)
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = srgb("#e9eef2")
w.node_tree.nodes["Background"].inputs[1].default_value = 0.62
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.angle, sun.color = 3.1, math.radians(5), (1, 0.955, 0.88)
so = bpy.data.objects.new("sun", sun)
so.rotation_euler = (math.radians(38), math.radians(-14), math.radians(-62))
sc.collection.objects.link(so)
SUN = so.rotation_euler.to_matrix() @ Vector((0, 0, -1))
fl = Part("ground"); fl.box((0, 0, -0.05), (120, 120, 0.1), "floor"); fl = put(fl.mesh())
cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.clip_end = 400
co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
AZ, EL = math.radians(30), math.radians(36)
VIEWS = {}
f = Vector((math.sin(AZ) * math.cos(EL), math.cos(AZ) * math.cos(EL), -math.sin(EL)))
r = Vector((math.cos(AZ), -math.sin(AZ), 0)); u = r.cross(f)
VIEWS["iso"] = (r, u, f, 60)
VIEWS["top"] = (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, -1)), 76)
rd = sc.render; rd.engine = "CYCLES"
cp = bpy.context.preferences.addons["cycles"].preferences
cp.compute_device_type = "CUDA"; cp.get_devices()
for d in cp.devices: d.use = d.type == "CUDA"
cy = sc.cycles; cy.device = "GPU"; cy.samples, cy.use_adaptive_sampling, cy.adaptive_threshold = 96, True, 0.02
cy.use_denoising, cy.denoiser = True, "OPENIMAGEDENOISE"
cy.max_bounces, cy.diffuse_bounces = 5, 3
rd.film_transparent = True; rd.use_persistent_data = True
sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.view_settings.exposure = 0.35
rd.image_settings.file_format = "PNG"; rd.image_settings.color_mode = "RGBA"

def shoot(name, view, objs, shadow=True):
    if only and not any(name.startswith(x) for x in only.split(",")): return
    r, u, f, ppm = VIEWS[view]
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    pts, sh = [], []
    for o in objs:
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            pts.append((p.dot(r), p.dot(u)))
            q = p + SUN * (max(0, p.z) / -SUN.z)
            sh.append((q.dot(r), q.dot(u)))
    for kind, ps in (("o", pts), ("s", pts + sh)) if shadow else (("o", pts),):
        x0, x1 = min(p[0] for p in ps) - 0.12, max(p[0] for p in ps) + 0.12
        y0, y1 = min(p[1] for p in ps) - 0.12, max(p[1] for p in ps) + 0.12
        if kind == "s": x0, x1, y0, y1 = x0 - 0.4, x1 + 0.4, y0 - 0.4, y1 + 0.4
        W, H = math.ceil((x1 - x0) * ppm), math.ceil((y1 - y0) * ppm)
        rd.resolution_x, rd.resolution_y = W, H
        cam.sensor_fit = "HORIZONTAL"; cam.ortho_scale = W / ppm
        c = r * (x0 + W / ppm / 2) + u * (y0 + H / ppm / 2) - f * 120
        co.matrix_world = Matrix(((r.x, u.x, -f.x, c.x), (r.y, u.y, -f.y, c.y), (r.z, u.z, -f.z, c.z), (0, 0, 0, 1)))
        fl.is_shadow_catcher = kind == "s"; fl.visible_camera = kind == "s"
        for o in objs: o.visible_camera = kind == "o"
        rd.filepath = f"{out}/{view}.{name}.{kind}.png"
        bpy.ops.render.render(write_still=True)
        LIST[f"{view}.{name}.{kind}"] = {"ax": round(-x0 * ppm, 2), "ay": round((y0 + H / ppm) * ppm, 2), "ppm": ppm}
    print("CUT", name, W, H, flush=True)

LIST = {}
def turned(objs, deg):
    e = empty("e")
    for o in objs:
        if o.parent is None: o.parent = e
    e.rotation_euler = (0, 0, math.radians(deg))
    return e
def wipe():
    for o in list(bpy.data.objects):
        if o not in (co, so, fl): bpy.data.objects.remove(o)
def meshes(): return [o for o in bpy.data.objects if o.type == "MESH" and o is not fl]
def worker(x, y, rz, k):
    g = put(person, (x, y, 0), rz + (0, 14, -10, 20)[k])
    for s, a in ((-1, (-0.25, -0.6, -0.35, -0.05)[k]), (1, (-0.5, -0.15, -0.6, -0.3)[k])):
        o = put(arm, (0, s * 0.24, 1.4), parent=g); o.rotation_euler = (0, a, -s * 0.22)
person, arm, ben, palme = A.person(), A.arm(), A.bench(), A.pallet()
fb, fi, ff, dr = A.forklift_body(), A.forklift_inner(), A.forklift_forks(), A.person(True, "wheel")
L = {"cartons": A.load("cartons", 3), "cartonsb": A.load("cartons", 8), "wrapped": A.load("wrapped", 5), "totes": A.load("totes", 2)}
car = A.carton()

def truck(load):
    g = empty("t"); put(fb, parent=g); put(dr, (-0.68, 0, 0.13), parent=g); put(fi, parent=g)
    k = put(ff, parent=g); k.location = (0, 0, 0.32 if load else 0.05)
    if load:
        d = empty("l", (1.13, 0, -0.146), k); put(L[load], parent=d); put(palme, parent=d)
    return g
# ---- from above
for k in range(4): worker(0, 0, 90, k); shoot(f"worker{k}", "top", meshes()); wipe()
put(ben); shoot("bench", "top", meshes()); wipe()
put(car); shoot("carton", "top", meshes()); wipe()
put(A.roller_conveyor(6.0, 0.62, 0.55)); shoot("belt", "top", meshes()); wipe()
# ---- at an angle
for load in (None, "wrapped", "cartons", "totes"):
    for i in range(24):
        turned([truck(load)], i * 15); shoot(f"lift{'' if not load else load[0]}{i}", "iso", meshes()); wipe()
for n, m in L.items():
    for a in (0, 90):
        e = turned([put(m), put(palme)], a); shoot(f"{n}{a}", "iso", meshes()); wipe()
put(palme); shoot("pallet", "iso", meshes()); wipe()
put(car); shoot("carton", "iso", meshes()); wipe()
put(A.roller_conveyor(9.0, 0.62, 0.55)); shoot("belt9", "iso", meshes()); wipe()
put(A.roller_conveyor(4.6, 0.62, 0.55)); shoot("belt4", "iso", meshes()); wipe()
for k in range(4): put(ben); worker(0, -0.83, 90, k); shoot(f"desk{k}", "iso", meshes()); wipe()
*rm, L1, L2 = A.robot_parts()
def robot(u, held):
    a0, a1, r0, r1 = math.radians(232), math.radians(318), 1.75, 1.8
    t = smooth(u); a, rr = lerp(a0, a1, t), lerp(r0, r1, t) - 0.3 * math.sin(math.pi * t)
    z = 0.9 + 0.95 * smooth(min(1, u * 3.2)) if u < 0.5 else lerp(1.85, 0.62, smooth((u - 0.62) / 0.38))
    g = empty("r"); put(rm[0], parent=g); tur = put(rm[1], (0, 0, 0.6), parent=g); tur.rotation_euler = (0, 0, a)
    h = z + 0.42 - 0.95 + 0.0; d = min(math.hypot(rr, h), L1 + L2 - 0.001)
    low = math.atan2(h, rr) + math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))
    ex, ez = L1 * math.cos(low), L1 * math.sin(low); up = math.atan2(h - ez, rr - ex)
    o = put(rm[2], (0, 0, 0.35), parent=tur); o.rotation_euler = (0, math.pi / 2 - low, 0)
    o = put(rm[3], (ex, 0, 0.35 + ez), parent=tur); o.rotation_euler = (0, -up, 0)
    put(rm[4], (rr, 0, 0.35 + h), parent=tur)
    p = (rr * math.cos(a), rr * math.sin(a), z); put(rm[5], p, parent=g)
    if held: put(car, (p[0], p[1], z - 0.34), parent=g)
for i in range(13):
    for held in (0, 1): robot(i / 12, held); shoot(f"robot{'h' if held else 'e'}{i}", "iso", meshes()); wipe()
# racks along X, filled
import random
R = random.Random(4)
def fill(rk, bays, levels):
    for b in range(bays):
        for lv in range(levels + 1):
            for s in (-0.62, 0.62):
                if R.random() < 0.9:
                    q = put(L[R.choice(list(L))], (0, (b + 0.5) * A.BAY + s, lv * A.LEVEL + (0.02 if lv else 0)), 90 if False else 0, parent=rk); put(palme, q.location, parent=rk)
rk = put(A.rack(5, 2), (0, 0, 0), -90); fill(rk, 5, 2); shoot("rack", "iso", meshes()); wipe()
put(A.dock_wall(8.0, [4.0]), (0, -4, 0)); t = put(A.trailer(), (0.75, 0, 0)); shoot("dock", "iso", meshes(), True); wipe()
# ---- the supermarket, from above
import shop as S
VIEWS["shop"] = (*VIEWS["top"][:3], 96)
for i in range(5):
    for h in range(8): put(S.shopper(i), rz=h * 45); shoot(f"shop{i}h{h}", "shop", meshes()); wipe()
    for k in range(2): put(S.shopper(i, "reach", k), rz=-90); shoot(f"shop{i}r{k}", "shop", meshes()); wipe()
for n in range(4):
    for h in range(8): put(S.trolley(n), rz=h * 45); shoot(f"shopc{n}h{h}", "shop", meshes()); wipe()
for k in range(4): put(S.cashier(k), rz=90); shoot(f"shopk{k}", "shop", meshes()); wipe()
put(S.checkout()); shoot("shopdesk", "shop", meshes()); wipe()
for k in range(2): put(S.lamp(k)); shoot(f"shoplamp{k}", "shop", meshes()); wipe()
put(S.gate()); shoot("shopgate", "shop", meshes()); wipe()
for k in range(8): put(S.goods(k), (0, 0, 0)); shoot(f"shopg{k}", "shop", meshes()); wipe()
f0 = f"{out}/list.json"
old = json.load(open(f0)) if os.path.exists(f0) else {}
old.update(LIST); json.dump(old, open(f0, "w"))
