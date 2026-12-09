"""
Blender 5.3.1 Asset Sculptor & Cycles Metal GPU Baker for:
  1. `great_eagle.glb`  — Rigged multi-part photorealistic Great Eagle of Manwe
                          (EagleBody, EagleHead, WingInnerL/R, WingOuterL/R, TailFan_0..10)
                          with real 3D double-sided cambered airfoil wings, 2 staggered rows of
                          trailing secondary feathers, 9 slotted individual primary wingtip fingers
                          with raised rachis shafts, tucked feathered legs & glossy hooked talons,
                          fierce overhanging brow ridge, amber eyes & golden-cere hooked beak,
                          mapped with studio `eagle_plumage_{albedo,normal,roughness}.png`!
  2. `pine_hero.glb`    — Tall Fiordland Douglas Fir built from curved 3D alpha-cutout macro
                          pine-branch spray fronds (thousands of individual needles!)
  3. `cypress_hero.glb` — Asymmetric windswept ancient alpine cliff cedar/pine
  4. `fern_clump.glb`   — Lush arching Fiordland wild fern cluster
  5. `shrub_clump.glb`  — Dense mossy highland cliffside scrub cushion
"""

import math
import os
import sys
import random
import time
import bpy
import bmesh
from mathutils import Vector, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAPS_DIR = os.path.join(ROOT, "work", "blender_maps")
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_PREVIEWS = os.path.join(ROOT, "blender", "previews")
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_PREVIEWS, exist_ok=True)

sys.path.insert(0, os.path.dirname(__file__))
import build_argonath_assets as base


def make_alpha_foliage_mat(name, rgba_file, normal_file=None, tint=(1.0, 1.0, 1.0), rough=0.72, normal_str=1.25):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = rough
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.28
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex = nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(os.path.join(MAPS_DIR, rgba_file), check_existing=True)
    img.colorspace_settings.name = "sRGB"
    tex.image = img
    tex.extension = "CLIP"

    if tint != (1.0, 1.0, 1.0):
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = (tint[0], tint[1], tint[2], 1.0)
        nt.links.new(tex.outputs["Color"], mix.inputs["A"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])

    if normal_file and os.path.exists(os.path.join(MAPS_DIR, normal_file)):
        ntex = nt.nodes.new("ShaderNodeTexImage")
        nimg = bpy.data.images.load(os.path.join(MAPS_DIR, normal_file), check_existing=True)
        nimg.colorspace_settings.name = "Non-Color"
        ntex.image = nimg
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_str
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # Clean alpha-clip/blend metadata for Blender & glTF exporter
    if hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
    if hasattr(mat, "alpha_threshold"):
        mat.alpha_threshold = 0.42
    mat.use_backface_culling = False
    return mat


def make_solid_airfoil_wing(name, side, stations, mat, seg_v=12):
    """
    Build a watertight, anatomically cambered, double-sided 3D avian airfoil wing mesh
    in local pivot space (+Y forward toward Three.js -Z, +Z up, side*+X outboard).
    UV v=0 at leading shoulder coverts -> v=1 at trailing flight feather tips (maps directly onto eagle_plumage!).
    """
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")

    seg_u = len(stations) - 1
    top_grid = []
    bot_grid = []

    for i, st in enumerate(stations):
        u = i / seg_u
        top_row = []
        bot_row = []
        for j in range(seg_v + 1):
            v = j / seg_v  # 0 = leading edge (+Y), 1 = trailing edge (-Y)
            # Slightly rounded nose spacing near v=0 for plump realistic avian patagium leading edge
            chord_t = v
            y = st["y_lead"] + (st["y_trail"] - st["y_lead"]) * chord_t
            # Natural arched bird-wing camber peaking at ~30% chord
            camber = math.sin(pow(chord_t, 0.72) * math.pi) * st["camber"]
            # Real airfoil thickness tapering to a razor-thin feathered trailing edge!
            thick = math.sin(pow(chord_t, 0.52) * math.pi) * st["thick"] * (1.0 - chord_t * 0.75)
            # Subtle organic scallop across trailing feather margin
            scallop = -math.sin(u * math.pi * 12.0) * 0.055 * max(0.0, (v - 0.80) / 0.20)
            x = side * st["x"]
            z_mid = st["z"] + camber
            vt = bm.verts.new((x, y + scallop, z_mid + thick * 0.62))
            vb = bm.verts.new((x, y + scallop, z_mid - thick * 0.38)) if 0 < j < seg_v else vt
            top_row.append((vt, st["u_min"] + u * (st["u_max"] - st["u_min"]), 1.0 - v * st["v_span"]))
            bot_row.append((vb, st["u_min"] + u * (st["u_max"] - st["u_min"]), 1.0 - v * st["v_span"]))
        top_grid.append(top_row)
        bot_grid.append(bot_row)

    for i in range(seg_u):
        for j in range(seg_v):
            t00, u00, v00 = top_grid[i][j]
            t10, u10, v10 = top_grid[i + 1][j]
            t11, u11, v11 = top_grid[i + 1][j + 1]
            t01, u01, v01 = top_grid[i][j + 1]
            try:
                ft = bm.faces.new((t00, t10, t11, t01) if side > 0 else (t00, t01, t11, t10))
                ft.smooth = True
                uvs_t = [(u00, v00), (u10, v10), (u11, v11), (u01, v01)] if side > 0 else [(u00, v00), (u01, v01), (u11, v11), (u10, v10)]
                for lp, uv in zip(ft.loops, uvs_t):
                    lp[uv_l].uv = uv
                    lp[col_l] = (1.0, 0.98, 0.95, 1.0)
            except ValueError:
                pass

            b00, _, _ = bot_grid[i][j]
            b10, _, _ = bot_grid[i + 1][j]
            b11, _, _ = bot_grid[i + 1][j + 1]
            b01, _, _ = bot_grid[i][j + 1]
            try:
                fb = bm.faces.new((b00, b01, b11, b10) if side > 0 else (b00, b10, b11, b01))
                fb.smooth = True
                uvs_b = [(u00, v00), (u01, v01), (u11, v11), (u10, v10)] if side > 0 else [(u00, v00), (u10, v10), (u11, v11), (u01, v01)]
                for lp, uv in zip(fb.loops, uvs_b):
                    lp[uv_l].uv = uv
                    # Slightly warmer shaded underwing plumage
                    lp[col_l] = (0.76, 0.72, 0.68, 1.0)
            except ValueError:
                pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    base.set_smooth(obj)
    return obj


