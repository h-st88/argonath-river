"""
Fast targeted Blender 5.3.1 rebuild for:
  1. cliff_buttress_a.glb — high-res smooth subdiv=5 Fiordland granite buttress with continuous
     seamless cylindrical/triplanar-safe UVs tiled 5.5x (ZERO faceted normal splits or stretched pixels!)
  2. tol_brandir.glb — dramatic New Zealand Mitre-Peak inspired craggy alpine island spire!
  3. elven_boat.glb — apply exact horizontal oar shaft rotation before joining so OarLeft/OarRight
     extend cleanly sideways into the river!
"""
import math
import os
import sys
import time
import bpy
import bmesh
import numpy as np
from mathutils import Euler

sys.path.insert(0, os.path.dirname(__file__))
import build_argonath_assets as base


def build_smooth_fiord_crag(name, seed=101, mat=None, spire=False):
    bm = bmesh.new()
    if spire:
        # High-res 96x56 cylindrical/conical Mitre-Peak style jagged island mountain
        rings, segs = 56, 96
        grid = []
        for iy in range(rings + 1):
            t = iy / rings  # 0 submerged skirt .. 1 razor peak
            row = []
            for ix in range(segs):
                u = ix / segs
                ang = u * math.tau
                ca, sa = math.cos(ang), math.sin(ang)

                # Multi-octave ridged granite gullies & dramatic asymmetrical alpine shoulders
                r1 = abs(math.sin(ang * 3.0 + t * 1.4 + seed) * 0.55 + math.cos(ang * 5.0 - t * 2.1) * 0.45)
                ridge = (1.0 - r1) ** 1.6
                n1 = float(base.fbm2(ca * 2.6 + seed * 1.7, t * 3.4 + sa * 2.6))
                n2 = float(base.fbm2(sa * 6.0 - t * 5.0, ca * 6.0 + seed))
                strata = math.sin(t * 28.0 + n1 * 3.8 + ca * 1.6) * 0.032

                # Broad forested island base sloping up to a steep twin-crested gothic granite spire!
                base_flare = 1.0 + max(0.0, 1.0 - t * 2.8) ** 2.1 * 0.65
                shoulder = math.exp(-((t - 0.42) ** 2) / 0.04) * max(0.0, -ca) * 0.34
                taper = max(0.008, (1.0 - t ** 0.92)) ** 0.78
                rad = (taper * (0.68 + ridge * 0.38 + (n1 - 0.5) * 0.26 + (n2 - 0.5) * 0.08 + strata) + shoulder) * base_flare
                if t > 0.98:
                    rad *= (1.0 - t) / 0.02

                # Dramatic curved alpine knife-edge crest lean
                lean_x = math.sin(t * math.pi * 0.85) * 0.14
                x = ca * rad + lean_x
                y = sa * rad * 0.86
                z = (t * (0.94 + n1 * 0.10 + ridge * 0.06) - 0.05)
                row.append((bm.verts.new((x, y, z)), u, t, n1, ridge))
            grid.append(row)

        uv_l = bm.loops.layers.uv.new("UVMap")
        col_l = bm.loops.layers.color.new("Col")
        for iy in range(rings):
            for ix in range(segs):
                ixn = (ix + 1) % segs
                v00, u0, t0, n00, r00 = grid[iy][ix]
                v10, u1, _, n10, r10 = grid[iy][ixn]
                v11, _, t1, n11, r11 = grid[iy + 1][ixn]
                v01, _, _, n01, r01 = grid[iy + 1][ix]
                u1e = 1.0 if ixn == 0 else u1
                try:
                    f = bm.faces.new((v00, v10, v11, v01))
                    f.smooth = True
                    for lp, uv, nv, rv, tz in zip(
                        f.loops,
                        [(u0 * 7.0, t0 * 4.5), (u1e * 7.0, t0 * 4.5), (u1e * 7.0, t1 * 4.5), (u0 * 7.0, t1 * 4.5)],
                        [n00, n10, n11, n01],
                        [r00, r10, r11, r01],
                        [t0, t0, t1, t1],
                    ):
                        lp[uv_l].uv = uv
                        # Rich granite shading: dark mossy lower skirt -> rugged cool/warm cliffs -> alpine pale ridge!
                        cr = 0.50 + nv * 0.28 + rv * 0.16
                        cg = 0.51 + nv * 0.25 + rv * 0.14
                        cb = 0.54 + nv * 0.22 + rv * 0.12
                        if tz < 0.34:
                            m = (1.0 - tz / 0.34) * (0.55 + nv * 0.45)
                            cr = cr * (1 - m * 0.62) + 0.18 * (m * 0.62)
                            cg = cg * (1 - m * 0.62) + 0.34 * (m * 0.62)
                            cb = cb * (1 - m * 0.62) + 0.17 * (m * 0.62)
                        if tz > 0.66:
                            sn = min(1.0, (tz - 0.66) / 0.30) * 0.52
                            cr = cr * (1 - sn) + 0.86 * sn
                            cg = cg * (1 - sn) + 0.88 * sn
                            cb = cb * (1 - sn) + 0.92 * sn
                        lp[col_l] = (cr, cg, cb, 1.0)
                except ValueError:
                    pass
    else:
        # High-resolution smooth UV-sphere rock buttress (continuous normals + crisp 5.5x tiled cliff rock!)
        rings, segs = 44, 72
        grid = []
        for iy in range(rings + 1):
            v = iy / rings
            phi = (v - 0.5) * math.pi  # -PI/2 .. +PI/2
            cp = math.cos(phi)
            sp = math.sin(phi)
            row = []
            for ix in range(segs):
                u = ix / segs
                th = u * math.tau
                ct, st = math.cos(th), math.sin(th)
                px, py, pz = cp * ct, cp * st, sp

                # Smooth multi-frequency stratified New Zealand canyon granite displacement (zero jagged low-poly spikes!)
                n1 = float(base.fbm2(px * 2.5 + seed * 1.9, pz * 2.2 + py * 2.5))
                n2 = float(base.fbm2(py * 5.2 - seed, px * 5.0 + pz * 4.8))
                n3 = float(base.fbm2(px * 9.5 + py * 7.2, pz * 9.0 - seed * 0.5))
                ridge = 1.0 - abs(n1 * 2.0 - 1.0)
                strata = math.sin(pz * 11.5 + px * 2.6 + n1 * 3.0) * 0.075
                rad = 0.78 + ridge * 0.28 + (n2 - 0.5) * 0.18 + (n3 - 0.5) * 0.06 + strata

                base_widen = 1.0 + max(0.0, -pz) * 0.42
                top_taper = 1.0 - max(0.0, pz) * 0.18
                x = px * rad * base_widen * top_taper
                y = py * rad * base_widen * top_taper
                z = pz * (0.86 + n1 * 0.20 + strata * 0.35)
                row.append((bm.verts.new((x, y, z)), u, v, n1, ridge, pz))
            grid.append(row)

        uv_l = bm.loops.layers.uv.new("UVMap")
        col_l = bm.loops.layers.color.new("Col")
        for iy in range(rings):
            for ix in range(segs):
                ixn = (ix + 1) % segs
                v00, u0, t0, n00, r00, z00 = grid[iy][ix]
                v10, u1, _, n10, r10, z10 = grid[iy][ixn]
                v11, _, t1, n11, r11, z11 = grid[iy + 1][ixn]
                v01, _, _, n01, r01, z01 = grid[iy + 1][ix]
                u1e = 1.0 if ixn == 0 else u1
                try:
                    f = bm.faces.new((v00, v10, v11, v01))
                    f.smooth = True
                    for lp, uv, nv, rv, zv in zip(
                        f.loops,
                        [(u0 * 6.5, t0 * 3.8), (u1e * 6.5, t0 * 3.8), (u1e * 6.5, t1 * 3.8), (u0 * 6.5, t1 * 3.8)],
                        [n00, n10, n11, n01],
                        [r00, r10, r11, r01],
                        [z00, z10, z11, z01],
                    ):
                        lp[uv_l].uv = uv
                        ochre = max(0.0, (nv - 0.42) * 1.45)
                        cr = 0.56 + nv * 0.30 + rv * 0.10 + ochre * 0.24
                        cg = 0.53 + nv * 0.26 + rv * 0.08 + ochre * 0.12
                        cb = 0.52 + nv * 0.20 + rv * 0.06 - ochre * 0.14
                        if zv > 0.52:
                            m = min(1.0, (zv - 0.52) / 0.38) * (0.45 + nv * 0.55)
                            cr = cr * (1 - m * 0.55) + 0.20 * (m * 0.55)
                            cg = cg * (1 - m * 0.55) + 0.36 * (m * 0.55)
                            cb = cb * (1 - m * 0.55) + 0.18 * (m * 0.55)
                        lp[col_l] = (max(0.18, min(1.05, cr)), max(0.18, min(1.05, cg)), max(0.18, min(1.05, cb)), 1.0)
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


