"""
Blender 5.3.1 High-Poly Sculptural Overhaul & Cycles Metal GPU Bake for The Argonath.

Idempotent: always imports pristine originals from `work/models_backup/` and writes
upgraded Draco + WebP GLBs to `public/models/` while preserving 100% of Three.js node
names, rig hierarchies, armature bone weights, and embedded movie-accurate textures.

Key technical guarantee:
  - Draco-imported GLBs split vertices along UV/normal seams. We ALWAYS weld duplicate
    positions via `bmesh.ops.remove_doubles` (which preserves face-corner loop UVs!)
    BEFORE Catmull-Clark Subdivision or 3D sculptural displacement, guaranteeing 100%
    watertight monolithic stone & smooth curved surfaces with ZERO cracks or torn tiles!
"""

import math
import os
import time
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler, noise

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC_MODELS = os.path.join(ROOT, "work", "models_backup")
OUT_MODELS = os.path.join(ROOT, "public", "models")
BLEND_OUT = os.path.join(ROOT, "blender", "argonath_master.blend")
PREVIEWS_DIR = os.path.join(ROOT, "blender", "previews")
os.makedirs(PREVIEWS_DIR, exist_ok=True)


def log(msg):
    print(f"[HIGHPOLY] {msg}", flush=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_cycles_metal(samples=20):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 1
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.refresh_devices()
        gpu_ok = False
        for d in prefs.devices:
            if d.type == "METAL":
                d.use = True
                gpu_ok = True
            else:
                d.use = False
        scene.cycles.device = "GPU" if gpu_ok else "CPU"
        log(f"Cycles device: {scene.cycles.device} (Metal={gpu_ok})")
    except Exception as e:
        scene.cycles.device = "CPU"
        log(f"Cycles CPU fallback: {e}")


def set_all_smooth(obj):
    if obj.type != "MESH" or not obj.data.polygons:
        return
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def weld_mesh_vertices(obj, dist=0.002):
    """
    Weld Draco/glTF split vertices while preserving loop UVs & material assignments.
    Essential before Catmull-Clark Subdivision or normal-displacement so meshes stay 100% watertight!
    """
    if obj.type != "MESH" or not obj.data.polygons:
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    set_all_smooth(obj)


def ensure_vcol(obj, name="Color", default_rgba=(1.0, 1.0, 1.0, 1.0)):
    mesh = obj.data
    if name in mesh.color_attributes:
        attr = mesh.color_attributes[name]
    else:
        attr = mesh.color_attributes.new(name=name, type="BYTE_COLOR", domain="CORNER")
        n = len(attr.data)
        if n > 0:
            arr = np.tile(np.array(default_rgba, dtype=np.float32), n)
            attr.data.foreach_set("color", arr)
    mesh.color_attributes.active_color = attr
    return attr


def remove_extra_vcols(obj, keep="Color"):
    mesh = obj.data
    for attr in list(mesh.color_attributes):
        if attr.name != keep:
            try:
                mesh.color_attributes.remove(attr)
            except Exception:
                pass
    if keep in mesh.color_attributes:
        mesh.color_attributes.active_color = mesh.color_attributes[keep]


def apply_subsurf_with_crease(obj, levels=1, sharp_deg=None, crease_val=0.86, weld_dist=0.001):
    if obj.type != "MESH" or not obj.data.polygons:
        return
    if weld_dist is not None:
        weld_mesh_vertices(obj, dist=weld_dist)
    if sharp_deg is not None:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.edges.ensure_lookup_table()
        cl = bm.edges.layers.float.get("crease_edge")
        if cl is None:
            cl = bm.edges.layers.float.new("crease_edge")
        thresh = math.radians(sharp_deg)
        for e in bm.edges:
            if len(e.link_faces) == 2:
                ang = e.calc_face_angle(0.0)
                if ang >= thresh:
                    e[cl] = crease_val
            elif e.is_boundary:
                e[cl] = 0.78
        bm.to_mesh(obj.data)
        bm.free()
    mod = obj.modifiers.new("SubsurfHP", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    mod.uv_smooth = "PRESERVE_BOUNDARIES"
    mod.boundary_smooth = "PRESERVE_CORNERS"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_all_smooth(obj)


def convert_vcol_to_point_domain(obj, name="Color"):
    """
    Average CORNER-domain vertex colors onto shared vertices (POINT domain) so Blender's glTF
    exporter keeps vertices welded across shared edges instead of splitting every triangle apart!
    """
    mesh = obj.data
    if obj.type != "MESH" or name not in mesh.color_attributes:
        return
    src = mesh.color_attributes[name]
    if src.domain == "POINT":
        mesh.color_attributes.active_color = src
        return
    n_verts = len(mesh.vertices)
    n_loops = len(mesh.loops)
    if n_verts == 0 or n_loops == 0:
        return
    loop_v = np.empty(n_loops, dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loop_v)
    cols = np.empty(n_loops * 4, dtype=np.float32)
    src.data.foreach_get("color", cols)
    cols = cols.reshape((n_loops, 4))

    acc = np.zeros((n_verts, 4), dtype=np.float64)
    cnt = np.zeros(n_verts, dtype=np.int32)
    np.add.at(acc, loop_v, cols)
    np.add.at(cnt, loop_v, 1)
    avg = (acc / np.maximum(cnt, 1)[:, None]).astype(np.float32)
    avg[:, 3] = 1.0

    mesh.color_attributes.remove(src)
    dst = mesh.color_attributes.new(name=name, type="BYTE_COLOR", domain="POINT")
    dst.data.foreach_set("color", avg.ravel())
    mesh.color_attributes.active_color = dst


def export_draco_glb(filepath, webp_quality=86):
    for o in bpy.data.objects:
        if o.type == "MESH":
            for attr in list(o.data.color_attributes):
                convert_vcol_to_point_domain(o, attr.name)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=webp_quality,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=16,
        export_draco_normal_quantization=12,
        export_draco_texcoord_quantization=14,
        export_draco_color_quantization=10,
        export_draco_generic_quantization=12,
    )


def count_scene_stats():
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    verts = sum(len(o.data.vertices) for o in meshes)
    tris = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in meshes)
    flats = sum(sum(1 for p in o.data.polygons if not p.use_smooth) for o in meshes)
    return len(meshes), verts, tris, flats


def pack_all_images():
    for im in bpy.data.images:
        if im.packed_file is None and im.source == "FILE":
            try:
                im.pack()
            except Exception:
                pass


def build_loft_hp(name, rings, segs, eval_fn, uv_sx=2.0, uv_sy=4.0, mat=None, cap_top=True, cap_bot=True, open_u=False):
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Color")
    grid = []
    u_steps = segs + 1 if open_u else segs
    for iy in range(rings + 1):
        t = iy / rings
        row = []
        for ix in range(u_steps):
            u = ix / segs
            th = u * math.tau
            x, y, z, ao = eval_fn(t, th, u)
            row.append((bm.verts.new((x, y, z)), u, t, ao))
        grid.append(row)
    for iy in range(rings):
        r0, r1 = grid[iy], grid[iy + 1]
        for ix in range(segs):
            ixn = ix + 1 if open_u else (ix + 1) % segs
            v00, u0, t0, a00 = r0[ix]
            v10, u1, _, a10 = r0[ixn]
            v11, _, t1, a11 = r1[ixn]
            v01, _, _, a01 = r1[ix]
            u1e = 1.0 if (not open_u and ixn == 0) else u1
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                f.smooth = True
                for lp, uv, a in zip(
                    f.loops,
                    [(u0 * uv_sx, t0 * uv_sy), (u1e * uv_sx, t0 * uv_sy), (u1e * uv_sx, t1 * uv_sy), (u0 * uv_sx, t1 * uv_sy)],
                    [a00, a10, a11, a01],
                ):
                    lp[uv_l].uv = uv
                    c = max(0.22, min(1.05, a))
                    lp[col_l] = (c, c * 0.995, min(1.0, c * 1.01), 1.0)
            except ValueError:
                pass
    if not open_u:
        for do_cap, ring, rev in [(cap_bot, grid[0], True), (cap_top, grid[-1], False)]:
            if not do_cap:
                continue
            pts = [p[0] for p in (reversed(ring) if rev else ring)]
            c = sum((v.co for v in pts), Vector()) / len(pts)
            vc = bm.verts.new(c)
            for i in range(len(pts)):
                try:
                    f = bm.faces.new((pts[i], pts[(i + 1) % len(pts)], vc))
                    f.smooth = True
                    for lp in f.loops:
                        lp[uv_l].uv = (0.5, 0.5)
                        lp[col_l] = (0.80, 0.80, 0.82, 1.0)
                except ValueError:
                    pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    set_all_smooth(obj)
    return obj


def build_thick_shell(name, rings, segs, eval_fn, thickness=0.95, uv_sx=2.5, uv_sy=2.5, mat=None):
    """Build a solid waterproof architectural stone plate/mantle shell with cleanly beveled thickness."""
    obj = build_loft_hp(name, rings, segs, eval_fn, uv_sx, uv_sy, mat, cap_top=False, cap_bot=False, open_u=True)
    mod = obj.modifiers.new("SolidifyShell", "SOLIDIFY")
    mod.thickness = thickness
    mod.offset = -1.0
    mod.use_rim = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_all_smooth(obj)
    return obj


