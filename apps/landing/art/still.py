import math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from kit import *
import assets as A, shop as S
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
sc = bpy.context.scene
mat("floor", "#cfcfc7", 0.3, coat=0.15); mat("joint", "#b4b4ab", 0.8)
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = srgb("#e9eef2"); w.node_tree.nodes["Background"].inputs[1].default_value = 0.7
sun = bpy.data.lights.new("sun", "SUN"); sun.energy, sun.angle, sun.color = 2.9, math.radians(7), (1, .955, .88)
so = bpy.data.objects.new("sun", sun); so.rotation_euler = [math.radians(a) for a in (38, -14, -62)]; sc.collection.objects.link(so)
f = Part("f"); f.box((0, 0, -.05), (90, 90, .1), "floor")
for i in range(-22, 23): f.box((i * 1.2, 0, .001), (.012, 60, .002), "joint"); f.box((0, i * 1.2, .001), (60, .012, .002), "joint")
put(f.mesh()); R = random.Random(5)
desk, g8 = S.checkout(), [S.goods(k) for k in range(8)]; tr = [S.trolley(n) for n in range(4)]
for n in range(5):
    y = n * 1.95; on = n != 3
    put(desk, (0, y, 0)); put(S.lamp(int(on)), (0, y, 0))
    if not on: put(S.gate(), (-2, y + .68, 0)); continue
    put(S.cashier(n % 4), (0, y - .56, 0), 90)
    for k in range(7): put(g8[(k * 3 + n) % 8], (-.5 - k * .21, y + (.08 if k % 2 else -.08), .87), R.uniform(0, 90))
    for k in range(5): put(g8[(k * 5 + n) % 8], (.7 + (k % 4) * .24, y + (-.12 if k < 4 else .1), .82), R.uniform(0, 90))
    put(S.shopper(n % 5, "reach", n % 2), (.3, y + .66, 0), -90); put(tr[n % 2], (1.2, y + .66, 0))
    for q in range((5, 4, 6, 0, 3)[n]): put(S.shopper((n * 2 + q + 1) % 5), (-3.7 - q * 1.8, y + .66 + R.uniform(-.05, .05), 0), R.uniform(-4, 4)); put(tr[1 + (q + n) % 3], (-2.85 - q * 1.8, y + .66, 0), R.uniform(-3, 3))
# shelves behind
sh = Part("shelf")
sh.box((0, 0, .06), (6, .9, .12), "ink"); sh.box((0, 0, 1.0), (6, .04, 1.9), "white")
for z in (.12, .55, .98, 1.41): sh.box((0, 0, z + .02), (6, .84, .035), "white")
for z in (.16, .59, 1.02, 1.45):
    for s in (-1, 1):
        x = -2.9
        while x < 2.85:
            k = R.randrange(8); m = R.randint(3, 6)
            for _ in range(m):
                if x < 2.9: S.good(sh, k, (x, s * .3, z), 0); x += (.13, .23, .11, .2, .28, .2, .22, .11)[k]
sh = sh.mesh()
for i in range(3):
    for j in range(2): put(sh, (-6.5 - j * 6.6, 11.6 + i * 2.7, 0))
cam = bpy.data.cameras.new("c"); cam.lens = 42; co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
co.location = (4.6, -6.6, 6.2); co.rotation_euler = (Vector((-2.5, 3.0, .6)) - co.location).to_track_quat("-Z", "Y").to_euler()
rd = sc.render; rd.engine = "CYCLES"; cp = bpy.context.preferences.addons["cycles"].preferences; cp.compute_device_type = "CUDA"; cp.get_devices()
for d in cp.devices: d.use = d.type == "CUDA"
cy = sc.cycles; cy.device = "GPU"; cy.samples = 160; cy.use_denoising, cy.denoiser = True, "OPENIMAGEDENOISE"
rd.resolution_x, rd.resolution_y = 1600, 960
sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.view_settings.exposure = .35
rd.filepath = sys.argv[-1]; bpy.ops.render.render(write_still=True)