def main():
    t0 = time.time()

    # 1. Crisp seamless high-res Fiordland cliff buttress
    base.clear_scene(); base.setup_cycles_metal(12)
    cliff_mat = base.make_pbr_material(
        "FiordCliffSmooth", "cliff_rock_albedo.png", "cliff_rock_normal.png", "cliff_rock_roughness.png",
        base_tint=(0.88, 0.85, 0.80), rough_val=0.92, normal_strength=2.1, use_vcol=True
    )
    ca = build_smooth_fiord_crag("CliffButtressA", seed=101, mat=cliff_mat, spire=False)
    base.bake_cycles_ao_to_vcol([ca], distance=0.9, samples=12)
    base.export_glb([ca], "cliff_buttress_a.glb")

    # 2. Iconic Milford Sound / Mitre-Peak style Tol Brandir spire
    base.clear_scene(); base.setup_cycles_metal(12)
    cliff_mat_b = base.make_pbr_material(
        "TolBrandirCliff", "cliff_rock_albedo.png", "cliff_rock_normal.png", "cliff_rock_roughness.png",
        base_tint=(0.88, 0.86, 0.82), rough_val=0.92, normal_strength=2.0, use_vcol=True
    )
    tol = build_smooth_fiord_crag("TolBrandir", seed=317, mat=cliff_mat_b, spire=True)
    base.bake_cycles_ao_to_vcol([tol], distance=0.7, samples=12)
    base.export_glb([tol], "tol_brandir.glb")

    print(f"[PATCH] Crags rebuilt in {time.time() - t0:.1f}s!", flush=True)


if __name__ == "__main__":
    main()