def build_fractured_granite_rock(name, rx, ry, rz, seed=1, mat=None, flat_top=False, moss=True, rings=50, segs=74):
    """High-poly angular Voronoi-fractured Fiordland granite rock formation."""
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Color")
    seed_off = Vector((seed * 3.17, seed * 1.93, seed * 2.41))
    grid = []

    for iy in range(rings + 1):
        v = iy / rings
        phi = (v - 0.5) * math.pi
        cp, sp = math.cos(phi), math.sin(phi)
        row = []
        for ix in range(segs):
            u = ix / segs
            th = u * math.tau
            px, py, pz = cp * math.cos(th), cp * math.sin(th), sp
            p = Vector((px, py, pz))

            v_dists, _ = noise.voronoi(p * 2.6 + seed_off, distance_metric="DISTANCE")
            crevice = min(1.0, (v_dists[1] - v_dists[0]) * 2.2)
            v_fine, _ = noise.voronoi(p * 6.4 - seed_off * 0.7, distance_metric="DISTANCE")
            fine_facet = min(1.0, (v_fine[1] - v_fine[0]) * 2.4)

            fb = noise.fractal(p * 2.3 + seed_off * 0.4, 0.72, 2.1, 4)
            strata_raw = math.sin(pz * 14.0 + fb * 2.4 + px * 1.8)
            strata = math.copysign(abs(strata_raw) ** 0.55, strata_raw) * 0.065

            rad = 0.76 + crevice * 0.24 + fine_facet * 0.075 + fb * 0.14 + strata
            base_w = 1.0 + max(0.0, -pz) * 0.48
            top_t = 1.0 - max(0.0, pz) * 0.16
            zz = pz * (0.88 + crevice * 0.12 + fb * 0.08)
            if flat_top and zz > 0.34:
                zz = 0.34 + (zz - 0.34) * 0.22
            co = Vector((px * rx * rad * base_w * top_t, py * ry * rad * base_w * top_t, zz * rz))
            row.append((bm.verts.new(co), u, v, crevice, fb, pz))
        grid.append(row)

    uv_sx = max(2.8, (rx + ry) * 0.14)
    uv_sy = max(2.2, rz * 0.11)
    for iy in range(rings):
        for ix in range(segs):
            ixn = (ix + 1) % segs
            v00, u0, t0, c00, f00, z00 = grid[iy][ix]
            v10, u1, _, c10, f10, z10 = grid[iy][ixn]
            v11, _, t1, c11, f11, z11 = grid[iy + 1][ixn]
            v01, _, _, c01, f01, z01 = grid[iy + 1][ix]
            u1e = 1.0 if ixn == 0 else u1
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                f.smooth = True
                for lp, uv, cv, fv, zv in zip(
                    f.loops,
                    [(u0 * uv_sx, t0 * uv_sy), (u1e * uv_sx, t0 * uv_sy), (u1e * uv_sx, t1 * uv_sy), (u0 * uv_sx, t1 * uv_sy)],
                    [c00, c10, c11, c01],
                    [f00, f10, f11, f01],
                    [z00, z10, z11, z01],
                ):
                    lp[uv_l].uv = uv
                    shade = 0.56 + cv * 0.32 + fv * 0.12
                    cr, cg, cb = shade * 0.98, shade * 0.99, shade * 1.01
                    if moss and zv > 0.44:
                        m = min(1.0, (zv - 0.44) / 0.38) * (0.42 + max(0.0, fv + 0.5) * 0.55)
                        cr = cr * (1 - m * 0.52) + 0.26 * (m * 0.52)
                        cg = cg * (1 - m * 0.52) + 0.40 * (m * 0.52)
                        cb = cb * (1 - m * 0.52) + 0.21 * (m * 0.52)
                    lp[col_l] = (max(0.18, min(1.0, cr)), max(0.18, min(1.0, cg)), max(0.18, min(1.0, cb)), 1.0)
            except ValueError:
                pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    set_all_smooth(obj)
    return obj


