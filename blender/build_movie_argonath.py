"""
Movie-Accurate Blender 5.3.1 Sculpt & Cycles Metal GPU Bake for The Argonath, Gate of Kings.

Matches Peter Jackson's *The Fellowship of the Ring* proportions directly (z = 0 waterline -> z = 100 fingertips):
  - NO cylindrical wedding-cake pedestals! Statues stand directly on jagged dark canyon rock shelves.
  - TRUE monumental 9-head-tall heroic anatomy (small regal heads ~12.5% of total height -> massive scale!).
  - Anarion (West King, left):
      * Carved bare/sandaled left foot with 5 sculpted toes resting on low waterline rock ledge
      * Plain smooth belted armored tunic with thin segmented square-notched waist belt (NO belly shield!)
      * Dramatic horizontal rock-cut cloak bridge stretching straight LEFT (-X) into dark canyon wall
      * Heavy cascading irregular vertical fluted cloak column plunging down inner (+X) flank with jagged chipped hem overhang
      * Close-fitting sleek Gondorian helm with tiny sharp upright mini-wings & deep hollowed eye cavities
      * Wide flared hollow open bell-sleeve below slender raised LEFT wrist & plain compact halt hand
  - Isildur (East King, right):
      * Deep irregular rock-carved vertical fluted cloak columns plunging directly into dark waterline boulders
      * Broad overhanging sloped right-shoulder mantle jutting slightly out over river (-X)
      * Right arm bent boldly across chest with rounded stone fist gripping the iconic HOOKED/CURVED-POMMEL greatsword,
        slightly angled beveled crossguard & tall flat-beveled central blade
      * Tall narrow conical pointed helm, deep shadowed brow arch & long pointed straight vertical fluted beard
      * Wide flared hollow open bell-sleeve below slender raised LEFT wrist & plain compact halt hand (same z = 100 apex!)
  - Laplacian-smoothed tapered silhouette rims on all relief busts & raised hands (zero blocky back steps!)
  - Authentic cool weathered ash-grey granite limestone + Poly Haven 2K drone-scanned `marble_cliff_05` living rock!
  - True Cycles Metal GPU raytraced Ambient Occlusion baked directly into COLOR_0 vertex colors!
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


def build_smooth_relief_shell(
    name, mask_file, height_file, mat, back_mat,
    width=10.5, height=13.5, depth=3.6, wrap_angle=1.18,
    back_thickness=2.6, res=108, mask_thresh=0.45,
    taper_rim=True, smooth_iters=6
):
    """
    Smooth watertight 3D curved stone relief sculpture with TAPERED rounded side rims
    and Laplacian boundary vertex smoothing (ZERO grid stair-stepping at any flyby angle!).
    Faces -Y (front toward approaching boats).
    """
    mask_arr = base.load_img_array(mask_file)[:, :, 0]
    h_arr = base.load_img_array(height_file)[:, :, 0]
    mh, mw = mask_arr.shape

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    col_layer = bm.loops.layers.color.new("Col")

    front_grid = [[None] * (res + 1) for _ in range(res + 1)]
    back_grid = [[None] * (res + 1) for _ in range(res + 1)]
    uv_grid = [[(0.0, 0.0)] * (res + 1) for _ in range(res + 1)]
    active = np.zeros((res + 1, res + 1), dtype=bool)
    mask_val = np.zeros((res + 1, res + 1), dtype=np.float32)

    rad_x = width * 0.5 / max(0.16, math.sin(wrap_angle * 0.5)) if wrap_angle > 0.08 else 999.0

    for iy in range(res + 1):
        vf = iy / res
        py = int(min(mh - 1, round(vf * (mh - 1))))
        z_local = (0.5 - vf) * height
        dome_back = ((vf - 0.52) ** 2) * (depth * 0.65)
        for ix in range(res + 1):
            uf = ix / res
            px = int(min(mw - 1, round(uf * (mw - 1))))
            m = float(mask_arr[py, px])
            hv = float(h_arr[py, px])
            mask_val[iy, ix] = m
            uv_grid[iy][ix] = (uf, 1.0 - vf)

            if m >= mask_thresh:
                active[iy, ix] = True
                sx = (uf - 0.5) * 2.0
                # Smooth edge feather factor so outer border pinches organically into a rounded stone bevel!
                edge_f = min(1.0, (m - mask_thresh) / 0.34)
                edge_round = math.sqrt(max(0.0, edge_f)) if taper_rim else 1.0
                disp = hv * depth * (0.18 + 0.82 * edge_round)

                if wrap_angle > 0.08:
                    ang = sx * (wrap_angle * 0.5)
                    x = math.sin(ang) * (rad_x + disp * 0.36)
                    y_curve = (1.0 - math.cos(ang)) * rad_x * 0.90
                    y_front = -disp + y_curve + dome_back
                    # Taper back shell cleanly toward perimeter so NO thick boxy slab pokes out!
                    y_back = y_curve + dome_back + back_thickness * (0.14 + 0.86 * (hv ** 0.7) * edge_round)
                else:
                    x = sx * (width * 0.5)
                    y_front = -disp + dome_back * 0.18
                    y_back = back_thickness * (0.12 + 0.88 * (hv ** 0.7) * edge_round) + dome_back * 0.18

                front_grid[iy][ix] = bm.verts.new((x, y_front, z_local))
                back_grid[iy][ix] = bm.verts.new((x, y_back, z_local))

    cell_used = np.zeros((res, res), dtype=bool)
    for iy in range(res):
        for ix in range(res):
            if active[iy, ix] and active[iy, ix + 1] and active[iy + 1, ix + 1] and active[iy + 1, ix]:
                cell_used[iy, ix] = True
                f = bm.faces.new((
                    front_grid[iy][ix],
                    front_grid[iy + 1][ix],
                    front_grid[iy + 1][ix + 1],
                    front_grid[iy][ix + 1],
                ))
                f.smooth = True
                f.material_index = 0
                uvs = [uv_grid[iy][ix], uv_grid[iy + 1][ix], uv_grid[iy + 1][ix + 1], uv_grid[iy][ix + 1]]
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_layer].uv = uv
                    lp[col_layer] = (1.0, 1.0, 1.0, 1.0)

                fb = bm.faces.new((
                    back_grid[iy][ix],
                    back_grid[iy][ix + 1],
                    back_grid[iy + 1][ix + 1],
                    back_grid[iy + 1][ix],
                ))
                fb.smooth = True
                fb.material_index = 1
                for lp, uv in zip(fb.loops, uvs):
                    lp[uv_layer].uv = (uv[0] * 1.5, uv[1] * 1.5)
                    lp[col_layer] = (0.76, 0.78, 0.81, 1.0)

    rim_verts = set()
    def stitch(f0, f1, b1, b0):
        try:
            fs = bm.faces.new((f0, f1, b1, b0))
            fs.smooth = True
            fs.material_index = 1
            for lp in fs.loops:
                lp[uv_layer].uv = (0.5, 0.5)
                lp[col_layer] = (0.76, 0.78, 0.81, 1.0)
            rim_verts.update((f0, f1, b1, b0))
        except ValueError:
            pass

    for iy in range(res):
        for ix in range(res):
            if not cell_used[iy, ix]:
                continue
            if iy == 0 or not cell_used[iy - 1, ix]:
                stitch(front_grid[iy][ix], front_grid[iy][ix + 1], back_grid[iy][ix + 1], back_grid[iy][ix])
            if iy == res - 1 or not cell_used[iy + 1, ix]:
                stitch(front_grid[iy + 1][ix + 1], front_grid[iy + 1][ix], back_grid[iy + 1][ix], back_grid[iy + 1][ix + 1])
            if ix == 0 or not cell_used[iy, ix - 1]:
                stitch(front_grid[iy + 1][ix], front_grid[iy][ix], back_grid[iy][ix], back_grid[iy + 1][ix])
            if ix == res - 1 or not cell_used[iy, ix + 1]:
                stitch(front_grid[iy][ix + 1], front_grid[iy + 1][ix + 1], back_grid[iy + 1][ix + 1], back_grid[iy][ix + 1])

    # Remove unused isolated verts, then Laplacian-smooth ONLY the outer silhouette rim ring!
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    rim_list = [v for v in rim_verts if v.is_valid]
    for _ in range(smooth_iters):
        bmesh.ops.smooth_vert(bm, verts=rim_list, factor=0.55, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.data.materials.append(back_mat)
    base.set_smooth(obj)
    return obj


def build_rock_mass(name, rx, ry, rz, seed=1, mat=None, flat_top=False, moss=True):
    """Smooth high-res granite living-rock formation with continuous seamless UVs (ZERO faceted splits!)."""
    bm = bmesh.new()
    rings, segs = 32, 48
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
            n1 = float(base.fbm2(px * 2.7 + seed * 2.1, pz * 2.4 + py * 2.6))
            n2 = float(base.fbm2(py * 5.6 - seed, px * 5.2 + pz * 5.0))
            ridge = 1.0 - abs(n1 * 2.0 - 1.0)
            strata = math.sin(pz * 10.5 + px * 2.4 + n1 * 3.0) * 0.08
            rad = 0.78 + ridge * 0.28 + (n2 - 0.5) * 0.16 + strata
            base_w = 1.0 + max(0.0, -pz) * 0.45
            top_t = 1.0 - max(0.0, pz) * 0.18
            zz = pz * (0.88 + n1 * 0.18)
            if flat_top and zz > 0.35:
                zz = 0.35 + (zz - 0.35) * 0.25
            row.append((bm.verts.new((px * rx * rad * base_w * top_t, py * ry * rad * base_w * top_t, zz * rz)), u, v, n1, pz))
        grid.append(row)

    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")
    uv_sx = max(2.2, (rx + ry) * 0.12)
    uv_sy = max(1.8, rz * 0.09)
    for iy in range(rings):
        for ix in range(segs):
            ixn = (ix + 1) % segs
            v00, u0, t0, n00, z00 = grid[iy][ix]
            v10, u1, _, n10, z10 = grid[iy][ixn]
            v11, _, t1, n11, z11 = grid[iy + 1][ixn]
            v01, _, _, n01, z01 = grid[iy + 1][ix]
            u1e = 1.0 if ixn == 0 else u1
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                f.smooth = True
                for lp, uv, nv, zv in zip(
                    f.loops,
                    [(u0 * uv_sx, t0 * uv_sy), (u1e * uv_sx, t0 * uv_sy), (u1e * uv_sx, t1 * uv_sy), (u0 * uv_sx, t1 * uv_sy)],
                    [n00, n10, n11, n01],
                    [z00, z10, z11, z01],
                ):
                    lp[uv_l].uv = uv
                    # Authentic cool ash-slate canyon granite with subtle olive scrub moss on top ledges
                    cr = 0.56 + nv * 0.28
                    cg = 0.57 + nv * 0.26
                    cb = 0.58 + nv * 0.24
                    if moss and zv > 0.52:
                        m = min(1.0, (zv - 0.52) / 0.36) * (0.45 + nv * 0.55)
                        cr = cr * (1 - m * 0.58) + 0.28 * (m * 0.58)
                        cg = cg * (1 - m * 0.58) + 0.39 * (m * 0.58)
                        cb = cb * (1 - m * 0.58) + 0.22 * (m * 0.58)
                    lp[col_l] = (cr, cg, cb, 1.0)
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    if mat:
        o.data.materials.append(mat)
    base.set_smooth(o)
    return o


def build_open_bell_sleeve(name, cx, cy, z_bot, z_top, r_bot_x, r_top_x, mat, dark_mat):
    """
    Signature *Fellowship of the Ring* wide flared hollow open stone bell-sleeve hanging
    directly beneath each King's raised left wrist with diagonal sweeping mouth & deep recessed hollow!
    """
    parts = []
    def eval_outer(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        # Flared open sleeve mouth sweeping softly inward right at top lip (zero flat boxy shelf!)
        mid_flare = math.sin(t * math.pi * 0.82) * 0.22 + (1 - t) * 0.20
        top_tuck = 1.0 - (max(0.0, (t - 0.84) / 0.16) ** 1.6) * 0.22
        rx = (r_bot_x * (1 - t) + r_top_x * t) * (1.0 + mid_flare) * top_tuck
        ry = rx * 1.14
        # Irregular deep stone cloth pleats hanging vertically downward from sleeve cuff
        pleat_env = 1.0 - max(0.0, (t - 0.88) / 0.12) * 0.45
        pleat = (math.sin(th * 11 + 0.5) * 0.30 + math.cos(th * 6 - 0.8) * 0.20) * pleat_env
        # Iconic movie U-arch cuff: dips deeply downward on the front/inner side (-c, -s), rises up behind wrist (+c, +s)
        front_dip = t * max(0.0, -c) * -3.1 + t * max(0.0, c) * 1.85 + t * s * 0.95
        bot_drop = (1 - t) * max(0.0, -c) * -2.6
        ao = 0.68 + pleat * 0.38 + t * 0.16 - (0.24 if (t > 0.88 and -c > 0.2) else 0.0)
        return (cx + s * (rx + pleat), cy + c * (ry + pleat * 0.82), z_bot + t * (z_top - z_bot) + front_dip + bot_drop, ao)

    outer = base.build_loft_object(name, 30, 40, eval_outer, 2.0, 1.8, mat, cap_top=True, cap_bot=True)
    parts.append(outer)

    # Recessed shaded cuff rim tucked strictly INSIDE the arched stone sleeve mouth (never poking out front!)
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=r_top_x * 0.62, depth=1.6, location=(cx, cy + 0.15, z_top - 3.55))
    hol = bpy.context.active_object
    hol.name = f"{name}_Hollow"
    hol.scale = (0.86, 0.92, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    hol.data.materials.append(mat)
    base.add_vcol_layer(hol, "Col", (0.28, 0.29, 0.30, 1.0))
    base.set_smooth(hol)
    parts.append(hol)
    return parts


def sharp_flute(v, p=0.62):
    """Chiseled sharp-crested rock-carved drapery pleat instead of soft sinusoidal pipes."""
    s = math.sin(v)
    return math.copysign(abs(s) ** p, s)


def make_movie_materials(label):
    use_ph = os.path.exists(os.path.join(MAPS_DIR, "ph_cliff_albedo.png"))
    cliff_a = "ph_cliff_albedo.png" if use_ph else "cliff_rock_albedo.png"
    cliff_n = "ph_cliff_normal.png" if use_ph else "cliff_rock_normal.png"
    cliff_r = "ph_cliff_rough.png" if use_ph else "cliff_rock_roughness.png"

    use_gd = os.path.exists(os.path.join(MAPS_DIR, "granite_detail_albedo.png"))
    stone_a = "granite_detail_albedo.png" if use_gd else "stone_statue_albedo.png"
    stone_n = "granite_detail_normal.png" if use_gd else "stone_statue_normal.png"
    stone_r = "granite_detail_roughness.png" if use_gd else "stone_statue_roughness.png"

    # UNIFIED monumental cool ash-grey weathered Gondorian limestone across body, drapery, faces & hands!
    # Lifted tint on AO-baked stone/drapery compensates for Cycles AO darkening so faces & hands match robes seamlessly!
    stone_mat = base.make_pbr_material(
        f"{label}_Stone", stone_a, stone_n, stone_r,
        base_tint=(0.98, 0.99, 1.00), rough_val=0.88, normal_strength=2.25, use_vcol=True
    )
    drapery_mat = base.make_pbr_material(
        f"{label}_Drapery", stone_a, stone_n, stone_r,
        base_tint=(0.96, 0.97, 0.99), rough_val=0.89, normal_strength=2.55, use_vcol=True
    )
    dark_cavity_mat = base.make_pbr_material(
        f"{label}_Cavity", None, None, None,
        base_tint=(0.14, 0.16, 0.19), rough_val=0.98, use_vcol=True
    )
    cliff_mat = base.make_pbr_material(
        f"{label}_Cliff", cliff_a, cliff_n, cliff_r,
        base_tint=(0.82, 0.81, 0.79), rough_val=0.93, normal_strength=2.2, use_vcol=True
    )
    head_key = "isildur_movie_head" if label == "Isildur" else "anarion_movie_head"
    face_mat = base.make_pbr_material(
        f"{label}_FaceRelief", f"{head_key}_albedo.png", f"{head_key}_normal.png", f"{head_key}_roughness.png",
        base_tint=(0.68, 0.70, 0.72), rough_val=0.86, normal_strength=2.65, use_vcol=True
    )
    hand_mat = base.make_pbr_material(
        f"{label}_HandRelief", "hand_movie_relief_albedo.png", "hand_movie_relief_normal.png", "hand_movie_relief_roughness.png",
        base_tint=(0.68, 0.70, 0.72), rough_val=0.86, normal_strength=2.45, use_vcol=True
    )
    rune_mat = base.make_pbr_material(
        f"{label}_RuneFrieze", "rune_relief_albedo.png", "rune_relief_normal.png", "rune_relief_roughness.png",
        base_tint=(0.45, 0.48, 0.50), rough_val=0.92, normal_strength=1.5, use_vcol=False
    )
    return stone_mat, drapery_mat, dark_cavity_mat, cliff_mat, face_mat, hand_mat, rune_mat


def build_movie_anarion():
    """WEST KING (Left bank) — 100% movie-faithful *Fellowship of the Ring* sculpt!"""
    base.log("Sculpting MOVIE-ACCURATE Anarion (West King, z = 0..100)...")
    stone_mat, drapery_mat, dark_mat, cliff_mat, face_mat, hand_mat, rune_mat = make_movie_materials("Anarion")
    parts = []

    # 1. Low flat dark living-rock shoreline shelf (NO tall cylindrical pedestal!)
    shelf = build_rock_mass("Anarion_WaterLedge", 12.5, 11.5, 5.2, seed=12, mat=cliff_mat, flat_top=True, moss=False)
    shelf.location = (-1.5, 0.5, -1.5)
    parts.append(shelf)

    # Subtle weathered ancient rune stone tablet flush-inlaid along inner waterline shelf (glows delicately at night)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(2.2, -7.8, 0.85))
    rtab = bpy.context.active_object
    rtab.name = "Anarion_RuneBand"
    rtab.scale = (8.8, 0.8, 1.55)
    bpy.ops.object.transform_apply(scale=True)
    rtab.data.materials.append(rune_mat)
    parts.append(rtab)

    # 2. Iconic Giant Carved Bare/Sandaled LEFT FOOT resting prominently on the waterline rock ledge!
    def eval_ankle(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        r = 2.45 + (1 - t) * 0.45
        return (2.8 + s * r * 0.94, -1.8 + c * r, 0.8 + t * 8.6, 0.52 + t * 0.14)
    parts.append(base.build_loft_object("Anarion_Ankle", 10, 18, eval_ankle, 1.0, 1.0, stone_mat))

    def eval_foot(t, th, _u):
        # Taper broad carved stone foot slab with natural arch from heel (t=0) to toes (t=1)
        w = 2.35 + math.sin(t * math.pi * 0.75) * 0.92
        h = (2.45 * (1 - t * 0.58)) * (0.45 + 0.55 * max(0.0, math.sin(th)))
        return (3.1 + t * 1.45 + math.cos(th) * w, -0.6 - t * 6.9, 0.70 + max(0.0, h), 0.74 + t * 0.16)
    parts.append(base.build_loft_object("Anarion_Foot", 14, 20, eval_foot, 1.0, 1.0, stone_mat))

    # 5 carved stone toes curving cleanly at the front of the bare foot
    for ti in range(5):
        tx = 2.3 + ti * 0.78
        tr = 0.46 - ti * 0.05
        tl = 1.35 - ti * 0.15
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=tr, depth=tl, location=(tx, -7.45 + ti * 0.18, 1.12))
        toe = bpy.context.active_object
        toe.name = f"Anarion_Toe_{ti}"
        toe.rotation_euler.x = math.pi * 0.46
        toe.data.materials.append(stone_mat)
        base.add_vcol_layer(toe, "Col", (0.82, 0.83, 0.84, 1.0))
        base.set_smooth(toe)
        parts.append(toe)

    # 3. HEROIC 7.4-HEAD MOVIE-ACCURATE BROAD BELTED TUNIC & BREASTPLATE (z = 8.4 .. 75.8)
    # Clean broad sculpted armored chest matching Weta / *Fellowship of the Ring* poster — NO 3 diagonal sausage bars!
    def eval_tunic(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        front = max(0.0, -c)
        back = max(0.0, c)
        waist_pinch = math.exp(-((t - 0.62) ** 2) / 0.028) * 1.45
        shoulder_swell = math.exp(-((t - 0.86) ** 2) / 0.024) * 2.65
        top_slope_taper = 1.0 - (max(0.0, (t - 0.90) / 0.10) ** 1.45) * 0.42
        rx = (10.6 * (1 - t * 0.14) - waist_pinch + shoulder_swell) * top_slope_taper
        ry = (7.9 * (1 - t * 0.14) - waist_pinch * 0.60 + shoulder_swell * 0.45) * top_slope_taper

        smooth_chest = 1.0
        if front > 0.18 and 0.56 < t < 0.95 and -0.86 < s < 0.48:
            smooth_chest = 0.06

        f1 = sharp_flute(th * 16 + t * 0.65, 0.54) * 0.72
        f2 = sharp_flute(th * 9 - 1.1 + t * 0.35, 0.62) * 0.54
        f3 = math.sin(th * 28 + 0.7) * 0.28
        back_pleat = back * sharp_flute(s * 14.0, 0.56) * 0.58
        rock_chip = (float(base.fbm2(s * 6.5 + t * 4.2, c * 6.5 - t * 4.8)) - 0.5) * 0.58
        fine_pit = (float(base.fbm2(s * 16.0 - t * 9.0, c * 16.0 + t * 11.0)) - 0.5) * 0.22
        strata = -0.20 * (max(0.0, math.sin(t * 56.0 + s * 2.2) - 0.90) / 0.10)
        sternum = (1.0 - smooth_chest) * math.exp(-((s + 0.08) / 0.22) ** 2) * 0.42 * math.sin(max(0.0, min(1.0, (t - 0.60) / 0.32)) * math.pi)
        knee_push = front * math.exp(-((t - 0.34) ** 2) / 0.022) * math.exp(-((s - 0.12) ** 2) / 0.16) * 1.45
        skirt_step = -2.1 if (t < 0.18 and s > 0.05 and front > 0.1) else 0.0
        skirt_bevel = max(0.0, 1.0 - abs(t - 0.19) / 0.045) * (1.25 if (s > 0.0 and front > 0.1) else 0.0)

        dr = (f1 + f2 + f3) * 0.96 * smooth_chest + back_pleat + rock_chip * (0.28 if smooth_chest < 0.2 else 0.60) + fine_pit + strata + sternum + skirt_step * 0.38 + skirt_bevel
        chest_puff = (1.0 - smooth_chest) * math.sin(max(0.0, min(1.0, (t - 0.56) / 0.36)) * math.pi) * 1.35 + knee_push
        shoulder_arch = max(0.0, (t - 0.84) / 0.16) * (s * 1.6 - (abs(s) ** 1.4) * 2.4)
        rain_streak = (float(base.fbm2(th * 6.0, t * 1.4)) - 0.5) * 0.14
        ao = 0.80 + (f1 + f2) * 0.24 * smooth_chest + strata * 0.55 + rain_streak + min(0.14, t * 0.18) - (0.28 if t < 0.08 else 0.0)
        return (s * (rx + dr) - 0.8, c * (ry + dr * 0.82) - chest_puff, 8.4 + t * 67.4 + shoulder_arch, ao)
    parts.append(base.build_loft_object("Anarion_Tunic", 104, 128, eval_tunic, 6.4, 9.4, drapery_mat))

    # Smooth sloped U-collar rounding down gently beneath the jaw (ZERO flat turtleneck shelf!)
    def eval_collar_mantle(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        front_w = max(0.0, -c)
        taper = (1.0 - t * 0.48)
        r = 9.2 * taper
        ry = 7.4 * taper
        fold = sharp_flute(th * 12, 0.68) * 0.22 * (1.0 - front_w * 0.55)
        dip = -front_w * (2.6 * (0.4 + 0.6 * t)) - (abs(s) ** 1.3) * 1.8 * t
        return (-0.8 + s * (r + fold), c * (ry + fold) - 0.35, 67.2 + t * 7.2 + dip, 0.74 + t * 0.14)
    parts.append(base.build_loft_object("Anarion_CollarMantle", 18, 56, eval_collar_mantle, 4.2, 1.2, stone_mat))

    # Sweeping right-side (-X) diagonal shoulder cloak blending smoothly into lower tunic & horizontal bridge (NO cutoff step!)
    def eval_right_shoulder(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        env = math.sin(max(0.02, min(0.98, t)) * math.pi)
        rx = 5.2 * (0.28 + 0.72 * env)
        ry = 6.0 * (0.30 + 0.70 * env)
        fl = sharp_flute(th * 10 + t * 1.8, 0.60) * 0.42 * env
        return (-7.4 - math.sin(t * math.pi * 0.85) * 2.8 + s * (rx + fl), -0.35 + c * (ry + fl * 0.75), 34.0 + t * 37.5, 0.78 + fl * 0.25 + t * 0.12)
    parts.append(base.build_loft_object("Anarion_RightShoulder", 34, 44, eval_right_shoulder, 3.6, 4.2, drapery_mat))

    # Detailed Gondorian segmented square-plaque waist belt + beveled ornate rectangular front clasp buckle!
    def eval_belt(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        seg_wave = math.sin(th * 28)
        seg = 0.34 if seg_wave > -0.18 else -0.14
        bev = math.sin(t * math.pi) ** 0.72
        rim = 0.24 if (t < 0.22 or t > 0.78) else 0.0
        return (-0.8 + s * (8.68 + (0.52 + seg + rim) * bev), c * (6.92 + (0.52 + seg + rim) * bev) - 0.48, 49.4 + t * 3.2, 0.68 + (0.30 + seg * 0.40) * bev)
    parts.append(base.build_loft_object("Anarion_Belt", 12, 92, eval_belt, 6.2, 0.75, stone_mat))

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.9, -7.82, 51.0))
    buckle = bpy.context.active_object; buckle.name = "Anarion_BeltBuckle"
    buckle.scale = (2.75, 0.95, 3.65)
    bpy.ops.object.transform_apply(scale=True)
    bv_b = buckle.modifiers.new("Bv", "BEVEL"); bv_b.width = 0.26; bv_b.segments = 2
    bpy.ops.object.modifier_apply(modifier="Bv")
    buckle.data.materials.append(stone_mat); base.add_vcol_layer(buckle, "Col", (0.90, 0.92, 0.93, 1.0)); base.set_smooth(buckle)
    parts.append(buckle)

    # 4. MASSIVE HEAVY SHARP-CHISELED VERTICAL LEFT-SHOULDER CLOAK COLUMN (z = 8.4 .. 80.2)
    def eval_left_cloak(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        step_blend = max(0.0, min(1.0, (t - 0.22) / 0.08))
        top_round = 1.0 - (max(0.0, (t - 0.85) / 0.15) ** 1.50) * 0.30
        w = (4.45 + 2.35 * math.sin(t * math.pi * 0.86)) * (0.86 + 0.14 * step_blend) * top_round
        d = (6.3 + 1.55 * math.sin(t * math.pi * 0.84)) * top_round
        f1 = sharp_flute(th * 14 + 0.3, 0.54) * 0.88
        f2 = sharp_flute(th * 24 - 0.9, 0.62) * 0.42
        f3 = math.sin(th * 7 + t * 1.1) * 0.52
        chip = (float(base.fbm2(s * 7.5 + t * 5.0, c * 7.5)) - 0.5) * 0.56
        strata = -0.22 * (max(0.0, math.sin(t * 52.0 + s * 1.8) - 0.91) / 0.09)
        flute = (f1 + f2 + f3 + chip + strata) * (0.48 + 0.52 * top_round)
        cx = 6.2 + t * 3.85
        cy = -1.65 - math.sin(t * math.pi) * 0.82
        top_slope = max(0.0, (t - 0.78) / 0.22) * (s * 3.0 - max(0.0, -c) * 1.6)
        ao = 0.76 + (f1 + f3) * 0.28 + strata * 0.60 + t * 0.10
        return (cx + s * (w + flute * 0.74), cy + c * (d + flute * 0.66), 8.4 + t * 70.6 + top_slope, ao)
    parts.append(base.build_loft_object("Anarion_LeftCloak", 92, 84, eval_left_cloak, 5.4, 9.8, drapery_mat))

    # Full 360-degree rear flowing stone cape for Eagle fly-arounds!
    def eval_back_cape(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        w = 10.2 * (1.0 - t * 0.18)
        d = 4.6 * (1.0 - t * 0.24)
        fl = sharp_flute(s * 11.0 + t * 0.6, 0.56) * 0.75
        return (-1.2 + s * w, 6.2 + (1.0 - t) * 2.8 + c * (d + fl), 4.0 + t * 68.5, 0.72 + fl * 0.26)
    parts.append(base.build_loft_object("Anarion_BackCape", 48, 56, eval_back_cape, 5.0, 8.0, drapery_mat))

    # 5. ICONIC HORIZONTAL ROCK-CUT CLOAK BRIDGE stretching straight LEFT (-X) into dark canyon wall!
    def eval_bridge(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        x = -6.8 - t * 26.5
        top_z = 55.2 - t * 3.2 + math.sin(t * math.pi * 2.5) * 1.0
        bot_z = 11.0 - t * 6.0
        vz = (s * 0.5 + 0.5)
        z = bot_z + vz * (top_z - bot_z)
        fold = sharp_flute(t * 30.0 + vz * 2.2, 0.58) * 1.45 + math.cos(t * 16.0 - vz * 1.5) * 0.85
        chip = (float(base.fbm2(t * 9.0, vz * 8.0)) - 0.5) * 0.55
        y = 0.8 + c * (5.2 + (fold + chip) * 0.78) + t * 2.8
        ao = 0.66 + (fold * 0.14) + vz * 0.18
        return (x, y, z, ao)
    parts.append(base.build_loft_object("Anarion_CloakBridge", 56, 36, eval_bridge, 6.2, 5.4, drapery_mat))

    for idx, (loc, rads, sd) in enumerate([
        ((-19.5, -4.5, 11.5), (15.0, 12.8, 18.0), 3),
        ((-29.5, 5.5, 25.0), (19.5, 16.8, 29.0), 7),
        ((-4.5, 14.0, 22.0), (13.5, 11.2, 28.0), 19),
    ]):
        rk = build_rock_mass(f"Anarion_Rock_{idx}", rads[0], rads[1], rads[2], seed=sd, mat=cliff_mat, moss=(idx == 1))
        rk.location = loc
        parts.append(rk)

    # 6. WIDE HOLLOW FLARED OPEN BELL-SLEEVE + HEROIC RAISED LEFT ARM & BROAD HALT HAND (z = 100 apex!)
    arm_x = 10.65
    parts.extend(build_open_bell_sleeve("Anarion_BellSleeve", arm_x, -1.55, 65.5, 84.8, 4.75, 3.40, drapery_mat, dark_mat))

    def eval_wrist(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        rx = 2.62 * (1 - t * 0.12)
        ry = 2.05 * (1 - t * 0.10)
        return (arm_x + 0.10 + s * rx, -1.60 + c * ry, 79.8 + t * 8.6, 0.84 + t * 0.10)
    parts.append(base.build_loft_object("Anarion_Wrist", 16, 26, eval_wrist, 1.0, 1.0, stone_mat))

    hand_obj = build_smooth_relief_shell(
        "Anarion_RaisedHand",
        "hand_movie_relief_mask.png",
        "hand_movie_relief_height.png",
        hand_mat, stone_mat,
        width=12.8, height=16.0, depth=2.45, wrap_angle=0.06,
        back_thickness=1.85, res=128, mask_thresh=0.45, smooth_iters=8
    )
    hand_obj.location = (arm_x + 0.14, -1.68, 92.2)
    hand_obj.rotation_euler = Euler((0.02, 0.0, 0.04), "XYZ")
    parts.append(hand_obj)

    # 7. HEROIC 7.4-HEAD MOVIE-PROPORTIONED GONDORIAN HEAD & FULL 360° DOMED HELM!
    def eval_neck(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        r = 5.4 - t * 1.15
        return (-0.8 + s * r, -0.15 + c * (r * 0.88), 72.2 + t * 5.4, 0.64 + t * 0.12)
    parts.append(base.build_loft_object("Anarion_Neck", 12, 28, eval_neck, 2.0, 1.2, stone_mat))

    # Tight rounded rear Gondorian helm skull dome (tucked strictly BEHIND front cheek-wings — zero wide hood rim!)
    def eval_cranium(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        taper = max(0.02, 1.0 - (t ** 1.68)) ** 0.56
        flange = 0.45 * (1.0 - min(1.0, t / 0.25)) * max(0.0, c)
        rib = math.sin(th * 8) * 0.10 * (1 - t)
        rx = 3.95 * taper + rib + flange * 0.3
        ry = 4.65 * taper + rib + flange
        return (-0.8 + s * rx, 1.85 + c * ry, 74.2 + t * 14.8, 0.78 + t * 0.16)
    parts.append(base.build_loft_object("Anarion_HelmCore", 28, 44, eval_cranium, 3.2, 3.0, stone_mat))

    face_shell = build_smooth_relief_shell(
        "Anarion_FaceBust",
        "anarion_movie_head_mask.png",
        "anarion_movie_head_height.png",
        face_mat, stone_mat,
        width=15.6, height=18.6, depth=5.4, wrap_angle=1.24,
        back_thickness=4.0, res=148, mask_thresh=0.45, smooth_iters=8
    )
    face_shell.location = (-0.8, -2.25, 81.4)
    face_shell.rotation_euler = Euler((0.03, 0.0, 0.0), "XYZ")
    parts.append(face_shell)

    # Apply transforms around world origin (0, 0, 0) & Cycles Metal GPU AO bake!
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for p in parts:
        p.data.name = p.name

    ao_targets = [p for p in parts if not p.name.endswith(("_RuneBand", "_FaceBust", "_RaisedHand", "_Hollow"))]
    t0 = time.time()
    base.bake_cycles_ao_to_vcol(ao_targets, distance=22.0, samples=14, wet_z_max=5.5)
    base.log(f"  Anarion AO bake done in {time.time() - t0:.1f}s")

    base.export_glb(parts, "anarion.glb")
    return parts


def build_movie_isildur():
    """EAST KING (Right bank) — 100% movie-faithful *Fellowship of the Ring* sculpt!"""
    base.log("Sculpting MOVIE-ACCURATE Isildur (East King, z = 0..100)...")
    stone_mat, drapery_mat, dark_mat, cliff_mat, face_mat, hand_mat, rune_mat = make_movie_materials("Isildur")
    parts = []

    # 1. Jagged dark rocky waterline base boulders — NO wedding-cake pedestal!
    for idx, (loc, rads, sd) in enumerate([
        ((-6.5, -2.5, 1.2), (8.2, 7.6, 6.2), 31),
        ((6.0, -1.0, 2.0), (9.5, 8.8, 7.5), 37),
        ((0.0, 1.5, -1.8), (13.5, 11.5, 5.2), 41),
        # Massive living rock cliff shoulders fusing Isildur's outer (+X) & rear flanks straight into mountain!
        ((18.5, 4.5, 28.0), (19.0, 17.5, 34.0), 43),
        ((28.0, 8.0, 38.0), (22.0, 19.5, 38.0), 47),
        ((4.5, 12.5, 28.0), (14.0, 12.0, 34.0), 53),
    ]):
        rk = build_rock_mass(f"Isildur_Rock_{idx}", rads[0], rads[1], rads[2], seed=sd, mat=cliff_mat, moss=(idx >= 3))
        rk.location = loc
        parts.append(rk)

    # Subtle weathered ancient rune tablet flush-inlaid along lower shoreline rock (glows softly at night)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-2.2, -9.2, 0.95))
    rtab = bpy.context.active_object
    rtab.name = "Isildur_RuneBand"
    rtab.scale = (9.2, 0.8, 1.55)
    bpy.ops.object.transform_apply(scale=True)
    rtab.data.materials.append(rune_mat)
    parts.append(rtab)

    # 2. COLOSSAL BROAD HEROIC PARALLEL VERTICAL-FLUTED ROCK ROBES (z = -2.0 .. 76.0)
    # Compact authoritative royal elbow corner — NO giant kite-like triangular diamond fin jutting out left!
    def eval_robes(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        right_elbow = max(0.0, -s) * math.exp(-((t - 0.72) ** 2) / 0.020) * 2.15
        shoulder_taper = 1.0 - (max(0.0, (t - 0.86) / 0.14) ** 1.55) * 0.36
        rx = (12.2 + math.sin(t * math.pi * 0.80) * 1.15 + right_elbow) * shoulder_taper
        ry = (9.2 + math.sin(t * math.pi * 0.78) * 0.95) * shoulder_taper

        smooth_mantle = 1.0 - max(0.0, min(1.0, (t - 0.75) / 0.16)) * (0.72 if s < 0.18 else 0.22)
        flute_boost = (1.42 if s > -0.15 else 0.92) * smooth_mantle
        wx = s * rx
        f1 = sharp_flute(wx * 1.95 + 0.4, 0.52) * 0.86
        f2 = sharp_flute(wx * 1.12 - 0.7 + c * 1.1, 0.58) * 0.56
        f3 = math.sin(wx * 3.45 + 1.2) * 0.32
        erosion = (float(base.fbm2(s * 7.2 + t * 4.6, c * 7.2 - t * 5.0)) - 0.5) * 0.68
        fine_pit = (float(base.fbm2(s * 16.0 - t * 9.5, c * 16.0 + t * 11.0)) - 0.5) * 0.24
        strata = -0.22 * (max(0.0, math.sin(t * 54.0 + wx * 0.35) - 0.90) / 0.10)
        mantle_fold = (1.0 - smooth_mantle) * sharp_flute(t * 30.0 + s * 5.5, 0.68) * 0.28
        env = 0.28 + 0.72 * math.sin(t * math.pi * 0.92 + 0.08)
        dr = (f1 + f2 + f3) * flute_boost * env + mantle_fold + erosion * 0.58 + fine_pit + strata

        shoulder_slope = max(0.0, (t - 0.82) / 0.18) * (s * 1.4 - (abs(s) ** 1.35) * 2.2)
        rock_base = (max(0.0, 1.0 - t / 0.14) ** 1.4) * (1.2 + float(base.fbm2(s * 4.4, c * 4.4)) * 1.55)
        rain_streak = (float(base.fbm2(wx * 1.1, t * 1.3)) - 0.5) * 0.14
        ao = 0.78 + (f1 + f2) * 0.26 * (0.45 + 0.55 * flute_boost) + strata * 0.60 + rain_streak + min(0.14, t * 0.18) - (0.30 if t < 0.06 else 0.0)
        sx = math.copysign(abs(s) ** 0.86, s)
        cy = math.copysign(abs(c) ** 0.88, c)
        return (sx * (rx + dr * 0.68 + rock_base), cy * (ry + dr * 0.92 + rock_base * 0.8), -2.0 + t * 77.6 + shoulder_slope, ao)
    parts.append(base.build_loft_object("Isildur_Robes", 108, 136, eval_robes, 7.6, 10.2, drapery_mat))

    # Full 360-degree heavy pleated stone back mantle flowing into East cliff
    def eval_isildur_back(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        w = 11.4 * (1.0 - t * 0.16)
        d = 4.8 * (1.0 - t * 0.22)
        fl = sharp_flute(s * 12.0 - t * 0.5, 0.54) * 0.82
        return (1.2 + s * w, 7.4 + (1.0 - t) * 2.5 + c * (d + fl), 2.0 + t * 70.0, 0.74 + fl * 0.26)
    parts.append(base.build_loft_object("Isildur_BackCape", 48, 56, eval_isildur_back, 5.2, 8.2, drapery_mat))

    # Smooth sloping royal shoulder mantle dipping naturally beneath Isildur's full sculpted beard (NO flat turtleneck!)
    def eval_isildur_collar(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        front_w = max(0.0, -c)
        taper = (1.0 - t * 0.48)
        r = 10.2 * taper
        ry = 8.2 * taper
        dip = -front_w * (2.8 * (0.4 + 0.6 * t)) - (abs(s) ** 1.3) * 1.9 * t
        fl = sharp_flute(th * 12, 0.66) * 0.22
        return (0.2 + s * (r + fl), c * (ry + fl) - 0.25, 67.4 + t * 7.2 + dip, 0.76 + t * 0.14)
    parts.append(base.build_loft_object("Isildur_CollarMantle", 16, 54, eval_isildur_collar, 4.2, 1.2, stone_mat))

    # Compact, rock-solid movie-accurate overhanging right-elbow corner sleeve (NOT a protruding shark-fin kite!)
    def eval_prow_cape(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        env = math.sin(max(0.02, min(0.98, t)) * math.pi * 0.92 + 0.04)
        jut = math.exp(-((t - 0.72) ** 2) / 0.055) * 1.85
        rx = 3.8 * env + jut * 0.35
        ry = 4.6 * env
        pleat = sharp_flute(th * 9 + t * 1.4, 0.58) * 0.42
        return (-10.6 - jut + s * (rx + pleat), -2.2 + c * (ry + pleat * 0.72), 45.0 + t * 21.5, 0.78 + pleat * 0.30 + t * 0.12)
    parts.append(base.build_loft_object("Isildur_ShoulderProw", 28, 36, eval_prow_cape, 3.4, 3.8, drapery_mat))

    # 3. RIGHT ARM + REFINED PROPORTIONED FIST & SLEEK HEROIC NARSIL GREATSWORD!
    def eval_rfore(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        pleat = sharp_flute(th * 9 + t * 2.8, 0.62) * 0.26
        bracer = 0.18 if (0.72 < t < 0.94) else 0.0
        r = 3.05 * (1 - t * 0.22) + pleat + bracer
        return (-12.0 + t * 9.5, -5.8 - t * 4.4 + c * r * 0.85, 53.5 + t * 4.0 + s * r, 0.82 + s * 0.12)
    parts.append(base.build_loft_object("Isildur_RightArm", 28, 32, eval_rfore, 3.2, 3.2, drapery_mat))

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-2.35, -10.35, 57.8))
    fist = bpy.context.active_object
    fist.name = "Isildur_Fist"
    fist.scale = (3.45, 3.1, 3.75)
    fist.rotation_euler.y = -0.05
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    bv = fist.modifiers.new("Bv", "BEVEL"); bv.width = 0.65; bv.segments = 3
    bpy.ops.object.modifier_apply(modifier="Bv")
    fist.data.materials.append(stone_mat)
    base.add_vcol_layer(fist, "Col", (0.90, 0.91, 0.92, 1.0))
    base.set_smooth(fist)
    parts.append(fist)

    for k in range(4):
        bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.40, depth=2.95, location=(-2.30, -11.72, 56.45 + k * 0.86))
        kn = bpy.context.active_object
        kn.name = f"Isildur_Knuckle_{k}"
        kn.rotation_euler = Euler((0.0, math.pi / 2, 0.06), "XYZ")
        kn.data.materials.append(stone_mat)
        base.add_vcol_layer(kn, "Col", (0.94, 0.95, 0.96, 1.0))
        base.set_smooth(kn)
        parts.append(kn)

    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.44, depth=2.25, location=(-2.78, -11.62, 59.55))
    thumb = bpy.context.active_object; thumb.name = "Isildur_Thumb"
    thumb.rotation_euler = Euler((0.26, math.pi * 0.40, -0.16), "XYZ")
    thumb.data.materials.append(stone_mat); base.add_vcol_layer(thumb, "Col", (0.92, 0.93, 0.94, 1.0)); base.set_smooth(thumb)
    parts.append(thumb)

    def eval_blade(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        tip = min(1.0, t / 0.14)
        chip = -0.10 * max(0.0, float(base.fbm2(t * 22.0, s * 4.0)) - 0.72) if abs(s) > 0.7 else 0.0
        w = (0.18 + 1.88 * (t ** 0.30) + chip) * (0.08 + 0.92 * tip)
        fuller = -0.32 * math.exp(-((s / 0.22) ** 2)) if t > 0.16 else 0.0
        d = (0.96 * (1.0 - abs(s) * 0.86) + fuller) * (0.2 + 0.8 * tip)
        ao = 0.50 if fuller < -0.06 else 0.92 + abs(s) * 0.06
        return (-2.35 + s * w, -10.62 + math.copysign(abs(c) * d, c), 11.5 + t * 43.0, ao)
    parts.append(base.build_loft_object("Isildur_SwordBlade", 48, 22, eval_blade, 1.8, 8.0, stone_mat))

    def eval_guard(t, th, _u):
        sx = (t - 0.5) * 2.0
        tilt_z = sx * 0.72 - (sx ** 2) * 0.55
        center_boss = math.exp(-((sx / 0.22) ** 2)) * 0.36
        flare = 0.62 + center_boss + (abs(sx) ** 2.4) * 0.36
        return (-2.35 + sx * 5.85, -10.82 - math.cos(th) * flare * 0.68, 54.4 + tilt_z + math.sin(th) * flare * 0.78, 0.92 - abs(sx) * 0.06)
    parts.append(base.build_loft_object("Isildur_SwordGuard", 32, 18, eval_guard, 3.6, 1.0, stone_mat))

    def eval_hilt_curved(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        hook_x = (max(0.0, t - 0.58) / 0.42) ** 1.85 * 1.12
        flare_r = 0.92 + (max(0.0, t - 0.74) / 0.26) * 0.58
        wrap_rib = math.sin(t * 44.0) * 0.065 if t < 0.66 else 0.0
        rx = 0.84 * flare_r + wrap_rib
        ry = 0.72 * flare_r + wrap_rib
        return (-2.35 + hook_x + s * rx, -10.42 + c * ry, 59.4 + t * 7.8, 0.84 + t * 0.12 + wrap_rib)
    parts.append(base.build_loft_object("Isildur_SwordPommel", 28, 22, eval_hilt_curved, 2.2, 3.4, stone_mat))

    # 4. HEAVY SHARP-CHISELED CASCADING OUTER LEFT (+X) CLOAK COLUMN
    arm_x = 12.2
    def eval_left_col(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        top_round = 1.0 - (max(0.0, (t - 0.84) / 0.16) ** 1.50) * 0.30
        w = (4.95 + 1.55 * math.sin(t * math.pi * 0.85)) * top_round
        d = (6.6 + 1.25 * math.sin(t * math.pi * 0.85)) * top_round
        f1 = sharp_flute(th * 16 - 0.5, 0.54) * 0.90
        f2 = sharp_flute(th * 9 + t * 0.9, 0.62) * 0.50
        chip = (float(base.fbm2(s * 7.5 + t * 4.5, c * 7.5)) - 0.5) * 0.56
        strata = -0.22 * (max(0.0, math.sin(t * 50.0 + s * 2.0) - 0.91) / 0.09)
        flute = (f1 + f2 + chip + strata) * (0.48 + 0.52 * top_round)
        top_slope = max(0.0, (t - 0.78) / 0.22) * (s * 3.0 - max(0.0, -c) * 1.6)
        return (7.6 + t * 3.9 + s * (w + flute * 0.72), -1.6 + c * (d + flute * 0.66), 1.5 + t * 77.2 + top_slope, 0.76 + (f1 + f2) * 0.26 + strata * 0.60 + t * 0.10)
    parts.append(base.build_loft_object("Isildur_LeftCloakCol", 92, 84, eval_left_col, 5.6, 10.0, drapery_mat))

    parts.extend(build_open_bell_sleeve("Isildur_BellSleeve", arm_x, -1.45, 66.0, 84.8, 4.85, 3.45, drapery_mat, dark_mat))

    def eval_wrist(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        rx = 2.66 * (1 - t * 0.12) + math.sin(th * 8) * 0.04
        ry = 2.08 * (1 - t * 0.10)
        return (arm_x + 0.12 + s * rx, -1.56 + c * ry, 79.8 + t * 8.6, 0.84 + t * 0.10)
    parts.append(base.build_loft_object("Isildur_Wrist", 18, 28, eval_wrist, 2.2, 2.2, stone_mat))

    hand_obj = build_smooth_relief_shell(
        "Isildur_RaisedHand",
        "hand_movie_relief_mask.png",
        "hand_movie_relief_height.png",
        hand_mat, stone_mat,
        width=13.0, height=16.0, depth=2.45, wrap_angle=0.06,
        back_thickness=1.85, res=128, mask_thresh=0.45, smooth_iters=8
    )
    hand_obj.location = (arm_x + 0.16, -1.64, 92.2)
    hand_obj.rotation_euler = Euler((0.02, 0.0, -0.04), "XYZ")
    parts.append(hand_obj)

    # 5. HEROIC 7.4-HEAD CONICAL PEAKED HELM, FLOWING BEARD & FULL 360° REAR HELM DOME!
    def eval_isildur_neck(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        r = 5.6 - t * 1.15
        return (0.2 + s * r, -0.10 + c * (r * 0.88), 72.2 + t * 5.4, 0.66 + t * 0.12)
    parts.append(base.build_loft_object("Isildur_Neck", 12, 28, eval_isildur_neck, 2.0, 1.2, stone_mat))

    # Tight conical rear helm dome tucked cleanly BEHIND Isildur's front helm cheek-guards (zero wide cone halo!)
    def eval_cranium(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        taper = max(0.02, 1.0 - (t ** 1.35)) ** 0.66
        flange = 0.48 * (1.0 - min(1.0, t / 0.25)) * max(0.0, c)
        rx = 3.45 * taper + flange * 0.25
        ry = 4.45 * taper + flange
        return (0.2 + s * rx, 1.85 + c * ry, 74.2 + t * 16.5, 0.76 + t * 0.16)
    parts.append(base.build_loft_object("Isildur_HelmCore", 28, 44, eval_cranium, 3.2, 3.2, stone_mat))

    face_shell = build_smooth_relief_shell(
        "Isildur_FaceBust",
        "isildur_movie_head_mask.png",
        "isildur_movie_head_height.png",
        face_mat, stone_mat,
        width=16.4, height=22.0, depth=5.6, wrap_angle=1.24,
        back_thickness=4.0, res=148, mask_thresh=0.45, smooth_iters=8
    )
    face_shell.location = (0.2, -2.55, 82.0)
    face_shell.rotation_euler = Euler((0.03, 0.0, 0.0), "XYZ")
    parts.append(face_shell)

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for p in parts:
        p.data.name = p.name

    ao_targets = [p for p in parts if not p.name.endswith(("_RuneBand", "_FaceBust", "_RaisedHand", "_Hollow"))]
    t0 = time.time()
    base.bake_cycles_ao_to_vcol(ao_targets, distance=22.0, samples=14, wet_z_max=5.5)
    base.log(f"  Isildur AO bake done in {time.time() - t0:.1f}s")

    base.export_glb(parts, "isildur.glb")
    return parts


def rebuild_ph_cliff_buttress():
    """Upgrade cliff_buttress_a.glb & tol_brandir.glb using real Poly Haven 2K drone-scanned marble_cliff_05!"""
    import patch_crags_and_oars as pc
    use_ph = os.path.exists(os.path.join(MAPS_DIR, "ph_cliff_albedo.png"))
    ca_f = "ph_cliff_albedo.png" if use_ph else "cliff_rock_albedo.png"
    cn_f = "ph_cliff_normal.png" if use_ph else "cliff_rock_normal.png"
    cr_f = "ph_cliff_rough.png" if use_ph else "cliff_rock_roughness.png"

    base.clear_scene(); base.setup_cycles_metal(12)
    mat = base.make_pbr_material("PH_Cliff", ca_f, cn_f, cr_f, base_tint=(0.82, 0.80, 0.78), rough_val=0.92, normal_strength=2.1, use_vcol=True)
    ca = pc.build_smooth_fiord_crag("CliffButtressA", seed=101, mat=mat, spire=False)
    base.bake_cycles_ao_to_vcol([ca], distance=0.9, samples=12)
    base.export_glb([ca], "cliff_buttress_a.glb")

    base.clear_scene(); base.setup_cycles_metal(12)
    mat2 = base.make_pbr_material("PH_Tol", ca_f, cn_f, cr_f, base_tint=(0.82, 0.81, 0.80), rough_val=0.92, normal_strength=2.0, use_vcol=True)
    tol = pc.build_smooth_fiord_crag("TolBrandir", seed=317, mat=mat2, spire=True)
    base.bake_cycles_ao_to_vcol([tol], distance=0.7, samples=12)
    base.export_glb([tol], "tol_brandir.glb")


def render_movie_preview():
    base.clear_scene(); base.setup_cycles_metal(samples=28)
    scene = bpy.context.scene
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 860
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "anarion.glb"))
    for o in list(bpy.context.selected_objects):
        if o.parent is None:
            o.location = (-23.0, 0, 0)
            o.rotation_euler.z = 0.24  # Authentic movie 3/4 inward angle!

    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "isildur.glb"))
    for o in list(bpy.context.selected_objects):
        if o.parent is None:
            o.location = (23.0, 0, 0)
            o.rotation_euler.z = -0.20

    w = bpy.data.worlds.new("MovieWorld"); scene.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.38, 0.34, 0.38, 1.0)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.85

    bpy.ops.object.light_add(type="SUN")
    sun = bpy.context.active_object; sun.data.energy = 4.2; sun.data.color = (1.0, 0.88, 0.72)
    sun.rotation_euler = Euler((math.radians(66), math.radians(10), math.radians(-52)), "XYZ")

    bpy.ops.object.light_add(type="SUN")
    rim = bpy.context.active_object; rim.data.energy = 1.25; rim.data.color = (0.58, 0.74, 0.88)
    rim.rotation_euler = Euler((math.radians(52), 0, math.radians(48)), "XYZ")

    blend_path = os.path.join(ROOT, "blender", "argonath_master.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    base.log(f"Updated master .blend: {blend_path}")

    bpy.ops.object.camera_add(location=(0, -148, 8))
    cam = bpy.context.active_object; cam.data.lens = 38
    cam.rotation_euler = (Vector((0, 0, 52)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_movie_argonath.png")
    bpy.ops.render.render(write_still=True)

    # Tight upper-half close-up matching faces, helms, bell-sleeves, hands & curved-pommel sword!
    cam.location = (0, -96, 62)
    cam.data.lens = 48
    cam.rotation_euler = (Vector((0, 0, 78)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_movie_closeup.png")
    bpy.ops.render.render(write_still=True)


def main():
    t_all = time.time()
    base.clear_scene(); base.setup_cycles_metal(14)
    build_movie_anarion()

    base.clear_scene(); base.setup_cycles_metal(14)
    build_movie_isildur()

    # Keep our upgraded Milford-Sound base-anchored cliff_buttress_a.glb & tol_brandir.glb intact!
    render_movie_preview()
    base.log(f"MOVIE-EXACT ARGONATH COMPLETE IN {time.time() - t_all:.1f}s!")


if __name__ == "__main__":
    main()
