"""
Blender 5.3.1 Cinema Hero Asset Upgrades:
  1. `great_eagle.glb`       — Landroval, Prince of Eagles ("broad-winged" in Sindarin!):
                               Deep espresso-umber & burnished bronze-chestnut plumage (`landroval_plumage`),
                               shimmering pale golden-amber hackle crown/mane & feather crest, fierce hooked beak
                               with ARTICULATED `EagleJaw` child bone (opens mid-flight when screaming!),
                               amber-gold predatory eyes with dark pupils under heavy supraorbital brow ridges,
                               massive broad wingspan with 3 overlapping dorsal covert/secondary feather tiers,
                               10 notched upward-curled primary wingtip fingers, 13-feather spreadable wedge tail fan,
                               and feathered golden legs with curved obsidian talons!
  2. `elven_boat.glb`        — Ornate Lothlorien Galadhrim Elven Swan-Boat:
                               Pale luminous silver-ash Mallorn clinker hull, 11 sculpted curved interior walnut ribs,
                               golden-silver Art Nouveau swirling leaf & vine gunwale filigree, multi-tier feathered
                               ivory-silver carved SWAN WINGS wrapping gracefully along both bow flanks, S-curved
                               sculpted swan neck with crested head & jeweled gold collar, ornate hanging filigree
                               star-crystal lantern (`ProwLantern` pivot for physical sway!), curved feather stern tail,
                               emerald Lothlorien cloak bundle + leather satchel + coiled hemp rope, silver leaf oarlocks,
                               and ornate silver-inlaid leaf-blade Elven oars (`OarLeft`, `OarRight`).
                               EXACT seat (y=0.322, z=+0.68), floor (y=0.075), & oarlock (+-1.24, 0.46, -0.08) preserved!
  3. `overlook_pavilion.glb` — Expanded walkable Gondorian marble watch-shrine with engraved star-compass floor,
                               ornate low balustrade, corner brass braziers & 5 wide unobstructed panoramic arches!
  4. Renders side-by-side Cycles Metal GPU hero preview (`blender/previews/cycles_landroval_boat.png`).
"""

import math
import os
import sys
import time
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAPS_DIR = os.path.join(ROOT, "work", "blender_maps")
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_PREVIEWS = os.path.join(ROOT, "blender", "previews")
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_PREVIEWS, exist_ok=True)

sys.path.insert(0, os.path.dirname(__file__))
import build_argonath_assets as base
from build_eagle_and_foliage import make_solid_airfoil_wing, add_sculpted_feather


def add_curve_mesh(name, pts, radii, mat, bevel_res=5, bezier=True, add_vcol=True, vcol=(1, 1, 1, 1)):
    cd = bpy.data.curves.new(name, type="CURVE")
    cd.dimensions = "3D"
    cd.bevel_depth = 1.0
    cd.bevel_resolution = bevel_res
    cd.use_fill_caps = True
    if bezier:
        sp = cd.splines.new("BEZIER")
        sp.bezier_points.add(len(pts) - 1)
        for i, (p, r) in enumerate(zip(pts, radii)):
            bp = sp.bezier_points[i]
            bp.co = p
            bp.radius = r
            bp.handle_left_type = bp.handle_right_type = "AUTO"
    else:
        sp = cd.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for i, (p, r) in enumerate(zip(pts, radii)):
            sp.points[i].co = (p[0], p[1], p[2], 1.0)
            sp.points[i].radius = r
    obj = bpy.data.objects.new(name, cd)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj.data.materials.append(mat)
    if add_vcol:
        base.add_vcol_layer(obj, "Col", vcol)
    base.set_smooth(obj)
    return obj


