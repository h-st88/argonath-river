"""
Blender 5.3.1 Geological Fjord Massifs & Realistic Botanical Grass/Vine Builder:
  1. `grass_clump.glb`       — Natural multi-angle arching wild alpine tussock grass rosette
  2. `cliff_vine.glb`        — Cascading trailing emerald cliff ivy & forest moss hanging curtain
                               (origin at top lip z = 0 draping downward to z = -1.0)
  3. `cliff_buttress_a.glb`  — Geologically accurate glacially-sheared fjord buttress cliff:
                               broad wide grounded talus apron (never a floating round ball!),
                               stepped tilted sedimentary strata terraces, vertical erosion gullies,
                               beveled rugged flat-shouldered ridge top + Cycles Metal GPU AO!
  4. `tol_brandir.glb`       — Geologically accurate multi-ridge Fiordland island massif:
                               NO weird sharp witch-hat cone! Asymmetric beveled arête ridge crest,
                               secondary sub-peak shoulder, stepped geological strata, deep scree apron!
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
from build_eagle_and_foliage import make_alpha_foliage_mat


def build_grass_and_vines():
    # --- 1. WILD ALPINE TUSSOCK GRASS CLUMP (`grass_clump.glb`, ~2.8m wide x 1.8m tall) ---
    base.clear_scene()
    rng = random.Random(521)
    grass_mat = make_alpha_foliage_mat(
        "AlpineGrass", "grass_tuft_rgba.png", "grass_tuft_normal.png",
        tint=(0.94, 0.98, 0.84), rough=0.82, normal_str=1.25
    )

    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")

    # 7 intersecting gracefully curved arched star-blades so grass looks lush from ground AND Eagle view!
    configs = [
        (0.0, 0.0, 0.0, 2.35, 1.85, 0.0, 1.00),
        (0.08, -0.05, 1.05, 2.25, 1.75, 0.14, 0.94),
        (-0.08, 0.06, 2.12, 2.30, 1.80, -0.12, 0.96),
        (0.62, 0.28, 0.45, 1.85, 1.45, 0.22, 0.88),
        (-0.58, 0.34, 1.65, 1.80, 1.42, 0.20, 0.90),
        (0.24, -0.60, 2.68, 1.75, 1.38, 0.18, 0.86),
        (-0.32, -0.54, 0.88, 1.72, 1.35, -0.20, 0.92),
    ]
    for ox, oy, yaw, w, h, tilt, shade in configs:
        rot = Euler((tilt, 0.0, yaw), "XYZ").to_matrix()
        nu, nv = 3, 4
        grid = []
        for j in range(nv + 1):
            vf = j / nv  # 0 bottom root -> 1 blade tips
            lz = vf * h
            bend = (vf ** 1.8) * 0.28
            row = []
            for i in range(nu + 1):
                uf = i / nu
                sx = (uf - 0.5) * 2.0
                lx = sx * (w * 0.5)
                ly = bend + (sx * sx) * 0.16 * vf
                wp = rot @ Vector((lx, ly, lz)) + Vector((ox, oy, -0.08))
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
                    s = shade * (0.54 + 0.54 * wv)
                    lp[col_l] = (s, s * 1.02, s * 0.92, 1.0)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    gm = bpy.data.meshes.new("GrassClump"); bm.to_mesh(gm); bm.free()
    go = bpy.data.objects.new("GrassClump", gm)
    bpy.context.collection.objects.link(go); go.data.materials.append(grass_mat); base.set_smooth(go)
    base.export_glb([go], "grass_clump.glb")

    # --- 2. HANGING CLIFF IVY & MOSS VINE CURTAIN (`cliff_vine.glb`, origin at TOP lip z=0 -> z=-1.0) ---
    base.clear_scene()
    vine_mat = make_alpha_foliage_mat(
        "CliffVines", "cliff_vine_rgba.png", "cliff_vine_normal.png",
        tint=(0.90, 0.98, 0.86), rough=0.74, normal_str=1.35
    )
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")

    # Two slightly offset billowed cascading layers so hanging vines have organic 3D depth along rock walls!
    for layer_i, (y_off, x_shift, phase, shade) in enumerate([(0.0, 0.0, 0.0, 1.0), (0.14, 0.06, 1.7, 0.80)]):
        nu, nv = 5, 6
        grid = []
        for j in range(nv + 1):
            vf = j / nv  # 0 top anchor -> 1 dangling tips
            lz = -vf * 1.0
            row = []
            for i in range(nu + 1):
                uf = i / nu
                sx = (uf - 0.5) * 2.0
                lx = sx * 0.52 + x_shift
                # Draped gently forward outward from cliff crest, curving organically with rock contours
                ly = y_off + math.sin(vf * math.pi * 0.85) * 0.10 + math.sin(uf * math.pi * 3.0 + phase) * 0.06 * vf
                # Note UV v=1 at TOP edge of image (where vine crown sits!) -> v=0 at bottom trailing tips!
                row.append((bm.verts.new((lx, ly, lz)), uf, 1.0 - vf))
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
                    s = shade * (0.76 + 0.28 * wv)
                    lp[col_l] = (s, s * 1.03, s * 0.94, 1.0)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    vm = bpy.data.meshes.new("CliffVine"); bm.to_mesh(vm); bm.free()
    vo = bpy.data.objects.new("CliffVine", vm)
    bpy.context.collection.objects.link(vo); vo.data.materials.append(vine_mat); base.set_smooth(vo)
    base.export_glb([vo], "cliff_vine.glb")


def build_realistic_fjord_massif(name, seed=101, mat=None, is_island_massif=False):
    """
    Geologically accurate glacially-carved Fiordland fjord massif / cliff buttress:
      - Built as a continuous polar-free organic ridge dome over a grounded underground skirt (z = -0.18).
      - Top cap blends seamlessly into a single 3D heightfield evaluated at actual (px, py) -> ZERO polar slit!
      - Broad angular faceted glacial ridges, deep vertical erosion couloirs, subtle diagonal bedrock strata,
        wide splayed scree/talus base apron, and flat-beveled realistic alpine crest (NO witch-hat needle cone
        and NO wedding-cake concentric rings!).
    """
    bm = bmesh.new()
    rings = 56
    segs = 80
    grid = []

    def sample_ridge(x, y, s):
        # Smooth continuous ridged multifractal in actual 2D (x, y) — 100% periodic / seam-free!
        val = 0.0
        amp = 0.55
        freq = 1.65
        for _ in range(4):
            n = float(base.fbm2(x * freq + s * 1.37, y * freq - s * 0.89))
            r = 1.0 - abs(n * 2.0 - 1.0)
            val += (r * r) * amp
            freq *= 2.08
            amp *= 0.48
        return val

    for iy in range(rings + 1):
        v = iy / rings  # 0 = underground skirt -> 1 = continuous fractured ridge top
        z_norm = -0.18 + v * 1.18
        vt = max(0.0, z_norm)  # 0 at waterline -> 1 at top
        row = []

        # Smooth dome-to-ridge radial envelope (continuous all the way to r = 0 at iy = rings)
        cap_t = max(0.0, (v - 0.72) / 0.28)
        cap_close = 1.0 - (cap_t * cap_t * (3.0 - 2.0 * cap_t))  # smoothstep down to 0
        if iy == rings:
            cap_close = 0.0

        for ix in range(segs):
            u = ix / segs
            th = u * math.tau
            cx, sy = math.cos(th), math.sin(th)

            # Broad natural footprint outline evaluated on circle directions (periodic!)
            # Attenuated smoothly by cap_close so every ring converges to one exact ridge line without a seam!
            n_dir1 = float(base.fbm2(cx * 1.55 + seed * 1.7, sy * 1.55 - seed * 0.9))
            n_dir2 = float(base.fbm2(cx * 3.2 - seed * 0.5 + vt * 0.65, sy * 3.2 + seed * 0.7 - vt * 0.55))

            # Angular glacial spur ridges radiating organically downward from the massif
            spur_a = math.cos(th * 3.0 + seed * 0.7 + n_dir1 * 1.4) * 0.5 + 0.5
            spur_b = math.cos(th * 5.0 - seed * 1.1 + n_dir2 * 1.1) * 0.5 + 0.5
            spurs = (spur_a ** 1.4) * 0.16 + (spur_b ** 1.8) * 0.08
            # Vertical carved erosion gullies (strongest mid-slope, zero at pole!)
            gully = (1.0 - spur_a) * 0.11 * math.sin(min(1.0, vt) * math.pi) * cap_close

            if is_island_massif:
                # TOL BRANDIR: Authentic broad Milford-Sound / Fiordland multi-shoulder island massif
                # Splayed rocky talus apron at waterline -> steep faceted granite arêtes -> beveled twin-shoulder spine
                apron = ((1.0 - min(1.0, vt / 0.36)) ** 1.8) * 0.42
                env_x = (0.94 + apron + spurs + (n_dir1 - 0.5) * 0.28 - gully) * (1.0 - (vt ** 1.45) * 0.44)
                env_y = (0.68 + apron * 0.85 + spurs * 0.75 + (n_dir2 - 0.5) * 0.22 - gully) * (1.0 - (vt ** 1.18) * 0.68)
                # Diagonal fractured fault strata (subtle, uneven, broken — never smooth rings!)
                fault = math.sin((cx * 0.38 - sy * 0.24 + vt * 1.1) * 18.0 + n_dir1 * 4.2) * 0.018 * cap_close
                px = cx * (env_x + fault) * cap_close
                py = sy * (env_y + fault) * cap_close

                # Evaluate summit height strictly as a function of actual (px, py) -> GUARANTEED 0 seam!
                r_det = sample_ridge(px * 1.15, py * 1.15, seed + 13)
                # Elongated asymmetric twin-shoulder ridge spine along X (main broad table-crown + secondary west shoulder)
                spine_main = 0.86 * math.exp(-((px - 0.16) / 0.72) ** 2 - (py / 0.48) ** 2)
                spine_west = 0.70 * math.exp(-((px + 0.44) / 0.52) ** 2 - ((py + 0.06) / 0.44) ** 2)
                spine_east = 0.62 * math.exp(-((px - 0.62) / 0.46) ** 2 - ((py - 0.08) / 0.42) ** 2)
                ridge_top = max(spine_main, spine_west, spine_east) + (r_det - 0.35) * 0.16
                # Broad realistic plateau bevel (never a needle point!)
                if ridge_top > 0.88:
                    ridge_top = 0.88 + (ridge_top - 0.88) * 0.28

                if v < 0.72:
                    t_side = vt / 0.76
                    # Slight fractured mid-cliff scree ledge on one side
                    pz = z_norm * (0.92 + (r_det - 0.35) * 0.14 * min(1.0, vt * 2.5))
                    # Gently pull vertical flank height smoothly toward the outer skirt of ridge_top
                    blend_top = max(0.0, (v - 0.48) / 0.24)
                    blend_top = blend_top * blend_top * (3.0 - 2.0 * blend_top)
                    pz = pz * (1.0 - blend_top * 0.45) + (ridge_top * 0.82 * t_side) * (blend_top * 0.45)
                else:
                    # Smooth continuous vaulted fractured alpine ridge top across cap_t = 0..1
                    edge_z = 0.67 * (0.92 + (r_det - 0.35) * 0.14) * 0.55 + (ridge_top * 0.82 * (0.67 / 0.76)) * 0.45
                    s_cap = math.sin(cap_t * math.pi * 0.5)
                    pz = edge_z + (ridge_top - edge_z) * (s_cap ** 0.82)
            else:
                # CANYON BUTTRESS: Broad grounded glacially-sheared fjord rock shoulder with natural scree apron
                apron = ((1.0 - min(1.0, vt / 0.42)) ** 1.75) * 0.40
                taper = 1.0 - (vt ** 1.65) * 0.36
                fault = math.sin((cx * 0.32 + sy * 0.28 + vt * 1.15) * 16.0 + n_dir1 * 4.8) * 0.020 * cap_close
                # Single subtle organic diagonal bench notch (not 5 parallel cake layers!)
                bench = -0.075 / (1.0 + math.exp(-((vt + cx * 0.12 - sy * 0.08) - 0.46) * 11.0))
                rad = (0.78 + apron + spurs * 0.85 + bench + (n_dir1 - 0.5) * 0.26 + (n_dir2 - 0.5) * 0.10 - gully + fault) * taper * cap_close
                px = cx * rad * 1.14
                py = sy * rad * 0.86

                # Height evaluated cleanly from actual (px, py) -> ZERO polar slit!
                r_det = sample_ridge(px * 1.25, py * 1.25, seed + 5)
                n_top = float(base.fbm2(px * 2.4 + seed, py * 2.4 - seed))
                # Broad sloping glacially-planed granite shoulder plateau (high rear, beveled sloping brow!)
                plateau_z = 0.78 + px * 0.16 - py * 0.08 + (r_det - 0.35) * 0.22 + (n_top - 0.5) * 0.10
                if plateau_z > 0.94:
                    plateau_z = 0.94 + (plateau_z - 0.94) * 0.32

                if v < 0.72:
                    pz = z_norm * (0.94 + (n_top - 0.5) * 0.14 * min(1.0, vt * 2.2))
                else:
                    edge_z = 0.6696 * (0.94 + (n_top - 0.5) * 0.14)
                    s_cap = math.sin(cap_t * math.pi * 0.5)
                    pz = edge_z + (plateau_z - edge_z) * (s_cap ** 0.76)

            # Fine crisp crag rock micro-displacement strictly from 3D (px, py, pz)
            micro = float(base.fbm2(px * 7.8 + pz * 3.4 + seed, py * 7.8 - pz * 2.9)) - 0.5
            if cap_close > 0.05 and vt > 0.02:
                px += cx * micro * 0.038 * cap_close
                py += sy * micro * 0.038 * cap_close
            pz += micro * 0.022 * min(1.0, vt * 2.5)

            n1 = float(base.fbm2(px * 2.2 + seed, py * 2.2 - seed))
            n2 = float(base.fbm2(px * 5.2 + pz * 2.5, py * 5.2 - pz * 2.1))
            row.append((bm.verts.new((px, py, pz)), u, v, n1, n2, pz))
        grid.append(row)

    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")
    uv_sx = 7.5 if is_island_massif else 6.8
    uv_sy = 4.6 if is_island_massif else 4.2

    for iy in range(rings):
        for ix in range(segs):
            ixn = (ix + 1) % segs
            v00, u0, t0, n00, m00, z00 = grid[iy][ix]
            v10, u1, _,  n10, m10, z10 = grid[iy][ixn]
            v11, _,  t1, n11, m11, z11 = grid[iy + 1][ixn]
            v01, _,  _,  n01, m01, z01 = grid[iy + 1][ix]
            u1e = 1.0 if ixn == 0 else u1
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                f.smooth = True
                nz = f.normal.z if f.normal.length > 0 else 0.0
                for lp, uv, nv, mv, zv in zip(
                    f.loops,
                    [(u0 * uv_sx, t0 * uv_sy), (u1e * uv_sx, t0 * uv_sy), (u1e * uv_sx, t1 * uv_sy), (u0 * uv_sx, t1 * uv_sy)],
                    [n00, n10, n11, n01],
                    [m00, m10, m11, m01],
                    [z00, z10, z11, z01],
                ):
                    lp[uv_l].uv = uv
                    # Natural cool alpine granite & subtle warm ochre strata veins
                    cr = 0.64 + nv * 0.22 + (mv - 0.5) * 0.08
                    cg = 0.64 + nv * 0.20 + (mv - 0.5) * 0.06
                    cb = 0.63 + nv * 0.17
                    # Natural olive-emerald Fiordland moss on flatter horizontal upper benches!
                    if nz > 0.36 and 0.10 < zv < 0.88:
                        moss = min(1.0, (nz - 0.36) / 0.42) * (0.45 + nv * 0.55)
                        cr = cr * (1 - moss * 0.62) + 0.24 * (moss * 0.62)
                        cg = cg * (1 - moss * 0.62) + 0.38 * (moss * 0.62)
                        cb = cb * (1 - moss * 0.62) + 0.18 * (moss * 0.62)
                    # Dark damp basalt splash collar near waterline
                    if zv < 0.08:
                        wet = max(0.0, min(1.0, (0.08 - zv) / 0.12))
                        cr *= (1 - wet * 0.52); cg *= (1 - wet * 0.46); cb *= (1 - wet * 0.42)
                    lp[col_l] = (cr, cg, cb, 1.0)
            except ValueError:
                pass

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    base.set_smooth(obj)
    return obj


def build_geology():
    use_ph = os.path.exists(os.path.join(MAPS_DIR, "ph_cliff_albedo.png"))
    ca = "ph_cliff_albedo.png" if use_ph else "cliff_rock_albedo.png"
    cn = "ph_cliff_normal.png" if use_ph else "cliff_rock_normal.png"
    cr = "ph_cliff_rough.png" if use_ph else "cliff_rock_roughness.png"

    base.clear_scene(); base.setup_cycles_metal(12)
    mat_b = base.make_pbr_material("PH_Cliff", ca, cn, cr, base_tint=(0.82, 0.80, 0.78), rough_val=0.92, normal_strength=2.15, use_vcol=True)
    buttress = build_realistic_fjord_massif("CliffButtressA", seed=107, mat=mat_b, is_island_massif=False)
    base.bake_cycles_ao_to_vcol([buttress], distance=0.85, samples=12)
    base.export_glb([buttress], "cliff_buttress_a.glb")

    base.clear_scene(); base.setup_cycles_metal(12)
    mat_t = base.make_pbr_material("PH_Tol", ca, cn, cr, base_tint=(0.80, 0.81, 0.81), rough_val=0.92, normal_strength=2.05, use_vcol=True)
    tol = build_realistic_fjord_massif("TolBrandir", seed=319, mat=mat_t, is_island_massif=True)
    base.bake_cycles_ao_to_vcol([tol], distance=0.75, samples=12)
    base.export_glb([tol], "tol_brandir.glb")

    # Quick Cycles preview of both new geological mountains + grass & cliff vine!
    base.clear_scene(); base.setup_cycles_metal(14)
    scene = bpy.context.scene
    scene.render.resolution_x = 1120; scene.render.resolution_y = 560
    scene.view_settings.view_transform = "AgX"
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "cliff_buttress_a.glb"))
    for o in list(bpy.context.selected_objects):
        if o.parent is None:
            o.location = (-2.1, 0, 0); o.scale = (1.5, 1.4, 1.35)
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "tol_brandir.glb"))
    for o in list(bpy.context.selected_objects):
        if o.parent is None:
            o.location = (1.8, 0, 0); o.scale = (1.9, 1.7, 1.65)
    w = bpy.data.worlds.new("GeoW"); scene.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.56, 0.68, 0.78, 1.0)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    bpy.ops.object.light_add(type="SUN")
    sun = bpy.context.active_object; sun.data.energy = 3.8
    sun.rotation_euler = Euler((math.radians(52), 0, math.radians(-46)), "XYZ")
    bpy.ops.object.camera_add(location=(0.0, -8.2, 1.2))
    cam = bpy.context.active_object; scene.camera = cam; cam.data.lens = 38
    d = Vector((0.0, 0, 0.72)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_geology.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    t0 = time.time()
    build_grass_and_vines()
    build_geology()
    base.log(f"GEOLOGY, GRASS & CLIFF VINES COMPLETE IN {time.time() - t0:.1f}s!")
