"""Small modelling kit: parts are built from bevelled boxes, tubes and profiles,
joined into one mesh each, so that copies share their data."""
import math, random
import bpy, bmesh
from mathutils import Matrix, Vector

MATS = {}


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def mat(name, color, rough=0.5, metal=0.0, coat=0.0, noise=0.0, scale=8.0, bump=0.0,
        emit=None, alpha=1.0, trans=0.0, vary=0.0):
    if name in MATS:
        return name
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Transmission Weight"].default_value = trans
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = srgb(color)
        b.inputs["Emission Strength"].default_value = emit
    src = None
    if noise or bump:
        tc = n.new("ShaderNodeTexCoord")
        t = n.new("ShaderNodeTexNoise")
        t.inputs["Scale"].default_value = scale
        t.inputs["Detail"].default_value = 6
        l.new(tc.outputs["Object"], t.inputs["Vector"])
    if noise:
        hs = n.new("ShaderNodeHueSaturation")
        hs.inputs["Color"].default_value = srgb(color)
        mr = n.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 1 - noise
        mr.inputs["To Max"].default_value = 1 + noise
        l.new(t.outputs["Fac"], mr.inputs["Value"])
        l.new(mr.outputs["Result"], hs.inputs["Value"])
        src = hs
    if vary:
        oi = n.new("ShaderNodeObjectInfo")
        mr2 = n.new("ShaderNodeMapRange")
        mr2.inputs["To Min"].default_value = 1 - vary
        mr2.inputs["To Max"].default_value = 1 + vary
        l.new(oi.outputs["Random"], mr2.inputs["Value"])
        h2 = n.new("ShaderNodeHueSaturation")
        if src:
            l.new(src.outputs["Color"], h2.inputs["Color"])
        else:
            h2.inputs["Color"].default_value = srgb(color)
        l.new(mr2.outputs["Result"], h2.inputs["Value"])
        src = h2
    if src:
        l.new(src.outputs["Color"], b.inputs["Base Color"])
    if bump:
        bp = n.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump
        bp.inputs["Distance"].default_value = 0.01
        l.new(t.outputs["Fac"], bp.inputs["Height"])
        l.new(bp.outputs["Normal"], b.inputs["Normal"])
    MATS[name] = m
    return name


