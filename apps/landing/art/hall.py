"""The empty warehouse behind the moving forklifts.
blender -b --factory-startup -P hall.py -- OUT PPM SAMPLES
View "top" looks straight down, "iso" at an angle. The floor point (0, 0, 0) of each piece is in the list."""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector
from kit import *
import assets as A
out, PPM, SPP = sys.argv[sys.argv.index("--") + 1], float(sys.argv[sys.argv.index("--") + 2]), int(sys.argv[sys.argv.index("--") + 3])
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


import random
R = random.Random(5)
fl.hide_render = True
for n, c in (("joint", "#a5a59c"), ("lineW", "#f1f1ec"), ("lineY", "#eab308"), ("lineB", "#1f5a94"), ("lineG", "#2c6b3b")): mat(n, c, 0.6)
XW = 44.5
g = Part("g")
g.box((XW - 150, 0, -0.25), (300, 300, 0.5), "floor"); g.box((XW + 150, 0, -1.5), (300, 300, 0.5), "asphalt")
for i in range(-20, 10): g.box((i * 6 - 1, 0, 0.0004), (0.03, 200, 0.0008), "joint"); g.box((XW - 150, i * 6 + 1.4, 0.0004), (300, 0.03, 0.0008), "joint")
def ln(x0, y0, x1, y1, m="lineY", w=0.12, dash=0):
    n = 1 if not dash else max(1, int(max(abs(x1 - x0), abs(y1 - y0)) / dash))
    for i in range(n):
        a, b = i / n, (i + (1 if not dash else 0.6)) / n
        xa, xb, ya, yb = x0 + (x1 - x0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * a, y0 + (y1 - y0) * b
        g.box(((xa + xb) / 2, (ya + yb) / 2, 0.0015 + (0.0006 if xa == xb else 0)), (abs(xb - xa) + w, abs(yb - ya) + w, 0.001), m)
def zone(x0, y0, x1, y1, m, dash=1.0):
    ln(x0, y0, x1, y0, m, dash=dash); ln(x0, y1, x1, y1, m, dash=dash); ln(x0, y0, x0, y1, m, dash=dash); ln(x1, y0, x1, y1, m, dash=dash)
AX = [4.0 + 4.4 * i for i in range(6)]
for x in AX:
    for d, m in ((-1.1, "lineG"), (1.1, "lineB")):  # where pallets wait: green to load, blue to put away
        for e in (-0.72, 0.72): ln(x + d + e, -15.2, x + d + e, -7.3, m, 0.1)
for k in range(7): ln(1.8 + k * 4.4, -6.4, 1.8 + k * 4.4, 5.2, "lineY", 0.09, 1.4)
for k in range(7):
    for x in (-3, -7.4): ln(x - 1.9, 4.1 - k * 1.8, x + 1.9, 4.1 - k * 1.8, "lineW", 0.09)
for y in (-10.3, -5.7, -1.1, 2.1, 6.7, 11.3): ln(31.6, y, 40.6, y, "lineY", 0.09, 1.4)
put(g.mesh())
L = [A.load(k, s) for k, s in (("cartons", 3), ("cartons", 8), ("cartons", 11), ("wrapped", 5), ("wrapped", 9), ("totes", 2), ("totes", 6), ("drums", 1))]
palme, BAYS, LEV = A.pallet(), 6, 4
rme, mast, carr = A.rack(BAYS, LEV), A.crane_mast(LEV * A.LEVEL + 0.8), A.crane_carriage()
stand = A.roller_conveyor(2.0, 0.95, 0.55, 0.14, r=0.04)
AX = [4.0 + 4.4 * i for i in range(6)]
for i, x in enumerate(AX):
    for s in (-1, 1):
        rx = x + s * 1.42
        put(rme, (rx, 8.4, 0))
        for b in range(BAYS):
            for lv in range(LEV + 1):
                for d in (-0.62, 0.62):
                    if R.random() < 0.88:
                        q = (rx, 8.4 + (b + 0.5) * A.BAY + d, lv * A.LEVEL + 0.02)
                        put(R.choice(L), q); put(palme, q)
    put(mast, (x, 8.4 + 2 + (i * 3.7) % 12, 0)); put(carr, (x, 8.4 + 2 + (i * 3.7) % 12, 1.2 + (i * 1.9) % 5))
    put(stand, (x, 6.2, 0), 90)
DO = [2.0 + 16 - 14, 0]
doors = [-8.0, -3.4, 4.4, 9.0]
put(A.dock_wall(44, [d + 16 for d in doors]), (XW, -16, 0))
tr, ca = A.trailer(), A.tractor()
for d in doors: put(tr, (XW + 0.75, d, 0)); put(ca, (XW + 12, d, -1.25))
for d, t in zip(doors, "1234"): text(t, 1.0, "ink", (XW - 0.03, d - 2.05, 2.5), (90, 0, -90))
r, u, f, _ = VIEWS["iso"]
# the picture: floor from the left lane to the docks
X0, X1, Y0, Y1 = 0, 51.0, 0, 27.0  # along the picture's right and up, metres
W, H = round((X1 - X0) * PPM), round((Y1 - Y0) * PPM)
rd.resolution_x, rd.resolution_y = W, H
cam.sensor_fit = "HORIZONTAL"; cam.ortho_scale = X1 - X0
C = Vector((18.0, 0, 0)); cx, cy_ = C.dot(r), C.dot(u)
SX, SY = float(os.environ.get("SX", "0")), float(os.environ.get("SY", "0"))
c = r * (cx + SX) + u * (cy_ + SY) - f * 200
co.matrix_world = Matrix(((r.x, u.x, -f.x, c.x), (r.y, u.y, -f.y, c.y), (r.z, u.z, -f.z, c.z), (0, 0, 0, 1)))
cy.samples = SPP; rd.film_transparent = False; rd.image_settings.color_mode = "RGB"
rd.filepath = out
bpy.ops.render.render(write_still=True)
o = Vector((0, 0, 0))
json.dump({"ppm": PPM, "w": W, "h": H, "ax": round(W / 2 - (cx + SX) * PPM, 2), "ay": round(H / 2 + (cy_ + SY) * PPM, 2)}, open(out.replace(".png", ".json"), "w"))
print("HALL", W, H)