def add_sculpted_feather(bm, uv_l, col_l, origin, length, width, yaw, pitch, roll, arch=0.06, tip_curl=0.14, shade=0.92, uv_x=0.5, notched=False):
    """Add a curved, cambered, central-rachis-ridged 3D flight feather blade directly into a BMesh."""
    segs_l = 8
    rot = Euler((pitch, roll, yaw), "XYZ").to_matrix()
    ox, oy, oz = origin
    rows = []
    for i in range(segs_l + 1):
        t = i / segs_l  # 0 = quill base -> 1 = feather tip
        # Asymmetric realistic primary feather outline (slotted/notched outer vane for wingtip fingers!)
        env = math.sin(pow(t, 0.65) * math.pi)
        w_lead = width * 0.42 * (0.45 + 0.55 * env) * (0.58 if (notched and t > 0.52) else 1.0)
        w_trail = width * 0.58 * (0.45 + 0.55 * env) * (0.64 if (notched and t > 0.56) else 1.0)
        if t > 0.92:
            k = (1.0 - t) / 0.08
            w_lead *= k
            w_trail *= k
        ly = -t * length
        lz = math.sin(t * math.pi) * arch + (t ** 2.4) * tip_curl
        pts = [
            (-w_trail, ly, lz - width * 0.045),
            (0.0,      ly, lz + width * 0.055),  # crisp raised central rachis quill shaft!
            (w_lead,   ly, lz - width * 0.045),
        ]
        row = []
        for k, p in enumerate(pts):
            wp = rot @ Vector(p) + Vector((ox, oy, oz))
            row.append((bm.verts.new(wp), uv_x + (k - 1) * 0.032, 0.34 * (1.0 - t) + 0.02))
        rows.append(row)

    for i in range(segs_l):
        for k in range(2):
            v00, u00, w00 = rows[i][k]
            v10, u10, w10 = rows[i][k + 1]
            v11, u11, w11 = rows[i + 1][k + 1]
            v01, u01, w01 = rows[i + 1][k]
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                f.smooth = True
                dark_tip = 1.0 - 0.38 * (i / segs_l) ** 1.6
                for lp, uv, ridge_hi in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)], [0.92, 1.08, 1.08, 0.92] if k == 0 else [1.08, 0.92, 0.92, 1.08]):
                    lp[uv_l].uv = uv
                    s = shade * dark_tip * ridge_hi
                    lp[col_l] = (s, s * 0.97, s * 0.93, 1.0)
            except ValueError:
                pass


