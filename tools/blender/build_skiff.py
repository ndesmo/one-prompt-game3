# Builds the racing skiff in the open Blender scene and exports public/models/skiff.glb.
# Run inside Blender with REPO set to the repository folder, e.g.
#   REPO = "<repo folder>"; exec(open(REPO + "/tools/blender/build_skiff.py").read())
# The nose points along +Y in Blender, which becomes -Z (forward) in the game.
import bpy, bmesh, math
from mathutils import Vector, Matrix

COLL = "Skiff"


def reset_collection(name):
    coll = bpy.data.collections.get(name)
    if coll:
        for o in list(coll.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    else:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    return coll


def material(name, color, metallic=0.0, rough=0.5, emission=None, strength=0.0, alpha=1.0, coat=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    if coat:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.08
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND" if hasattr(m, "blend_method") else m.blend_method
    return m


def hermite(keys, vals, y):
    """Cubic interpolation of vals over (unevenly spaced, increasing) keys."""
    n = len(keys)
    if y <= keys[0]:
        return vals[0]
    if y >= keys[-1]:
        return vals[-1]
    i = max(j for j in range(n - 1) if keys[j] <= y)
    h = keys[i + 1] - keys[i]
    t = (y - keys[i]) / h

    def slope(j):
        if j == 0:
            return (vals[1] - vals[0]) / (keys[1] - keys[0])
        if j == n - 1:
            return (vals[-1] - vals[-2]) / (keys[-1] - keys[-2])
        a = (vals[j] - vals[j - 1]) / (keys[j] - keys[j - 1])
        b = (vals[j + 1] - vals[j]) / (keys[j + 1] - keys[j])
        return 0.0 if a * b <= 0 else 2 * a * b / (a + b)  # monotone, no overshoot

    m0, m1 = slope(i) * h, slope(i + 1) * h
    t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * vals[i] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * vals[i + 1] + (t3 - t2) * m1


def new_object(name, bm, coll, mats, smooth_angle=35):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    try:
        me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    except Exception:
        pass
    return ob


def loft(name, coll, mats, secs, n=28, step=0.09, grooves=(), cx=0.0, face_mat=None):
    """Skin superellipse cross-sections placed along Y.
    secs: list of (y, cz, w, h_top, h_bottom, exponent). grooves: y positions of panel seams."""
    secs = sorted(secs)
    keys = [s[0] for s in secs]
    cols = [[s[k] for s in secs] for k in range(1, 6)]
    ys = []
    y = keys[0]
    while y < keys[-1] - 1e-6:
        ys.append((y, 1.0))
        y += step
    ys.append((keys[-1], 1.0))
    for g in grooves:
        ys += [(g - 0.014, 1.0), (g - 0.004, 0.975), (g + 0.004, 0.975), (g + 0.014, 1.0)]
    ys = sorted(ys)
    # Drop samples that crowd a groove so faces stay well shaped.
    clean = []
    for yv, sc in ys:
        if sc == 1.0 and any(abs(yv - g) < 0.03 and abs(abs(yv - g) - 0.014) > 1e-6 for g in grooves):
            continue
        clean.append((yv, sc))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    rings = []
    for yv, sc in clean:
        cz, w, ht, hb, e = (hermite(keys, c, yv) for c in cols)
        ring = []
        for j in range(n):
            a = 2 * math.pi * j / n
            c, s = math.cos(a), math.sin(a)
            x = cx + w * sc * math.copysign(abs(c) ** (2 / e), c)
            z = cz + (ht if s >= 0 else hb) * sc * math.copysign(abs(s) ** (2 / e), s)
            ring.append(bm.verts.new((x, yv, z)))
        rings.append((yv, ring))
    y0, y1 = keys[0], keys[-1]
    for (ya, ra), (yb, rb) in zip(rings, rings[1:]):
        for j in range(n):
            k = (j + 1) % n
            f = bm.faces.new((ra[j], ra[k], rb[k], rb[j]))
            us = [j / n, (j + 1) / n, (j + 1) / n, j / n]
            vs = [ya, ya, yb, yb]
            for lp, u_, v_ in zip(f.loops, us, vs):
                lp[uv].uv = (u_ * 2.0, (v_ - y0) / (y1 - y0) * 2.0)
            if face_mat:
                f.material_index = face_mat(0.5 * (ya + yb), 2 * math.pi * (j + 0.5) / n)
    for ring in (rings[0][1], rings[-1][1]):
        try:
            bm.faces.new(ring)
        except ValueError:
            pass
    return new_object(name, bm, coll, mats)


def plate(name, coll, mat, outline, thickness, bevel=0.018, uvscale=1.0):
    """Extrude a flat outline (list of 3D points, any plane) along its normal, then bevel."""
    pts = [Vector(p) for p in outline]
    nrm = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    top = [bm.verts.new(p + nrm * thickness * 0.5) for p in pts]
    bot = [bm.verts.new(p - nrm * thickness * 0.5) for p in pts]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    k = len(pts)
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((top[i], bot[i], bot[j], top[j]))
    for f in bm.faces:
        for lp in f.loops:
            co = lp.vert.co
            lp[uv].uv = ((co.x + co.z) * uvscale * 0.5, co.y * uvscale * 0.5)
    ob = new_object(name, bm, coll, [mat], smooth_angle=40)
    if bevel:
        md = ob.modifiers.new("Bevel", "BEVEL")
        md.width = bevel
        md.segments = 2
        md.limit_method = "ANGLE"
        md.angle_limit = math.radians(40)
        wn = ob.modifiers.new("WN", "WEIGHTED_NORMAL")
        wn.keep_sharp = True
    return ob


def disc(name, coll, mat, centre, radius, normal_y=1.0, segs=24, rings=1):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    c = Vector(centre)
    vs = [bm.verts.new(c + Vector((math.cos(2 * math.pi * i / segs) * radius, 0, math.sin(2 * math.pi * i / segs) * radius))) for i in range(segs)]
    if normal_y < 0:
        vs.reverse()
    f = bm.faces.new(vs)
    for lp in f.loops:
        d = lp.vert.co - c
        lp[uv].uv = (0.5 + d.x / radius * 0.5, 0.5 + d.z / radius * 0.5)
    return new_object(name, bm, coll, [mat])


def quad(name, coll, mat, pts):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    f = bm.faces.new([bm.verts.new(p) for p in pts])
    for lp, t in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        lp[uv].uv = t
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def build():
    coll = reset_collection(COLL)
    paint = material("Paint", (0.9, 0.22, 0.05), metallic=0.25, rough=0.34, coat=1.0)
    stripe = material("Stripe", (0.92, 0.9, 0.84), metallic=0.1, rough=0.4, coat=0.6)
    dark = material("Dark", (0.035, 0.038, 0.045), metallic=0.6, rough=0.5)
    metal = material("Metal", (0.55, 0.56, 0.6), metallic=1.0, rough=0.28)
    glass = material("Glass", (0.02, 0.035, 0.06), metallic=0.9, rough=0.06, coat=1.0)
    glow = material("Glow", (0.2, 0.9, 1.0), emission=(0.25, 0.85, 1.0), strength=12)
    under = material("Under", (0.2, 0.8, 1.0), emission=(0.2, 0.7, 1.0), strength=5)
    decal = material("Decal", (0.95, 0.95, 0.95), rough=0.5)

    # --- fuselage: a long blade-nosed pod -------------------------------------------------
    def fus_mat(y, a):
        if y > 2.32:
            return 1  # white nose tip
        if -1.62 < y < -1.3:
            return 1  # white band behind the canopy
        if math.pi * 1.2 < a < math.pi * 1.8 and -1.9 < y < 1.9:
            return 2  # dark belly
        return 0

    fus = [
        # y,    cz,    w,     ht,    hb,   exponent
        (-2.45, 0.06, 0.22, 0.13, 0.10, 2.4),
        (-2.2, 0.05, 0.34, 0.2, 0.15, 2.6),
        (-1.5, 0.03, 0.52, 0.3, 0.22, 2.8),
        (-0.6, 0.02, 0.62, 0.36, 0.25, 2.8),
        (0.3, 0.0, 0.62, 0.34, 0.25, 2.8),
        (1.2, -0.02, 0.5, 0.26, 0.2, 2.6),
        (2.0, -0.05, 0.34, 0.16, 0.13, 2.4),
        (2.6, -0.08, 0.18, 0.075, 0.07, 2.2),
        (3.05, -0.1, 0.03, 0.015, 0.015, 2.0),
    ]
    loft("Fuselage", coll, [paint, stripe, dark], fus, n=32, step=0.1,
         grooves=(-1.95, -0.95, 0.75, 1.65, 2.32), face_mat=fus_mat)

    # --- canopy -------------------------------------------------------------------------
    can = [
        (-1.25, 0.3, 0.05, 0.03, 0.02, 2.0),
        (-0.9, 0.3, 0.26, 0.16, 0.05, 2.2),
        (-0.3, 0.27, 0.4, 0.3, 0.05, 2.3),
        (0.4, 0.22, 0.4, 0.27, 0.05, 2.3),
        (1.0, 0.16, 0.28, 0.16, 0.05, 2.2),
        (1.45, 0.12, 0.05, 0.02, 0.02, 2.0),
    ]
    loft("Canopy", coll, [glass], can, n=24, step=0.09)
    # Canopy frame: a slim hoop and a spine.
    hoop = [
        (-0.36, 0.27, 0.415, 0.315, 0.05, 2.3),
        (-0.28, 0.27, 0.415, 0.315, 0.05, 2.3),
    ]
    loft("CanopyHoop", coll, [dark], hoop, n=24, step=0.08)

    # --- engine nacelles, wings, fins (mirrored) ---------------------------------------
    for side, tag in ((-1, "L"), (1, "R")):
        X = 1.52 * side
        nac = [
            (-2.55, 0.1, 0.25, 0.25, 0.25, 2.0),
            (-2.3, 0.1, 0.32, 0.32, 0.32, 2.0),
            (-1.4, 0.1, 0.37, 0.37, 0.36, 2.2),
            (-0.2, 0.1, 0.37, 0.37, 0.36, 2.2),
            (0.5, 0.1, 0.33, 0.33, 0.32, 2.1),
            (0.85, 0.1, 0.26, 0.26, 0.26, 2.0),
        ]

        def nac_mat(y, a):
            if y > 0.62 or y < -2.2:
                return 1
            if -0.75 < y < -0.45:
                return 2
            return 0

        loft("Nacelle_" + tag, coll, [paint, metal, stripe], nac, n=24, step=0.1,
             grooves=(-2.2, -1.25, 0.2, 0.62), cx=X, face_mat=nac_mat)
        # Intake: dark throat with a spinner; nozzle: glowing core.
        disc("Intake_" + tag, coll, dark, (X, 0.856, 0.1), 0.215, normal_y=1)
        spin = [(0.6, 0.1, 0.11, 0.11, 0.11, 2.0), (0.8, 0.1, 0.08, 0.08, 0.08, 2.0), (0.98, 0.1, 0.01, 0.01, 0.01, 2.0)]
        loft("Spinner_" + tag, coll, [metal], spin, n=12, step=0.06, cx=X)
        lip = [(-2.64, 0.1, 0.235, 0.235, 0.235, 2.0), (-2.5, 0.1, 0.275, 0.275, 0.275, 2.0)]
        loft("Nozzle_" + tag, coll, [dark], lip, n=24, step=0.07, cx=X)
        disc("Glow_" + tag, coll, glow, (X, -2.645, 0.1), 0.2, normal_y=-1)
        # Cooling fins around the rear of the nacelle.
        for k in range(4):
            yy = -1.55 - k * 0.14
            ring = [(yy - 0.025, 0.1, 0.392, 0.392, 0.382, 2.2), (yy + 0.025, 0.1, 0.392, 0.392, 0.382, 2.2)]
            loft("Fin_%s_%d" % (tag, k), coll, [dark], ring, n=24, step=0.05, cx=X)

        # Wing joining fuselage to nacelle, swept back, thin.
        wing = [(0.42 * side, 0.9, 0.04), (1.3 * side, 0.25, 0.08), (1.3 * side, -1.5, 0.08), (0.42 * side, -1.7, 0.04)]
        if side < 0:
            wing.reverse()
        plate("Wing_" + tag, coll, paint, wing, 0.1, bevel=0.03)
        # Dark leading-edge slat.
        slat = [(0.5 * side, 0.93, 0.045), (1.25 * side, 0.34, 0.08), (1.25 * side, 0.2, 0.08), (0.5 * side, 0.74, 0.045)]
        if side < 0:
            slat.reverse()
        plate("Slat_" + tag, coll, dark, slat, 0.125, bevel=0.02)
        # Outboard winglet beyond the nacelle.
        tip = [(1.82 * side, -0.2, 0.08), (2.55 * side, -1.15, 0.02), (2.55 * side, -1.6, 0.02), (1.82 * side, -1.5, 0.08)]
        if side < 0:
            tip.reverse()
        plate("Tip_" + tag, coll, stripe, tip, 0.07, bevel=0.02)

        # Tall canted vane on each nacelle.
        cant = math.radians(18) * side
        def fp(y, h):
            return (X + math.sin(cant) * h, y, 0.42 + math.cos(cant) * h)
        fin = [fp(-0.7, 0.0), fp(-2.3, 0.0), fp(-2.75, 1.25), fp(-2.25, 1.25)]
        if side > 0:
            fin.reverse()
        plate("Vane_" + tag, coll, paint, fin, 0.07, bevel=0.022)
        cap = [fp(-2.2, 1.0), fp(-2.66, 1.0), fp(-2.76, 1.27), fp(-2.24, 1.27)]
        if side > 0:
            cap.reverse()
        plate("VaneCap_" + tag, coll, stripe, cap, 0.078, bevel=0.015)
        # Number plate on the outside of the vane.
        o = 0.042 * side
        def dp(y, h):
            p = fp(y, h)
            return (p[0] + math.cos(cant) * o, p[1], p[2] - math.sin(cant) * o)
        pts = [dp(-1.55, 0.2), dp(-2.25, 0.2), dp(-2.25, 0.9), dp(-1.55, 0.9)]
        if side < 0:
            pts = [dp(-2.25, 0.2), dp(-1.55, 0.2), dp(-1.55, 0.9), dp(-2.25, 0.9)]
        quad("Decal_Vane_" + tag, coll, decal, pts)

        # Canard near the nose.
        can_ = [(0.26 * side, 2.2, -0.05), (0.95 * side, 1.72, -0.03), (0.95 * side, 1.5, -0.03), (0.3 * side, 1.7, -0.05)]
        if side < 0:
            can_.reverse()
        plate("Canard_" + tag, coll, stripe, can_, 0.05, bevel=0.015)

        # Hover emitters under the nacelle.
        quad("Under_N_" + tag, coll, under, [(X - 0.14, -1.9, -0.275), (X + 0.14, -1.9, -0.275), (X + 0.14, 0.2, -0.275), (X - 0.14, 0.2, -0.275)][::-1])

    # Hover emitter under the fuselage and number on the nose.
    quad("Under_F", coll, under, [(-0.16, -1.6, -0.232), (0.16, -1.6, -0.232), (0.16, 1.4, -0.232), (-0.16, 1.4, -0.232)][::-1])
    quad("Decal_WingL", coll, decal, [(-1.24, -1.28, 0.146), (-0.6, -1.28, 0.12), (-0.6, -0.56, 0.12), (-1.24, -0.56, 0.146)])
    quad("Decal_WingR", coll, decal, [(0.6, -1.28, 0.12), (1.24, -1.28, 0.146), (1.24, -0.56, 0.146), (0.6, -0.56, 0.12)])

    # Dorsal spine and antenna.
    spine = [(0, -0.95, 0.3), (0, -2.3, 0.2), (0, -2.4, 0.5), (0, -1.5, 0.62)]
    plate("Spine", coll, dark, spine, 0.06, bevel=0.02)
    ant = [(-1.2, 0.62, 0.012, 0.012, 0.012, 2.0), (-1.18, 1.15, 0.006, 0.006, 0.006, 2.0)]
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.016, radius2=0.006, depth=0.7,
                          matrix=Matrix.Translation((0, -1.25, 0.95)))
    new_object("Antenna", bm, coll, [metal])

    return coll


def export(coll):
    import os
    bpy.ops.object.select_all(action="DESELECT")
    for o in coll.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = coll.objects[0]
    path = os.path.join(REPO, "public", "models", "skiff.glb")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_apply=True, export_yup=True,
                              export_format="GLB")
    tris = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for o in coll.objects:
        me = o.evaluated_get(dg).to_mesh()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        o.evaluated_get(dg).to_mesh_clear()
    print("exported skiff.glb, objects:", len(coll.objects), "triangles:", tris)


coll = build()
if globals().get("EXPORT", True):
    export(coll)