class Part:
    def __init__(self, name):
        self.name, self.bm, self.slots = name, bmesh.new(), []

    def _slot(self, m):
        if m not in self.slots:
            self.slots.append(m)
        return self.slots.index(m)

    def _take(self, tmp, m, mx=None, smooth=None):
        i = self._slot(m)
        if mx is not None:
            tmp.transform(mx)
        for f in tmp.faces:
            f.material_index = i
            if smooth is not None:
                f.smooth = smooth
        me = bpy.data.meshes.new("t")
        tmp.to_mesh(me)
        tmp.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        return self

    def box(self, c, s, m, bevel=0.0, rot=None, seg=2):
        t = bmesh.new()
        bmesh.ops.create_cube(t, size=1)
        t.transform(Matrix.Diagonal((*s, 1)))
        if bevel:
            bmesh.ops.bevel(t, geom=t.edges[:], offset=min(bevel, min(s) * 0.45), segments=seg,
                            profile=0.6, affect="EDGES")
        mx = Matrix.Translation(c)
        if rot:
            for a, ax in rot:
                mx = mx @ Matrix.Rotation(math.radians(a), 4, ax)
        return self._take(t, m, mx)

    def tube(self, a, b, r, m, seg=20, r2=None, cap=True):
        a, b = Vector(a), Vector(b)
        d = b - a
        t = bmesh.new()
        bmesh.ops.create_cone(t, cap_ends=cap, segments=seg, radius1=r, radius2=r if r2 is None else r2,
                              depth=d.length)
        for f in t.faces:
            f.smooth = len(f.verts) == 4
        mx = Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        return self._take(t, m, mx)

    def ball(self, c, r, m, s=(1, 1, 1), seg=20):
        t = bmesh.new()
        bmesh.ops.create_uvsphere(t, u_segments=seg, v_segments=seg // 2 + 2, radius=r)
        return self._take(t, m, Matrix.Translation(c) @ Matrix.Diagonal((*s, 1)), True)

    def capsule(self, a, b, r, m, r2=None, seg=16):
        r2 = r if r2 is None else r2
        self.tube(a, b, r, m, seg, r2, False)
        self.ball(a, r, m, seg=seg)
        return self.ball(b, r2, m, seg=seg)

    def wheel(self, c, r, w, tyre, rim, axis="Y"):
        ax = Vector((0, 1, 0)) if axis == "Y" else Vector((1, 0, 0))
        c = Vector(c)
        t = bmesh.new()
        bmesh.ops.create_cone(t, cap_ends=True, segments=40, radius1=r, radius2=r, depth=w)
        es = [e for e in t.edges if len(e.link_faces) == 2 and any(len(f.verts) > 4 for f in e.link_faces)]
        bmesh.ops.bevel(t, geom=es, offset=w * 0.16, segments=3, profile=0.6, affect="EDGES")
        self._take(t, tyre, Matrix.Translation(c) @ ax.to_track_quat("Z", "Y").to_matrix().to_4x4(), None)
        for s in (-1, 1):
            o = c + ax * s * w * 0.5
            self.tube(o - ax * s * 0.02, o + ax * s * 0.006, r * 0.62, rim, 28)
            self.tube(o, o + ax * s * 0.03, r * 0.24, rim, 16, r * 0.2)
            for k in range(5):
                a = k * math.tau / 5
                p = o + Matrix.Rotation(a, 3, ax) @ Vector((0, 0, r * 0.4))
                self.tube(p, p + ax * s * 0.016, r * 0.05, tyre, 8)
        return self

    def profile(self, pts, y0, y1, m, bevel=0.0, seg=3, axis="XZ"):
        """A side view, pulled from y0 to y1."""
        t = bmesh.new()
        v = [t.verts.new((x, y0, z) if axis == "XZ" else (x, z, y0)) for x, z in pts]
        f = t.faces.new(v)
        r = bmesh.ops.extrude_face_region(t, geom=[f])
        d = (0, y1 - y0, 0) if axis == "XZ" else (0, 0, y1 - y0)
        bmesh.ops.translate(t, vec=d, verts=[g for g in r["geom"] if isinstance(g, bmesh.types.BMVert)])
        bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
        if bevel:
            bmesh.ops.bevel(t, geom=t.edges[:], offset=bevel, segments=seg, profile=0.6, affect="EDGES",
                            clamp_overlap=True)
        return self._take(t, m)

    def sheet(self, pts, m):
        t = bmesh.new()
        t.faces.new([t.verts.new(p) for p in pts])
        return self._take(t, m)

    def mesh(self):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for s in self.slots:
            me.materials.append(MATS[s])
        return me


def put(me, loc=(0, 0, 0), rz=0.0, parent=None, name=None, scale=None):
    o = bpy.data.objects.new(name or me.name, me)
    o.location = loc
    o.rotation_euler = (0, 0, math.radians(rz))
    if scale:
        o.scale = scale
    if parent:
        o.parent = parent
    bpy.context.scene.collection.objects.link(o)
    return o


def empty(name, loc=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None)
    o.location = loc
    if parent:
        o.parent = parent
    bpy.context.scene.collection.objects.link(o)
    return o


def text(s, size, m, loc, rot, name="text"):
    c = bpy.data.curves.new(name, "FONT")
    c.body, c.size, c.align_x, c.align_y = s, size, "CENTER", "CENTER"
    c.extrude = 0.002
    c.materials.append(MATS[m])
    o = bpy.data.objects.new(name, c)
    o.location, o.rotation_euler = loc, [math.radians(a) for a in rot]
    bpy.context.scene.collection.objects.link(o)
    return o


def smooth(x):
    x = min(1, max(0, x))
    return x * x * x * (x * (6 * x - 15) + 10)


def lerp(a, b, t):
    return a + (b - a) * t