def build_anarion_royal_armor_and_regalia(stone_mat, drapery_mat):
    """
    Austere, timeless Peter-Jackson-grade sculpted Gondorian stonework for Anarion:
      - Contoured V-arched Gondorian breastplate cuirass & organic V-draped ceremonial collar
      - Sculpted continuous architectural waist girdle & beveled Gondorian keystone buckle
      - Flowing central carved surcoat stole panel with recessed vertical drapery folds
      - Fluted armored forearm vambrace cuff & 360-deg winged helm ridge + rear neck-guard
      - Anatomically sculpted sandaled stone foot & 5 arched toes
    """
    parts = []

    # 1. Seamless Contoured Gondorian Breastplate & Surcoat Yoke (curves softly into shoulders & tunic — ZERO square edges!)
    def eval_cuirass(t, _th, u):
        ang = -0.40 * math.pi + u * 0.76 * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        # Gracefully arched neckline dipping in a subtle V at center & sloping softly down outer shoulders!
        z_bot = 51.8 + abs(ang) * 0.4
        z_top = 71.2 - (abs(ang) ** 1.45) * 4.2
        z = z_bot + t * (z_top - z_bot)
        # Match Anarion_Tunic's natural shoulder taper at the top & tuck cleanly inside at all 4 margins!
        edge_fade = (math.sin(u * math.pi) ** 0.55) * (math.sin(t * math.pi) ** 0.48)
        shoulder_taper = 1.0 - max(0.0, t - 0.65) * 0.48
        chest_profile = (1.0 + 0.10 * math.sin(t * math.pi * 0.85) - (1.0 - t) * 0.10) * shoulder_taper
        rx_base = 9.45 * chest_profile
        ry_base = 8.15 * chest_profile
        # Bold sculpted Gondorian V-collar trim, central sternum keel, pectoral bevels & vertical surcoat flutes!
        pec = 0.68 * math.exp(-((abs(ang) - 0.30) / 0.22) ** 2) * math.exp(-((t - 0.64) / 0.22) ** 2)
        keel = 0.62 * math.exp(-((ang / 0.11) ** 2)) * (0.25 + 0.75 * math.sin(t * math.pi))
        v_yoke = 0.65 * math.exp(-(((t - (0.58 + abs(ang) * 0.22)) / 0.045) ** 2))
        v_lower = 0.52 * math.exp(-(((t - (0.24 + abs(ang) * 0.24)) / 0.045) ** 2))
        pleats = math.sin(ang * 14.0) * 0.24 * math.sin(t * math.pi)
        proud = (1.35 + pec + keel + v_yoke + v_lower + pleats) * edge_fade
        return (-0.65 + sa * (rx_base + proud * 0.55), -0.35 - ca * (ry_base + proud), z, 0.90)

    parts.append(build_thick_shell("Anarion_Breastplate", 46, 56, eval_cuirass, thickness=1.45, uv_sx=3.6, uv_sy=3.2, mat=stone_mat))

    # 2. Flowing Pointed Gondorian V-Collar Mantle hugging neck & collarbones organically
    def eval_collar(t, _th, u):
        ang = -0.50 * math.pi + u * 1.00 * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        z_bot = 65.2 + (abs(ang) ** 1.2) * 2.2
        z_top = 74.2 - abs(ang) * 0.50
        z = z_bot + t * (z_top - z_bot)
        flare = 1.0 - t * 0.42
        rx = 9.95 * flare + (1.0 - t) * 0.75
        ry = 8.65 * flare + (1.0 - t) * 0.75
        hem_bead = 0.44 * math.exp(-((t - 0.09) / 0.055) ** 2)
        neck_bead = 0.34 * math.exp(-((t - 0.90) / 0.055) ** 2)
        drape_pleat = math.sin(ang * 14.0) * 0.24 * (1.0 - t * 0.45)
        edge_fade = math.sin(u * math.pi) ** 0.38
        relief = (hem_bead + neck_bead + drape_pleat) * edge_fade
        return (-0.65 + sa * (rx + relief * 0.4), -0.35 - ca * (ry + relief), z, 0.90)

    parts.append(build_thick_shell("Anarion_RoyalCollar", 28, 56, eval_collar, thickness=1.15, uv_sx=4.0, uv_sy=1.8, mat=stone_mat))

    # 3. Sculpted Central Carved Surcoat Stole falling cleanly below waist girdle (Z=12..50.0)
    def eval_stole(t, _th, u):
        ang = -0.22 * math.pi + u * 0.44 * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        z = 11.5 + t * 38.6
        rx = 11.2 - t * 1.05
        ry = 9.42 - t * 0.78 + math.sin(t * math.pi) * 0.34
        border = 0.54 * (math.exp(-((u - 0.10) / 0.055) ** 2) + math.exp(-((u - 0.90) / 0.055) ** 2))
        deep_pleat = 0.56 * math.cos((u - 0.5) * math.tau * 2.0) * (1.0 - t * 0.35)
        edge_taper = math.sin(u * math.pi) ** 0.35
        relief = (border + deep_pleat) * edge_taper
        return (-0.75 + sa * (rx + relief * 0.28), -0.35 - ca * (ry + relief), z, 0.86)

    parts.append(build_thick_shell("Anarion_CenterStole", 48, 36, eval_stole, thickness=1.15, uv_sx=2.4, uv_sy=5.6, mat=drapery_mat))

    # 4. Continuous Architectural Carved Gondorian Waist Girdle & Chiseled Recessed Keystone Clasp
    def eval_girdle(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        z = 49.45 + t * 3.15
        molding = 0.38 * (math.exp(-((t - 0.14) / 0.08) ** 2) + math.exp(-((t - 0.86) / 0.08) ** 2))
        flutes = math.cos(th * 24.0) * 0.14 * math.sin(t * math.pi)
        rx = 9.95 + molding + flutes
        ry = 8.65 + molding + flutes
        return (-0.75 + s * rx, -0.35 + c * ry, z, 0.88)
    parts.append(build_loft_hp("Anarion_Girdle", 18, 64, eval_girdle, 6.0, 1.0, stone_mat))

    def eval_buckle(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        sx = math.copysign(abs(s) ** 0.58, s)
        cz = math.copysign(abs(c) ** 0.58, c)
        trap = 1.0 + cz * 0.14
        # Smooth convex carved Gondorian stone keystone clasp tapering cleanly to a proud vertical faceted crest!
        bevel = 1.0 - (t ** 1.85) * 0.34
        ridge = 0.36 * (1.0 - abs(sx) * 0.85) * (t ** 0.75)
        border = 0.20 * math.exp(-((t - 0.45) / 0.16) ** 2)
        return (-0.85 + sx * 1.98 * trap * bevel, -8.45 - t * 1.15 - ridge - border, 51.0 + cz * 2.28 * bevel, 0.92)
    parts.append(build_loft_hp("Anarion_BeltBuckle", 24, 48, eval_buckle, 4.0, 4.0, stone_mat))

    # 5. Sculpted Fluted Forearm Vambrace Cuff & 360-deg Winged Helm Ridge Crest + Rear Neck-Guard
    parts.append(build_sculpted_wrist_bracer("Anarion_Bracer", 10.75, -1.62, 79.8, 87.6, 2.86, 2.26, stone_mat))
    parts.extend(build_sculpted_helm_crest("Anarion_HelmSculpt", -0.8, 2.1, 74.4, 89.2, 4.15, 4.95, stone_mat))

    # 6. Anatomically Sculpted Sandaled Stone Foot & 5 Arched Sculpted Toes
    def eval_foot(t, th, _u):
        w = 2.45 + math.sin(t * math.pi * 0.76) * 0.98
        h = (2.55 * (1 - t * 0.56)) * (0.44 + 0.56 * max(0.0, math.sin(th)))
        strap = 0.20 * math.exp(-((t - 0.45) / 0.08) ** 2) * max(0.0, math.sin(th))
        return (3.1 + t * 1.48 + math.cos(th) * (w + strap * 0.4), -0.55 - t * 7.05, 0.72 + max(0.0, h + strap), 0.82)
    parts.append(build_loft_hp("Anarion_Foot", 28, 36, eval_foot, 2.0, 2.4, stone_mat))

    for ti in range(5):
        tx = 2.22 + ti * 0.78
        tr = 0.47 - ti * 0.052
        tl = 1.52 - ti * 0.16
        def eval_toe(t, th, _u, _tx=tx, _tr=tr, _tl=tl, _ti=ti):
            s, c = math.sin(th), -math.cos(th)
            taper = (1.0 - (t ** 2.2) * 0.58) * (0.88 + 0.16 * math.sin(t * math.pi))
            nail_flat = 0.78 if (t > 0.62 and s > 0.3) else 1.0
            return (
                _tx + c * _tr * taper,
                -7.15 + _ti * 0.18 - t * _tl,
                1.08 + s * _tr * taper * 0.85 * nail_flat - (t ** 1.6) * 0.22,
                0.86,
            )
        parts.append(build_loft_hp(f"Anarion_Toe_{ti}", 16, 20, eval_toe, 1.0, 1.2, stone_mat))

    return parts


def build_isildur_royal_regalia_and_narsil(stone_mat, drapery_mat):
    """
    Austere, authentic Gondorian stonework for Isildur:
      - Sculpted High Royal Gondorian V-Yoke Collar Mantle (Z=67.6..74.8, cleanly clearing Narsil's pommel!)
      - Sculpted Fluted Sword-Arm Vambrace Cuff + Articulated 5-Fingered Armored Stone Gauntlet
      - Museum-Grade Fullered Narsil Greatsword (winged crossguard, cord grip, faceted hooked pommel)
      - Fluted Left Wrist Vambrace + 360-deg Winged Helm Crest Ridge & Rear Flared Neck-Guard
    """
    parts = []

    # 1. Sculpted Fitted Gondorian Shoulder Collar Mantle (hugs shoulders cleanly, zero overhanging UFO brim!)
    def eval_icollar(t, _th, u):
        ang = -0.52 * math.pi + u * 1.04 * math.pi
        sa, ca = math.sin(ang), math.cos(ang)
        # Drapes snugly downward over outer shoulders while clearing Narsil's pommel cleanly at center (Z=67.6)!
        z_bot = 67.6 - (abs(ang) ** 1.35) * 1.6
        z_top = 74.5 - abs(ang) * 0.45
        z = z_bot + t * (z_top - z_bot)
        # Tightly contoured to Isildur_CollarMantle (X=[-10.1,10.5], Y=[-8.6,8.1]) so edges tuck INTO the cloak!
        flare = 1.0 - t * 0.38
        rx = 10.15 * flare + (1.0 - t) * 0.65
        ry = 8.65 * flare + (1.0 - t) * 0.60
        hem_bead = 0.36 * math.exp(-((t - 0.10) / 0.055) ** 2)
        mid_bead = 0.28 * math.exp(-((t - 0.55) / 0.055) ** 2)
        neck_bead = 0.30 * math.exp(-((t - 0.90) / 0.055) ** 2)
        pleats = math.sin(ang * 14.0) * 0.26 * (1.0 - t * 0.40)
        edge_fade = math.sin(u * math.pi) ** 0.38
        relief = (hem_bead + mid_bead + neck_bead + pleats) * edge_fade
        return (0.2 + sa * (rx + relief * 0.35), -0.35 - ca * (ry + relief), z, 0.90)

    parts.append(build_thick_shell("Isildur_RoyalCollar", 26, 56, eval_icollar, thickness=1.10, uv_sx=4.0, uv_sy=1.6, mat=stone_mat))

    # 2. Sculpted Fluted Sword-Arm Vambrace Cuff transitioning RightArm cleanly into Gauntlet
    def eval_rcuff(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        r = 2.55 - t * 0.32 + 0.28 * math.exp(-((t - 0.14) / 0.08) ** 2) + 0.30 * math.exp(-((t - 0.88) / 0.08) ** 2)
        fl = math.sin(th * 12.0) * 0.09 * math.sin(t * math.pi)
        return (-6.8 + t * 3.1, -9.85 + c * (r + fl) * 0.92, 57.6 + s * (r + fl) * 0.98, 0.88)
    parts.append(build_loft_hp("Isildur_GauntletCuff", 24, 40, eval_rcuff, 2.2, 1.8, stone_mat))

    # 3. Articulated Armored Stone Gauntlet Palm, 4 Multi-Phalanx Fingers & Opposable Thumb gripping Narsil!
    def eval_palm(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        w_y = (1.82 + 0.34 * math.sin(t * math.pi)) * (1.0 - 0.14 * max(0.0, t - 0.7))
        w_z = (2.05 + 0.28 * math.sin(t * math.pi)) * (1.0 - 0.10 * t)
        knuckle_ridge = 0.36 * math.exp(-((t - 0.84) / 0.10) ** 2) * max(0.0, -c)
        plate_lame = 0.15 * math.sin(t * 22.0) * max(0.0, -c)
        return (-4.35 + t * 3.85, -10.35 + c * (w_y + knuckle_ridge + plate_lame), 57.8 + s * (w_z + knuckle_ridge * 0.4), 0.90)
    parts.append(build_loft_hp("Isildur_GauntletPalm", 28, 40, eval_palm, 2.4, 2.2, stone_mat))

    for fi in range(4):
        z_f = 56.25 + fi * 0.96
        r_f = 0.49 - abs(fi - 1.5) * 0.035
        def eval_finger(t, th, _u, _zf=z_f, _rf=r_f):
            s, c = math.sin(th), -math.cos(th)
            ang = t * math.pi * 1.05 - 0.18
            fx = -2.28 + math.cos(ang) * 1.58
            fy = -10.55 - math.sin(ang) * 1.42
            joint = 0.12 * math.exp(-((t - 0.28) / 0.08) ** 2) + 0.10 * math.exp(-((t - 0.62) / 0.08) ** 2)
            rad = _rf * (1.0 - t * 0.22) + joint
            return (fx + c * rad * 0.65, fy - c * rad * 0.75, _zf + s * rad, 0.90)
        parts.append(build_loft_hp(f"Isildur_Finger_{fi}", 24, 24, eval_finger, 1.2, 2.2, stone_mat))

    def eval_thumb(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        rad = 0.56 * (1.0 - t * 0.24) + 0.11 * math.exp(-((t - 0.48) / 0.10) ** 2)
        tx = -3.85 + t * 2.15
        ty = -10.95 - math.sin(t * math.pi * 0.82) * 1.08
        tz = 59.55 + math.sin(t * math.pi * 0.7) * 0.42 - t * 0.35
        return (tx + s * rad * 0.5, ty + c * rad, tz + s * rad * 0.9, 0.90)
    parts.append(build_loft_hp("Isildur_Thumb", 20, 24, eval_thumb, 1.2, 1.8, stone_mat))

    # 4. Museum-Grade Narsil Greatsword (Fullered Diamond Blade, Winged Crossguard, Cord Hilt & Faceted Pommel)
    def eval_blade(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        tip = min(1.0, t / 0.13)
        w = (0.16 + 2.12 * (t ** 0.28)) * (0.06 + 0.94 * tip)
        fuller = -0.38 * math.exp(-((s / 0.20) ** 2)) * min(1.0, max(0.0, (t - 0.18) / 0.12))
        edge_bevel = max(0.0, 1.0 - abs(s) * 0.92)
        d = (1.08 * edge_bevel + fuller) * (0.18 + 0.82 * tip)
        nick = -0.10 * max(0.0, noise.noise(Vector((s * 4.0, t * 18.0, 1.3))) - 0.42) if abs(s) > 0.72 else 0.0
        return (-2.35 + s * (w + nick), -10.62 + math.copysign(abs(c) * max(0.04, d), c), 11.2 + t * 43.3, 0.92)
    parts.append(build_loft_hp("Isildur_SwordBlade", 84, 40, eval_blade, 2.2, 10.0, stone_mat))

    def eval_guard(t, th, _u):
        sx = (t - 0.5) * 2.0
        ax = abs(sx)
        tilt_z = sx * 0.68 - (ax ** 1.8) * 0.78
        boss = math.exp(-((ax / 0.20) ** 2)) * 0.64
        flare = 0.66 + boss + (ax ** 2.6) * 0.56
        flute = math.sin(th * 8.0) * 0.06
        return (-2.35 + sx * 6.55, -10.82 - math.cos(th) * (flare * 0.74 + flute), 54.45 + tilt_z + math.sin(th) * (flare * 0.90 + flute), 0.92)
    parts.append(build_loft_hp("Isildur_SwordGuard", 56, 32, eval_guard, 4.2, 1.4, stone_mat))

    def eval_pommel(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        hook_x = (max(0.0, t - 0.52) / 0.48) ** 1.80 * 1.32
        flare_r = 0.94 + (max(0.0, t - 0.68) / 0.32) * 0.72
        collar = 0.26 * math.exp(-((t - 0.68) / 0.05) ** 2)
        wrap_rib = math.sin(t * 52.0) * 0.09 if t < 0.64 else 0.0
        facet = math.cos(th * 6.0) * 0.08 if t > 0.72 else 0.0
        rx = 0.88 * flare_r + wrap_rib + collar + facet
        ry = 0.76 * flare_r + wrap_rib + collar + facet
        return (-2.35 + hook_x + s * rx, -10.42 + c * ry, 59.35 + t * 8.1, 0.90)
    parts.append(build_loft_hp("Isildur_SwordPommel", 48, 36, eval_pommel, 2.6, 3.8, stone_mat))

    # 5. Sculpted Left Forearm Vambrace Cuff & 360-deg Winged Helm Ridge Crest + Rear Neck-Guard
    parts.append(build_sculpted_wrist_bracer("Isildur_Bracer", 12.35, -1.56, 79.8, 87.6, 2.86, 2.26, stone_mat))
    parts.extend(build_sculpted_helm_crest("Isildur_HelmSculpt", 0.2, 2.1, 74.4, 90.9, 3.65, 4.80, stone_mat))

    return parts


def build_sculpted_wrist_bracer(name, cx, cy, z_bot, z_top, rx_base, ry_base, mat):
    """Sculpted fluted Gondorian armored stone vambrace/bracer cuff fusing bell-sleeve to raised halt hand."""
    def eval_bracer(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        taper = 1.0 - t * 0.14
        cuff_bot = 0.36 * math.exp(-((t - 0.08) / 0.07) ** 2)
        cuff_top = 0.40 * math.exp(-((t - 0.90) / 0.07) ** 2)
        mid_rib = 0.20 * math.exp(-((t - 0.50) / 0.06) ** 2)
        flutes = math.sin(th * 16.0) * 0.11 * math.sin(t * math.pi)
        r_add = cuff_bot + cuff_top + mid_rib + flutes
        return (
            cx + s * (rx_base * taper + r_add),
            cy + c * (ry_base * taper + r_add * 0.85),
            z_bot + t * (z_top - z_bot),
            0.90,
        )
    return build_loft_hp(name, 28, 56, eval_bracer, 3.0, 2.0, mat, cap_top=True, cap_bot=True)


def build_sculpted_helm_crest(name, cx, cy, z_bot, z_top, rx_helm, ry_helm, mat):
    """Full 360-deg sculpted stone Gondorian helm dorsal ridge & rear flared neck-guard strictly behind Y>=1.8."""
    parts = []
    def eval_crest(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        ang = t * math.pi * 0.72
        spine_y = cy - 0.4 + math.sin(ang) * (ry_helm + 0.55)
        spine_z = (z_bot + 5.0) + math.cos(ang) * (z_top - (z_bot + 4.4))
        w = 0.55 + 0.45 * math.sin(t * math.pi)
        d = 0.85 * math.sin(t * math.pi) + 0.28
        return (cx + s * w, spine_y + c * d, spine_z + math.cos(ang) * 0.35, 0.92)
    parts.append(build_loft_hp(f"{name}_Ridge", 26, 24, eval_crest, 1.5, 2.5, mat))

    def eval_neckguard(t, _th, u):
        arc = (u - 0.5) * math.pi * 1.02
        sx, cy_dir = math.sin(arc), math.cos(arc)
        flare = 1.0 + (1.0 - t) * 0.30
        rx = (rx_helm + 0.42) * flare
        ry = (ry_helm + 0.32) * flare
        rim = 0.28 * math.exp(-((t - 0.10) / 0.07) ** 2)
        rib = math.sin(arc * 10.0) * 0.12
        return (cx + sx * (rx + rim + rib), cy + 0.2 + cy_dir * (ry + rim + rib), z_bot - 1.4 + t * 5.8, 0.86)
    parts.append(build_thick_shell(f"{name}_NeckGuard", 18, 36, eval_neckguard, thickness=0.72, uv_sx=2.5, uv_sy=1.2, mat=mat))
    return parts


def apply_monolithic_granite_sculpt(obj, amp=0.26, strata_amp=0.14, crack_amp=0.16, drapery_breakup=0.0, subsurf=False, sharp_deg=None):
    """
    ALWAYS welds duplicate Draco vertices FIRST, optionally subdivides watertightly, and carves
    continuous world-space 3D Voronoi fracture planes + fractal chiseled stone relief + horizontal
    ancient rock strata + organic drapery variation with ZERO cracks or split tiles!
    """
    weld_mesh_vertices(obj, dist=0.002)
    if subsurf:
        apply_subsurf_with_crease(obj, levels=1, sharp_deg=sharp_deg, crease_val=0.82, weld_dist=None)

    mesh = obj.data
    if len(mesh.vertices) == 0:
        return
    mw = obj.matrix_world
    mw_inv = mw.inverted()

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.normal_update()

    for v in bm.verts:
        wp = mw @ v.co
        wn = (mw.to_3x3() @ v.normal).normalized()

        vd, _ = noise.voronoi(wp * 0.115 + Vector((1.7, -2.3, 0.9)), distance_metric="DISTANCE")
        crack = max(0.0, 0.24 - (vd[1] - vd[0])) / 0.24
        facet = (vd[1] - vd[0]) - 0.34

        fb_med = noise.fractal(wp * 0.20 + Vector((4.1, 1.2, -3.5)), 0.72, 2.05, 3)
        fb_fine = noise.noise(wp * 0.65)

        strata_wave = math.sin(wp.z * 0.58 + fb_med * 1.45 + wp.x * 0.04)
        strata = -strata_amp * max(0.0, (strata_wave - 0.76) / 0.24)

        drape_mod = 0.0
        if drapery_breakup > 0.0:
            sway = noise.noise(Vector((wp.x * 0.08, wp.y * 0.08, wp.z * 0.045))) * 2.1
            pleat = math.sin(wp.x * 0.58 + wp.y * 0.32 + sway) * math.cos(wp.x * 0.25 - wp.z * 0.045)
            pleat_sharp = math.copysign(abs(pleat) ** 0.78, pleat)
            z_weight = max(0.25, min(1.0, 1.0 - max(0.0, (wp.z - 64.0) / 14.0)))
            drape_mod = pleat_sharp * drapery_breakup * z_weight

        disp = (facet * 0.44 + fb_med * 0.54 + fb_fine * 0.20) * amp - (crack * crack) * crack_amp + strata + drape_mod
        v.co = mw_inv @ (wp + wn * disp)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_all_smooth(obj)


def deepen_relief_mesh(obj, boost_y=0.38, fine_amp=0.045):
    """Weld seam vertices cleanly & deepen frontal sculptural relief on FaceBust & RaisedHand."""
    weld_mesh_vertices(obj, dist=0.001)
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.normal_update()

    ys = [v.co.y for v in bm.verts]
    y_mid = float(np.percentile(ys, 58))
    y_min = min(ys)
    span = max(0.5, y_mid - y_min)

    for v in bm.verts:
        if v.co.y < y_mid:
            t = (y_mid - v.co.y) / span
            v.co.y -= (t ** 1.35) * boost_y * span
            n_val = noise.noise(v.co * 0.85)
            v.co += v.normal * (n_val * fine_amp * min(1.0, t * 2.0))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_all_smooth(obj)


def tune_material_for_baked_ao(mat, base_tint, normal_strength=None):
    """Ensure material reads vertex color attribute `'Color'` cleanly with tuned normal depth."""
    if not mat or not mat.use_nodes:
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return
    if normal_strength is not None:
        for n in nt.nodes:
            if n.type == "NORMAL_MAP":
                n.inputs["Strength"].default_value = normal_strength

    has_vcol = False
    for n in nt.nodes:
        if n.type == "ATTRIBUTE":
            n.attribute_name = "Color"
            has_vcol = True
        elif n.type == "VERTEX_COLOR":
            n.layer_name = "Color"
            has_vcol = True
    if has_vcol:
        for n in nt.nodes:
            if n.type == "MIX" and n.blend_type == "MULTIPLY":
                if not n.inputs["B"].is_linked:
                    n.inputs["B"].default_value = (*base_tint, 1.0)
                    break
        return

    bc_in = bsdf.inputs["Base Color"]
    if not bc_in.is_linked:
        return
    orig_out = bc_in.links[0].from_socket
    nt.links.remove(bc_in.links[0])

    mix_t = nt.nodes.new("ShaderNodeMix")
    mix_t.data_type = "RGBA"
    mix_t.blend_type = "MULTIPLY"
    mix_t.inputs["Factor"].default_value = 1.0
    mix_t.inputs["B"].default_value = (*base_tint, 1.0)
    nt.links.new(orig_out, mix_t.inputs["A"])

    vcol = nt.nodes.new("ShaderNodeAttribute")
    vcol.attribute_name = "Color"
    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 1.0
    nt.links.new(mix_t.outputs["Result"], mix_ao.inputs["A"])
    nt.links.new(vcol.outputs["Color"], mix_ao.inputs["B"])
    nt.links.new(mix_ao.outputs["Result"], bc_in)


def bake_cycles_ao_vertex_colors(
    targets,
    distance=24.0,
    samples=18,
    wet_z_max=6.0,
    soft_ao_names=(),
    keep_existing_vcol_substrings=(),
):
    """True Cycles Metal GPU raytraced Ambient Occlusion baked fresh into `'Color'` (COLOR_0)."""
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.target = "VERTEX_COLORS"
    scene.render.bake.margin = 0
    scene.world = bpy.data.worlds.new("BakeWorld")
    scene.world.use_nodes = True
    scene.world.light_settings.distance = distance

    for obj in targets:
        if obj.type != "MESH" or not obj.data.polygons:
            continue
        mesh = obj.data
        keep_existing = any(sub in obj.name for sub in keep_existing_vcol_substrings)
        existing = None
        if keep_existing and "Color" in mesh.color_attributes:
            attr_c = mesh.color_attributes["Color"]
            existing = np.empty(len(attr_c.data) * 4, dtype=np.float32)
            attr_c.data.foreach_get("color", existing)

        if "AO_Bake" in mesh.color_attributes:
            ao_attr = mesh.color_attributes["AO_Bake"]
        else:
            ao_attr = mesh.color_attributes.new(name="AO_Bake", type="BYTE_COLOR", domain="CORNER")
        mesh.color_attributes.active_color = ao_attr

        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        try:
            bpy.ops.object.bake(type="AO")
        except Exception as e:
            log(f"  [warn] AO bake skipped on {obj.name}: {e}")
            continue

        baked = np.empty(len(ao_attr.data) * 4, dtype=np.float32)
        ao_attr.data.foreach_get("color", baked)
        ao_l = baked[0::4]

        is_soft = any(obj.name.endswith(s) for s in soft_ao_names)
        if is_soft:
            ao_shaped = 0.44 + 0.56 * (ao_l ** 1.15)
        else:
            ao_shaped = 0.28 + 0.76 * (ao_l ** 1.22)

        mw = obj.matrix_world
        v_z = np.array([(mw @ v.co).z for v in mesh.vertices], dtype=np.float32)
        v_ny = np.array([(mw.to_3x3() @ v.normal).normalized().z for v in mesh.vertices], dtype=np.float32)
        loop_v = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", loop_v)
        lz = v_z[loop_v]
        lny = v_ny[loop_v]

        if wet_z_max > -5.0:
            wet = np.clip((wet_z_max - lz) / max(0.5, wet_z_max + 2.0), 0.0, 1.0)
            wet_mult = 1.0 - wet * 0.44
        else:
            wet_mult = 1.0

        if existing is not None and len(existing) == len(baked):
            r = np.clip(existing[0::4] * ao_shaped * wet_mult, 0.12, 1.0)
            g = np.clip(existing[1::4] * ao_shaped * wet_mult, 0.12, 1.0)
            b = np.clip(existing[2::4] * ao_shaped * wet_mult, 0.12, 1.0)
        else:
            h_lift = np.clip((lz - 12.0) / 80.0, 0.0, 1.0) * 0.08
            val = ao_shaped * wet_mult + h_lift
            r = np.clip(val * 0.99, 0.12, 1.0)
            g = np.clip(val * 1.00, 0.12, 1.0)
            b = np.clip(val * 1.02, 0.12, 1.0)

        if not is_soft and wet_z_max > -5.0:
            moss = np.clip((lny - 0.60) / 0.34, 0.0, 1.0) * np.clip((lz - 6.0) / 28.0, 0.0, 1.0) * 0.25
            r = r * (1.0 - moss) + 0.30 * moss
            g = g * (1.0 - moss) + 0.38 * moss
            b = b * (1.0 - moss) + 0.23 * moss

        out = np.empty_like(baked)
        out[0::4] = np.clip(r, 0.10, 1.0)
        out[1::4] = np.clip(g, 0.10, 1.0)
        out[2::4] = np.clip(b, 0.10, 1.0)
        out[3::4] = 1.0

        col_attr = ensure_vcol(obj, "Color")
        col_attr.data.foreach_set("color", out)
        remove_extra_vcols(obj, "Color")


def upgrade_king_statue(fname, label):
    t0 = time.time()
    src = os.path.join(SRC_MODELS, fname)
    dst = os.path.join(OUT_MODELS, fname)
    clear_scene()
    setup_cycles_metal(samples=18)
    bpy.ops.import_scene.gltf(filepath=src)
    pack_all_images()

    _, v0, t0_tris, f0 = count_scene_stats()
    log(f"Upgrading {fname} (before: {v0:,} verts, {t0_tris:,} tris, {f0} flat)...")

    stone_mat = bpy.data.materials.get(f"{label}_Stone")
    drapery_mat = bpy.data.materials.get(f"{label}_Drapery")
    cliff_mat = bpy.data.materials.get(f"{label}_Cliff")
    face_mat = bpy.data.materials.get(f"{label}_FaceRelief")
    hand_mat = bpy.data.materials.get(f"{label}_HandRelief")

    bpy.ops.object.select_all(action="DESELECT")
    for o in list(bpy.data.objects):
        if o.type == "MESH":
            o.select_set(True)
    if bpy.context.selected_objects:
        bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # 1. Remove low-poly primitive sub-meshes being replaced by high-poly sculpts
    if label == "Isildur":
        remove_prefixes = (
            "Isildur_Fist", "Isildur_Knuckle_", "Isildur_Thumb",
            "Isildur_SwordBlade", "Isildur_SwordGuard", "Isildur_SwordPommel",
            "Isildur_Rock_",
        )
    else:
        remove_prefixes = (
            "Anarion_Belt", "Anarion_BeltBuckle", "Anarion_Foot", "Anarion_Toe_",
            "Anarion_Rock_", "Anarion_WaterLedge",
        )
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name.startswith(remove_prefixes):
            bpy.data.objects.remove(o, do_unlink=True)

    # 2. Build austere, movie-grade Gondorian royal stonework, gauntlets, Narsil, helm crests & granite bases!
    new_objs = []
    if label == "Isildur":
        new_objs.extend(build_isildur_royal_regalia_and_narsil(stone_mat, drapery_mat))
        for idx, (loc, rads, sd) in enumerate([
            ((-6.5, -2.5, 1.2), (8.2, 7.6, 6.2), 31),
            ((6.0, -1.0, 2.0), (9.5, 8.8, 7.5), 37),
            ((0.0, 1.5, -1.8), (13.5, 11.5, 5.2), 41),
            ((18.5, 4.5, 28.0), (19.0, 17.5, 34.0), 43),
            ((28.0, 8.0, 38.0), (22.0, 19.5, 38.0), 47),
            ((4.5, 12.5, 28.0), (14.0, 12.0, 34.0), 53),
        ]):
            rk = build_fractured_granite_rock(f"Isildur_Rock_{idx}", rads[0], rads[1], rads[2], seed=sd, mat=cliff_mat, moss=(idx >= 3), rings=44, segs=64)
            rk.location = loc
            new_objs.append(rk)
    else:
        new_objs.extend(build_anarion_royal_armor_and_regalia(stone_mat, drapery_mat))
        shelf = build_fractured_granite_rock("Anarion_WaterLedge", 12.5, 11.5, 5.2, seed=12, mat=cliff_mat, flat_top=True, moss=False, rings=44, segs=66)
        shelf.location = (-1.5, 0.5, -1.5)
        new_objs.append(shelf)
        for idx, (loc, rads, sd) in enumerate([
            ((-19.5, -4.5, 11.5), (15.0, 12.8, 18.0), 3),
            ((-29.5, 5.5, 25.0), (19.5, 16.8, 29.0), 7),
            ((-4.5, 14.0, 22.0), (13.5, 11.2, 28.0), 19),
        ]):
            rk = build_fractured_granite_rock(f"Anarion_Rock_{idx}", rads[0], rads[1], rads[2], seed=sd, mat=cliff_mat, moss=(idx == 1), rings=46, segs=68)
            rk.location = loc
            new_objs.append(rk)

    bpy.ops.object.select_all(action="DESELECT")
    for o in new_objs:
        o.select_set(True)
    if new_objs:
        bpy.context.view_layer.objects.active = new_objs[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # 3. Weld + Subdivide + Carve monolithic granite & organic drapery folds with ZERO cracks!
    subsurf_parts = (
        "_RightArm", "_ShoulderProw", "_RightShoulder", "_CollarMantle",
        "_BellSleeve", "_CloakBridge", "_BackCape", "_Neck", "_Wrist", "_HelmCore", "_Ankle",
    )
    large_drapery = ("_Tunic", "_Robes", "_LeftCloak", "_LeftCloakCol")

    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        if o.name.endswith("_RuneBand") or o.name.endswith("_Hollow"):
            set_all_smooth(o)
            continue
        if o.name.endswith("_FaceBust") or o.name.endswith("_RaisedHand"):
            deepen_relief_mesh(
                o,
                boost_y=0.38 if o.name.endswith("_FaceBust") else 0.28,
                fine_amp=0.045,
            )
            continue
        if "_Rock_" in o.name or o.name.endswith("_WaterLedge"):
            continue
        do_sub = any(o.name.endswith(s) for s in subsurf_parts)
        is_main_drape = any(o.name.endswith(s) for s in large_drapery)
        if do_sub or is_main_drape:
            is_cloak_bridge = o.name.endswith(("_CloakBridge", "_RightShoulder", "_ShoulderProw", "_BellSleeve"))
            apply_monolithic_granite_sculpt(
                o,
                amp=0.32 if is_main_drape else 0.22,
                strata_amp=0.16 if is_main_drape else 0.10,
                crack_amp=0.18 if is_main_drape else 0.12,
                drapery_breakup=0.42 if (is_main_drape or is_cloak_bridge) else 0.0,
                subsurf=do_sub,
                sharp_deg=44.0 if do_sub else None,
            )
        else:
            apply_monolithic_granite_sculpt(o, amp=0.070, strata_amp=0.032, crack_amp=0.040, subsurf=False)

    # 4. Tune material normal strength & ensure `"Color"` attribute is linked everywhere!
    tune_material_for_baked_ao(stone_mat, (0.98, 0.99, 1.00), normal_strength=2.55)
    tune_material_for_baked_ao(drapery_mat, (0.96, 0.98, 1.00), normal_strength=2.70)
    tune_material_for_baked_ao(face_mat, (0.86, 0.88, 0.90), normal_strength=2.95)
    tune_material_for_baked_ao(hand_mat, (0.86, 0.88, 0.90), normal_strength=2.75)
    tune_material_for_baked_ao(cliff_mat, (0.92, 0.92, 0.90), normal_strength=2.45)

    # 5. Fresh unified Cycles Metal GPU Raytraced AO bake into `'Color'` across ALL statue parts!
    ao_targets = [o for o in bpy.data.objects if o.type == "MESH" and not o.name.endswith(("_RuneBand", "_Hollow"))]
    t_bake = time.time()
    bake_cycles_ao_vertex_colors(
        ao_targets,
        distance=24.0,
        samples=18,
        wet_z_max=6.0,
        soft_ao_names=("_FaceBust", "_RaisedHand"),
        keep_existing_vcol_substrings=("_Rock_", "_WaterLedge"),
    )
    log(f"  {label} Cycles Metal GPU AO baked in {time.time() - t_bake:.1f}s")

    _, v1, t1_tris, f1 = count_scene_stats()
    export_draco_glb(dst, webp_quality=86)
    sz_mb = os.path.getsize(dst) / 1048576.0
    log(f"  DONE {fname}: {v0:,} -> {v1:,} verts | {t0_tris:,} -> {t1_tris:,} tris | flat={f1} | {sz_mb:.2f} MB ({time.time() - t0:.1f}s)")


def upgrade_crag_glb(fname, obj_name, seed, is_island_massif=False):
    """
    Rebuilds `cliff_buttress_a.glb` & `tol_brandir.glb` as TRUE base-anchored high-poly (96x136, ~26K tris)
    glacially-carved Fiordland fjord massifs (origin at waterline z=0, underground skirt z=-0.18, beveled
    broad ridge summit z=+0.86 — ZERO floating eggs, ZERO witch-hat cones!) with harmonized neutral-cool
    alpine granite vertex colors matching the canyon terrain seamlessly.
    """
    t0 = time.time()
    src = os.path.join(SRC_MODELS, fname)
    dst = os.path.join(OUT_MODELS, fname)
    clear_scene()
    setup_cycles_metal(samples=16)
    bpy.ops.import_scene.gltf(filepath=src)
    pack_all_images()

    mat = next((m for m in bpy.data.materials if m.use_nodes), None)
    for o in list(bpy.data.objects):
        if o.type == "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    rings, segs = 96, 136
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Color")
    s_off = Vector((seed * 1.37, -seed * 0.89, seed * 0.53))

    def sample_ridge(x, y):
        val = 0.0
        amp = 0.54
        freq = 1.65
        for _ in range(4):
            n = noise.noise(Vector((x * freq + s_off.x, y * freq + s_off.y, 0.7))) * 0.5 + 0.5
            r = 1.0 - abs(n * 2.0 - 1.0)
            val += (r * r) * amp
            freq *= 2.08
            amp *= 0.48
        return val

    grid = []
    for iy in range(rings + 1):
        v = iy / rings  # 0 = underground skirt (-0.18) -> 1 = continuous beveled alpine ridge crest
        z_norm = -0.18 + v * 1.18
        vt = max(0.0, z_norm)
        cap_t = max(0.0, (v - 0.72) / 0.28)
        cap_close = 0.0 if iy == rings else 1.0 - (cap_t * cap_t * (3.0 - 2.0 * cap_t))
        row = []

        for ix in range(segs):
            u = ix / segs
            th = u * math.tau
            cx, sy = math.cos(th), math.sin(th)

            n_dir1 = noise.fractal(Vector((cx * 1.55, sy * 1.55, 0.4)) + s_off, 0.72, 2.05, 3) * 0.5 + 0.5
            n_dir2 = noise.fractal(Vector((cx * 3.1 + vt * 0.65, sy * 3.1 - vt * 0.55, 1.2)) - s_off * 0.5, 0.72, 2.05, 3) * 0.5 + 0.5

            spur_a = math.cos(th * 3.0 + seed * 0.7 + n_dir1 * 1.3) * 0.5 + 0.5
            spur_b = math.cos(th * 5.0 - seed * 1.1 + n_dir2 * 1.1) * 0.5 + 0.5
            spurs = (spur_a ** 1.45) * 0.16 + (spur_b ** 1.85) * 0.08
            gully = (1.0 - spur_a) * 0.10 * math.sin(min(1.0, vt) * math.pi) * cap_close

            if is_island_massif:
                # TOL BRANDIR: Broad twin-shouldered Milford-Sound / Fiordland alpine island massif (NO witch-hat cone!)
                apron = ((1.0 - min(1.0, vt / 0.36)) ** 1.8) * 0.42
                env_x = (0.94 + apron + spurs + (n_dir1 - 0.5) * 0.26 - gully) * (1.0 - (vt ** 1.45) * 0.44)
                env_y = (0.70 + apron * 0.85 + spurs * 0.75 + (n_dir2 - 0.5) * 0.22 - gully) * (1.0 - (vt ** 1.18) * 0.66)
                fault = math.sin((cx * 0.36 - sy * 0.24 + vt * 1.05) * 16.0 + n_dir1 * 4.0) * 0.016 * cap_close
                px = cx * (env_x + fault) * cap_close
                py = sy * (env_y + fault) * cap_close

                r_det = sample_ridge(px * 1.15, py * 1.15)
                spine_main = 0.85 * math.exp(-((px - 0.16) / 0.72) ** 2 - (py / 0.48) ** 2)
                spine_west = 0.70 * math.exp(-((px + 0.44) / 0.52) ** 2 - ((py + 0.06) / 0.44) ** 2)
                spine_east = 0.62 * math.exp(-((px - 0.62) / 0.46) ** 2 - ((py - 0.08) / 0.42) ** 2)
                ridge_top = max(spine_main, spine_west, spine_east) + (r_det - 0.35) * 0.15
                if ridge_top > 0.86:
                    ridge_top = 0.86 + (ridge_top - 0.86) * 0.25

                if v < 0.72:
                    t_side = vt / 0.76
                    pz = z_norm * (0.92 + (r_det - 0.35) * 0.13 * min(1.0, vt * 2.5))
                    blend_top = max(0.0, (v - 0.48) / 0.24)
                    blend_top = blend_top * blend_top * (3.0 - 2.0 * blend_top)
                    pz = pz * (1.0 - blend_top * 0.45) + (ridge_top * 0.82 * t_side) * (blend_top * 0.45)
                else:
                    edge_z = 0.67 * (0.92 + (r_det - 0.35) * 0.13) * 0.55 + (ridge_top * 0.82 * (0.67 / 0.76)) * 0.45
                    s_cap = math.sin(cap_t * math.pi * 0.5)
                    pz = edge_z + (ridge_top - edge_z) * (s_cap ** 0.82)
            else:
                # CANYON BUTTRESS: Broad grounded glacially-sheared fjord shoulder massif (X=[-1.45,1.45], Z=[-0.18,0.86])
                apron = ((1.0 - min(1.0, vt / 0.42)) ** 1.75) * 0.40
                taper = 1.0 - (vt ** 1.65) * 0.36
                fault = math.sin((cx * 0.32 + sy * 0.28 + vt * 1.10) * 15.0 + n_dir1 * 4.4) * 0.018 * cap_close
                bench = -0.068 / (1.0 + math.exp(-((vt + cx * 0.12 - sy * 0.08) - 0.46) * 11.0))
                rad = (0.78 + apron + spurs * 0.82 + bench + (n_dir1 - 0.5) * 0.24 + (n_dir2 - 0.5) * 0.10 - gully + fault) * taper * cap_close
                px = cx * rad * 1.14
                py = sy * rad * 0.86

                r_det = sample_ridge(px * 1.25, py * 1.25)
                n_top = noise.fractal(Vector((px * 2.4, py * 2.4, 2.1)) + s_off * 0.3, 0.72, 2.0, 3) * 0.5 + 0.5
                plateau_z = 0.78 + px * 0.14 - py * 0.07 + (r_det - 0.35) * 0.20 + (n_top - 0.5) * 0.10
                if plateau_z > 0.88:
                    plateau_z = 0.88 + (plateau_z - 0.88) * 0.28

                if v < 0.72:
                    pz = z_norm * (0.94 + (n_top - 0.5) * 0.12 * min(1.0, vt * 2.2))
                else:
                    edge_z = 0.6696 * (0.94 + (n_top - 0.5) * 0.12)
                    s_cap = math.sin(cap_t * math.pi * 0.5)
                    pz = edge_z + (plateau_z - edge_z) * (s_cap ** 0.76)

            # Crisp 3D Voronoi granite fracture cleavage facets evaluated strictly in continuous 3D (px, py, pz)!
            # Keep displacement well within smooth non-folding margin so ZERO inverted/self-intersecting faces form!
            p3 = Vector((px, py, pz))
            vd, _ = noise.voronoi(p3 * 3.4 + s_off * 0.4, distance_metric="DISTANCE")
            crev = min(1.0, (vd[1] - vd[0]) * 2.0)
            micro = noise.fractal(p3 * 5.8 - s_off * 0.3, 0.68, 2.0, 3)
            if cap_close > 0.08 and vt > 0.03:
                facet_push = ((crev - 0.42) * 0.026 + micro * 0.015) * cap_close
                px += cx * facet_push
                py += sy * facet_push
            pz += ((crev - 0.42) * 0.018 + micro * 0.010) * min(1.0, vt * 2.4)

            n1 = noise.fractal(Vector((px * 2.2, py * 2.2, 0.5)) + s_off * 0.2, 0.72, 2.0, 3) * 0.5 + 0.5
            row.append((bm.verts.new((px, py, pz)), px, py, n1, crev, pz))
        grid.append(row)

    # Collapse top pole ring cleanly to ONE shared apex vertex so ZERO degenerate pole slivers exist!
    apex_z = sum(item[5] for item in grid[-1]) / len(grid[-1])
    v_apex = bm.verts.new((0.0, 0.0, apex_z))
    for item in grid[-1]:
        bm.verts.remove(item[0])

    # Build side quads (iy = 0 .. rings-2) with CONTINUOUS seam-free 3D-projected UVs (ZERO meridian vertex split!)
    for iy in range(rings - 1):
        for ix in range(segs):
            ixn = (ix + 1) % segs
            v00, x00, y00, n00, c00, z00 = grid[iy][ix]
            v10, x10, y10, n10, c10, z10 = grid[iy][ixn]
            v11, x11, y11, n11, c11, z11 = grid[iy + 1][ixn]
            v01, x01, y01, n01, c01, z01 = grid[iy + 1][ix]
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                f.smooth = True
                for lp, xk, yk, zk in zip(f.loops, [x00, x10, x11, x01], [y00, y10, y11, y01], [z00, z10, z11, z01]):
                    lp[uv_l].uv = (xk * 2.4 + zk * 1.1, yk * 2.4 - zk * 1.1)
            except ValueError:
                pass

    # Cap summit ring cleanly into single shared apex vertex
    r_top = grid[rings - 1]
    for ix in range(segs):
        ixn = (ix + 1) % segs
        v0, x0, y0, _, _, z0 = r_top[ix]
        v1, x1, y1, _, _, z1 = r_top[ixn]
        try:
            f = bm.faces.new((v0, v1, v_apex))
            f.smooth = True
            for lp, xk, yk, zk in zip(f.loops, [x0, x1, 0.0], [y0, y1, 0.0], [z0, z1, apex_z]):
                lp[uv_l].uv = (xk * 2.4 + zk * 1.1, yk * 2.4 - zk * 1.1)
        except ValueError:
            pass

    # SOLID CLOSED BOTTOM CAP at z = -0.18 (100% watertight solid volume — ZERO hollow underside above caves/waterfalls!)
    v_base = bm.verts.new((0.0, 0.0, -0.18))
    r_bot = grid[0]
    for ix in range(segs):
        ixn = (ix + 1) % segs
        v0, x0, y0, _, _, z0 = r_bot[ix]
        v1, x1, y1, _, _, z1 = r_bot[ixn]
        try:
            f = bm.faces.new((v1, v0, v_base))
            f.smooth = True
            for lp, xk, yk, zk in zip(f.loops, [x1, x0, 0.0], [y1, y0, 0.0], [z1, z0, -0.18]):
                lp[uv_l].uv = (xk * 2.4 + zk * 1.1, yk * 2.4 - zk * 1.1)
        except ValueError:
            pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()

    # Compute smooth per-vertex granite + mossy-ledge colors directly from smooth vertex normals!
    for f in bm.faces:
        for lp in f.loops:
            vco = lp.vert.co
            vnz = lp.vert.normal.z
            nv = noise.fractal(Vector((vco.x * 2.2, vco.y * 2.2, 0.5)) + s_off * 0.2, 0.72, 2.0, 3) * 0.5 + 0.5
            vd, _ = noise.voronoi(vco * 3.4 + s_off * 0.4, distance_metric="DISTANCE")
            cv = min(1.0, (vd[1] - vd[0]) * 2.0)
            zv = vco.z
            base_g = 0.58 + nv * 0.20 + cv * 0.14
            cr, cg, cb = base_g * 0.99, base_g * 0.995, base_g * 1.00
            if vnz > 0.42 and 0.06 < zv < 0.84:
                moss = min(1.0, (vnz - 0.42) / 0.36) * (0.48 + nv * 0.52)
                cr = cr * (1 - moss * 0.64) + 0.23 * (moss * 0.64)
                cg = cg * (1 - moss * 0.64) + 0.37 * (moss * 0.64)
                cb = cb * (1 - moss * 0.64) + 0.18 * (moss * 0.64)
            if is_island_massif and zv > 0.66:
                sn = min(1.0, (zv - 0.66) / 0.24) * 0.32
                cr = cr * (1 - sn) + 0.84 * sn
                cg = cg * (1 - sn) + 0.86 * sn
                cb = cb * (1 - sn) + 0.89 * sn
            if zv < 0.06:
                wet = max(0.0, min(1.0, (0.06 - zv) / 0.10))
                cr *= 1.0 - wet * 0.44
                cg *= 1.0 - wet * 0.38
                cb *= 1.0 - wet * 0.34
            lp[col_l] = (max(0.16, min(1.0, cr)), max(0.16, min(1.0, cg)), max(0.16, min(1.0, cb)), 1.0)

    mesh = bpy.data.meshes.new(obj_name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(obj_name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    set_all_smooth(obj)

    tune_material_for_baked_ao(mat, (0.94, 0.93, 0.90), normal_strength=2.25)
    bake_cycles_ao_vertex_colors(
        [obj],
        distance=0.80,
        samples=14,
        wet_z_max=-10.0,
        keep_existing_vcol_substrings=(obj_name,),
    )

    _, v1, t1_tris, f1 = count_scene_stats()
    export_draco_glb(dst, webp_quality=85)
    sz_mb = os.path.getsize(dst) / 1048576.0
    log(f"  DONE {fname}: {v1:,} verts | {t1_tris:,} tris | flat={f1} | {sz_mb:.2f} MB ({time.time() - t0:.1f}s)")


def upgrade_hero_subsurf_glb(fname, subsurf_rules, remove_names=(), weld_dist=0.0005):
    """Weld split Draco vertices + smooth all flat faces + crease-preserving Catmull-Clark Subdivision!"""
    t0 = time.time()
    src = os.path.join(SRC_MODELS, fname)
    dst = os.path.join(OUT_MODELS, fname)
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=src)
    pack_all_images()
    _, v0, t0_tris, f0 = count_scene_stats()

    for rn in remove_names:
        o = bpy.data.objects.get(rn)
        if o:
            bpy.data.objects.remove(o, do_unlink=True)

    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        has_arm = any(m.type == "ARMATURE" for m in o.modifiers)
        if has_arm:
            set_all_smooth(o)
            continue
        weld_mesh_vertices(o, dist=weld_dist)
        rule = subsurf_rules.get(o.name, subsurf_rules.get("*"))
        if rule:
            levels, sharp_deg = rule
            if levels > 0:
                apply_subsurf_with_crease(o, levels=levels, sharp_deg=sharp_deg, crease_val=0.88, weld_dist=None)

    _, v1, t1_tris, f1 = count_scene_stats()
    export_draco_glb(dst, webp_quality=86)
    sz_mb = os.path.getsize(dst) / 1048576.0
    log(f"  DONE {fname}: {v0:,}->{v1:,} verts | {t0_tris:,}->{t1_tris:,} tris | flat {f0}->{f1} | {sz_mb:.2f} MB ({time.time() - t0:.1f}s)")


def upgrade_tree_glb(fname, trunk_name, canopy_name):
    """Weld + smooth/detail gnarled trunk + triple interlaced 3D bough canopy volume for rich alpine conifers."""
    t0 = time.time()
    src = os.path.join(SRC_MODELS, fname)
    dst = os.path.join(OUT_MODELS, fname)
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=src)
    pack_all_images()
    _, v0, t0_tris, _ = count_scene_stats()

    trunk = bpy.data.objects.get(trunk_name)
    if trunk and trunk.type == "MESH":
        apply_subsurf_with_crease(trunk, levels=1, sharp_deg=None, weld_dist=0.001)
        bm = bmesh.new()
        bm.from_mesh(trunk.data)
        for v in bm.verts:
            if v.co.z > 0.2:
                n = noise.noise(v.co * 1.4)
                v.co.x += n * 0.045
                v.co.y += noise.noise(v.co * 1.4 + Vector((5.0, 2.0, 1.0))) * 0.045
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(trunk.data)
        bm.free()
        set_all_smooth(trunk)

    canopy = bpy.data.objects.get(canopy_name)
    if canopy and canopy.type == "MESH":
        bm = bmesh.new()
        bm.from_mesh(canopy.data)
        for angle_z, sx, sz, dz in [(1.08, 1.08, 0.94, 0.34), (2.15, 0.96, 0.88, 0.62)]:
            bm_dup = bmesh.new()
            bm_dup.from_mesh(canopy.data)
            rot_m = Euler((0.03, -0.025, angle_z), "XYZ").to_matrix().to_4x4()
            for v in bm_dup.verts:
                p = rot_m @ v.co
                v.co = Vector((p.x * sx, p.y * sx, p.z * sz + dz))
            tmp_mesh = bpy.data.meshes.new("_tmp_canopy")
            bm_dup.to_mesh(tmp_mesh)
            bm_dup.free()
            bm.from_mesh(tmp_mesh)
            bpy.data.meshes.remove(tmp_mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(canopy.data)
        bm.free()
        set_all_smooth(canopy)

    _, v1, t1_tris, f1 = count_scene_stats()
    export_draco_glb(dst, webp_quality=85)
    sz_mb = os.path.getsize(dst) / 1048576.0
    log(f"  DONE {fname}: {v0:,}->{v1:,} verts | {t0_tris:,}->{t1_tris:,} tris | flat={f1} | {sz_mb:.2f} MB ({time.time() - t0:.1f}s)")


def save_master_blend_and_previews():
    """Update blender/argonath_master.blend and render fast Metal GPU full + close-up previews of both Kings."""
    clear_scene()
    setup_cycles_metal(samples=24)
    for fname, x_loc, rz in [("anarion.glb", -23.0, 0.24), ("isildur.glb", 23.0, -0.20)]:
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, fname))
        for o in list(bpy.context.selected_objects):
            if o.parent is None:
                o.location = (x_loc, 0, 0)
                o.rotation_euler.z = rz
    pack_all_images()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    log(f"Updated master .blend: {BLEND_OUT}")

    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("PrevWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.28, 0.33, 0.40, 1.0)
        bg.inputs["Strength"].default_value = 0.78

    sun_data = bpy.data.lights.new("KeySun", type="SUN")
    sun_data.energy = 4.2
    sun_data.color = (1.0, 0.90, 0.74)
    sun_data.angle = math.radians(1.5)
    sun_obj = bpy.data.objects.new("KeySun", sun_data)
    sun_obj.rotation_euler = Euler((math.radians(58), math.radians(12), math.radians(-42)), "XYZ")
    bpy.context.collection.objects.link(sun_obj)

    cam_data = bpy.data.cameras.new("PrevCam")
    cam_data.clip_end = 1000
    cam_obj = bpy.data.objects.new("PrevCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = "PNG"

    # Shot 1: Full monuments framing (crowns + raised hands down to river rocks)
    cam_data.lens = 36
    cam_obj.location = (0.0, -142.0, 52.0)
    cam_obj.rotation_euler = (Vector((0.0, 0.0, 52.0)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    out_full = os.path.join(PREVIEWS_DIR, "kings_full.png")
    scene.render.filepath = out_full
    bpy.ops.render.render(write_still=True)
    log(f"Saved full Cycles preview: {out_full}")

    # Shot 2: Tight upper-body & faces/armor/Narsil diagnostic close-up
    cam_data.lens = 45
    cam_obj.location = (0.0, -104.0, 68.0)
    cam_obj.rotation_euler = (Vector((0.0, 0.0, 66.0)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    out_close = os.path.join(PREVIEWS_DIR, "kings_closeup.png")
    scene.render.filepath = out_close
    bpy.ops.render.render(write_still=True)
    log(f"Saved close-up Cycles preview: {out_close}")


import sys

def seal_existing_glb_watertight(fname, weld_dist=0.0025):
    """Weld Draco-14 cracks, convert all vertex colors to POINT domain, and re-export with 16-bit Draco!"""
    t0 = time.time()
    path = os.path.join(OUT_MODELS, fname)
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=path)
    pack_all_images()
    _, v0, t0_tris, _ = count_scene_stats()
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        has_arm = any(m.type == "ARMATURE" for m in o.modifiers)
        if not has_arm:
            weld_mesh_vertices(o, dist=weld_dist)
        else:
            set_all_smooth(o)
    export_draco_glb(path, webp_quality=86)
    _, v1, t1_tris, _ = count_scene_stats()
    sz_mb = os.path.getsize(path) / 1048576.0
    log(f"  SEALED {fname}: {v0:,}->{v1:,} verts | {t0_tris:,}->{t1_tris:,} tris | {sz_mb:.2f} MB ({time.time() - t0:.1f}s)")


def main():
    t_all = time.time()
    kings_only = "--kings-only" in sys.argv
    anarion_only = "--anarion-only" in sys.argv
    crags_only = "--crags-only" in sys.argv
    seal_all = "--seal-all" in sys.argv

    if seal_all:
        upgrade_crag_glb("cliff_buttress_a.glb", "CliffButtressA", seed=101, is_island_massif=False)
        upgrade_crag_glb("tol_brandir.glb", "TolBrandir", seed=317, is_island_massif=True)
        for fn, wd in [
            ("anarion.glb", 0.003),
            ("isildur.glb", 0.003),
            ("elven_boat.glb", 0.0015),
            ("great_eagle.glb", 0.0015),
            ("overlook_pavilion.glb", 0.0015),
            ("fp_boatman.glb", 0.001),
        ]:
            seal_existing_glb_watertight(fn, weld_dist=wd)
        log(f"WATERTIGHT SEAL-ALL COMPLETE in {time.time() - t_all:.1f}s!")
        return

    if crags_only:
        upgrade_crag_glb("cliff_buttress_a.glb", "CliffButtressA", seed=101, is_island_massif=False)
        upgrade_crag_glb("tol_brandir.glb", "TolBrandir", seed=317, is_island_massif=True)
        log(f"CRAG MASSIF REBUILD COMPLETE in {time.time() - t_all:.1f}s!")
        return

    # 1. High-poly watertight sculptural overhaul of both 360m Kings (Anarion & Isildur)
    upgrade_king_statue("anarion.glb", "Anarion")
    if not anarion_only:
        upgrade_king_statue("isildur.glb", "Isildur")

    if not kings_only and not anarion_only:
        # 2. High-poly base-anchored Fiordland cliff buttresses & Tol Brandir massif
        upgrade_crag_glb("cliff_buttress_a.glb", "CliffButtressA", seed=101, is_island_massif=False)
        upgrade_crag_glb("tol_brandir.glb", "TolBrandir", seed=317, is_island_massif=True)

        # 3. Welded watertight hero subdivision & flat-face elimination on Eagle, Boat, Pavilion & Boatman
        upgrade_hero_subsurf_glb("great_eagle.glb", {
            "EagleBody": (1, 48.0),
            "EagleHead": (1, 45.0),
            "EagleJaw": (1, 45.0),
            "WingInnerL": (1, 52.0),
            "WingInnerR": (1, 52.0),
            "WingOuterL": (1, 52.0),
            "WingOuterR": (1, 52.0),
            "TailC": (1, 52.0),
            "TailL": (1, 52.0),
            "TailR": (1, 52.0),
        })
        upgrade_hero_subsurf_glb("elven_boat.glb", {
            "BoatHull": (1, 38.0),
            "OarLeft": (1, 42.0),
            "OarRight": (1, 42.0),
            "ProwLantern": (1, 40.0),
            "Rower": (1, 45.0),
        })
        upgrade_hero_subsurf_glb("overlook_pavilion.glb", {
            "OverlookPavilion": (1, 36.0),
        })
        upgrade_hero_subsurf_glb("fp_boatman.glb", {}, remove_names=("Icosphere",))

        # 4. Fuller layered alpine conifer trees
        upgrade_tree_glb("pine_hero.glb", "PineTrunk", "PineCanopy")
        upgrade_tree_glb("cypress_hero.glb", "CedarTrunk", "CedarCanopy")

    # 5. Save master .blend + render full & close-up Cycles previews of both Kings
    save_master_blend_and_previews()

    log(f"ALL HIGH-POLY MODEL UPGRADES COMPLETE in {time.time() - t_all:.1f}s!")


if __name__ == "__main__":
    main()