# =============================================================================
# 1. LANDROVAL, PRINCE OF EAGLES (`great_eagle.glb`)
# =============================================================================
def build_landroval_eagle():
    base.clear_scene()
    base.setup_cycles_metal(samples=14)
    base.log("Sculpting LANDROVAL, Prince of Eagles (great_eagle.glb)...")

    use_lp = os.path.exists(os.path.join(MAPS_DIR, "landroval_plumage_albedo.png"))
    pa = "landroval_plumage_albedo.png" if use_lp else "eagle_plumage_albedo.png"
    pn = "landroval_plumage_normal.png" if use_lp else "eagle_plumage_normal.png"
    pr = "landroval_plumage_roughness.png" if use_lp else "eagle_plumage_roughness.png"

    # Deep espresso-umber & burnished bronze-chestnut Landroval mantle plumage
    plumage_mat = base.make_pbr_material(
        "Eagle_Plumage", pa, pn, pr,
        base_tint=(1.04, 0.96, 0.88), rough_val=0.76, normal_strength=1.75, use_vcol=True
    )
    plumage_mat.use_backface_culling = False

    # Dark charcoal-bronze primary wingtip flight feathers
    primary_mat = base.make_pbr_material(
        "Eagle_PlumageDark", pa, pn, pr,
        base_tint=(0.66, 0.60, 0.55), rough_val=0.72, normal_strength=1.65, use_vcol=True
    )
    primary_mat.use_backface_culling = False

    # Regal shimmering pale golden-amber nape & crown hackle mane (Golden Eagle / Landroval!)
    nape_mat = base.make_pbr_material(
        "Eagle_GoldenNape", pa, pn, pr,
        base_tint=(1.68, 1.38, 0.92), rough_val=0.68, normal_strength=1.55, use_vcol=True
    )
    nape_mat.use_backface_culling = False

    beak_mat = base.make_pbr_material("Eagle_Beak", None, None, None, base_tint=(0.11, 0.11, 0.12), rough_val=0.22, metallic=0.12, use_vcol=True)
    tongue_mat = base.make_pbr_material("Eagle_Mouth", None, None, None, base_tint=(0.45, 0.18, 0.16), rough_val=0.45, use_vcol=False)
    cere_mat = base.make_pbr_material("Eagle_Cere", None, None, None, base_tint=(0.92, 0.68, 0.14), rough_val=0.34, use_vcol=False)
    eye_mat = base.make_pbr_material("Eagle_Eye", None, None, None, base_tint=(0.98, 0.64, 0.08), rough_val=0.05, use_vcol=False, emissive_color=(0.95, 0.58, 0.06), emissive_strength=0.45)
    pupil_mat = base.make_pbr_material("Eagle_Pupil", None, None, None, base_tint=(0.02, 0.02, 0.02), rough_val=0.04, use_vcol=False)
    foot_mat = base.make_pbr_material("Eagle_Foot", None, None, None, base_tint=(0.82, 0.58, 0.16), rough_val=0.48, use_vcol=False)
    talon_mat = base.make_pbr_material("Eagle_Talon", None, None, None, base_tint=(0.05, 0.05, 0.06), rough_val=0.16, metallic=0.18, use_vcol=False)

    all_objs = []

    # 1. POWERFUL BROAD-CHESTED RAPTOR BODY (+Y forward in Blender -> -Z in Three.js)
    def eval_body(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        y = -1.24 + t * 2.48
        env = math.sin(pow(t, 0.68) * math.pi)
        rx = 0.09 + env * 0.54
        rz_top = 0.07 + env * 0.31 + math.exp(-((t - 0.64) ** 2) / 0.055) * 0.11  # noble arched shoulders!
        rz_bot = 0.07 + env * 0.39 + math.exp(-((t - 0.72) ** 2) / 0.050) * 0.15  # deep muscular keel!
        z = (c * rz_top if c >= 0 else c * rz_bot) + (t - 0.5) * 0.15
        ruff = math.sin(t * 32.0 + abs(s) * 5.0) * 0.015 * env
        # Warm golden-edged dorsal back, slightly lighter mottled tawny belly
        ao = 1.02 if c > 0.15 else (0.76 + 0.12 * math.sin(t * 14.0))
        return (s * (rx + ruff), y, z + ruff, ao)

    body = base.build_loft_object("EagleBody", 36, 36, eval_body, 1.8, 1.4, plumage_mat)

    # Rich layered dorsal scapular mantle feathers + golden shoulder ruff plumes!
    bm_sc = bmesh.new()
    uv_sc = bm_sc.loops.layers.uv.new("UVMap")
    col_sc = bm_sc.loops.layers.color.new("Col")
    for side in (-1, 1):
        for row_i, (y0, z0, x0, count, flen, fw, sh) in enumerate([
            (0.76, 0.36, 0.16, 6, 0.72, 0.25, 1.12),
            (0.44, 0.32, 0.22, 6, 0.80, 0.27, 0.98),
            (0.06, 0.26, 0.18, 5, 0.76, 0.26, 0.90),
        ]):
            for k in range(count):
                add_sculpted_feather(
                    bm_sc, uv_sc, col_sc,
                    origin=(side * (x0 + k * 0.085), y0 - k * 0.13, z0 - k * 0.024),
                    length=flen - k * 0.03, width=fw,
                    yaw=side * (0.16 + k * 0.08), pitch=-0.06, roll=side * -0.15,
                    arch=0.045, tip_curl=0.012, shade=sh - k * 0.02, uv_x=0.20 + k * 0.13
                )
    bmesh.ops.recalc_face_normals(bm_sc, faces=bm_sc.faces)
    m_sc = bpy.data.meshes.new("EagleScapulars"); bm_sc.to_mesh(m_sc); bm_sc.free()
    o_sc = bpy.data.objects.new("EagleScapulars", m_sc)
    bpy.context.collection.objects.link(o_sc); o_sc.data.materials.append(plumage_mat); base.set_smooth(o_sc)
    body_parts = [body, o_sc]

    # Regal golden-edged upper shoulder collar hackles blending neck seamlessly into back
    bm_rk = bmesh.new()
    uv_rk = bm_rk.loops.layers.uv.new("UVMap")
    col_rk = bm_rk.loops.layers.color.new("Col")
    for i in range(14):
        ang = (i / 14) * math.tau
        sx, cz = math.sin(ang), math.cos(ang)
        if cz < -0.55:
            continue
        add_sculpted_feather(
            bm_rk, uv_rk, col_rk,
            origin=(sx * 0.34, 0.88, 0.18 + cz * 0.24),
            length=0.58 + cz * 0.14, width=0.19,
            yaw=sx * 0.35, pitch=cz * -0.14, roll=sx * -0.25,
            arch=0.03, tip_curl=0.02, shade=1.08, uv_x=(i % 5) * 0.18 + 0.12
        )
    bmesh.ops.recalc_face_normals(bm_rk, faces=bm_rk.faces)
    m_rk = bpy.data.meshes.new("EagleRuff"); bm_rk.to_mesh(m_rk); bm_rk.free()
    o_rk = bpy.data.objects.new("EagleRuff", m_rk)
    bpy.context.collection.objects.link(o_rk); o_rk.data.materials.append(nape_mat); base.set_smooth(o_rk)
    body_parts.append(o_rk)

    # Tucked feathered golden drumsticks, scaled yellow raptor toes & fierce curved obsidian talons!
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=0.18, radius2=0.072, depth=0.62, location=(side * 0.22, -0.62, -0.26))
        leg = bpy.context.active_object
        leg.rotation_euler = Euler((math.radians(74), 0, side * 0.12), "XYZ")
        leg.data.materials.append(nape_mat); base.add_vcol_layer(leg, "Col", (0.76, 0.68, 0.56, 1.0)); base.set_smooth(leg)
        body_parts.append(leg)

        for ti in (-1, 0, 1):
            tx = side * 0.23 + ti * 0.048
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.028, depth=0.16, location=(tx, -0.92, -0.34))
            toe = bpy.context.active_object
            toe.rotation_euler = Euler((math.radians(82), 0, ti * 0.20), "XYZ")
            toe.data.materials.append(foot_mat); base.set_smooth(toe)
            body_parts.append(toe)

            tal = add_curve_mesh(
                f"Talon_{side}_{ti}",
                [(tx, -0.97, -0.34), (tx + ti * 0.015, -1.07, -0.38), (tx + ti * 0.02, -1.08, -0.49)],
                [0.026, 0.016, 0.003],
                talon_mat, bevel_res=3, bezier=True, add_vcol=False
            )
            body_parts.append(tal)

    bpy.ops.object.select_all(action="DESELECT")
    for p in body_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = "EagleBody"; body.data.name = "EagleBody"
    all_objs.append(body)

    # 2. LANDROVAL'S NOBLE GOLDEN-HACKLED HEAD, FIERCE BROW, CROWN CREST & ARTICULATED SCREAMING JAW!
    neck_pivot = (0.0, 0.98, 0.18)
    def eval_head_neck(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        y = -0.52 + t * 1.48
        if t < 0.60:
            nt = t / 0.60
            rx = 0.48 * (1 - nt * 0.46)
            rz = 0.39 * (1 - nt * 0.36)
            zc = -0.02 + nt * 0.16
        else:
            ht = (t - 0.60) / 0.40
            rx = 0.255 * math.cos(ht * math.pi * 0.43)
            rz = 0.235 * math.cos(ht * math.pi * 0.40)
            # Pronounced fierce supraorbital brow ridges overhanging the golden eyes!
            if c > 0.08 and 0.18 < ht < 0.72 and abs(s) > 0.42:
                rx += 0.052 * math.sin((ht - 0.18) / 0.54 * math.pi)
                rz += 0.022 * math.sin((ht - 0.18) / 0.54 * math.pi)
            zc = 0.14 + math.sin(ht * math.pi) * 0.042 - ht * 0.04
        hackle = math.sin(th * 14) * 0.020 * (1 - t)
        return (s * (rx + hackle), y, zc + c * (rz + hackle), 1.08 if c > 0 else 0.84)

    head = base.build_loft_object("EagleHead", 26, 28, eval_head_neck, 1.3, 0.85, nape_mat)
    head_parts = [head]

    # Windswept regal golden nape & crown crest feathers sweeping back from Landroval's skull!
    bm_cr = bmesh.new()
    uv_cr = bm_cr.loops.layers.uv.new("UVMap")
    col_cr = bm_cr.loops.layers.color.new("Col")
    for k in range(9):
        ang = (k - 4) * 0.22
        add_sculpted_feather(
            bm_cr, uv_cr, col_cr,
            origin=(math.sin(ang) * 0.14, 0.56 - abs(k - 4) * 0.05, 0.31 - abs(k - 4) * 0.022),
            length=0.52 - abs(k - 4) * 0.03, width=0.125,
            yaw=ang * 0.55, pitch=0.14, roll=ang * -0.35,
            arch=0.035, tip_curl=0.045, shade=1.18, uv_x=0.35 + (k % 3) * 0.15
        )
    bmesh.ops.recalc_face_normals(bm_cr, faces=bm_cr.faces)
    m_cr = bpy.data.meshes.new("EagleCrest"); bm_cr.to_mesh(m_cr); bm_cr.free()
    o_cr = bpy.data.objects.new("EagleCrest", m_cr)
    bpy.context.collection.objects.link(o_cr); o_cr.data.materials.append(nape_mat); base.set_smooth(o_cr)
    head_parts.append(o_cr)

    # Vivid golden waxy cere at base of upper beak
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.115, location=(0, 0.90, 0.085))
    cere = bpy.context.active_object; cere.scale = (0.90, 1.18, 0.92)
    cere.data.materials.append(cere_mat); base.set_smooth(cere)
    head_parts.append(cere)

    # Massive curved hooked upper dark slate-charcoal raptor beak (Steller's/Golden Eagle power!)
    def eval_beak(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        y = 0.92 + t * 0.44
        z_curve = 0.095 - (t ** 2.05) * 0.26
        rx = 0.088 * (1 - t) ** 0.72 + 0.005
        rz_top = 0.105 * (1 - t) ** 0.68 + 0.005
        rz_bot = 0.028 * (1 - t) ** 0.85 + 0.003
        z = z_curve + (c * rz_top if c >= 0 else c * rz_bot)
        return (s * rx, y, z, 0.92 - t * 0.45)
    head_parts.append(base.build_loft_object("EagleBeakUpper", 16, 16, eval_beak, 1.0, 1.0, beak_mat))

    # Fierce glowing amber-gold eyes with dark glossy pupils tucked deep under brow ridge
    for side in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.044, location=(side * 0.175, 0.72, 0.14))
        eye = bpy.context.active_object; eye.data.materials.append(eye_mat); base.set_smooth(eye)
        head_parts.append(eye)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.021, location=(side * 0.206, 0.742, 0.14))
        pup = bpy.context.active_object; pup.data.materials.append(pupil_mat); base.set_smooth(pup)
        head_parts.append(pup)

    bpy.ops.object.select_all(action="DESELECT")
    for p in head_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = head
    bpy.ops.object.join()
    head.location = neck_pivot
    head.parent = body
    head.name = "EagleHead"; head.data.name = "EagleHead"
    all_objs.append(head)

    # ARTICULATED LOWER MANDIBLE (`EagleJaw`, child of `EagleHead`) — opens wide when Landroval screams (`F` key)!
    def eval_jaw(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        y = t * 0.29
        z_curve = -0.01 - (t ** 1.8) * 0.055
        rx = 0.068 * (1 - t) ** 0.75 + 0.004
        rz = 0.036 * (1 - t) ** 0.72 + 0.003
        return (s * rx, y, z_curve + c * rz, 0.70)
    jaw = base.build_loft_object("EagleJaw", 10, 12, eval_jaw, 1.0, 1.0, beak_mat)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.032, radius2=0.006, depth=0.18, location=(0, 0.11, 0.012))
    tongue = bpy.context.active_object; tongue.rotation_euler.x = -math.pi * 0.46
    tongue.data.materials.append(tongue_mat); base.set_smooth(tongue)
    bpy.ops.object.select_all(action="DESELECT")
    jaw.select_set(True); tongue.select_set(True)
    bpy.context.view_layer.objects.active = jaw
    bpy.ops.object.join()
    jaw.location = (0.0, 0.84, 0.032)
    jaw.parent = head
    jaw.name = "EagleJaw"; jaw.data.name = "EagleJaw"
    all_objs.append(jaw)

    # 3. COLOSSAL "BROAD-WINGED" (LANDROVAL) MULTI-TIER FEATHERED WINGS (wingspan ~11.2m local x 1.35 = ~15m!)
    for side, tag in [(-1, "L"), (1, "R")]:
        sh_pivot = (side * 0.26, 0.28, 0.18)
        in_stations = [
            {"x": -0.26, "z": -0.02, "y_lead": 0.64, "y_trail": -0.72, "camber": 0.18, "thick": 0.24, "u_min": 0.0, "u_max": 1.6, "v_span": 1.25},
            {"x":  0.62, "z": 0.11, "y_lead": 0.86, "y_trail": -0.94, "camber": 0.28, "thick": 0.25, "u_min": 0.0, "u_max": 1.6, "v_span": 1.30},
            {"x":  1.42, "z": 0.19, "y_lead": 0.90, "y_trail": -0.98, "camber": 0.26, "thick": 0.20, "u_min": 0.0, "u_max": 1.6, "v_span": 1.35},
            {"x":  2.20, "z": 0.23, "y_lead": 0.82, "y_trail": -0.92, "camber": 0.21, "thick": 0.15, "u_min": 0.0, "u_max": 1.6, "v_span": 1.35},
            {"x":  2.92, "z": 0.21, "y_lead": 0.72, "y_trail": -0.84, "camber": 0.16, "thick": 0.12, "u_min": 0.0, "u_max": 1.6, "v_span": 1.35},
        ]
        win_in = make_solid_airfoil_wing(f"WingInner{tag}", side, in_stations, plumage_mat, seg_v=14)

        bm_sf = bmesh.new()
        uv_sf = bm_sf.loops.layers.uv.new("UVMap")
        col_sf = bm_sf.loops.layers.color.new("Col")
        # 13 staggered deep secondary flight feathers
        for f in range(13):
            t = f / 12
            fx = side * (0.10 + t * 2.68)
            fy = -0.44 - math.sin(t * math.pi) * 0.14
            fz = 0.05 + math.sin(t * math.pi * 0.72) * 0.16 - (f % 2) * 0.015
            flen = 0.92 + math.sin(t * math.pi) * 0.24
            add_sculpted_feather(
                bm_sf, uv_sf, col_sf,
                origin=(fx, fy, fz), length=flen, width=0.33,
                yaw=side * (0.06 + t * 0.15), pitch=-0.04, roll=side * 0.04,
                arch=0.06, tip_curl=-0.025, shade=0.88 - (f % 2) * 0.05, uv_x=0.12 + t * 0.76
            )
        # Golden-edged greater & median covert shingles along dorsal wing camber!
        for row_y, row_z, flen, sh in [(0.08, 0.26, 0.56, 1.06), (0.42, 0.31, 0.44, 1.18)]:
            for f in range(11):
                t = f / 10
                fx = side * (0.14 + t * 2.52)
                fy = row_y + math.sin(t * math.pi) * 0.08
                fz = row_z + math.sin(t * math.pi * 0.7) * 0.15
                add_sculpted_feather(
                    bm_sf, uv_sf, col_sf,
                    origin=(fx, fy, fz), length=flen, width=0.33,
                    yaw=side * (0.04 + t * 0.10), pitch=-0.08, roll=side * 0.03,
                    arch=0.04, tip_curl=-0.01, shade=sh, uv_x=0.14 + t * 0.72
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

        # OUTER HAND-WING + 10 ICONIC SLOTTED, NOTCHED, UPWARD-CURLED PRIMARY WINGTIP FINGERS!
        wrist_local = (side * 2.80, 0.0, 0.21)
        out_stations = [
            {"x": -0.22, "z": 0.00, "y_lead": 0.72, "y_trail": -0.82, "camber": 0.16, "thick": 0.12, "u_min": 0.0, "u_max": 1.4, "v_span": 1.25},
            {"x":  0.52, "z": 0.02, "y_lead": 0.64, "y_trail": -0.74, "camber": 0.13, "thick": 0.095, "u_min": 0.0, "u_max": 1.4, "v_span": 1.25},
            {"x":  1.24, "z": 0.03, "y_lead": 0.48, "y_trail": -0.58, "camber": 0.09, "thick": 0.07, "u_min": 0.0, "u_max": 1.4, "v_span": 1.25},
            {"x":  1.92, "z": 0.07, "y_lead": 0.28, "y_trail": -0.40, "camber": 0.055, "thick": 0.045, "u_min": 0.0, "u_max": 1.4, "v_span": 1.25},
            {"x":  2.42, "z": 0.14, "y_lead": 0.10, "y_trail": -0.22, "camber": 0.025, "thick": 0.024, "u_min": 0.0, "u_max": 1.4, "v_span": 1.25},
        ]
        win_out = make_solid_airfoil_wing(f"WingOuter{tag}", side, out_stations, primary_mat, seg_v=12)

        bm_pf = bmesh.new()
        uv_pf = bm_pf.loops.layers.uv.new("UVMap")
        col_pf = bm_pf.loops.layers.color.new("Col")
        # 10 individual slotted upward-curled primary fingers flexing majestically against canyon thermals!
        for f in range(10):
            t = f / 9
            px = side * (2.22 - t * 1.92)
            py = 0.06 - t * 0.50
            pz = 0.12 - t * 0.08 + (1 - t) * 0.06
            plen = 1.92 - abs(t - 0.20) * 0.85
            fyaw = side * (1.48 - t * 1.16)
            fcurl = 0.44 * pow(1.0 - t, 1.38) + 0.03
            fpitch = 0.14 * (1.0 - t) - 0.02
            add_sculpted_feather(
                bm_pf, uv_pf, col_pf,
                origin=(px, py, pz), length=plen, width=0.25 + t * 0.08,
                yaw=fyaw, pitch=fpitch, roll=side * (0.06 * (1 - t)),
                arch=0.05, tip_curl=fcurl, shade=0.78 + t * 0.18, uv_x=0.14 + t * 0.72,
                notched=(f < 7)
            )
        # Alula thumb-feather tuft at carpal leading edge (classic soaring eagle realism detail!)
        add_sculpted_feather(
            bm_pf, uv_pf, col_pf,
            origin=(side * 0.25, 0.66, 0.14), length=0.58, width=0.14,
            yaw=side * 1.24, pitch=0.16, roll=side * -0.10,
            arch=0.03, tip_curl=0.14, shade=1.10, uv_x=0.42, notched=False
        )
        bmesh.ops.recalc_face_normals(bm_pf, faces=bm_pf.faces)
        m_pf = bpy.data.meshes.new(f"PrimF_{tag}"); bm_pf.to_mesh(m_pf); bm_pf.free()
        o_pf = bpy.data.objects.new(f"PrimF_{tag}", m_pf)
        bpy.context.collection.objects.link(o_pf); o_pf.data.materials.append(primary_mat); base.set_smooth(o_pf)

        bpy.ops.object.select_all(action="DESELECT")
        win_out.select_set(True); o_pf.select_set(True)
        bpy.context.view_layer.objects.active = win_out
        bpy.ops.object.join()
        win_out.location = wrist_local
        win_out.parent = win_in
        win_out.name = f"WingOuter{tag}"; win_out.data.name = f"WingOuter{tag}"
        all_objs.append(win_out)

    # 4. REGAL 13-FEATHER SPREADABLE WEDGE-SHAPED TAIL FAN (`TailFan` -> `TailL`, `TailC`, `TailR`)
    tail_root = bpy.data.objects.new("TailFan", None)
    tail_root.location = (0.0, -1.08, 0.05)
    tail_root.parent = body
    bpy.context.collection.objects.link(tail_root)
    all_objs.append(tail_root)

    for grp_name, indices in [("TailL", [-6, -5, -4, -3, -2]), ("TailC", [-1, 0, 1]), ("TailR", [2, 3, 4, 5, 6])]:
        bm_t = bmesh.new()
        uv_t = bm_t.loops.layers.uv.new("UVMap")
        col_t = bm_t.loops.layers.color.new("Col")
        for idx in indices:
            # Diamond wedge eagle profile (longer central rectrices like Landroval / Wedge-tailed Eagle!)
            flen = 2.05 - abs(idx) * 0.095
            add_sculpted_feather(
                bm_t, uv_t, col_t,
                origin=(idx * 0.032, 0.06, -abs(idx) * 0.012),
                length=flen, width=0.31,
                yaw=idx * 0.092, pitch=0.02, roll=idx * 0.016,
                arch=0.035, tip_curl=-0.022, shade=0.84 + (0.12 if abs(idx) <= 1 else 0.0),
                uv_x=0.5 + idx * 0.055
            )
        bmesh.ops.recalc_face_normals(bm_t, faces=bm_t.faces)
        mt = bpy.data.meshes.new(grp_name); bm_t.to_mesh(mt); bm_t.free()
        ot = bpy.data.objects.new(grp_name, mt)
        bpy.context.collection.objects.link(ot); ot.data.materials.append(plumage_mat); base.set_smooth(ot)
        ot.parent = tail_root
        all_objs.append(ot)

    base.export_glb(all_objs, "great_eagle.glb")
    return all_objs


# =============================================================================
# 2. ORNATE LOTHLORIEN ELVEN SWAN-BOAT (`elven_boat.glb`)
# =============================================================================
def build_ornate_elven_boat():
    base.clear_scene()
    base.setup_cycles_metal(samples=14)
    base.log("Sculpting ORNATE Lothlorien Galadhrim Elven Swan-Boat (elven_boat.glb)...")

    # Authentic Lothlorien luminous silver-warm Mallorn-ash wood + rich dark walnut accents!
    hull_wood = base.make_pbr_material(
        "ElvenMallorn_Hull", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png",
        base_tint=(0.86, 0.78, 0.66), rough_val=0.46, metallic=0.08, normal_strength=1.45, use_vcol=True
    )
    walnut_wood = base.make_pbr_material(
        "ElvenWalnut_Trim", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png",
        base_tint=(0.46, 0.35, 0.25), rough_val=0.50, metallic=0.06, normal_strength=1.35, use_vcol=True
    )
    ivory_swan = base.make_pbr_material(
        "ElvenSwan_Ivory", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png",
        base_tint=(0.98, 0.96, 0.91), rough_val=0.34, metallic=0.12, normal_strength=0.65, use_vcol=True
    )
    silver_mat = base.make_pbr_material(
        "ElvenMithrilSilver", None, None, None,
        base_tint=(0.74, 0.77, 0.81), rough_val=0.38, metallic=0.84, use_vcol=False
    )
    gold_mat = base.make_pbr_material(
        "ElvenMallornGold", None, None, None,
        base_tint=(0.90, 0.75, 0.42), rough_val=0.26, metallic=0.88, use_vcol=False
    )
    lantern_mat = base.make_pbr_material(
        "ElvenStarCrystal", None, None, None,
        base_tint=(1.0, 0.92, 0.68), rough_val=0.12, metallic=0.0, use_vcol=False,
        emissive_color=(1.0, 0.84, 0.48), emissive_strength=4.2
    )
    cloak_mat = base.make_pbr_material(
        "LorienCloak", "drapery_stone_albedo.png", "drapery_stone_normal.png", None,
        base_tint=(0.24, 0.36, 0.27), rough_val=0.88, metallic=0.0, normal_strength=0.75, use_vcol=True
    )
    emerald_leaf = base.make_pbr_material(
        "LorienBroochLeaf", None, None, None,
        base_tint=(0.18, 0.56, 0.32), rough_val=0.30, metallic=0.28, use_vcol=False
    )
    leather_mat = base.make_pbr_material(
        "ElvenLeather", None, None, None,
        base_tint=(0.30, 0.19, 0.11), rough_val=0.62, metallic=0.05, use_vcol=False
    )
    rope_mat = base.make_pbr_material(
        "HempRope", None, None, None,
        base_tint=(0.68, 0.57, 0.40), rough_val=0.92, metallic=0.0, use_vcol=False
    )

    parts = []
    length = 7.75
    max_beam = 1.28

    def hull_beam(t):
        return max(0.015, max_beam * (math.sin(t * math.pi) ** 0.70) * (0.96 + 0.04 * (1 - t)))

    def hull_gun_z(t):
        dmid = abs(t - 0.5) * 2.0
        lift = 0.68 if t > 0.5 else 0.52
        return 0.39 + (dmid ** 2.25) * lift

    def hull_keel_z(t):
        dmid = abs(t - 0.5) * 2.0
        lift = 0.68 if t > 0.5 else 0.52
        return -0.34 + (dmid ** 2.75) * (lift * 0.88 + 0.22)

    # 1. Double-walled solidified clinker-planked Mallorn swan-skiff hull
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")
    st, cs = 48, 26
    hgrid = []
    for iy in range(st + 1):
        t = iy / st  # 0 stern (-Y) -> 1 bow (+Y -> Three.js -Z!)
        y = (t - 0.5) * length
        beam = hull_beam(t)
        gun_z = hull_gun_z(t)
        keel_z = hull_keel_z(t)
        row = []
        for ix in range(cs + 1):
            s = (ix / cs) * 2.0 - 1.0
            abs_s = abs(s)
            lap = math.sin(abs_s * math.pi * 7.0) * 0.015 * math.sin(t * math.pi)
            x = s * beam * (0.76 + 0.24 * (abs_s ** 0.44)) + math.copysign(lap, s)
            z = keel_z + (gun_z - keel_z) * (abs_s ** 1.44)
            # Subtle graceful pale-ivory gradient near bow breast & darker keel shadow
            shade = 0.72 + 0.28 * abs_s + (0.08 if t > 0.7 else 0.0)
            row.append((bm.verts.new((x, y, z)), t, s * 0.5 + 0.5, shade))
        hgrid.append(row)
    for iy in range(st):
        for ix in range(cs):
            v00, t0, u0, s00 = hgrid[iy][ix]
            v10, _, u1, s10 = hgrid[iy][ix + 1]
            v11, t1, _, s11 = hgrid[iy + 1][ix + 1]
            v01, _, _, s01 = hgrid[iy + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for lp, uv, sh in zip(f.loops, [(t0 * 2.8, u0 * 1.8), (t0 * 2.8, u1 * 1.8), (t1 * 2.8, u1 * 1.8), (t1 * 2.8, u0 * 1.8)], [s00, s10, s11, s01]):
                lp[uv_l].uv = uv
                lp[col_l] = (sh, sh * 0.99, sh * 0.97, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    hm = bpy.data.meshes.new("Hull"); bm.to_mesh(hm); bm.free()
    hull = bpy.data.objects.new("Hull", hm)
    bpy.context.collection.objects.link(hull); hull.data.materials.append(hull_wood)
    sol = hull.modifiers.new("Sol", "SOLIDIFY"); sol.thickness = 0.068; sol.offset = 0.0
    bpy.context.view_layer.objects.active = hull; bpy.ops.object.modifier_apply(modifier="Sol")
    base.set_smooth(hull)
    parts.append(hull)

    # 2. 11 Sculpted interior curved dark-walnut boat ribs (gives lush handcrafted close-up Elven craftsmanship!)
    for ri in range(11):
        t = 0.14 + (ri / 10) * 0.72
        y = (t - 0.5) * length
        beam = hull_beam(t) * 0.96
        gun_z = hull_gun_z(t) - 0.03
        keel_z = hull_keel_z(t) + 0.045
        rpts = []
        rrad = []
        for k in range(13):
            s = (k / 12) * 2.0 - 1.0
            abs_s = abs(s)
            rx = s * beam * (0.76 + 0.24 * (abs_s ** 0.44))
            rz = keel_z + (gun_z - keel_z) * (abs_s ** 1.44)
            rpts.append((rx, y, rz))
            rrad.append(0.022 + 0.010 * (1.0 - abs_s))
        parts.append(add_curve_mesh(f"Rib_{ri}", rpts, rrad, walnut_wood, bevel_res=3, bezier=False))

    # 3. Sculpted Gunwale Rails + Flowing Silver-and-Gold Art Nouveau Vine/Leaf Filigree Arches + Carved Swan Wings!
    for side in (-1.0, 1.0):
        # Main rich walnut gunwale rail
        pts, rads = [], []
        g_pts, g_rads = [], []
        for i in range(32):
            t = i / 31
            y = (t - 0.5) * length
            b = hull_beam(t)
            z = hull_gun_z(t) + 0.01
            pts.append((side * b, y, z))
            rads.append(0.058 * (0.72 + 0.28 * math.sin(t * math.pi)))
            # Delicate raised inner/top silver bead inlay tracing full gunwale curve
            g_pts.append((side * (b - 0.012), y, z + 0.048))
            g_rads.append(0.014)
        parts.append(add_curve_mesh(f"Rail_{int(side)}", pts, rads, walnut_wood, bevel_res=4, bezier=False))
        parts.append(add_curve_mesh(f"SilverBead_{int(side)}", g_pts, g_rads, silver_mat, bevel_res=3, bezier=False, add_vcol=False))

        # Flowing undulating golden Art Nouveau Mallorn vine filigree hugging the outer & inner bow-to-midship flanks!
        vine_pts, vine_rads = [], []
        for i in range(36):
            t = 0.14 + (i / 35) * 0.82
            y = (t - 0.5) * length
            b = hull_beam(t)
            wave = math.sin(t * math.pi * 11.0)
            z = hull_gun_z(t) - 0.085 + wave * 0.048
            vine_pts.append((side * (b + 0.032), y, z))
            vine_rads.append(0.011 + 0.005 * abs(wave))
        parts.append(add_curve_mesh(f"GoldVine_{int(side)}", vine_pts, vine_rads, gold_mat, bevel_res=3, bezier=False, add_vcol=False))

        # Tiny decorative sculpted golden Mallorn leaves tucked along the inner bow gunwale (visible in Bow POV!)
        for li in range(7):
            t = 0.56 + (li / 6) * 0.36
            y = (t - 0.5) * length
            b = hull_beam(t) - 0.04
            z = hull_gun_z(t) - 0.025
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.055, location=(side * b, y, z))
            lf = bpy.context.active_object
            lf.scale = (0.28, 1.45, 0.55)
            lf.rotation_euler = Euler((0.28, side * 0.35, side * -0.45), "XYZ")
            bpy.ops.object.transform_apply(scale=True)
            lf.data.materials.append(gold_mat if li % 2 == 0 else silver_mat)
            base.set_smooth(lf)
            parts.append(lf)

        # ICONIC LOTHLORIEN CARVED FOLDED FEATHERED IVORY-SILVER SWAN WINGS sweeping along BOTH bow gunwales!
        bm_w = bmesh.new()
        uv_w = bm_w.loops.layers.uv.new("UVMap")
        col_w = bm_w.loops.layers.color.new("Col")
        # 2 staggered overlapping tiers of gracefully arched sculpted ivory swan-wing plumes!
        for tier, (z_off, x_off, f_count, shade) in enumerate([(0.06, 0.045, 9, 1.0), (-0.04, 0.065, 8, 0.90)]):
            for fi in range(f_count):
                ft = fi / max(1, f_count - 1)  # 0 near bow breast -> 1 sweeping back toward midship
                t_hull = 0.94 - ft * 0.42
                y0 = (t_hull - 0.5) * length
                b0 = hull_beam(t_hull) + x_off
                z0 = hull_gun_z(t_hull) + z_off + (1.0 - ft) * 0.08
                flen = 0.58 + ft * 0.42
                fw = 0.095 + ft * 0.032
                add_sculpted_feather(
                    bm_w, uv_w, col_w,
                    origin=(side * b0, y0, z0),
                    length=flen, width=fw,
                    yaw=side * (-0.30 * (1.0 - ft) - 0.06),
                    pitch=0.14 + ft * 0.12 - tier * 0.08,
                    roll=side * (-1.18 + tier * 0.14),
                    arch=0.035, tip_curl=0.065 * (0.4 + ft * 0.6),
                    shade=shade, uv_x=0.5, notched=False
                )
        bmesh.ops.recalc_face_normals(bm_w, faces=bm_w.faces)
        wm = bpy.data.meshes.new(f"SwanWingPlumes_{int(side)}"); bm_w.to_mesh(wm); bm_w.free()
        wo = bpy.data.objects.new(f"SwanWingPlumes_{int(side)}", wm)
        bpy.context.collection.objects.link(wo); wo.data.materials.append(ivory_swan); base.set_smooth(wo)
        parts.append(wo)

        # Sweeping silver & gold scrolled wing leading-edge arch crowning each swan wing!
        arch_pts, arch_rads = [], []
        for i in range(14):
            u = i / 13
            th = 0.98 - u * 0.46
            y = (th - 0.5) * length
            b = hull_beam(th) + 0.04 + math.sin(u * math.pi) * 0.04
            z = hull_gun_z(th) + 0.12 + math.sin(u * math.pi * 0.85) * 0.14
            arch_pts.append((side * b, y, z))
            arch_rads.append(0.030 * (1.0 - u * 0.62))
        parts.append(add_curve_mesh(f"WingCrest_{int(side)}", arch_pts, arch_rads, silver_mat, bevel_res=4, bezier=False, add_vcol=False))

        # Ornate carved bronze-and-silver forked leaf OARLOCK positioned cleanly at exact pivot (+-1.24, +0.08, 0.44)!
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.022, depth=0.11, location=(side * 1.24, 0.08, 0.41))
        stem = bpy.context.active_object; stem.data.materials.append(gold_mat); base.set_smooth(stem); parts.append(stem)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.048, minor_radius=0.013, major_segments=16, minor_segments=8, location=(side * 1.24, 0.08, 0.465))
        cradle = bpy.context.active_object; cradle.rotation_euler.y = math.pi * 0.5
        cradle.data.materials.append(gold_mat); base.set_smooth(cradle); parts.append(cradle)

    # 4. Exact preserved Floor Sole (`y_top = 0.075`) & 4 Thwart Cross-Benches (`y_top = 0.322`, `z_three = +-0.68, +-1.85`)
    bm_s = bmesh.new()
    for i in range(32):
        ang = (i / 32) * math.tau
        bm_s.verts.new((math.sin(ang) * 0.66, math.cos(ang) * 2.25, 0.02))
    bm_s.faces.new(bm_s.verts[:])
    sm = bpy.data.meshes.new("Sole"); bm_s.to_mesh(sm); bm_s.free()
    sole = bpy.data.objects.new("Sole", sm); bpy.context.collection.objects.link(sole)
    sole.data.materials.append(walnut_wood); base.add_vcol_layer(sole, "Col", (0.72, 0.72, 0.72, 1.0))
    parts.append(sole)

    for fy in np.linspace(-1.75, 1.75, 9):
        t = fy / length + 0.5
        w = 1.24 * (math.sin(t * math.pi) ** 1.35)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, float(fy), 0.055 + abs(float(fy)) * 0.01))
        pl = bpy.context.active_object; pl.scale = (w, 0.34, 0.036)
        bpy.ops.object.transform_apply(scale=True)
        bv = pl.modifiers.new("B", "BEVEL"); bv.width = 0.008; bv.segments = 2; bpy.ops.object.modifier_apply(modifier="B")
        pl.data.materials.append(hull_wood); base.add_vcol_layer(pl, "Col"); parts.append(pl)

    # Graceful carved triangular inlaid bow & stern deck caps (hides narrow keel tip with ornate Mallorn diamond star!)
    for end_y, dir_s in [(2.78, 1.0), (-2.78, -1.0)]:
        bm_d = bmesh.new()
        uv_d = bm_d.loops.layers.uv.new("UVMap")
        col_d = bm_d.loops.layers.color.new("Col")
        v_tip = bm_d.verts.new((0, end_y + dir_s * 0.92, 0.88 if dir_s > 0 else 0.74))
        v_l = bm_d.verts.new((-0.62, end_y - dir_s * 0.38, 0.56 if dir_s > 0 else 0.50))
        v_m = bm_d.verts.new((0, end_y - dir_s * 0.48, 0.60 if dir_s > 0 else 0.53))
        v_r = bm_d.verts.new((0.62, end_y - dir_s * 0.38, 0.56 if dir_s > 0 else 0.50))
        for tri in [(v_tip, v_l, v_m), (v_tip, v_m, v_r)] if dir_s > 0 else [(v_tip, v_m, v_l), (v_tip, v_r, v_m)]:
            f = bm_d.faces.new(tri); f.smooth = True
            for lp in f.loops:
                lp[uv_d].uv = (lp.vert.co.x * 0.8 + 0.5, lp.vert.co.y * 0.4)
                lp[col_d] = (0.95, 0.94, 0.92, 1.0)
        bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
        dm = bpy.data.meshes.new(f"EndDeck_{int(dir_s)}"); bm_d.to_mesh(dm); bm_d.free()
        do = bpy.data.objects.new(f"EndDeck_{int(dir_s)}", dm); bpy.context.collection.objects.link(do)
        do.data.materials.append(walnut_wood); base.set_smooth(do); parts.append(do)
        # Golden star medallion inlaid on foredeck (visible right ahead of the player in Bow view!)
        if dir_s > 0:
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.14, depth=0.018, location=(0, 2.86, 0.695))
            med = bpy.context.active_object; med.rotation_euler.x = -0.25
            med.data.materials.append(gold_mat); parts.append(med)
            bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.065, depth=0.024, location=(0, 2.86, 0.702))
            gem = bpy.context.active_object; gem.rotation_euler.x = -0.25
            gem.data.materials.append(emerald_leaf); parts.append(gem)

    # 4 Exact-Coordinate Thwart Cross-Benches with thin brass edge-inlay strips!
    for by, bw, bz in [(-1.85, 1.44, 0.32), (-0.68, 2.04, 0.29), (0.68, 2.04, 0.29), (1.85, 1.44, 0.32)]:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, by, bz))
        bn = bpy.context.active_object; bn.scale = (bw, 0.36, 0.064)
        bpy.ops.object.transform_apply(scale=True)
        bv = bn.modifiers.new("B", "BEVEL"); bv.width = 0.015; bv.segments = 2; bpy.ops.object.modifier_apply(modifier="B")
        bn.data.materials.append(walnut_wood); base.add_vcol_layer(bn, "Col"); parts.append(bn)
        for edge_off in (-0.15, 0.15):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, by + edge_off, bz + 0.032))
            inlay = bpy.context.active_object; inlay.scale = (bw * 0.88, 0.012, 0.004)
            bpy.ops.object.transform_apply(scale=True)
            inlay.data.materials.append(gold_mat); parts.append(inlay)

    # 5. GRACEFUL SCULPTED IVORY-SILVER S-CURVED LOTHLORIEN SWAN-NECK & HEAD PROW!
    parts.append(add_curve_mesh(
        "SwanNeck",
        [(0, 3.42, 0.64), (0, 3.92, 1.06), (0, 3.74, 1.48), (0, 4.02, 1.64), (0, 4.24, 1.54)],
        [0.105, 0.072, 0.056, 0.052, 0.018],
        ivory_swan, bevel_res=7, bezier=True
    ))
    # Carved swan crown head bulge, twin swept silver crest plumes, amber/gold bill & jeweled collar!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=10, radius=0.072, location=(0, 4.01, 1.62))
    s_head = bpy.context.active_object; s_head.scale = (0.85, 1.25, 0.92)
    s_head.data.materials.append(ivory_swan); base.add_vcol_layer(s_head, "Col"); base.set_smooth(s_head); parts.append(s_head)

    parts.append(add_curve_mesh(
        "SwanBeak",
        [(0, 4.08, 1.60), (0, 4.22, 1.54), (0, 4.32, 1.46)],
        [0.036, 0.024, 0.008],
        gold_mat, bevel_res=4, bezier=True, add_vcol=False
    ))
    for side in (-1, 1):
        parts.append(add_curve_mesh(
            f"SwanCrest_{side}",
            [(side * 0.03, 3.96, 1.66), (side * 0.07, 3.80, 1.72), (side * 0.09, 3.64, 1.68)],
            [0.018, 0.012, 0.003],
            silver_mat, bevel_res=3, bezier=True, add_vcol=False
        ))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.012, location=(side * 0.056, 4.04, 1.64))
        se = bpy.context.active_object; se.data.materials.append(emerald_leaf); parts.append(se)

    # Ornate twisted gold-and-emerald collar rings around the graceful swan neck
    for cz, cr in [(1.14, 0.074), (1.28, 0.064)]:
        bpy.ops.mesh.primitive_torus_add(major_radius=cr, minor_radius=0.015, location=(0, 3.82, cz))
        cr_o = bpy.context.active_object; cr_o.rotation_euler.x = 0.25
        cr_o.data.materials.append(gold_mat); parts.append(cr_o)

    # Graceful sweeping curved feathered ivory-and-silver STERN TAIL finial
    parts.append(add_curve_mesh(
        "SternTail",
        [(0, -3.48, 0.56), (0, -3.86, 0.92), (0, -3.94, 1.32), (0, -3.76, 1.48)],
        [0.095, 0.064, 0.038, 0.012],
        ivory_swan, bevel_res=6, bezier=True
    ))
    for side in (-1, 1):
        parts.append(add_curve_mesh(
            f"SternScroll_{side}",
            [(side * 0.06, -3.55, 0.78), (side * 0.14, -3.84, 1.08), (side * 0.08, -3.72, 1.24)],
            [0.022, 0.014, 0.005],
            silver_mat, bevel_res=3, bezier=True, add_vcol=False
        ))

    # 6. Ornate Traveler Gear: coiled hemp rope, folded Lothlorien cloak with green leaf brooch & leather satchel!
    for turn in range(3):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.17 - turn * 0.038, minor_radius=0.021, location=(0.28, 1.85, 0.37 + turn * 0.022))
        rp = bpy.context.active_object; rp.data.materials.append(rope_mat); parts.append(rp)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.17, depth=0.58, location=(-0.24, 1.85, 0.44))
    pack = bpy.context.active_object; pack.rotation_euler = Euler((0.06, math.pi / 2, 0.26), "XYZ")
    pack.scale = (0.72, 1.0, 1.0); bpy.ops.object.transform_apply(scale=True)
    pack.data.materials.append(cloak_mat); base.add_vcol_layer(pack, "Col", (0.88, 0.92, 0.88, 1.0)); base.set_smooth(pack)
    parts.append(pack)
    # Two leather bedroll straps + tiny Lorien green-leaf silver brooch clasp!
    for sx in (-0.36, -0.12):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.145, minor_radius=0.014, location=(sx, 1.85, 0.44))
        st_r = bpy.context.active_object; st_r.rotation_euler = Euler((0, math.pi * 0.5, 0.26), "XYZ")
        st_r.data.materials.append(leather_mat); parts.append(st_r)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.036, location=(-0.24, 1.72, 0.52))
    brooch = bpy.context.active_object; brooch.scale = (0.7, 0.35, 1.2); brooch.data.materials.append(emerald_leaf); parts.append(brooch)

    # Stern bound leather traveler pack resting behind rower seat
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -1.85, 0.50))
    sat = bpy.context.active_object; sat.scale = (0.54, 0.30, 0.28)
    bpy.ops.object.transform_apply(scale=True)
    bv = sat.modifiers.new("B", "BEVEL"); bv.width = 0.05; bv.segments = 2; bpy.ops.object.modifier_apply(modifier="B")
    sat.data.materials.append(leather_mat); base.set_smooth(sat); parts.append(sat)

    # Join static hull into `BoatHull`
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = hull
    bpy.ops.object.join()
    hull.name = "BoatHull"; hull.data.name = "BoatHull"
    base.bake_cycles_ao_to_vcol([hull], distance=1.6, samples=12)

    # 7. SEPARATE HANGING ORNATE FILIGREE STAR-CRYSTAL LANTERN (`ProwLantern` at beak tip so it gently SWAYS!)
    l_parts = []
    # Delicate silver hanging chain from beak tip (0, 4.24, 1.48) down to cage cap
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.008, depth=0.14, location=(0, 0, -0.07))
    ch = bpy.context.active_object; ch.data.materials.append(silver_mat); l_parts.append(ch)
    # Crowned lotus brass/silver finial cap
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.125, radius2=0.018, depth=0.11, location=(0, 0, -0.17))
    lc = bpy.context.active_object; lc.data.materials.append(silver_mat); l_parts.append(lc)
    # Glowing faceted star-crystal core
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.088, location=(0, 0, -0.29))
    lg = bpy.context.active_object; lg.scale = (0.92, 0.92, 1.38)
    bpy.ops.object.transform_apply(scale=True)
    lg.data.materials.append(lantern_mat); l_parts.append(lg)
    # 4 delicate curved silver cage ribs framing the glowing crystal!
    for ki in range(4):
        ang = (ki / 4) * math.tau
        dx, dy = math.cos(ang), math.sin(ang)
        l_parts.append(add_curve_mesh(
            f"CageRib_{ki}",
            [(dx * 0.05, dy * 0.05, -0.18), (dx * 0.115, dy * 0.115, -0.29), (dx * 0.04, dy * 0.04, -0.42)],
            [0.009, 0.010, 0.008],
            gold_mat, bevel_res=3, bezier=True, add_vcol=False
        ))
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.075, radius2=0.006, depth=0.09, location=(0, 0, -0.45))
    lb = bpy.context.active_object; lb.rotation_euler.x = math.pi; lb.data.materials.append(silver_mat); l_parts.append(lb)

    bpy.ops.object.select_all(action="DESELECT")
    for p in l_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = lg
    bpy.ops.object.join()
    lg.location = (0.0, 4.24, 1.50)
    lg.name = "ProwLantern"; lg.data.name = "ProwLantern"

    # 8. ORNATE LEAF-BLADE ELVEN OARS (`OarLeft`, `OarRight` — exact pivot (+-1.24, +0.08, 0.46) -> Three (+-1.24, 0.46, -0.08), exact +-0.425 tip!)
    oars = []
    for side, oname in [(-1.0, "OarLeft"), (1.0, "OarRight")]:
        op = []
        # Tapered Mallorn wood shaft from inboard tip (-side * 0.425) out to blade root (side * 1.98)
        shaft_len = 2.405
        mid_x = side * (1.98 - 0.425) * 0.5
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.032, depth=shaft_len, location=(mid_x, 0, 0))
        sh = bpy.context.active_object; sh.rotation_euler.y = math.pi * 0.5
        sh.data.materials.append(walnut_wood); base.add_vcol_layer(sh, "Col"); base.set_smooth(sh); op.append(sh)

        # Gold oarlock collar sleeve at pivot x = 0
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.039, depth=0.14, location=(0, 0, 0))
        oc = bpy.context.active_object; oc.rotation_euler.y = math.pi * 0.5
        oc.data.materials.append(gold_mat); base.set_smooth(oc); op.append(oc)

        # Graceful curved Mallorn leaf-shaped paddle blade with central raised silver spine!
        bm_b = bmesh.new()
        uv_b = bm_b.loops.layers.uv.new("UVMap")
        col_b = bm_b.loops.layers.color.new("Col")
        rows = []
        for i in range(11):
            t = i / 10
            bx = side * (1.88 + t * 0.88)
            w = 0.032 + math.sin(pow(t, 0.65) * math.pi) * 0.145
            thick = 0.018 * (1.0 - t * 0.65) + 0.004
            row = [
                (bm_b.verts.new((bx, -w, 0.0)), t, 0.0),
                (bm_b.verts.new((bx, 0.0, thick)), t, 0.5),
                (bm_b.verts.new((bx, w, 0.0)), t, 1.0),
                (bm_b.verts.new((bx, 0.0, -thick)), t, 0.5),
            ]
            rows.append(row)
        for i in range(10):
            for k in range(4):
                kn = (k + 1) % 4
                v00, u0, w0 = rows[i][k]; v10, _, w1 = rows[i][kn]
                v11, u1, _ = rows[i + 1][kn]; v01, _, _ = rows[i + 1][k]
                try:
                    f = bm_b.faces.new((v00, v10, v11, v01) if side > 0 else (v00, v01, v11, v10))
                    f.smooth = True
                    for lp in f.loops:
                        lp[uv_b].uv = (u0, w0); lp[col_b] = (0.96, 0.94, 0.90, 1.0)
                except ValueError:
                    pass
        bmesh.ops.recalc_face_normals(bm_b, faces=bm_b.faces)
        blm = bpy.data.meshes.new(f"{oname}_Blade"); bm_b.to_mesh(blm); bm_b.free()
        blo = bpy.data.objects.new(f"{oname}_Blade", blm); bpy.context.collection.objects.link(blo)
        blo.data.materials.append(ivory_swan); base.set_smooth(blo); op.append(blo)

        # Silver collar & spine vein at blade root
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.036, depth=0.045, location=(side * 1.90, 0, 0))
        bc = bpy.context.active_object; bc.rotation_euler.y = math.pi * 0.5; bc.data.materials.append(silver_mat); op.append(bc)

        bpy.ops.object.select_all(action="DESELECT")
        for p in op:
            p.select_set(True)
        bpy.context.view_layer.objects.active = sh
        bpy.ops.object.join()
        # Apply un-applied shaft rotation & location offset BEFORE placing at oarlock pivot,
        # so origin sits dead-center on the gold collar (0,0,0) and shaft extends horizontally along local X!
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        sh.location = (side * 1.24, 0.08, 0.46)
        sh.name = oname; sh.data.name = oname
        oars.append(sh)

    # 9. External hooded Galadhrim / Fellowship Rower (`Rower`, visible in Chase / Overlook / Eagle / Companions!)
    rp_list = []
    def eval_cloak(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        r = 0.44 * (1 - t * 0.48) + math.sin(th * 6) * 0.025 * (1 - t)
        return (s * r, -0.68 + c * r * 0.85, 0.30 + t * 0.96, 0.72 + t * 0.25)
    rc = base.build_loft_object("Rower", 16, 20, eval_cloak, 1.5, 1.5, cloak_mat)
    rp_list.append(rc)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=10, radius=0.19, location=(0, -0.68, 1.44))
    hood = bpy.context.active_object; hood.scale = (0.95, 1.15, 1.18)
    bpy.ops.object.transform_apply(scale=True)
    hood.data.materials.append(cloak_mat); base.add_vcol_layer(hood, "Col", (0.85, 0.90, 0.86, 1.0)); base.set_smooth(hood)
    rp_list.append(hood)
    for side in (-1, 1):
        rp_list.append(add_curve_mesh(
            f"ExtArm_{side}",
            [(side * 0.24, -0.66, 1.10), (side * 0.48, -0.34, 0.76), (side * 0.74, 0.06, 0.50)],
            [0.085, 0.070, 0.052],
            cloak_mat, bevel_res=4, bezier=True, vcol=(0.82, 0.86, 0.82, 1.0)
        ))
    bpy.ops.object.select_all(action="DESELECT")
    for p in rp_list:
        p.select_set(True)
    bpy.context.view_layer.objects.active = rc
    bpy.ops.object.join()
    rc.name = "Rower"; rc.data.name = "Rower"

    base.export_glb([hull, lg, oars[0], oars[1], rc], "elven_boat.glb")