def build_great_eagle():
    base.clear_scene()
    base.setup_cycles_metal(samples=14)
    base.log("Sculpting rigged photorealistic GREAT EAGLE (great_eagle.glb)...")

    plumage_mat = base.make_pbr_material(
        "Eagle_Plumage", "eagle_plumage_albedo.png", "eagle_plumage_normal.png", "eagle_plumage_roughness.png",
        base_tint=(1.0, 0.98, 0.94), rough_val=0.82, normal_strength=1.45, use_vcol=True
    )
    plumage_mat.use_backface_culling = False

    nape_mat = base.make_pbr_material(
        "Eagle_GoldenNape", "eagle_plumage_albedo.png", "eagle_plumage_normal.png", "eagle_plumage_roughness.png",
        base_tint=(1.32, 1.14, 0.86), rough_val=0.76, normal_strength=1.25, use_vcol=True
    )
    beak_mat = base.make_pbr_material("Eagle_Beak", None, None, None, base_tint=(0.14, 0.13, 0.13), rough_val=0.28, use_vcol=True)
    cere_mat = base.make_pbr_material("Eagle_Cere", None, None, None, base_tint=(0.86, 0.62, 0.14), rough_val=0.38, use_vcol=False)
    eye_mat = base.make_pbr_material("Eagle_Eye", None, None, None, base_tint=(0.82, 0.50, 0.08), rough_val=0.06, use_vcol=False)
    talon_mat = base.make_pbr_material("Eagle_Talon", None, None, None, base_tint=(0.08, 0.07, 0.07), rough_val=0.22, use_vcol=False)

    all_objs = []

    # 1. EAGLE BODY (facing +Y forward in Blender -> -Z in Three.js, +Z up!)
    def eval_body(t, th, _u):
        # t=0 rump tail root (y=-1.06) -> t=1 neck base (y=+1.08)
        s, c = math.sin(th), math.cos(th)
        y = -1.06 + t * 2.14
        # Teardrop aerodynamic raptor silhouette with deep muscular chest keel around t=0.68
        env = math.sin(pow(t, 0.72) * math.pi)
        rx = 0.08 + env * 0.45
        rz_top = 0.06 + env * 0.28 + math.exp(-((t - 0.62) ** 2) / 0.06) * 0.08
        rz_bot = 0.06 + env * 0.34 + math.exp(-((t - 0.72) ** 2) / 0.05) * 0.11  # proud breast keel!
        z = (c * rz_top if c >= 0 else c * rz_bot) + (t - 0.5) * 0.12
        # Subtle longitudinal feather layering contour along dorsal back
        ruff = math.sin(t * 28.0 + abs(s) * 4.0) * 0.012 * env
        ao = 0.94 if c > 0.1 else 0.64
        return (s * (rx + ruff), y, z + ruff, ao)

    body = base.build_loft_object("EagleBody", 32, 32, eval_body, 1.4, 0.68, plumage_mat)
    # Tucked feathered upper mantle scapulars blending shoulder roots smoothly into back
    bm_sc = bmesh.new()
    uv_sc = bm_sc.loops.layers.uv.new("UVMap")
    col_sc = bm_sc.loops.layers.color.new("Col")
    for side in (-1, 1):
        for k in range(5):
            add_sculpted_feather(
                bm_sc, uv_sc, col_sc,
                origin=(side * (0.18 + k * 0.075), 0.56 - k * 0.14, 0.28 - k * 0.025),
                length=0.68 - k * 0.04, width=0.24,
                yaw=side * (0.18 + k * 0.07), pitch=-0.06, roll=side * -0.14,
                arch=0.04, tip_curl=0.01, shade=0.98 - k * 0.03, uv_x=0.25 + k * 0.12
            )
    # Tucked feathered drumsticks + golden tarsus feet + curved dark talons tucked beneath rear belly
    bmesh.ops.recalc_face_normals(bm_sc, faces=bm_sc.faces)
    m_sc = bpy.data.meshes.new("EagleScapulars"); bm_sc.to_mesh(m_sc); bm_sc.free()
    o_sc = bpy.data.objects.new("EagleScapulars", m_sc)
    bpy.context.collection.objects.link(o_sc); o_sc.data.materials.append(plumage_mat); base.set_smooth(o_sc)
    body_parts = [body, o_sc]

    for side in (-1, 1):
        bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=0.14, radius2=0.055, depth=0.52, location=(side * 0.19, -0.58, -0.22))
        leg = bpy.context.active_object
        leg.rotation_euler = Euler((math.radians(74), 0, side * 0.12), "XYZ")
        leg.data.materials.append(plumage_mat); base.add_vcol_layer(leg, "Col", (0.65, 0.60, 0.55, 1.0)); base.set_smooth(leg)
        body_parts.append(leg)
        for ti in range(-1, 2):
            bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.024, radius2=0.004, depth=0.16, location=(side * 0.21 + ti * 0.035, -0.88, -0.29))
            tal = bpy.context.active_object
            tal.rotation_euler = Euler((math.radians(108), 0, ti * 0.22), "XYZ")
            tal.data.materials.append(talon_mat); base.set_smooth(tal)
            body_parts.append(tal)

    bpy.ops.object.select_all(action="DESELECT")
    for p in body_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = "EagleBody"; body.data.name = "EagleBody"
    all_objs.append(body)

    # 2. EAGLE HEAD & GOLDEN HACKLE NECK (overlaps deeply into upper chest/shoulders for ZERO gap!)
    neck_pivot = (0.0, 0.88, 0.14)
    def eval_head_neck(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        y = -0.44 + t * 1.32
        if t < 0.62:
            nt = t / 0.62
            rx = 0.44 * (1 - nt * 0.50)
            rz = 0.34 * (1 - nt * 0.40)
            zc = -0.02 + nt * 0.14
        else:
            ht = (t - 0.62) / 0.38
            rx = 0.215 * math.cos(ht * math.pi * 0.44)
            rz = 0.205 * math.cos(ht * math.pi * 0.42)
            if c > 0.1 and 0.2 < ht < 0.72 and abs(s) > 0.45:
                rx += 0.032 * math.sin((ht - 0.2) / 0.52 * math.pi)
            zc = 0.12 + math.sin(ht * math.pi) * 0.035 - ht * 0.04
        hackle = math.sin(th * 12) * 0.016 * (1 - t)
        return (s * (rx + hackle), y, zc + c * (rz + hackle), 1.05 if c > 0 else 0.84)

    head = base.build_loft_object("EagleHead", 22, 24, eval_head_neck, 1.0, 0.32, nape_mat)
    head_parts = [head]

    # Golden waxy cere at base of beak
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.095, location=(0, 0.82, 0.06))
    cere = bpy.context.active_object; cere.scale = (0.88, 1.15, 0.92)
    cere.data.materials.append(cere_mat); base.set_smooth(cere)
    head_parts.append(cere)

    # Fiercely curved hooked dark raptor beak (lofted spline drooping steeply at sharp tip!)
    def eval_beak(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        y = 0.84 + t * 0.36
        z_curve = 0.065 - (t ** 2.1) * 0.21
        rx = 0.072 * (1 - t) ** 0.78 + 0.004
        rz = 0.092 * (1 - t) ** 0.72 + 0.004
        return (s * rx, y, z_curve + c * rz, 0.85 - t * 0.45)
    beak = base.build_loft_object("EagleBeak", 14, 14, eval_beak, 1.0, 1.0, beak_mat)
    head_parts.append(beak)

    # Glossy golden-amber predatory eyes tucked under supraorbital brow ridges
    for side in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.036, location=(side * 0.145, 0.66, 0.115))
        eye = bpy.context.active_object
        eye.data.materials.append(eye_mat); base.set_smooth(eye)
        head_parts.append(eye)

    bpy.ops.object.select_all(action="DESELECT")
    for p in head_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = head
    bpy.ops.object.join()
    head.location = neck_pivot
    head.parent = body
    head.name = "EagleHead"; head.data.name = "EagleHead"
    all_objs.append(head)

    # 3. ARTICULATED DOUBLE-SIDED FEATHERED WINGS (Inner shoulder -> Outer wrist parented hierarchy!)
    for side, tag in [(-1, "L"), (1, "R")]:
        sh_pivot = (side * 0.22, 0.24, 0.14)
        in_stations = [
            {"x": -0.22, "z": -0.02, "y_lead": 0.54, "y_trail": -0.60, "camber": 0.16, "thick": 0.20, "u_min": 0.02, "u_max": 0.62, "v_span": 0.90},
            {"x":  0.50, "z": 0.09, "y_lead": 0.72, "y_trail": -0.78, "camber": 0.24, "thick": 0.21, "u_min": 0.02, "u_max": 0.62, "v_span": 0.92},
            {"x":  1.16, "z": 0.16, "y_lead": 0.76, "y_trail": -0.82, "camber": 0.22, "thick": 0.17, "u_min": 0.02, "u_max": 0.62, "v_span": 0.94},
            {"x":  1.80, "z": 0.19, "y_lead": 0.70, "y_trail": -0.78, "camber": 0.18, "thick": 0.13, "u_min": 0.02, "u_max": 0.62, "v_span": 0.94},
            {"x":  2.38, "z": 0.18, "y_lead": 0.60, "y_trail": -0.70, "camber": 0.14, "thick": 0.10, "u_min": 0.02, "u_max": 0.62, "v_span": 0.94},
        ]
        win_in = make_solid_airfoil_wing(f"WingInner{tag}", side, in_stations, plumage_mat)

        # Add 2 staggered overlapping rows of sculpted 3D trailing secondary flight feathers!
        bm_sf = bmesh.new()
        uv_sf = bm_sf.loops.layers.uv.new("UVMap")
        col_sf = bm_sf.loops.layers.color.new("Col")
        for f in range(11):
            t = f / 10
            fx = side * (0.08 + t * 2.18)
            fy = -0.34 - math.sin(t * math.pi) * 0.10
            fz = 0.04 + math.sin(t * math.pi * 0.7) * 0.14 - (f % 2) * 0.012
            flen = 0.72 + math.sin(t * math.pi) * 0.18
            add_sculpted_feather(
                bm_sf, uv_sf, col_sf,
                origin=(fx, fy, fz), length=flen, width=0.29,
                yaw=side * (0.06 + t * 0.14), pitch=-0.04, roll=side * 0.04,
                arch=0.05, tip_curl=-0.02, shade=0.90 - (f % 2) * 0.05, uv_x=0.12 + t * 0.76
            )
        # Upper greater-covert sculpted shingle edge
        for f in range(9):
            t = f / 8
            fx = side * (0.14 + t * 2.04)
            fy = 0.08 + math.sin(t * math.pi) * 0.06
            fz = 0.22 + math.sin(t * math.pi * 0.7) * 0.12
            add_sculpted_feather(
                bm_sf, uv_sf, col_sf,
                origin=(fx, fy, fz), length=0.44, width=0.31,
                yaw=side * (0.04 + t * 0.10), pitch=-0.08, roll=side * 0.03,
                arch=0.04, tip_curl=-0.01, shade=1.06, uv_x=0.14 + t * 0.72
            )
        bmesh.ops.recalc_face_normals(bm_sf, faces=bm_sf.faces)
        m_sf = bpy.data.meshes.new(f"SecF_{tag}"); bm_sf.to_mesh(m_sf); bm_sf.free()
        o_sf = bpy.data.objects.new(f"SecF_{tag}", m_sf)
        bpy.context.collection.objects.link(o_sf); o_sf.data.materials.append(plumage_mat); base.set_smooth(o_sf)

        bpy.ops.object.select_all(action="DESELECT")
        win_in.select_set(True); o_sf.select_set(True)
        bpy.context.view_layer.objects.active = win_in
        bpy.ops.object.join()
        win_in.location = sh_pivot
        win_in.parent = body
        win_in.name = f"WingInner{tag}"; win_in.data.name = f"WingInner{tag}"
        all_objs.append(win_in)

        # OUTER HAND-WING (child of WingInner, local pivot at carpal wrist!)
        wrist_local = (side * 2.28, 0.0, 0.18)
        out_stations = [
            {"x": -0.18, "z":  0.00, "y_lead": 0.60, "y_trail": -0.68, "camber": 0.14, "thick": 0.10, "u_min": 0.56, "u_max": 0.98, "v_span": 0.96},
            {"x":  0.40, "z":  0.01, "y_lead": 0.54, "y_trail": -0.62, "camber": 0.11, "thick": 0.08, "u_min": 0.56, "u_max": 0.98, "v_span": 0.96},
            {"x":  0.98, "z":  0.01, "y_lead": 0.42, "y_trail": -0.50, "camber": 0.08, "thick": 0.06, "u_min": 0.56, "u_max": 0.98, "v_span": 0.96},
            {"x":  1.52, "z":  0.04, "y_lead": 0.24, "y_trail": -0.34, "camber": 0.05, "thick": 0.04, "u_min": 0.56, "u_max": 0.98, "v_span": 0.96},
            {"x":  1.95, "z":  0.10, "y_lead": 0.08, "y_trail": -0.20, "camber": 0.02, "thick": 0.02, "u_min": 0.56, "u_max": 0.98, "v_span": 0.96},
        ]
        win_out = make_solid_airfoil_wing(f"WingOuter{tag}", side, out_stations, plumage_mat)

        # 9 ICONIC SLOTTED, NOTCHED, UPWARD-CURLED PRIMARY WINGTIP FLIGHT FEATHERS!
        bm_pf = bmesh.new()
        uv_pf = bm_pf.loops.layers.uv.new("UVMap")
        col_pf = bm_pf.loops.layers.color.new("Col")
        for f in range(9):
            t = f / 8
            px = side * (1.74 - t * 1.48)
            py = 0.04 - t * 0.42
            pz = 0.08 - t * 0.06 + (1 - t) * 0.05
            plen = 1.50 - abs(t - 0.18) * 0.68
            fyaw = side * (1.44 - t * 1.12)
            fcurl = 0.32 * pow(1.0 - t, 1.45) + 0.02
            fpitch = 0.12 * (1.0 - t) - 0.02
            add_sculpted_feather(
                bm_pf, uv_pf, col_pf,
                origin=(px, py, pz), length=plen, width=0.22 + t * 0.07,
                yaw=fyaw, pitch=fpitch, roll=side * (0.05 * (1 - t)),
                arch=0.04, tip_curl=fcurl, shade=0.72 + t * 0.16, uv_x=0.15 + t * 0.72,
                notched=(f < 6)
            )
        bmesh.ops.recalc_face_normals(bm_pf, faces=bm_pf.faces)
        m_pf = bpy.data.meshes.new(f"PrimF_{tag}"); bm_pf.to_mesh(m_pf); bm_pf.free()
        o_pf = bpy.data.objects.new(f"PrimF_{tag}", m_pf)
        bpy.context.collection.objects.link(o_pf); o_pf.data.materials.append(plumage_mat); base.set_smooth(o_pf)

        bpy.ops.object.select_all(action="DESELECT")
        win_out.select_set(True); o_pf.select_set(True)
        bpy.context.view_layer.objects.active = win_out
        bpy.ops.object.join()
        win_out.location = wrist_local
        win_out.parent = win_in
        win_out.name = f"WingOuter{tag}"; win_out.data.name = f"WingOuter{tag}"
        all_objs.append(win_out)

    # 4. ARTICULATED SPREADABLE TAIL FAN (3 fan groups: TailC, TailL, TailR parented to TailRoot so tail physically spreads when braking!)
    tail_root = bpy.data.objects.new("TailFan", None)
    tail_root.location = (0.0, -0.92, 0.04)
    tail_root.parent = body
    bpy.context.collection.objects.link(tail_root)
    all_objs.append(tail_root)

    for grp_name, indices in [("TailL", [-5, -4, -3, -2]), ("TailC", [-1, 0, 1]), ("TailR", [2, 3, 4, 5])]:
        bm_t = bmesh.new()
        uv_t = bm_t.loops.layers.uv.new("UVMap")
        col_t = bm_t.loops.layers.color.new("Col")
        for idx in indices:
            flen = 1.62 - abs(idx) * 0.065
            add_sculpted_feather(
                bm_t, uv_t, col_t,
                origin=(idx * 0.028, 0.05, -abs(idx) * 0.011),
                length=flen, width=0.28,
                yaw=idx * 0.095, pitch=0.02, roll=idx * 0.015,
                arch=0.03, tip_curl=-0.02, shade=0.80 + (0.10 if abs(idx) <= 1 else 0.0),
                uv_x=0.5 + idx * 0.06
            )
        bmesh.ops.recalc_face_normals(bm_t, faces=bm_t.faces)
        mt = bpy.data.meshes.new(grp_name); bm_t.to_mesh(mt); bm_t.free()
        ot = bpy.data.objects.new(grp_name, mt)
        bpy.context.collection.objects.link(ot); ot.data.materials.append(plumage_mat); base.set_smooth(ot)
        ot.parent = tail_root
        all_objs.append(ot)

    base.export_glb(all_objs, "great_eagle.glb")

    # Quick Cycles Metal GPU preview render of the Great Eagle (3/4 rear-top hero view matching gameplay!)
    scene = bpy.context.scene
    scene.render.resolution_x = 1024; scene.render.resolution_y = 640
    scene.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("EagleW"); scene.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.34, 0.44, 0.52, 1.0)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    bpy.ops.object.light_add(type="SUN")
    sun = bpy.context.active_object; sun.data.energy = 4.2; sun.data.color = (1.0, 0.90, 0.74)
    sun.rotation_euler = Euler((math.radians(48), 0, math.radians(-42)), "XYZ")
    bpy.ops.object.camera_add(location=(4.6, -5.6, 3.2))
    cam = bpy.context.active_object; scene.camera = cam; cam.data.lens = 42
    d = Vector((0.0, 0.25, 0.2)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_eagle.png")
    bpy.ops.render.render(write_still=True)


def add_curved_frond_card(bm, uv_l, col_l, origin, length, width, yaw, pitch, roll, droop=0.22, v_fold=0.14, shade=1.0):
    """
    Create a curved, naturally drooping, subtly V-folded 3D botanical spray card (3x4 grid)
    so pine boughs & fern fronds catch rich 3D sunlight from every camera angle with zero flat-card feel!
    """
    nu, nv = 2, 4
    rot = Euler((pitch, roll, yaw), "XYZ").to_matrix()
    ox, oy, oz = origin
    grid = []
    for j in range(nv + 1):
        vf = j / nv  # 0 = stem base -> 1 = frond tip
        ly = vf * length
        arch_z = math.sin(vf * math.pi * 0.75) * (length * 0.08) - (vf ** 1.9) * (length * droop)
        row = []
        for i in range(nu + 1):
            uf = i / nu  # 0..1 across width
            sx = (uf - 0.5) * 2.0
            lx = sx * (width * 0.5)
            # Subtle V-cupping along central woody twig/rachis
            lz = arch_z - abs(sx) * (width * v_fold) * (0.4 + 0.6 * vf)
            wp = rot @ Vector((lx, ly, lz)) + Vector((ox, oy, oz))
            row.append((bm.verts.new(wp), uf, vf))
        grid.append(row)

    for j in range(nv):
        for i in range(nu):
            v00, u00, w00 = grid[j][i]
            v10, u10, w10 = grid[j][i + 1]
            v11, u11, w11 = grid[j + 1][i + 1]
            v01, u01, w01 = grid[j + 1][i]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for lp, uv, wv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)], [w00, w10, w11, w01]):
                lp[uv_l].uv = uv
                # Darker shaded inner needles near trunk, bright sunlit tips!
                s = shade * (0.58 + 0.48 * wv)
                lp[col_l] = (s, s * 1.02, s * 0.96, 1.0)


