"""
Blender 5.3.1 Master Cinema Asset Pipeline for The Argonath, Gate of Kings.

Generates, sculpts, subdivides, displaces, projects orthographic ZBrush-grade stone reliefs,
bakes TRUE RAYTRACED CYCLES METAL GPU Ambient Occlusion + geological moss/wetness weathering
into COLOR_0 vertex colors, saves `blender/argonath_master.blend`, exports optimized GLB assets
to `public/models/`, and renders Cycles Metal GPU preview stills to `blender/previews/`.

Coordinate note (Blender Z-up -> glTF/Three.js Y-up with export_yup=True):
  Blender +X -> Three.js +X (East / viewer right)
  Blender -Y -> Three.js +Z (North / FRONT facing approaching boats!)
  Blender +Z -> Three.js +Y (UP skyward!)
"""

import math
import os
import sys
import time
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAPS_DIR = os.path.join(ROOT, "work", "blender_maps")
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_PREVIEWS = os.path.join(ROOT, "blender", "previews")
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_PREVIEWS, exist_ok=True)


def log(msg):
    print(f"[ARGONATH-BLENDER] {msg}", flush=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_cycles_metal(samples=24):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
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
        log(f"Cycles fallback CPU: {e}")


def load_img_array(filename):
    """Load PNG/JPG from MAPS_DIR via bpy.data.images into float32 numpy (H, W, C) top-to-bottom."""
    path = os.path.join(MAPS_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    w, h = img.size[0], img.size[1]
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    arr = px.reshape((h, w, 4))
    # Blender stores bottom-to-top; flip vertically so row 0 = top of image
    return np.flipud(arr).copy()


def load_bpy_image(filename, colorspace="sRGB"):
    path = os.path.join(MAPS_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    try:
        img.pack()
    except Exception:
        pass
    return img


def make_pbr_material(name, albedo_file, normal_file=None, rough_file=None,
                      base_tint=(1.0, 1.0, 1.0), rough_val=0.86, metallic=0.04,
                      normal_strength=1.35, use_vcol=True, emissive_color=None, emissive_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough_val
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if albedo_file:
        tex_col = nt.nodes.new("ShaderNodeTexImage")
        tex_col.image = load_bpy_image(albedo_file, "sRGB")
        col_out = tex_col.outputs["Color"]

        if base_tint != (1.0, 1.0, 1.0):
            mix_t = nt.nodes.new("ShaderNodeMix")
            mix_t.data_type = "RGBA"
            mix_t.blend_type = "MULTIPLY"
            mix_t.inputs["Factor"].default_value = 1.0
            mix_t.inputs["B"].default_value = (*base_tint, 1.0)
            nt.links.new(col_out, mix_t.inputs["A"])
            col_out = mix_t.outputs["Result"]

        if use_vcol:
            vcol = nt.nodes.new("ShaderNodeVertexColor")
            vcol.layer_name = "Col"
            mix_ao = nt.nodes.new("ShaderNodeMix")
            mix_ao.data_type = "RGBA"
            mix_ao.blend_type = "MULTIPLY"
            mix_ao.inputs["Factor"].default_value = 1.0
            nt.links.new(col_out, mix_ao.inputs["A"])
            nt.links.new(vcol.outputs["Color"], mix_ao.inputs["B"])
            col_out = mix_ao.outputs["Result"]

        nt.links.new(col_out, bsdf.inputs["Base Color"])
    else:
        if use_vcol:
            vcol = nt.nodes.new("ShaderNodeVertexColor")
            vcol.layer_name = "Col"
            nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = (*base_tint, 1.0)

    if normal_file:
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = load_bpy_image(normal_file, "Non-Color")
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if rough_file:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = load_bpy_image(rough_file, "Non-Color")
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if emissive_color and emissive_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emissive_color, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def set_smooth(obj):
    if obj.type != "MESH" or not obj.data.polygons:
        return
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def add_vcol_layer(obj, name="Col", default_rgba=(1.0, 1.0, 1.0, 1.0)):
    mesh = obj.data
    if name in mesh.color_attributes:
        attr = mesh.color_attributes[name]
    else:
        attr = mesh.color_attributes.new(name=name, type="BYTE_COLOR", domain="CORNER")
    n = len(attr.data)
    arr = np.tile(np.array(default_rgba, dtype=np.float32), n)
    attr.data.foreach_set("color", arr)
    mesh.color_attributes.active_color = attr
    return attr


def fbm2(x, y):
    """Fast smooth deterministic vectorized noise."""
    v = (
        0.50 * np.sin(x * 1.13 + np.cos(y * 1.27) * 1.4)
        + 0.25 * np.cos(x * 2.41 - y * 2.19 + np.sin(x * 1.7 + y * 1.9))
        + 0.14 * np.sin(x * 4.83 + y * 5.17 + 0.8)
        + 0.08 * np.cos(x * 9.31 - y * 8.77 + 2.1)
    )
    return v * 0.5 + 0.5


def build_loft_object(name, rings, segs, eval_fn, uv_sx=2.0, uv_sy=4.0, mat=None, cap_top=True, cap_bot=True):
    """High-res parametric sculpted loft in Blender Z-up (theta=0 faces -Y FRONT!)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    grid = []

    for iy in range(rings + 1):
        t = iy / rings
        row = []
        for ix in range(segs):
            u = ix / segs
            theta = u * math.tau
            x, y, z, ao = eval_fn(t, theta, u)
            v = bm.verts.new((x, y, z))
            row.append((v, u, t, ao))
        grid.append(row)

    bm.verts.ensure_lookup_table()
    col_layer = bm.loops.layers.color.new("Col")

    for iy in range(rings):
        r0 = grid[iy]
        r1 = grid[iy + 1]
        for ix in range(segs):
            ixn = (ix + 1) % segs
            v00, u0, t0, a00 = r0[ix]
            v10, u1, _, a10 = r0[ixn]
            v11, _, t1, a11 = r1[ixn]
            v01, _, _, a01 = r1[ix]
            u1_eff = 1.0 if ixn == 0 else u1
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                f.smooth = True
                uvs = [(u0 * uv_sx, t0 * uv_sy), (u1_eff * uv_sx, t0 * uv_sy),
                       (u1_eff * uv_sx, t1 * uv_sy), (u0 * uv_sx, t1 * uv_sy)]
                aos = [a00, a10, a11, a01]
                for lp, uv, ao in zip(f.loops, uvs, aos):
                    lp[uv_layer].uv = uv
                    c = max(0.18, min(1.08, ao))
                    lp[col_layer] = (c, c * 0.99, min(1.0, c * 1.01), 1.0)
            except ValueError:
                pass

    if cap_bot:
        pts = [p[0] for p in reversed(grid[0])]
        cx = sum(v.co.x for v in pts) / len(pts)
        cy = sum(v.co.y for v in pts) / len(pts)
        cz = sum(v.co.z for v in pts) / len(pts)
        vc = bm.verts.new((cx, cy, cz))
        for i in range(len(pts)):
            try:
                f = bm.faces.new((pts[i], pts[(i + 1) % len(pts)], vc))
                f.smooth = True
                for lp in f.loops:
                    lp[col_layer] = (0.5, 0.5, 0.52, 1.0)
            except ValueError:
                pass
    if cap_top:
        pts = [p[0] for p in grid[-1]]
        cx = sum(v.co.x for v in pts) / len(pts)
        cy = sum(v.co.y for v in pts) / len(pts)
        cz = sum(v.co.z for v in pts) / len(pts)
        vc = bm.verts.new((cx, cy, cz))
        for i in range(len(pts)):
            try:
                f = bm.faces.new((pts[i], pts[(i + 1) % len(pts)], vc))
                f.smooth = True
                for lp in f.loops:
                    lp[col_layer] = (0.88, 0.88, 0.89, 1.0)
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
    set_smooth(obj)
    return obj


def build_sculpted_relief_shell(
    name, mask_file, height_file, mat, back_mat,
    width=14.0, height=14.0, depth=4.2, wrap_angle=1.18,
    back_thickness=3.2, res=116, mask_thresh=0.42, bottom_taper=False
):
    """
    Create a true SOLID 3D watertight curved relief sculpture from an orthographic
    museum-lit ZBrush heightmap + silhouette mask!
    Faces -Y (front toward approaching river boats), wrapped cylindrically/spherically
    around +Z axis so side, 3/4, low-angle upward, and rear views read as authentic thick stone!
    """
    mask_arr = load_img_array(mask_file)[:, :, 0]
    h_arr = load_img_array(height_file)[:, :, 0]
    mh, mw = mask_arr.shape

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    col_layer = bm.loops.layers.color.new("Col")

    front_grid = [[None] * (res + 1) for _ in range(res + 1)]
    back_grid = [[None] * (res + 1) for _ in range(res + 1)]
    uv_grid = [[(0.0, 0.0)] * (res + 1) for _ in range(res + 1)]
    active = np.zeros((res + 1, res + 1), dtype=bool)

    rad_x = width * 0.5 / max(0.18, math.sin(wrap_angle * 0.5)) if wrap_angle > 0.08 else 999.0

    for iy in range(res + 1):
        vf = iy / res  # 0 top -> 1 bottom
        py = int(min(mh - 1, round(vf * (mh - 1))))
        z_local = (0.5 - vf) * height  # +height/2 top .. -height/2 bottom
        # Subtle cranial dome pitch curvature (top tilts back slightly)
        dome_back = ((vf - 0.52) ** 2) * (depth * 0.72)

        for ix in range(res + 1):
            uf = ix / res  # 0 left (-X) -> 1 right (+X)
            px = int(min(mw - 1, round(uf * (mw - 1))))
            m = float(mask_arr[py, px])
            hv = float(h_arr[py, px])
            uv_grid[iy][ix] = (uf, 1.0 - vf)  # Blender UV v=1 top

            if m >= mask_thresh:
                active[iy, ix] = True
                sx = (uf - 0.5) * 2.0  # -1..+1
                edge_soft = min(1.0, (m - mask_thresh) / 0.25)
                disp = hv * depth * (0.25 + 0.75 * edge_soft)
                if bottom_taper and vf > 0.78:
                    disp *= 1.0 - ((vf - 0.78) / 0.22) * 0.35

                if wrap_angle > 0.08:
                    ang = sx * (wrap_angle * 0.5)
                    # Center (ang=0) projects forward toward -Y
                    x = math.sin(ang) * (rad_x + disp * 0.38)
                    y_curve = (1.0 - math.cos(ang)) * rad_x * 0.85
                    y_front = -(disp) + y_curve + dome_back
                    y_back = y_curve + dome_back + back_thickness * (0.35 + 0.65 * edge_soft)
                else:
                    x = sx * (width * 0.5)
                    y_front = -disp + dome_back * 0.25
                    y_back = back_thickness * (0.38 + 0.62 * math.sqrt(max(0.0, hv))) + dome_back * 0.25

                front_grid[iy][ix] = bm.verts.new((x, y_front, z_local))
                back_grid[iy][ix] = bm.verts.new((x, y_back, z_local))

    cell_used = np.zeros((res, res), dtype=bool)
    for iy in range(res):
        for ix in range(res):
            if active[iy, ix] and active[iy, ix + 1] and active[iy + 1, ix + 1] and active[iy + 1, ix]:
                cell_used[iy, ix] = True
                # Front carved face (material index 0 -> relief PBR texture!)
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

                # Back solid stone face (material index 1 -> matching weathered limestone!)
                fb = bm.faces.new((
                    back_grid[iy][ix],
                    back_grid[iy][ix + 1],
                    back_grid[iy + 1][ix + 1],
                    back_grid[iy + 1][ix],
                ))
                fb.smooth = True
                fb.material_index = 1
                for lp, uv in zip(fb.loops, uvs):
                    lp[uv_layer].uv = (uv[0] * 1.6, uv[1] * 1.6)
                    lp[col_layer] = (0.76, 0.76, 0.78, 1.0)

    # Stitch thick solid carved stone side rims around every silhouette boundary edge!
    def stitch(f0, f1, b1, b0):
        try:
            fs = bm.faces.new((f0, f1, b1, b0))
            fs.smooth = True
            fs.material_index = 1
            for lp in fs.loops:
                lp[uv_layer].uv = (0.5, 0.5)
                lp[col_layer] = (0.74, 0.74, 0.76, 1.0)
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

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.data.materials.append(back_mat)
    set_smooth(obj)
    return obj


def build_voronoi_crag(name, rx, ry, rz, seed=1, subdivs=4, mat=None, spire=False, moss_top=True):
    """
    True angular jagged Fiordland granite/slate crag sculpted via multi-plane Voronoi
    fracture cleavage & tilted sedimentary rock strata (ZERO smooth rounded cones!).
    """
    bm = bmesh.new()
    if spire:
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=48, radius1=1.0, radius2=0.04, depth=1.0)
        for v in bm.verts:
            v.co.z += 0.5
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=4, use_grid_fill=True)
    else:
        bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)

    rng = np.random.default_rng(seed * 997 + 13)
    # Generate 28 Voronoi fracture cell centers for crisp sharp tectonic rock planes
    cell_pts = rng.uniform(-1.35, 1.35, size=(28, 3))

    uv_layer = bm.loops.layers.uv.new("UVMap")
    col_layer = bm.loops.layers.color.new("Col")

    for v in bm.verts:
        p = np.array([v.co.x, v.co.y, v.co.z], dtype=np.float64)
        # Voronoi F2 - F1 gives razor-sharp angular rock ridge cleavage facets!
        dists = np.linalg.norm(cell_pts - p, axis=1)
        dists.sort()
        edge_f = min(1.0, (dists[1] - dists[0]) * 1.45)
        facet = 0.72 + 0.42 * (edge_f ** 0.75)

        n1 = float(fbm2(p[0] * 2.4 + seed * 3.1, p[2] * 2.2 + p[1] * 2.0))
        n2 = float(fbm2(p[1] * 5.2 - seed, p[0] * 4.8 + p[2] * 5.5))
        # Tilted sedimentary slate step strata (New Zealand Kawarau / Anduin cliff look!)
        strata_coord = p[2] * 7.5 + p[0] * 1.8 + n1 * 1.4
        strata = (math.sin(strata_coord * math.pi) * 0.055) + ((strata_coord - math.floor(strata_coord)) - 0.5) * 0.045

        if spire:
            z01 = max(0.0, min(1.0, p[2]))
            # Smooth flaring broad island skirt beneath waterline, razor jagged twin-ridge crown!
            skirt = 1.0 + max(0.0, 1.0 - z01 * 3.4) ** 2.0 * 0.55
            jitter_env = min(1.0, z01 / 0.14) * (1.0 - max(0.0, (z01 - 0.88) / 0.12) * 0.5)
            rad_mod = skirt * (0.78 + (facet - 0.72) * 0.92 * jitter_env + (n1 - 0.5) * 0.34 * jitter_env + strata * 0.5)
            # Twin dramatic jagged spire shoulder (authentic Tol Brandir silhouette!)
            ridge_skew = 0.18 * math.sin(z01 * math.pi)
            v.co.x = (p[0] * rad_mod + ridge_skew) * rx
            v.co.y = (p[1] * rad_mod) * ry
            v.co.z = (z01 * (0.94 + n1 * 0.16) - 0.06) * rz
        else:
            base_widen = 1.0 + max(0.0, -p[2]) * 0.55
            top_taper = 1.0 - max(0.0, p[2]) * 0.24
            scale = (facet + (n1 - 0.5) * 0.36 + (n2 - 0.5) * 0.12 + strata)
            v.co.x = p[0] * rx * scale * base_widen * top_taper
            v.co.y = p[1] * ry * scale * base_widen * top_taper
            v.co.z = p[2] * rz * (0.88 + n1 * 0.22 + strata * 0.35)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Box/triplanar-like UV + geological ochre/slate/moss/wetness vertex shading
    for f in bm.faces:
        f.smooth = True
        fn = f.normal
        ax, ay, az = abs(fn.x), abs(fn.y), abs(fn.z)
        for lp in f.loops:
            co = lp.vert.co
            if az > ax and az > ay:
                lp[uv_layer].uv = (co.x * 0.045, co.y * 0.045)
            elif ax > ay:
                lp[uv_layer].uv = (co.y * 0.045, co.z * 0.045)
            else:
                lp[uv_layer].uv = (co.x * 0.045, co.z * 0.045)

            nval = float(fbm2(co.x * 0.08 + seed, co.z * 0.08 + co.y * 0.06))
            # Ochre-quartz sunlit strata mixed with deep cool slate cleavage shadows
            ochre = max(0.0, (nval - 0.46) * 1.4)
            r = 0.58 + nval * 0.36 + ochre * 0.18
            g = 0.55 + nval * 0.30 + ochre * 0.08
            b = 0.54 + nval * 0.24 - ochre * 0.12

            # Rich Fiordland velvet emerald-olive moss on upward-facing ledges
            if moss_top and fn.z > 0.52:
                m = min(1.0, (fn.z - 0.52) / 0.35) * (0.45 + nval * 0.55)
                r = r * (1 - m * 0.65) + 0.18 * (m * 0.65)
                g = g * (1 - m * 0.65) + 0.34 * (m * 0.65)
                b = b * (1 - m * 0.65) + 0.16 * (m * 0.65)

            # High subtle frost/pale granite peak dust on tall spire
            if spire and co.z > rz * 0.72:
                sn = min(1.0, (co.z - rz * 0.72) / (rz * 0.28)) * 0.62
                r = r * (1 - sn) + 0.86 * sn
                g = g * (1 - sn) + 0.88 * sn
                b = b * (1 - sn) + 0.92 * sn

            lp[col_layer] = (max(0.15, min(1.05, r)), max(0.15, min(1.05, g)), max(0.15, min(1.05, b)), 1.0)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def bake_cycles_ao_to_vcol(objects, distance=14.0, samples=16, wet_z_max=None):
    """
    Bake TRUE RAYTRACED CYCLES METAL GPU Ambient Occlusion directly into each mesh's
    'Col' vertex color attribute (multiplied gently with existing sculptural crease AO +
    optional damp mossy waterline gradient!).
    """
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.target = "VERTEX_COLORS"
    scene.render.bake.use_selected_to_active = False

    # Temporarily assign uniform white material with AO distance via world ambient occlusion
    if not scene.world:
        scene.world = bpy.data.worlds.new("BakeWorld")
    scene.world.use_nodes = True
    scene.world.light_settings.distance = distance if hasattr(scene.world, "light_settings") else distance

    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        if obj.type != "MESH" or len(obj.data.polygons) == 0:
            continue
        mesh = obj.data
        # Save prior artistic vertex colors
        if "Col" in mesh.color_attributes:
            old_attr = mesh.color_attributes["Col"]
            old_vals = np.empty(len(old_attr.data) * 4, dtype=np.float32)
            old_attr.data.foreach_get("color", old_vals)
        else:
            old_vals = np.ones(len(mesh.loops) * 4, dtype=np.float32)
            add_vcol_layer(obj, "Col")

        # Create temp target color attribute for Cycles raytraced AO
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
            baked = np.empty(len(ao_attr.data) * 4, dtype=np.float32)
            ao_attr.data.foreach_get("color", baked)
            # Blend Cycles raytraced AO (lifted floor 0.34 so crevices stay rich, never dead black)
            ao_r = 0.34 + 0.66 * np.clip(baked[0::4], 0.0, 1.0)
            merged = old_vals.copy()
            merged[0::4] = np.clip(old_vals[0::4] * ao_r, 0.14, 1.0)
            merged[1::4] = np.clip(old_vals[1::4] * ao_r, 0.14, 1.0)
            merged[2::4] = np.clip(old_vals[2::4] * np.minimum(1.0, ao_r * 1.04), 0.16, 1.0)
            merged[3::4] = 1.0

            # Optional dark damp mossy waterline staining near z <= wet_z_max
            if wet_z_max is not None:
                mat_w = obj.matrix_world
                loop_verts = np.empty(len(mesh.loops), dtype=np.int32)
                mesh.loops.foreach_get("vertex_index", loop_verts)
                v_co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
                mesh.vertices.foreach_get("co", v_co)
                v_co = v_co.reshape((-1, 3))
                # World Z approximation (obj scale/trans)
                wz = v_co[loop_verts, 2] * mat_w[2][2] + mat_w[2][3]
                wet = np.clip(1.0 - (wz + 2.0) / (wet_z_max + 2.0), 0.0, 1.0) ** 1.6
                merged[0::4] *= (1.0 - wet * 0.56)
                merged[1::4] *= (1.0 - wet * 0.46)
                merged[2::4] *= (1.0 - wet * 0.50)

            col_attr = mesh.color_attributes["Col"]
            col_attr.data.foreach_set("color", merged)
            mesh.color_attributes.active_color = col_attr
        except Exception as e:
            log(f"  [warn] AO bake skipped on {obj.name}: {e}")
        finally:
            if "AO_Bake" in mesh.color_attributes:
                mesh.color_attributes.remove(mesh.color_attributes["AO_Bake"])


def export_glb(objects, filename, draco=False):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    if objects:
        bpy.context.view_layer.objects.active = objects[0]
    out_path = os.path.join(OUT_MODELS, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=86,
        export_draco_mesh_compression_enable=draco,
    )
    mb = os.path.getsize(out_path) / (1024 * 1024)
    log(f"Exported {filename} ({mb:.2f} MB)")


# =============================================================================
# 1. BUILD COLOSSAL ARGONATH KING STATUE (Normalized height ~100u -> scaled to 185m in Three.js!)
# =============================================================================
def build_argonath_king(is_east=False):
    label = "Isildur" if is_east else "Anarion"
    log(f"Sculpting {label} (Blender Z-up, front = -Y, raised LEFT arm = +X)...")

    stone_mat = make_pbr_material(
        f"{label}_Stone", "stone_statue_albedo.png", "stone_statue_normal.png", "stone_statue_roughness.png",
        base_tint=(0.86, 0.84, 0.80), rough_val=0.88, normal_strength=1.45, use_vcol=True
    )
    drapery_mat = make_pbr_material(
        f"{label}_Drapery", "drapery_stone_albedo.png", "drapery_stone_normal.png", "drapery_stone_roughness.png",
        base_tint=(0.87, 0.85, 0.81), rough_val=0.88, normal_strength=1.75, use_vcol=True
    )
    cliff_mat = make_pbr_material(
        f"{label}_Cliff", "cliff_rock_albedo.png", "cliff_rock_normal.png", "cliff_rock_roughness.png",
        base_tint=(0.84, 0.81, 0.77), rough_val=0.93, normal_strength=1.9, use_vcol=True
    )
    rune_mat = make_pbr_material(
        f"{label}_RuneFrieze", "rune_relief_albedo.png", "rune_relief_normal.png", "rune_relief_roughness.png",
        base_tint=(0.86, 0.84, 0.80), rough_val=0.82, normal_strength=1.6, use_vcol=False
    )
    cuirass_mat = make_pbr_material(
        f"{label}_Cuirass", "cuirass_stone_albedo.png", "cuirass_stone_normal.png", "cuirass_stone_roughness.png",
        base_tint=(0.90, 0.88, 0.84), rough_val=0.84, normal_strength=1.8, use_vcol=True
    )
    face_key = "isildur_face_relief" if is_east else "anarion_face_relief"
    face_mat = make_pbr_material(
        f"{label}_FaceRelief", f"{face_key}_albedo.png", f"{face_key}_normal.png", f"{face_key}_roughness.png",
        base_tint=(0.91, 0.89, 0.85), rough_val=0.85, normal_strength=1.95, use_vcol=True
    )
    hand_mat = make_pbr_material(
        f"{label}_HandRelief", "hand_stone_relief_albedo.png", "hand_stone_relief_normal.png", "hand_stone_relief_roughness.png",
        base_tint=(0.91, 0.89, 0.85), rough_val=0.85, normal_strength=1.9, use_vcol=True
    )

    parts = []
    outer = 1.0 if is_east else -1.0

    # --- A. Stepped Monumental Numenorean Octagonal Cliff Plinth (z = -8 .. +11.5) ---
    def eval_plinth(t, th, _u):
        s = math.sin(th)
        c = -math.cos(th)  # theta=0 -> -Y front
        oct_r = 1.0 / math.cos(((th + math.pi / 8) % (math.pi / 4)) - math.pi / 8)
        rad = (12.2 * (1 - t ** 0.72) + 9.2 * (t ** 0.72)) * min(oct_r, 1.09)
        step = 0.85 if (0.76 < t < 0.85) else (0.58 if (0.34 < t < 0.42) else 0.0)
        chip = (float(fbm2(s * 3.1 + (9 if is_east else 2), t * 5.0 + c * 3.1)) - 0.5) * 0.45
        ao = 0.52 + 0.42 * min(1.0, t / 0.6) + step * 0.12
        return (s * (rad + step + chip), c * (rad * 1.08 + step + chip), -8.0 + t * 19.5, ao)

    plinth = build_loft_object(f"{label}_Plinth", 22, 48, eval_plinth, 3.5, 1.8, stone_mat)
    parts.append(plinth)

    # Recessed carved Glowing-Ready Numenorean Rune Frieze Band wrapping around the plinth (z = 4.2 .. 8.8)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=10.05, depth=4.6, end_fill_type="NOTHING", location=(0, 0, 6.6))
    frieze = bpy.context.active_object
    frieze.name = f"{label}_RuneBand"
    frieze.rotation_euler.z = math.pi / 16
    frieze.data.materials.append(rune_mat)
    # Repeat UV twice horizontally around octagonal plinth
    uv = frieze.data.uv_layers.active.data
    for i in range(len(uv)):
        uv[i].uv.x *= 3.0
    set_smooth(frieze)
    add_vcol_layer(frieze, "Col")
    parts.append(frieze)

    # Jagged Voronoi-fractured living gorge rock buttresses fusing the King's back & outer flank straight into the mountain!
    rock_specs = [
        ((outer * 13.8, 3.8, 15.0), (14.5, 15.0, 26.0), 11 if is_east else 3),
        ((outer * 20.5, 6.2, 31.0), (16.5, 16.5, 32.0), 17 if is_east else 7),
        ((outer * 9.0, -3.2, 5.2), (9.5, 9.2, 13.0), 23 if is_east else 13),
        ((outer * 3.5, 10.5, 22.0), (12.0, 10.5, 32.0), 29 if is_east else 19),
    ]
    for idx, (loc, rads, sd) in enumerate(rock_specs):
        rk = build_voronoi_crag(f"{label}_RockButtress_{idx}", rads[0], rads[1], rads[2], seed=sd, subdivs=3, mat=cliff_mat)
        rk.location = loc
        parts.append(rk)

    # --- B. Giant Carved Armored Boots emerging beneath lower robe hem (z = 11.2 .. 14.5) ---
    for side in (-1.0, 1.0):
        def eval_boot(t, th, _u):
            s = math.sin(th)
            c = -math.cos(th)
            r = (2.15 * (1 - t * 0.42)) * math.sin(max(0.05, min(0.98, t)) * math.pi) ** 0.32
            return (side * 2.95 + s * r * 0.92, -3.5 - t * 4.4, 11.6 + max(0.0, c * -0.1) + (math.cos(th) * 0.5 + 0.5) * r * 0.95, 0.72 + t * 0.16)
        boot = build_loft_object(f"{label}_Boot_{int(side)}", 14, 20, eval_boot, 1.0, 1.0, stone_mat)
        parts.append(boot)

    # --- C. Colossal High-Res Heroic Sculpted Draped Robes (z = 11.2 .. 68.5) ---
    fold_n = 26 if is_east else 20
    def eval_robes(t, th, _u):
        s = math.sin(th)     # -1 west (-X), +1 east (+X)
        c = -math.cos(th)    # -1 FRONT (-Y), +1 BACK (+Y)
        front = max(0.0, -c)

        if is_east:
            # Isildur: monumental broad column-like imperial fluted cloak descending heavy to plinth
            rx = (10.4 * (1 - t * 0.16)) + max(0.0, (t - 0.52) / 0.38) * 1.95 - (max(0.0, (t - 0.87) / 0.13) ** 1.55) * 6.4
            ry = (8.2 * (1 - t * 0.16)) + max(0.0, (t - 0.56) / 0.34) * 1.25 - (max(0.0, (t - 0.87) / 0.13) ** 1.55) * 4.1
        else:
            # Anarion: tall heroic armored Gondorian King, sleek waist & sweeping draped cloak
            rx = (9.6 * (1 - t * 0.22)) + max(0.0, (t - 0.54) / 0.36) * 2.35 - (max(0.0, (t - 0.87) / 0.13) ** 1.55) * 5.8
            ry = (7.6 * (1 - t * 0.20)) + max(0.0, (t - 0.58) / 0.32) * 1.15 - (max(0.0, (t - 0.87) / 0.13) ** 1.55) * 3.7

        # Organic asymmetric primary + secondary vertical stone cloth pleats
        skew = math.sin(t * 2.4) * 0.14 if is_east else max(0.0, t - 0.50) * 0.42
        f1 = math.sin(th * fold_n + skew * 3.0)
        f2 = math.cos(th * (fold_n * 0.5) - 0.8 + t * 1.4)
        f3 = math.sin(th * 7.0 + 0.5) * 0.45  # Broad classical contrapposto drape swells!
        fold_wave = f1 * 0.46 + f2 * 0.34 + f3 * 0.28

        # Smooth front chest recess on Anarion so the carved White Tree cuirass plate seats cleanly
        armor_smooth = 1.0
        if not is_east and front > 0.38 and 0.48 < t < 0.87 and -0.66 < s < 0.38:
            mx = max(0.0, 1.0 - max(0.0, abs(s + 0.12) - 0.10) / 0.38)
            my = min(1.0, (t - 0.48) / 0.08) * min(1.0, (0.87 - t) / 0.08)
            armor_smooth = 1.0 - mx * my * 0.90

        env = 0.22 + 0.78 * math.sin(t * math.pi * 0.90 + 0.08)
        dr = fold_wave * (1.28 if is_east else 1.08) * armor_smooth * env

        # Living rock flared hem weathering into pedestal
        hem_flare = (max(0.0, 1.0 - t / 0.14) ** 1.5) * (1.05 + float(fbm2(s * 3.0, c * 3.0)) * 1.1)
        chisel = (float(fbm2(s * 6.0 + t * 4.0, c * 6.0)) - 0.5) * 0.18
        ao = 0.80 + fold_wave * 0.24 * armor_smooth + min(1.0, t / 0.25) * 0.10

        sx = math.copysign(abs(s) ** 0.88, s)
        cy = math.copysign(abs(c) ** 0.90, c)
        return (sx * (rx + dr + hem_flare + chisel), cy * (ry + dr * 0.88 + hem_flare * 0.8), 11.2 + t * 57.5, ao)

    robes = build_loft_object(f"{label}_Robes", 64, 96, eval_robes, 3.6, 2.8, drapery_mat)
    parts.append(robes)

    # --- D. Sloped Layered Royal Mantle / Cloak Shoulders (smooth, regal, zero sphere knobs!) ---
    def eval_mantle(t, th, _u):
        s = math.sin(th)
        c = -math.cos(th)
        wide = 11.2 if is_east else 10.2
        rx = wide * (1 - t ** 0.85) + 4.2 * (t ** 0.85)
        ry = (8.4 if is_east else 7.6) * (1 - t ** 0.85) + 3.9 * (t ** 0.85)
        pleat = math.sin(th * 18) * 0.42 * (1 - t * 0.65) + math.cos(th * 9 + 0.4) * 0.22
        drop = (1 - t) * abs(s) * -2.2
        ao = 0.82 + pleat * 0.40 + t * 0.12
        return (s * (rx + pleat), c * (ry + pleat * 0.72) + 0.25, 60.5 + t * 8.2 + drop, ao)

    mantle = build_loft_object(f"{label}_Mantle", 22, 56, eval_mantle, 3.0, 1.0, drapery_mat)
    parts.append(mantle)

    # Anarion's carved WHITE TREE OF GONDOR breastplate cuirass + beveled belt + dramatic cliff-side sweeping cloak!
    if not is_east:
        # Curved front breastplate sculpted into tapered shield/cuirass silhouette (blends seamlessly into robes!)
        bm_c = bmesh.new()
        uv_c = bm_c.loops.layers.uv.new("UVMap")
        col_c = bm_c.loops.layers.color.new("Col")
        cg_r, cg_s = 24, 24
        cgrid = []
        for iy in range(cg_r + 1):
            vf = iy / cg_r  # 0 waist bottom .. 1 collar top
            # Classic heroic Gondorian breastplate taper (narrower waist, wider chest, softened shoulders)
            width_env = 0.76 + 0.28 * math.sin(vf * math.pi * 0.85 + 0.15)
            row = []
            for ix in range(cg_s + 1):
                uf = ix / cg_s
                sx = (uf - 0.5) * 2.0  # -1..+1
                ang = sx * 0.58 * width_env
                # Tuck outer side edges softly back inside the surrounding vertical cloak folds!
                edge_tuck = (sx ** 4) * 1.15 + ((vf - 0.5) * 2.0) ** 4 * 0.45
                rad = 7.45 + math.sin(vf * math.pi) * 0.92 - edge_tuck
                x = -0.55 + math.sin(ang) * rad * 1.05
                y = -math.cos(ang) * rad * 0.94 - 0.45
                z = 40.6 + vf * 19.4
                ao_c = 0.96 - (sx ** 4) * 0.22 - (1.0 - math.sin(vf * math.pi)) * 0.08
                row.append((bm_c.verts.new((x, y, z)), uf, vf, ao_c))
            cgrid.append(row)
        for iy in range(cg_r):
            for ix in range(cg_s):
                v00, u0, t0, a00 = cgrid[iy][ix]
                v10, u1, _, a10 = cgrid[iy][ix + 1]
                v11, _, t1, a11 = cgrid[iy + 1][ix + 1]
                v01, _, _, a01 = cgrid[iy + 1][ix]
                f = bm_c.faces.new((v00, v10, v11, v01))
                f.smooth = True
                for lp, uv, aa in zip(f.loops, [(u0, t0), (u1, t0), (u1, t1), (u0, t1)], [a00, a10, a11, a01]):
                    lp[uv_c].uv = uv
                    lp[col_c] = (aa, aa * 0.99, aa * 0.98, 1.0)
        bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
        cmesh = bpy.data.meshes.new("Anarion_Cuirass")
        bm_c.to_mesh(cmesh)
        bm_c.free()
        cuirass = bpy.data.objects.new("Anarion_Cuirass", cmesh)
        bpy.context.collection.objects.link(cuirass)
        cuirass.data.materials.append(cuirass_mat)
        mod_sol = cuirass.modifiers.new("Sol", "SOLIDIFY")
        mod_sol.thickness = 1.25
        mod_sol.offset = 1.0
        bpy.context.view_layer.objects.active = cuirass
        bpy.ops.object.modifier_apply(modifier="Sol")
        set_smooth(cuirass)
        parts.append(cuirass)

        # Heavy beveled royal belt + octagonal Gondor clasp
        def eval_belt(t, th, _u):
            s = math.sin(th)
            c = -math.cos(th)
            bev = math.sin(t * math.pi)
            return (s * (8.0 + bev * 0.52), c * (6.7 + bev * 0.52) - 0.15, 38.6 + t * 2.8, 0.72 + bev * 0.28)
        parts.append(build_loft_object("Anarion_Belt", 10, 44, eval_belt, 3.0, 0.5, stone_mat))

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.75, -7.25, 40.0))
        clasp = bpy.context.active_object
        clasp.name = "Anarion_Clasp"
        clasp.scale = (2.8, 1.15, 3.35)
        bpy.ops.object.transform_apply(scale=True)
        bv = clasp.modifiers.new("Bevel", "BEVEL")
        bv.width = 0.26
        bv.segments = 3
        bpy.ops.object.modifier_apply(modifier="Bevel")
        clasp.data.materials.append(stone_mat)
        add_vcol_layer(clasp, "Col", (0.98, 0.96, 0.93, 1.0))
        set_smooth(clasp)
        parts.append(clasp)

        # Sweeping monumental outer cloak drape cascading straight onto the west sunlit cliff shoulder!
        def eval_drape(t, th, _u):
            s = math.sin(th)
            c = -math.cos(th)
            env = math.sin(max(0.02, min(0.98, t)) * math.pi * 0.90 + 0.06)
            f = math.sin(th * 11 + t * 2.4) * 0.65
            r = (7.4 * (1 - t) + 3.4 * t) * env
            return (-7.6 - (1 - t) * 4.4 + s * (r + f), 0.3 + c * (r * 0.92 + f * 0.7), 13.0 + t * 50.5, 0.74 + f * 0.35)
        parts.append(build_loft_object("Anarion_OuterCloak", 34, 38, eval_drape, 2.2, 2.6, drapery_mat))

    # --- E. Colossal Raised LEFT Arm (+X on BOTH Kings!) + Heavy Winged Cloth Sleeve ---
    arm_x = 9.65 if is_east else 8.55
    def eval_forearm(t, th, _u):
        s = math.sin(th)
        c = -math.cos(th)
        # Taper cleanly right into the sculpted gauntlet wrist cuff (z = 84.8) with zero blunt step!
        rx = 3.95 * (1 - t ** 0.72) + 2.05 * (t ** 0.72)
        ry = 3.70 * (1 - t ** 0.72) + 1.55 * (t ** 0.72)
        crease = math.sin(th * 10 - t * 3.0) * 0.28 * (1 - t * 0.75)
        lean_x = t * (0.65 if is_east else 0.25)
        return (arm_x + lean_x + s * (rx + crease), -1.35 - t * 0.65 + c * (ry + crease * 0.8), 63.2 + t * 21.8, 0.84 + crease * 0.55 + t * 0.10)
    parts.append(build_loft_object(f"{label}_LeftForearm", 28, 32, eval_forearm, 1.8, 2.0, drapery_mat))

    # Cascading vertical winged mantle sleeve smoothly tapering at top into forearm (zero flat shelf!)
    def eval_sleeve(t, th, _u):
        s = math.sin(th)
        c = -math.cos(th)
        top_taper = 1.0 - max(0.0, (t - 0.78) / 0.22) ** 1.4 * 0.72
        w = (1.8 + 2.75 * math.sin(t * math.pi * 0.82 + 0.10)) * top_taper
        d = (2.7 + 1.85 * math.sin(t * math.pi * 0.78 + 0.18)) * top_taper
        flute = math.sin(th * 14) * 0.65 * (0.25 + 0.75 * math.sin(t * math.pi)) * top_taper
        sx_off = -3.4 * (1 - t ** 0.75) - 0.20
        sy_off = 0.65 * (1 - t) - 0.75
        return (arm_x + sx_off + s * (w + flute), sy_off + c * (d + flute * 0.75), 29.0 + t * 48.0, 0.76 + flute * 0.42 + t * 0.12)
    parts.append(build_loft_object(f"{label}_LeftSleeve", 36, 40, eval_sleeve, 2.0, 3.0, drapery_mat))

    # --- F. ZBRUSH-GRADE 3D SCULPTED RAISED LEFT WARNING HAND (reaches z = 100.8!) ---
    hand_obj = build_sculpted_relief_shell(
        f"{label}_RaisedHand",
        "hand_stone_relief_mask.png",
        "hand_stone_relief_height.png",
        hand_mat, stone_mat,
        width=14.6, height=18.2, depth=2.35, wrap_angle=0.04,
        back_thickness=2.2, res=88, mask_thresh=0.45
    )
    hand_obj.location = (arm_x + (0.65 if is_east else 0.25), -1.85, 92.2)
    hand_obj.rotation_euler = Euler((0.02, 0.0, -0.04 if is_east else 0.04), "XYZ")
    parts.append(hand_obj)

    # --- G. Right Arm (-X): Isildur clasps colossal Narsil-style Greatsword upright! ---
    if is_east:
        def eval_uarm(t, th, _u):
            s, c = math.sin(th), -math.cos(th)
            r = 3.15 * (1 - t * 0.18) + math.sin(th * 8) * 0.22
            return (-8.8 + t * 0.9 + s * r, -1.6 - t * 2.6 + c * r, 63.0 - t * 11.2, 0.78 + t * 0.08)
        parts.append(build_loft_object("Isildur_RightUpperArm", 16, 24, eval_uarm, 1.4, 1.4, drapery_mat))

        def eval_rfore(t, th, _u):
            s, c = math.sin(th), -math.cos(th)
            r = 2.65 * (1 - t * 0.15)
            return (-8.0 + t * 7.2, -4.4 - t * 3.8 + c * r, 52.8 + t * 1.4 + s * r, 0.85 + s * 0.12)
        parts.append(build_loft_object("Isildur_RightForearm", 16, 22, eval_rfore, 1.2, 1.2, drapery_mat))

        # Carved beveled armored gauntlet fist & 4 sculpted stone knuckle bars clasping hilt
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.8, -8.35, 54.4))
        fist = bpy.context.active_object
        fist.name = "Isildur_Fist"
        fist.scale = (3.6, 3.2, 4.0)
        bpy.ops.object.transform_apply(scale=True)
        bv = fist.modifiers.new("Bv", "BEVEL"); bv.width = 0.45; bv.segments = 3
        bpy.ops.object.modifier_apply(modifier="Bv")
        fist.data.materials.append(stone_mat)
        add_vcol_layer(fist, "Col", (0.94, 0.93, 0.91, 1.0))
        set_smooth(fist)
        parts.append(fist)

        for k in range(4):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.45, depth=2.6, location=(-0.75, -9.85, 52.9 + k * 0.95))
            kn = bpy.context.active_object
            kn.name = f"Isildur_Knuckle_{k}"
            kn.rotation_euler.y = math.pi / 2
            kn.data.materials.append(stone_mat)
            add_vcol_layer(kn, "Col", (0.98, 0.97, 0.94, 1.0))
            set_smooth(kn)
            parts.append(kn)

        # Towering beveled Gondorian Greatsword (z = 16.0 .. 62.5!)
        def eval_blade(t, th, _u):
            s, c = math.sin(th), -math.cos(th)
            tip = min(1.0, t / 0.16)
            w = (0.18 + 2.15 * (t ** 0.34)) * (0.08 + 0.92 * tip)
            fuller = -0.24 * math.exp(-((s / 0.22) ** 2)) if t > 0.22 else 0.0
            d = (0.86 * (1.0 - abs(s) * 0.86) + fuller) * (0.2 + 0.8 * tip)
            ao = 0.56 if fuller < -0.05 else 0.95 + abs(s) * 0.06
            return (-0.8 + s * w, -8.55 + math.copysign(abs(c) * d, c), 15.5 + t * 35.5, ao)
        parts.append(build_loft_object("Isildur_SwordBlade", 32, 16, eval_blade, 0.8, 3.4, stone_mat))

        # Ribbed two-handed hilt grip
        def eval_grip(t, th, _u):
            rib = math.sin(t * math.pi * 12) * 0.08
            r = 0.84 + rib
            return (-0.8 + math.sin(th) * r * 1.12, -8.45 - math.cos(th) * r * 0.86, 51.0 + t * 7.8, 0.78 + rib * 2.0)
        parts.append(build_loft_object("Isildur_SwordGrip", 16, 18, eval_grip, 0.8, 1.4, stone_mat))

        # Sweeping arched flared crossguard quillons
        def eval_guard(t, th, _u):
            sx = (t - 0.5) * 2.0  # -1..+1
            arch_z = 51.2 - (sx ** 2) * 1.45
            flare = 0.78 + (abs(sx) ** 2) * 0.35 + (1 - abs(sx)) * 0.42
            return (-0.8 + sx * 5.8, -8.55 - math.cos(th) * flare * 0.68, arch_z + math.sin(th) * flare * 0.78, 0.94 - abs(sx) * 0.08)
        parts.append(build_loft_object("Isildur_SwordGuard", 24, 14, eval_guard, 1.8, 0.6, stone_mat))

        # Sculpted octagonal teardrop Narsil pommel
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.58, location=(-0.8, -8.45, 59.8))
        pom = bpy.context.active_object
        pom.name = "Isildur_SwordPommel"
        pom.scale = (0.95, 0.68, 1.38)
        bpy.ops.object.transform_apply(scale=True)
        pom.data.materials.append(stone_mat)
        add_vcol_layer(pom, "Col", (0.98, 0.96, 0.93, 1.0))
        set_smooth(pom)
        parts.append(pom)
    else:
        # Anarion's heavy draped right arm merged along outer west mantle
        def eval_rarm(t, th, _u):
            s, c = math.sin(th), -math.cos(th)
            r = 2.85 * (1 - t * 0.22) + math.sin(th * 8) * 0.25
            return (-7.65 - t * 1.1 + s * r, -1.2 + t * 0.4 + c * r, 62.5 - t * 18.0, 0.76 + s * 0.1)
        parts.append(build_loft_object("Anarion_RightArm", 18, 22, eval_rarm, 1.4, 2.0, drapery_mat))

    # --- H. SOLID 3D SCULPTED CRANIUM/HELM BACK + ZBRUSH-GRADE PROJECTED FACE, WINGS & BRAIDED BEARD! ---
    # Recessed solid stone rear cranium & conical helm dome (y = -1.2 .. +5.4 so front ZBrush bust projects cleanly proud!)
    def eval_cranium(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        if t < 0.22:
            k = t / 0.22
            rx, ry = 4.25 - k * 0.55, 3.85 - k * 0.35
        else:
            k = (t - 0.22) / 0.78
            taper = max(0.02, 1.0 - (k ** 1.48)) ** 0.62
            rx, ry = 3.95 * taper, 3.95 * taper
        ao = 0.66 + t * 0.24
        return (s * rx, 1.85 + c * ry, 65.2 + t * (21.0 if is_east else 18.8), ao)
    parts.append(build_loft_object(f"{label}_HelmCore", 26, 36, eval_cranium, 2.0, 1.6, stone_mat))

    # Rear hooded helm apron curving smoothly down onto back mantle
    def eval_apron(t, th, _u):
        s, c = math.sin(th), -math.cos(th)
        rx = 4.65 * (1 - t * 0.18)
        ry = 4.25 * (1 - t * 0.18)
        return (s * rx, 2.25 + abs(c) * ry * 0.65, 65.2 + t * 11.2, 0.66 + t * 0.18)
    parts.append(build_loft_object(f"{label}_HelmApron", 14, 24, eval_apron, 1.4, 1.0, stone_mat))

    # FRONT HERO 3D DISPLACED ZBRUSH FACE + WINGED/PEAKED HELM + BRAIDED BEARD RELIEF!
    if is_east:
        face_shell = build_sculpted_relief_shell(
            "Isildur_FaceBust",
            "isildur_face_relief_mask.png",
            "isildur_face_relief_height.png",
            face_mat, stone_mat,
            width=18.2, height=25.4, depth=5.4, wrap_angle=1.12,
            back_thickness=4.8, res=96, mask_thresh=0.42, bottom_taper=True
        )
        face_shell.location = (0.0, -2.55, 75.8)
    else:
        face_shell = build_sculpted_relief_shell(
            "Anarion_FaceBust",
            "anarion_face_relief_mask.png",
            "anarion_face_relief_height.png",
            face_mat, stone_mat,
            width=17.4, height=20.8, depth=5.0, wrap_angle=1.08,
            back_thickness=4.2, res=96, mask_thresh=0.45, bottom_taper=False
        )
        face_shell.location = (0.0, -2.65, 76.8)
    face_shell.rotation_euler = Euler((0.05, 0.0, 0.0), "XYZ")
    parts.append(face_shell)

    # Bake every object's transform into local mesh geometry around statue origin (0, 0, 0) BEFORE AO & GLB export!
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for p in parts:
        p.data.name = p.name

    # Bake TRUE RAYTRACED CYCLES METAL GPU Ambient Occlusion + wet waterline gradient into robes/plinth/crags!
    # Keep FaceBust & RaisedHand rich & crisp (gentle AO only via their already museum-lit ZBrush depth!)
    ao_targets = [
        p for p in parts
        if not p.name.endswith("_RuneBand")
        and not p.name.endswith("_FaceBust")
        and not p.name.endswith("_RaisedHand")
    ]
    log(f"Baking Cycles Metal GPU raytraced AO onto {len(ao_targets)} {label} meshes...")
    t0 = time.time()
    bake_cycles_ao_to_vcol(ao_targets, distance=18.0, samples=14, wet_z_max=10.5)
    log(f"  AO bake finished in {time.time() - t0:.1f}s")

    export_glb(parts, f"{label.lower()}.glb")
    return parts


# =============================================================================
# 2. BUILD EXQUISITE LOTHLORIEN ELVEN SWAN-SKIFF (elven_boat.glb)
# =============================================================================
def build_elven_boat():
    log("Sculpting Lothlorien Elven Swan-Skiff in Blender...")
    wood_mat = make_pbr_material(
        "ElvenWood_Hull", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png",
        base_tint=(0.76, 0.62, 0.46), rough_val=0.52, metallic=0.05, normal_strength=1.45, use_vcol=True
    )
    dark_wood = make_pbr_material(
        "ElvenWood_Trim", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png",
        base_tint=(0.48, 0.36, 0.25), rough_val=0.58, metallic=0.06, normal_strength=1.3, use_vcol=True
    )
    silver_mat = make_pbr_material(
        "ElvenSilver", None, None, None,
        base_tint=(0.82, 0.80, 0.76), rough_val=0.28, metallic=0.86, use_vcol=False
    )
    brass_mat = make_pbr_material(
        "ElvenBrass", None, None, None,
        base_tint=(0.84, 0.68, 0.36), rough_val=0.34, metallic=0.84, use_vcol=False
    )
    lantern_mat = make_pbr_material(
        "ElvenLanternGlass", None, None, None,
        base_tint=(1.0, 0.88, 0.58), rough_val=0.18, metallic=0.0, use_vcol=False,
        emissive_color=(1.0, 0.82, 0.46), emissive_strength=3.5
    )
    cloak_mat = make_pbr_material(
        "LorienCloak", "drapery_stone_albedo.png", "drapery_stone_normal.png", None,
        base_tint=(0.24, 0.31, 0.27), rough_val=0.92, metallic=0.0, normal_strength=0.65, use_vcol=True
    )
    rope_mat = make_pbr_material(
        "HempRope", None, None, None,
        base_tint=(0.64, 0.53, 0.36), rough_val=0.94, metallic=0.0, use_vcol=False
    )

    # Note: In Blender Z-up, bow points toward +Y so glTF export_yup maps bow -> -Z (Three.js forward!)
    # Check: Blender (x, y, z) -> glTF (x, z, -y). So Blender +Y -> glTF -Z!
    parts = []
    length = 7.6
    max_beam = 1.28

    # Smooth lofted double-walled solidified hull
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")
    st, cs = 42, 22
    hgrid = []
    for iy in range(st + 1):
        t = iy / st  # 0 stern (-Y) .. 1 bow (+Y -> Three -Z)
        y = (t - 0.5) * length
        beam = max(0.015, max_beam * (math.sin(t * math.pi) ** 0.72) * (0.96 + 0.04 * (1 - t)))
        dmid = abs(t - 0.5) * 2.0
        lift = 0.62 if t > 0.5 else 0.46
        gun_z = 0.38 + (dmid ** 2.35) * lift
        keel_z = -0.34 + (dmid ** 2.8) * (lift * 0.90 + 0.22)
        row = []
        for ix in range(cs + 1):
            s = (ix / cs) * 2.0 - 1.0
            abs_s = abs(s)
            # Subtle clinker plank lap steps!
            lap = math.sin(abs_s * math.pi * 6.0) * 0.014 * math.sin(t * math.pi)
            x = s * beam * (0.78 + 0.22 * (abs_s ** 0.45)) + math.copysign(lap, s)
            z = keel_z + (gun_z - keel_z) * (abs_s ** 1.48)
            row.append((bm.verts.new((x, y, z)), t, s * 0.5 + 0.5))
        hgrid.append(row)
    for iy in range(st):
        for ix in range(cs):
            v00, t0, u0 = hgrid[iy][ix]
            v10, _, u1 = hgrid[iy][ix + 1]
            v11, t1, _ = hgrid[iy + 1][ix + 1]
            v01, _, _ = hgrid[iy + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for lp, uv in zip(f.loops, [(t0 * 2.6, u0 * 1.6), (t0 * 2.6, u1 * 1.6), (t1 * 2.6, u1 * 1.6), (t1 * 2.6, u0 * 1.6)]):
                lp[uv_l].uv = uv
                lp[col_l] = (1.0, 1.0, 1.0, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    hm = bpy.data.meshes.new("Hull")
    bm.to_mesh(hm); bm.free()
    hull = bpy.data.objects.new("Hull", hm)
    bpy.context.collection.objects.link(hull)
    hull.data.materials.append(wood_mat)
    sol = hull.modifiers.new("Sol", "SOLIDIFY")
    sol.thickness = 0.065
    sol.offset = 0.0
    bpy.context.view_layer.objects.active = hull
    bpy.ops.object.modifier_apply(modifier="Sol")
    set_smooth(hull)
    parts.append(hull)

    # Sweeping gunwale trim rails + silver inlay beading along both edges
    for side in (-1.0, 1.0):
        curve_data = bpy.data.curves.new(f"Rail_{side}", type="CURVE")
        curve_data.dimensions = "3D"
        curve_data.bevel_depth = 0.062
        curve_data.bevel_resolution = 4
        sp = curve_data.splines.new("POLY")
        n_pts = 28
        sp.points.add(n_pts - 1)
        for i in range(n_pts):
            t = i / (n_pts - 1)
            y = (t - 0.5) * length
            beam = max(0.02, max_beam * (math.sin(t * math.pi) ** 0.72))
            dmid = abs(t - 0.5) * 2.0
            lift = 0.62 if t > 0.5 else 0.46
            z = 0.39 + (dmid ** 2.35) * lift
            sp.points[i].co = (side * beam, y, z, 1.0)
        ro = bpy.data.objects.new(f"Rail_{int(side)}", curve_data)
        bpy.context.collection.objects.link(ro)
        bpy.ops.object.select_all(action="DESELECT"); ro.select_set(True)
        bpy.context.view_layer.objects.active = ro
        bpy.ops.object.convert(target="MESH")
        ro.data.materials.append(dark_wood)
        add_vcol_layer(ro, "Col")
        set_smooth(ro)
        parts.append(ro)

        # Delicate flush silver filigree bow wing trim hugging tight along the outer curved gunwale!
        wing_c = bpy.data.curves.new(f"SwanWing_{side}", type="CURVE")
        wing_c.dimensions = "3D"
        wing_c.bevel_depth = 0.028
        wing_c.bevel_resolution = 4
        wsp = wing_c.splines.new("POLY")
        wn = 12
        wsp.points.add(wn - 1)
        for i in range(wn):
            t = 0.66 + (i / (wn - 1)) * 0.335
            y = (t - 0.5) * length
            beam = max(0.04, max_beam * (math.sin(t * math.pi) ** 0.72)) + 0.025
            dmid = abs(t - 0.5) * 2.0
            z = 0.44 + (dmid ** 2.35) * 0.62 + math.sin((i / (wn - 1)) * math.pi) * 0.07
            wsp.points[i].co = (side * beam, y, z, 1.0)
        wo = bpy.data.objects.new(f"SwanWing_{int(side)}", wing_c)
        bpy.context.collection.objects.link(wo)
        bpy.ops.object.select_all(action="DESELECT"); wo.select_set(True)
        bpy.context.view_layer.objects.active = wo
        bpy.ops.object.convert(target="MESH")
        wo.data.materials.append(silver_mat)
        set_smooth(wo)
        parts.append(wo)

    # Watertight recessed bottom floor sole + tapered oak floor slats tucked strictly INSIDE hull curvature!
    bm_s = bmesh.new()
    for i in range(32):
        ang = (i / 32) * math.tau
        bm_s.verts.new((math.sin(ang) * 0.66, math.cos(ang) * 2.25, 0.02))
    bm_s.faces.new(bm_s.verts[:])
    sm = bpy.data.meshes.new("Sole"); bm_s.to_mesh(sm); bm_s.free()
    sole = bpy.data.objects.new("Sole", sm)
    bpy.context.collection.objects.link(sole)
    sole.data.materials.append(dark_wood)
    add_vcol_layer(sole, "Col", (0.72, 0.72, 0.72, 1.0))
    parts.append(sole)

    for fy in np.linspace(-1.75, 1.75, 9):
        t = fy / length + 0.5
        w = 1.24 * (math.sin(t * math.pi) ** 1.35)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, float(fy), 0.055 + abs(float(fy)) * 0.01))
        pl = bpy.context.active_object
        pl.scale = (w, 0.34, 0.036)
        bpy.ops.object.transform_apply(scale=True)
        bv = pl.modifiers.new("B", "BEVEL"); bv.width = 0.008; bv.segments = 2
        bpy.ops.object.modifier_apply(modifier="B")
        pl.data.materials.append(wood_mat)
        add_vcol_layer(pl, "Col")
        parts.append(pl)

    for by, bw, bz in [(-1.85, 1.44, 0.32), (-0.68, 2.04, 0.29), (0.68, 2.04, 0.29), (1.85, 1.44, 0.32)]:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, by, bz))
        bn = bpy.context.active_object
        bn.scale = (bw, 0.36, 0.064)
        bpy.ops.object.transform_apply(scale=True)
        bv = bn.modifiers.new("B", "BEVEL"); bv.width = 0.015; bv.segments = 2
        bpy.ops.object.modifier_apply(modifier="B")
        bn.data.materials.append(dark_wood)
        add_vcol_layer(bn, "Col")
        parts.append(bn)

    # Graceful S-curved Lothlorien Swan-Neck Bow Stem (low & elegant, never a thick vertical pole!)
    neck_c = bpy.data.curves.new("SwanNeck", type="CURVE")
    neck_c.dimensions = "3D"
    neck_c.bevel_depth = 0.055
    neck_c.bevel_resolution = 6
    nsp = neck_c.splines.new("BEZIER")
    npts = [
        (0, 3.45, 0.62, 1.35),
        (0, 3.88, 1.06, 1.02),
        (0, 3.74, 1.44, 0.78),
        (0, 4.02, 1.58, 0.56),
        (0, 4.24, 1.49, 0.22),  # Delicate curved swan beak!
    ]
    nsp.bezier_points.add(len(npts) - 1)
    for i, (x, y, z, r) in enumerate(npts):
        bp = nsp.bezier_points[i]
        bp.co = (x, y, z)
        bp.radius = r
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    neck = bpy.data.objects.new("SwanNeck", neck_c)
    bpy.context.collection.objects.link(neck)
    bpy.ops.object.select_all(action="DESELECT"); neck.select_set(True)
    bpy.context.view_layer.objects.active = neck
    bpy.ops.object.convert(target="MESH")
    neck.data.materials.append(wood_mat)
    add_vcol_layer(neck, "Col")
    set_smooth(neck)
    parts.append(neck)

    # Silver filigree collar + ornate hanging octagonal brass & amber prow lantern
    bpy.ops.mesh.primitive_torus_add(major_radius=0.068, minor_radius=0.016, location=(0, 3.82, 1.24))
    col_r = bpy.context.active_object
    col_r.data.materials.append(silver_mat)
    parts.append(col_r)

    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.088, depth=0.22, location=(0, 4.18, 1.24))
    l_glass = bpy.context.active_object
    l_glass.name = "LanternGlass"
    l_glass.data.materials.append(lantern_mat)
    parts.append(l_glass)

    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.13, radius2=0.02, depth=0.11, location=(0, 4.18, 1.39))
    l_cap = bpy.context.active_object
    l_cap.data.materials.append(brass_mat)
    parts.append(l_cap)

    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.11, depth=0.04, location=(0, 4.18, 1.12))
    l_bot = bpy.context.active_object
    l_bot.data.materials.append(brass_mat)
    parts.append(l_bot)

    # Coiled helical hemp rope resting cleanly on the front bow thwart bench (inside hull!)
    for turn in range(3):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.17 - turn * 0.038, minor_radius=0.022, location=(0.24, 1.85, 0.37 + turn * 0.024))
        rp = bpy.context.active_object
        rp.data.materials.append(rope_mat)
        parts.append(rp)

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.19, depth=0.62, location=(-0.22, 1.25, 0.28))
    pack = bpy.context.active_object
    pack.rotation_euler = Euler((0.08, math.pi / 2, 0.32), "XYZ")
    pack.data.materials.append(cloak_mat)
    add_vcol_layer(pack, "Col", (0.85, 0.85, 0.85, 1.0))
    set_smooth(pack)
    parts.append(pack)

    # Sculpted curved stern post tail
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.055, depth=0.88, location=(0, -3.72, 1.02))
    st_p = bpy.context.active_object
    st_p.rotation_euler.x = -0.28
    st_p.data.materials.append(dark_wood)
    add_vcol_layer(st_p, "Col")
    parts.append(st_p)

    # Join static hull components into one clean mesh (keeps distinct multi-materials!)
    hull_objs = [p for p in parts]
    bpy.ops.object.select_all(action="DESELECT")
    for o in hull_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = hull
    bpy.ops.object.join()
    hull.name = "BoatHull"

    # Separate named animated OarLeft (-X) & OarRight (+X) pivoted right at brass oarlocks!
    oar_objs = []
    for side, oname in [(-1.0, "OarLeft"), (1.0, "OarRight")]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.036, depth=3.15, location=(side * 1.15, 0, 0))
        sh = bpy.context.active_object
        sh.rotation_euler.y = math.pi / 2
        bpy.ops.object.transform_apply(rotation=True, scale=True)
        sh.data.materials.append(dark_wood)
        add_vcol_layer(sh, "Col")

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 2.75, 0, 0))
        bl = bpy.context.active_object
        bl.scale = (1.02, 0.24, 0.032)
        bpy.ops.object.transform_apply(scale=True)
        bv = bl.modifiers.new("B", "BEVEL"); bv.width = 0.014; bv.segments = 2
        bpy.ops.object.modifier_apply(modifier="B")
        bl.data.materials.append(wood_mat)
        add_vcol_layer(bl, "Col")

        bpy.ops.object.select_all(action="DESELECT")
        sh.select_set(True); bl.select_set(True)
        bpy.context.view_layer.objects.active = sh
        bpy.ops.object.join()
        sh.name = oname
        sh.data.name = oname
        bpy.context.scene.cursor.location = (0, 0, 0)
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
        sh.location = (side * 1.24, 0.08, 0.46)
        set_smooth(sh)
        oar_objs.append(sh)

    # Single unified flowing hooded Fellowship cloaked traveler (seamless hood-to-shoulder drape!)
    def eval_traveler(t, th, _u):
        s, c = math.sin(th), math.cos(th)
        if t < 0.68:
            k = t / 0.68
            r = 0.48 * (1 - k * 0.42) + math.sin(th * 7 + k * 1.6) * 0.032 * (1 - k * 0.5)
            rx, ry = r * 1.08, r * 0.86
            back_cowl = 0.0
        else:
            k = (t - 0.68) / 0.32
            # Smooth continuous curved pointed elven hood arching forward slightly
            env = math.sin((0.18 + k * 0.82) * math.pi) ** 0.62
            rx, ry = 0.25 * env, 0.28 * env
            back_cowl = max(0.0, -c) * math.sin(k * math.pi) * 0.14
        return (s * rx, -0.68 + c * ry - back_cowl - (1 - t) * 0.08, 0.30 + t * 1.38, 0.72 + math.sin(th * 7) * 0.10 + t * 0.18)
    rower = build_loft_object("Rower", 28, 28, eval_traveler, 1.4, 1.4, cloak_mat)
    rower.data.name = "Rower"

    hull.data.name = "BoatHull"
    bake_cycles_ao_to_vcol([hull, rower], distance=3.0, samples=14)
    export_glb([hull, *oar_objs, rower], "elven_boat.glb")
    return [hull, *oar_objs, rower]


# =============================================================================
# 3. BUILD ANCIENT GONDORIAN OVERLOOK WATCH-SHRINE (overlook_pavilion.glb)
# =============================================================================
def build_overlook_pavilion():
    log("Building Gondorian Overlook Watch-Shrine in Blender...")
    stone_mat = make_pbr_material(
        "Shrine_Stone", "stone_statue_albedo.png", "stone_statue_normal.png", "stone_statue_roughness.png",
        base_tint=(0.88, 0.86, 0.81), rough_val=0.84, normal_strength=1.4, use_vcol=True
    )
    rune_mat = make_pbr_material(
        "Shrine_Rune", "rune_relief_albedo.png", "rune_relief_normal.png", "rune_relief_roughness.png",
        base_tint=(0.90, 0.88, 0.83), rough_val=0.80, normal_strength=1.5, use_vcol=True
    )
    wood_mat = make_pbr_material(
        "Shrine_Wood", "elven_wood_albedo.png", "elven_wood_normal.png", "elven_wood_roughness.png",
        base_tint=(0.70, 0.54, 0.38), rough_val=0.48, metallic=0.06, normal_strength=1.35, use_vcol=True
    )
    brass_mat = make_pbr_material(
        "Shrine_Brass", None, None, None,
        base_tint=(0.86, 0.72, 0.42), rough_val=0.36, metallic=0.82, use_vcol=False
    )
    glow_mat = make_pbr_material(
        "Shrine_LanternGlow", None, None, None,
        base_tint=(1.0, 0.89, 0.62), rough_val=0.18, use_vcol=False,
        emissive_color=(1.0, 0.80, 0.42), emissive_strength=3.6
    )

    parts = []
    # Tapered octagonal foundation drum + curved flying stone corbels
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=6.4, depth=24.0, location=(0, 0, -12.0))
    pier = bpy.context.active_object
    pier.data.materials.append(stone_mat)
    add_vcol_layer(pier, "Col", (0.76, 0.76, 0.78, 1.0))
    set_smooth(pier); parts.append(pier)

    for i in range(10):
        ang = (i / 10) * math.tau
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(math.cos(ang) * 6.0, math.sin(ang) * 6.0, -2.0))
        cb = bpy.context.active_object
        cb.scale = (2.6, 0.72, 4.0)
        cb.rotation_euler = Euler((0.0, 0.38, ang), "XYZ")
        bpy.ops.object.transform_apply(scale=True)
        bv = cb.modifiers.new("B", "BEVEL"); bv.width = 0.08; bv.segments = 2
        bpy.ops.object.modifier_apply(modifier="B")
        cb.data.materials.append(stone_mat)
        add_vcol_layer(cb, "Col", (0.84, 0.84, 0.85, 1.0))
        parts.append(cb)

    # Carved rune rim cornice + polished weathered timber deck
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=7.6, depth=0.68, location=(0, 0, 0.34))
    rim = bpy.context.active_object; rim.data.materials.append(rune_mat); add_vcol_layer(rim, "Col"); set_smooth(rim); parts.append(rim)

    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=6.85, depth=0.72, location=(0, 0, 0.36))
    deck = bpy.context.active_object; deck.data.materials.append(wood_mat); add_vcol_layer(deck, "Col"); set_smooth(deck); parts.append(deck)

    # Molded balustrade railing + 30 lathe-turned balusters
    for rz, mr in [(0.82, 0.17), (1.68, 0.14)]:
        bpy.ops.mesh.primitive_torus_add(major_radius=6.72, minor_radius=mr, major_segments=48, minor_segments=10, location=(0, 0, rz))
        tr = bpy.context.active_object; tr.data.materials.append(stone_mat); add_vcol_layer(tr, "Col"); set_smooth(tr); parts.append(tr)

    for i in range(30):
        ang = (i / 30) * math.tau
        def eval_bal(t, th, _u):
            r = 0.075 + 0.055 * math.sin(t * math.pi) + 0.02 * math.cos(t * math.pi * 4)
            return (math.cos(ang) * 6.72 + math.cos(th) * r, math.sin(ang) * 6.72 + math.sin(th) * r, 0.82 + t * 0.86, 0.90)
        parts.append(build_loft_object(f"Bal_{i}", 8, 8, eval_bal, 0.5, 0.5, stone_mat, False, False))

    # 5 tall fluted Gondorian columns leaving wide unobstructed panoramic archway!
    col_r, col_h = 6.38, 7.2
    for i in range(5):
        ang = (i / 5) * math.tau + 0.42
        cx, cy = math.cos(ang) * col_r, math.sin(ang) * col_r
        def eval_col(t, th, _u):
            flute = math.cos(th * 12) * 0.025 * math.sin(t * math.pi)
            r = (0.36 * (1 - t * 0.22)) + flute
            if t < 0.08: r += (0.08 - t) * 2.4
            if t > 0.90: r += (t - 0.90) * 3.1
            return (cx + math.cos(th) * r, cy + math.sin(th) * r, 0.68 + t * col_h, 0.88 + flute * 3.5)
        parts.append(build_loft_object(f"Col_{i}", 18, 24, eval_col, 1.5, 3.0, stone_mat))

        # Hanging warm brass & glass shrine lantern
        lx, ly = math.cos(ang) * (col_r - 0.65), math.sin(ang) * (col_r - 0.65)
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.22, depth=0.52, location=(lx, ly, col_h - 0.2))
        lg = bpy.context.active_object; lg.data.materials.append(glow_mat); parts.append(lg)
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.32, radius2=0.04, depth=0.22, location=(lx, ly, col_h + 0.16))
        lc = bpy.context.active_object; lc.data.materials.append(brass_mat); parts.append(lc)

    # Open vaulted lattice dome pergola + star finial
    for rz, rad, mr, m_use in [(col_h + 0.9, 6.48, 0.28, stone_mat), (col_h + 1.95, 5.15, 0.15, wood_mat), (col_h + 3.05, 3.1, 0.13, stone_mat)]:
        bpy.ops.mesh.primitive_torus_add(major_radius=rad, minor_radius=mr, major_segments=48, minor_segments=10, location=(0, 0, rz))
        rn = bpy.context.active_object; rn.data.materials.append(m_use); add_vcol_layer(rn, "Col"); set_smooth(rn); parts.append(rn)

    for i in range(15):
        ang = (i / 15) * math.tau
        cd = bpy.data.curves.new(f"Rib_{i}", type="CURVE")
        cd.dimensions = "3D"; cd.bevel_depth = 0.11; cd.bevel_resolution = 4
        sp = cd.splines.new("BEZIER"); sp.bezier_points.add(2)
        for k, (rr, zz) in enumerate([(6.5, col_h + 0.9), (4.2, col_h + 2.85), (0.45, col_h + 4.05)]):
            bp = sp.bezier_points[k]; bp.co = (math.cos(ang) * rr, math.sin(ang) * rr, zz)
            bp.handle_left_type = bp.handle_right_type = "AUTO"
        ro = bpy.data.objects.new(f"Rib_{i}", cd)
        bpy.context.collection.objects.link(ro)
        bpy.ops.object.select_all(action="DESELECT"); ro.select_set(True)
        bpy.context.view_layer.objects.active = ro
        bpy.ops.object.convert(target="MESH")
        ro.data.materials.append(stone_mat if i % 3 == 0 else brass_mat)
        add_vcol_layer(ro, "Col"); set_smooth(ro); parts.append(ro)

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.46, location=(0, 0, col_h + 4.65))
    fin = bpy.context.active_object; fin.scale = (1, 1, 2.2); bpy.ops.object.transform_apply(scale=True)
    fin.data.materials.append(brass_mat); parts.append(fin)

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = pier
    bpy.ops.object.join()
    pier.name = "OverlookPavilion"
    bake_cycles_ao_to_vcol([pier], distance=8.0, samples=16)
    export_glb([pier], "overlook_pavilion.glb")
    return [pier]


# =============================================================================
# 4. BUILD JAGGED FIORDLAND CLIFF CRAGS & TOL BRANDIR + HERO PINE TREE
# =============================================================================
def build_landscape_assets():
    log("Sculpting Fiordland Voronoi cliff crags, Tol Brandir spire & hero alpine pine...")
    cliff_mat = make_pbr_material(
        "FiordCliff", "cliff_rock_albedo.png", "cliff_rock_normal.png", "cliff_rock_roughness.png",
        base_tint=(0.86, 0.83, 0.78), rough_val=0.92, normal_strength=2.0, use_vcol=True
    )

    c_a = build_voronoi_crag("CliffButtressA", 1.0, 1.0, 1.0, seed=101, subdivs=4, mat=cliff_mat, moss_top=True)
    bake_cycles_ao_to_vcol([c_a], distance=1.2, samples=12)
    export_glb([c_a], "cliff_buttress_a.glb")

    clear_scene(); setup_cycles_metal(16)
    cliff_mat = make_pbr_material(
        "FiordCliffB", "cliff_rock_albedo.png", "cliff_rock_normal.png", "cliff_rock_roughness.png",
        base_tint=(0.86, 0.83, 0.78), rough_val=0.92, normal_strength=2.0, use_vcol=True
    )
    tol = build_voronoi_crag("TolBrandir", 1.0, 0.92, 1.0, seed=317, subdivs=4, mat=cliff_mat, spire=True, moss_top=True)
    bake_cycles_ao_to_vcol([tol], distance=0.8, samples=12)
    export_glb([tol], "tol_brandir.glb")

    # Hero multi-branch drooping alpine spruce/pine tree
    clear_scene(); setup_cycles_metal(12)
    bark_mat = make_pbr_material("PineBark", "elven_wood_albedo.png", "elven_wood_normal.png", None,
                                 base_tint=(0.30, 0.22, 0.16), rough_val=0.95, use_vcol=False)
    needle_mat = make_pbr_material("PineNeedles", "moss_rock_albedo.png", "moss_rock_normal.png", None,
                                   base_tint=(0.68, 0.82, 0.62), rough_val=0.86, normal_strength=1.2, use_vcol=True)
    t_parts = []
    bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=0.36, radius2=0.05, depth=12.5, location=(0, 0, 6.25))
    tr = bpy.context.active_object; tr.data.materials.append(bark_mat); set_smooth(tr); t_parts.append(tr)

    rng = np.random.default_rng(77)
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    col_l = bm.loops.layers.color.new("Col")
    for tier in range(8):
        tz = tier / 7.0
        z_base = 2.6 + tz * 9.8
        n_boughs = max(4, int(9 - tz * 4.5))
        b_len = (3.4 * (1 - tz * 0.74))
        for b in range(n_boughs):
            ang = (b / n_boughs) * math.tau + tier * 0.72 + float(rng.uniform(-0.22, 0.22))
            ca, sa = math.cos(ang), math.sin(ang)
            px, py = -sa, ca
            droop = -0.58 * (1 - tz * 0.65) * b_len * 0.45
            w_mid = b_len * 0.42
            # 6-vertex feathered concave drooping bough frond
            v0 = bm.verts.new((ca * 0.15, sa * 0.15, z_base + 0.18))
            v1 = bm.verts.new((ca * b_len * 0.45 + px * w_mid, sa * b_len * 0.45 + py * w_mid, z_base + droop * 0.45 - 0.12))
            v2 = bm.verts.new((ca * b_len * 0.50, sa * b_len * 0.50, z_base + droop * 0.30 + 0.22))
            v3 = bm.verts.new((ca * b_len * 0.45 - px * w_mid, sa * b_len * 0.45 - py * w_mid, z_base + droop * 0.45 - 0.12))
            v4 = bm.verts.new((ca * b_len, sa * b_len, z_base + droop + 0.08))
            # Underside depth vertex so each bough has real 3D needle cluster thickness
            v_lo = bm.verts.new((ca * b_len * 0.48, sa * b_len * 0.48, z_base + droop * 0.55 - 0.52 * (1 - tz * 0.5)))

            shade_inner = 0.28 + tz * 0.35
            shade_tip = 0.62 + tz * 0.40 + float(rng.uniform(-0.08, 0.08))
            for tri in [(v0, v1, v2), (v0, v2, v3), (v2, v1, v4), (v2, v4, v3), (v0, v_lo, v1), (v0, v3, v_lo), (v1, v_lo, v4), (v_lo, v3, v4)]:
                f = bm.faces.new(tri)
                f.smooth = True
                for lp in f.loops:
                    is_tip = lp.vert == v4
                    is_lo = lp.vert == v_lo
                    sh = shade_tip if is_tip else (shade_inner * 0.65 if is_lo else (shade_inner + shade_tip) * 0.5)
                    lp[uv_l].uv = (lp.vert.co.x * 0.35 + 0.5, lp.vert.co.y * 0.35 + 0.5)
                    lp[col_l] = (sh * 0.72, sh * 1.0, sh * 0.66, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    fm = bpy.data.meshes.new("PineCanopy"); bm.to_mesh(fm); bm.free()
    canopy = bpy.data.objects.new("PineCanopy", fm)
    bpy.context.collection.objects.link(canopy)
    canopy.data.materials.append(needle_mat)
    set_smooth(canopy)
    t_parts.append(canopy)
    export_glb(t_parts, "pine_hero.glb")


# =============================================================================
# 5. RENDER CYCLES METAL GPU HERO PREVIEW STILL & SAVE argonath_master.blend!
# =============================================================================
def render_cycles_hero_preview():
    log("Assembling master .blend & rendering Cycles Metal GPU hero preview...")
    clear_scene()
    setup_cycles_metal(samples=28)
    scene = bpy.context.scene
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    # Import both Kings & Boat into preview master scene
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "anarion.glb"))
    an_objs = list(bpy.context.selected_objects)
    for o in an_objs:
        if o.parent is None:
            o.location = (-26, 0, 0)
            o.rotation_euler.z = 0.08

    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "isildur.glb"))
    is_objs = list(bpy.context.selected_objects)
    for o in is_objs:
        if o.parent is None:
            o.location = (26, 0, 0)
            o.rotation_euler.z = -0.08

    # Moody golden dawn world + low oblique sun key + cool sky rim
    w = bpy.data.worlds.new("ArgonathWorld")
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.24, 0.30, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    bpy.ops.object.light_add(type="SUN", location=(-80, -60, 60))
    sun = bpy.context.active_object
    sun.data.energy = 4.6
    sun.data.color = (1.0, 0.84, 0.56)
    sun.rotation_euler = Euler((math.radians(66), math.radians(12), math.radians(-48)), "XYZ")

    bpy.ops.object.light_add(type="SUN", location=(80, -40, 80))
    rim = bpy.context.active_object
    rim.data.energy = 1.4
    rim.data.color = (0.55, 0.78, 0.94)
    rim.rotation_euler = Euler((math.radians(52), 0, math.radians(42)), "XYZ")

    # Save master .blend file so user can open & inspect directly in Blender!
    blend_path = os.path.join(ROOT, "blender", "argonath_master.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    log(f"Saved master Blender file: {blend_path}")

    # Wide full-statue Cycles render (both 100u monoliths head-to-toe!)
    bpy.ops.object.camera_add(location=(0, -172, 22))
    cam = bpy.context.active_object
    cam.data.lens = 35
    direction = Vector((0, 0, 56)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_statues_wide.png")
    bpy.ops.render.render(write_still=True)

    # Close-up face, wings, braided beard & raised halt hand Cycles render!
    cam.location = (0, -96, 74)
    cam.data.lens = 42
    direction = Vector((0, 0, 81)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_faces_closeup.png")
    bpy.ops.render.render(write_still=True)

    # Elven boat hero 3/4 bow Cycles render
    clear_scene()
    setup_cycles_metal(samples=24)
    scene = bpy.context.scene
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 640
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS, "elven_boat.glb"))
    w = bpy.data.worlds.new("W"); scene.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.16, 0.26, 0.34, 1.0)
    bpy.ops.object.light_add(type="SUN")
    s = bpy.context.active_object; s.data.energy = 4.2; s.data.color = (1.0, 0.88, 0.68)
    s.rotation_euler = Euler((0.8, 0.2, -0.7), "XYZ")
    bpy.ops.object.camera_add(location=(5.4, 5.8, 3.2))
    cam = bpy.context.active_object; cam.data.lens = 36
    cam.rotation_euler = (Vector((0, 0.6, 0.6)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    scene.render.filepath = os.path.join(OUT_PREVIEWS, "cycles_boat.png")
    bpy.ops.render.render(write_still=True)


def main():
    t_start = time.time()

    clear_scene(); setup_cycles_metal(16)
    build_argonath_king(is_east=False)

    clear_scene(); setup_cycles_metal(16)
    build_argonath_king(is_east=True)

    clear_scene(); setup_cycles_metal(16)
    build_elven_boat()

    clear_scene(); setup_cycles_metal(16)
    build_overlook_pavilion()

    clear_scene(); setup_cycles_metal(16)
    build_landscape_assets()

    render_cycles_hero_preview()

    log(f"ALL BLENDER ASSETS BUILT, BAKED & RENDERED IN {time.time() - t_start:.1f}s!")


if __name__ == "__main__":
    main()