# =============================================================================
# 3. QUICK CYCLES METAL GPU PREVIEW OF LANDROVAL & ORNATE ELVEN SWAN-BOAT
# =============================================================================
def render_hero_preview():
    base.clear_scene()
    base.setup_cycles_metal(samples=18)
    scene = bpy.context.scene
    scene.render.resolution_x = 1280; scene.render.resolution_y = 640
    scene.view_settings.view_transform = "AgX"

    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "great_eagle.glb"))
    for o in list(bpy.context.selected_objects):
        if o.parent is None:
            o.location = (-3.6, 0.0, 2.2)
            o.rotation_euler = Euler((math.radians(-10), math.radians(16), math.radians(-145)), "XYZ")
            o.scale = (0.58, 0.58, 0.58)

    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "elven_boat.glb"))
    for o in list(bpy.context.selected_objects):
        if o.parent is None:
            o.location = (2.8, 0.0, 0.2)
            o.rotation_euler = Euler((0, 0, math.radians(-128)), "XYZ")
            o.scale = (0.78, 0.78, 0.78)

    w = bpy.data.worlds.new("HeroW"); scene.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.28, 0.38, 0.48, 1.0)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0

    bpy.ops.object.light_add(type="SUN")
    sun = bpy.context.active_object; sun.data.energy = 4.6; sun.data.color = (1.0, 0.90, 0.72)
    sun.rotation_euler = Euler((math.radians(52), 0, math.radians(-38)), "XYZ")

    bpy.ops.object.light_add(type="SUN")
    rim = bpy.context.active_object; rim.data.energy = 1.4; rim.data.color = (0.58, 0.76, 0.95)
    rim.rotation_euler = Euler((math.radians(40), 0, math.radians(130)), "XYZ")

    bpy.ops.object.camera_add(location=(0.0, -10.5, 4.4))
    cam = bpy.context.active_object; scene.camera = cam; cam.data.lens = 38
    cam.rotation_euler = (Vector((-0.2, 0.0, 1.1)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_landroval_boat.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    t0 = time.time()
    build_landroval_eagle()
    build_ornate_elven_boat()
    render_hero_preview()
    base.log(f"LANDROVAL & ORNATE ELVEN BOAT COMPLETE IN {time.time() - t0:.1f}s!")