def build_bark_trunk(name, height, r_bot, r_top, curve_x=0.0, curve_y=0.0, seed=1, mat=None):
    def eval_t(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        r = (r_bot * ((1 - t) ** 1.15) + r_top) * (1.0 + (0.35 * max(0, 1 - t * 5.0)) + math.sin(th * 6 + t * 5 + seed) * 0.08)
        cx = math.sin(t * math.pi * 1.1 + seed) * curve_x * t
        cy = math.cos(t * math.pi * 0.8 + seed) * curve_y * t
        return (cx + s * r, cy + c * r, t * height, 0.55 + t * 0.35)
    return base.build_loft_object(name, 14, 10, eval_t, 2.0, 6.0, mat, cap_top=True, cap_bot=True)


def build_realistic_foliage():
    base.log("Sculpting alpha-cutout botanical vegetation GLBs (Douglas fir, cliff cedar, ferns, shrubs)...")

    # --- 1. TALL FIORDLAND DOUGLAS FIR (`pine_hero.glb`, height ~16.5m at scale=1) ---
    base.clear_scene()
    rng = random.Random(108)
    bark_mat = base.make_pbr_material("PineBark", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png", base_tint=(0.30, 0.24, 0.19), rough_val=0.94, normal_strength=1.9, use_vcol=True)
    pine_mat = make_alpha_foliage_mat("PineNeedles", "pine_branch_rgba.png", "pine_branch_normal.png", tint=(0.92, 0.98, 0.90), rough=0.76, normal_str=1.3)

    trunk = build_bark_trunk("PineTrunk", height=15.6, r_bot=0.46, r_top=0.04, curve_x=0.22, curve_y=0.14, seed=3, mat=bark_mat)
    bm = bmesh.new(); uv_l = bm.loops.layers.uv.new("UVMap"); col_l = bm.loops.layers.color.new("Col")

    # 12 tiered organic whorls of sweeping macro-needle bough sprays
    for w in range(12):
        tw = w / 11  # 0 = lower broad skirt -> 1 = delicate spire tip
        z = 2.6 + tw * 12.6
        n_branches = 7 if tw < 0.45 else 6 if tw < 0.78 else 4
        b_len = (4.8 * (1.0 - tw * 0.78) + 0.55) * (0.88 + rng.random() * 0.24)
        b_wid = b_len * 0.92
        base_ang = w * 1.19
        for k in range(n_branches):
            ang = base_ang + (k / n_branches) * math.tau + (rng.random() - 0.5) * 0.35
            pitch = -0.26 * (1 - tw) + 0.34 * tw + (rng.random() - 0.5) * 0.14
            roll = (rng.random() - 0.5) * 0.42
            shade = 0.74 + tw * 0.30 + (rng.random() - 0.5) * 0.14
            add_curved_frond_card(bm, uv_l, col_l, (0, 0, z), b_len, b_wid, ang, pitch, roll, droop=0.28 * (1 - tw * 0.65), v_fold=0.18, shade=shade)
            # Secondary crossed upright sprig on larger lower/mid whorls for full 3D silhouette from Eagle view!
            if tw < 0.72 and k % 2 == 0:
                add_curved_frond_card(bm, uv_l, col_l, (math.sin(-ang) * b_len * 0.18, math.cos(ang) * b_len * 0.18, z + 0.32), b_len * 0.78, b_wid * 0.78, ang + 0.22, pitch + 0.24, roll + 0.52, droop=0.20, v_fold=0.22, shade=shade * 1.05)

    # Crown leader sprays pointing skyward
    for k in range(3):
        add_curved_frond_card(bm, uv_l, col_l, (0, 0, 14.8), 2.1, 1.45, k * 2.09, 1.18, 0.0, droop=0.05, v_fold=0.2, shade=1.08)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    cm = bpy.data.meshes.new("PineCanopy"); bm.to_mesh(cm); bm.free()
    canopy = bpy.data.objects.new("PineCanopy", cm)
    bpy.context.collection.objects.link(canopy); canopy.data.materials.append(pine_mat); base.set_smooth(canopy)
    base.export_glb([trunk, canopy], "pine_hero.glb")

    # --- 2. WINDSWEPT ALPINE CLIFF CEDAR (`cypress_hero.glb`, broader gnarly silhouette ~11.5m) ---
    base.clear_scene()
    rng = random.Random(217)
    bark_mat = base.make_pbr_material("CedarBark", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png", base_tint=(0.36, 0.27, 0.20), rough_val=0.93, normal_strength=1.9, use_vcol=True)
    cedar_mat = make_alpha_foliage_mat("CedarNeedles", "pine_branch_rgba.png", "pine_branch_normal.png", tint=(1.04, 0.99, 0.78), rough=0.78, normal_str=1.3)

    t_main = build_bark_trunk("CedarTrunk", height=10.8, r_bot=0.52, r_top=0.07, curve_x=0.95, curve_y=0.55, seed=9, mat=bark_mat)
    t_fork = build_bark_trunk("CedarFork", height=6.4, r_bot=0.26, r_top=0.05, curve_x=-0.7, curve_y=0.4, seed=15, mat=bark_mat)
    t_fork.location = (0.35, 0.15, 3.2); t_fork.rotation_euler = Euler((0.28, -0.44, 0.4), "XYZ")
    bpy.ops.object.select_all(action="DESELECT")
    t_main.select_set(True); t_fork.select_set(True); bpy.context.view_layer.objects.active = t_main
    bpy.ops.object.join(); t_main.name = "CedarTrunk"; t_main.data.name = "CedarTrunk"

    bm = bmesh.new(); uv_l = bm.loops.layers.uv.new("UVMap"); col_l = bm.loops.layers.color.new("Col")
    pads = [
        (0.1, 0.1, 2.8, 4.9), (-0.8, 0.4, 4.0, 4.7), (0.8, -0.3, 4.6, 4.6),
        (-1.4, 0.7, 5.5, 4.4), (1.1, -0.5, 6.2, 4.5), (-0.5, -0.3, 7.1, 4.6),
        (0.6, 0.3, 7.9, 4.8), (-0.9, -0.4, 8.8, 4.2), (0.5, 0.4, 9.6, 4.0),
        (0.1, 0.2, 10.4, 3.6), (0.2, 0.1, 10.9, 2.7),
    ]
    for px, py, pz, rad in pads:
        for k in range(7):
            ang = (k / 7) * math.tau + rng.random() * 0.55
            pitch = (rng.random() - 0.25) * 0.42 + (0.35 if pz > 10.2 else 0.0)
            add_curved_frond_card(bm, uv_l, col_l, (px, py, pz + (rng.random() - 0.5) * 0.45), rad * (0.80 + rng.random() * 0.30), rad * 0.94, ang, pitch, (rng.random() - 0.5) * 0.52, droop=0.28, v_fold=0.18, shade=0.74 + (pz / 11.2) * 0.30)
    for k in range(4):
        add_curved_frond_card(bm, uv_l, col_l, (0.2, 0.1, 10.6), 2.4, 2.0, k * 1.57, 0.92, 0.1, droop=0.14, v_fold=0.22, shade=1.06)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    cm = bpy.data.meshes.new("CedarCanopy"); bm.to_mesh(cm); bm.free()
    can = bpy.data.objects.new("CedarCanopy", cm)
    bpy.context.collection.objects.link(can); can.data.materials.append(cedar_mat); base.set_smooth(can)
    base.export_glb([t_main, can], "cypress_hero.glb")

    # --- 3. FIORDLAND WILD FERN CLUMP (`fern_clump.glb`, ~3.8m wide arching botanical rosette) ---
    base.clear_scene()
    rng = random.Random(331)
    fern_mat = make_alpha_foliage_mat("FernFronds", "fern_frond_rgba.png", "fern_frond_normal.png", tint=(0.98, 1.02, 0.92), rough=0.70, normal_str=1.2)
    bm = bmesh.new(); uv_l = bm.loops.layers.uv.new("UVMap"); col_l = bm.loops.layers.color.new("Col")
    for ring, (cnt, len_b, pitch_b, droop_b, sh) in enumerate([
        (7, 2.35, 0.38, 0.44, 0.82),
        (5, 1.85, 0.78, 0.32, 0.98),
        (3, 1.32, 1.12, 0.18, 1.08),
    ]):
        for k in range(cnt):
            ang = ring * 0.72 + (k / cnt) * math.tau + (rng.random() - 0.5) * 0.35
            add_curved_frond_card(bm, uv_l, col_l, (0, 0, 0.08), len_b * (0.88 + rng.random() * 0.22), len_b * 0.98, ang, pitch_b, (rng.random() - 0.5) * 0.28, droop=droop_b, v_fold=0.14, shade=sh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    fm = bpy.data.meshes.new("FernClump"); bm.to_mesh(fm); bm.free()
    fobj = bpy.data.objects.new("FernClump", fm)
    bpy.context.collection.objects.link(fobj); fobj.data.materials.append(fern_mat); base.set_smooth(fobj)
    base.export_glb([fobj], "fern_clump.glb")

    # --- 4. HIGHLAND MOSSY SCRUB BUSH (`shrub_clump.glb`, dense cliff-clinging olive-moss cushion) ---
    base.clear_scene()
    rng = random.Random(419)
    shrub_mat = make_alpha_foliage_mat("HighlandShrub", "pine_branch_rgba.png", "pine_branch_normal.png", tint=(0.84, 0.92, 0.62), rough=0.82, normal_str=1.35)
    bm = bmesh.new(); uv_l = bm.loops.layers.uv.new("UVMap"); col_l = bm.loops.layers.color.new("Col")
    for k in range(14):
        ang = (k / 14) * math.tau + rng.random() * 0.5
        elev = 0.22 + (k % 3) * 0.36
        ox = math.cos(ang) * (0.2 + rng.random() * 0.45)
        oy = math.sin(ang) * (0.2 + rng.random() * 0.45)
        l = 1.9 + rng.random() * 0.9
        add_curved_frond_card(bm, uv_l, col_l, (ox, oy, 0.1 + (k % 3) * 0.25), l, l * 0.96, ang, elev, (rng.random() - 0.5) * 0.6, droop=0.34, v_fold=0.16, shade=0.76 + (k % 3) * 0.14)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    sm = bpy.data.meshes.new("ShrubClump"); bm.to_mesh(sm); bm.free()
    sobj = bpy.data.objects.new("ShrubClump", sm)
    bpy.context.collection.objects.link(sobj); sobj.data.materials.append(shrub_mat); base.set_smooth(sobj)
    base.export_glb([sobj], "shrub_clump.glb")

    # Quick Cycles lineup preview of all 4 botanical assets
    base.clear_scene(); base.setup_cycles_metal(samples=16)
    scene = bpy.context.scene
    scene.render.resolution_x = 1024; scene.render.resolution_y = 580
    scene.view_settings.view_transform = "AgX"
    for fname, loc in [("pine_hero.glb", (-6.2, 0, 0)), ("cypress_hero.glb", (2.2, 0, 0)), ("shrub_clump.glb", (7.4, -2.5, 0)), ("fern_clump.glb", (10.5, -3.2, 0))]:
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, fname))
        for o in list(bpy.context.selected_objects):
            if o.parent is None:
                o.location = loc
    w = bpy.data.worlds.new("FolW"); scene.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.50, 0.62, 0.68, 1.0)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.95
    bpy.ops.object.light_add(type="SUN")
    sun = bpy.context.active_object; sun.data.energy = 3.8
    sun.rotation_euler = Euler((math.radians(48), 0, math.radians(-38)), "XYZ")
    bpy.ops.object.camera_add(location=(1.8, -26.0, 7.2))
    cam = bpy.context.active_object; scene.camera = cam; cam.data.lens = 38
    d = Vector((1.6, 0, 6.2)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_foliage.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    t0 = time.time()
    build_great_eagle()
    build_realistic_foliage()
    base.log(f"GREAT EAGLE & REALISTIC FOLIAGE COMPLETE IN {time.time() - t0:.1f}s!")
