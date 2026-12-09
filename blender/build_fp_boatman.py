import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix, Euler

ROOT = "/Users/harisson/.gemini/antigravity/scratch/argonath-river"
TEX_DIR = os.path.join(ROOT, "public", "textures")
OUT_GLB = os.path.join(ROOT, "public", "models", "fp_boatman.glb")
BOAT_GLB = os.path.join(ROOT, "public", "models", "elven_boat.glb")
PREVIEW_PNG = "/Users/harisson/.gemini/antigravity/brain/e76a5ae4-3d79-44e3-9886-24ca6a40d8fc/scratch/fp_boatman_preview.png"
os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_prefix=None, tint=(1.0, 1.0, 1.0, 1.0),
                 roughness=0.82, metallic=0.0, uv_scale=4.0, normal_str=0.95,
                 sheen=0.0, sheen_tint=(0.25, 0.30, 0.24, 1.0), double_sided=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = tint
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen
    if "Sheen Roughness" in bsdf.inputs:
        bsdf.inputs["Sheen Roughness"].default_value = 0.78
    if "Sheen Tint" in bsdf.inputs:
        try:
            bsdf.inputs["Sheen Tint"].default_value = sheen_tint
        except Exception:
            pass
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if base_prefix:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (uv_scale, uv_scale, 1.0)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

        alb_path = os.path.join(TEX_DIR, f"{base_prefix}_albedo.webp")
        nrm_path = os.path.join(TEX_DIR, f"{base_prefix}_normal.webp")
        rgh_path = os.path.join(TEX_DIR, f"{base_prefix}_roughness.webp")

        if os.path.exists(alb_path):
            img_a = bpy.data.images.load(alb_path, check_existing=True)
            img_a.colorspace_settings.name = "sRGB"
            tex_a = nt.nodes.new("ShaderNodeTexImage")
            tex_a.image = img_a
            nt.links.new(mp.outputs["Vector"], tex_a.inputs["Vector"])
            if tint[:3] != (1.0, 1.0, 1.0):
                # CRITICAL Blender 5.x: ShaderNodeMix RGBA color sockets are inputs[6] (A), inputs[7] (B), outputs[2] (Result)!
                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.blend_type = "MULTIPLY"
                mix.inputs[0].default_value = 1.0
                mix.inputs[7].default_value = tint
                nt.links.new(tex_a.outputs["Color"], mix.inputs[6])
                nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
            else:
                nt.links.new(tex_a.outputs["Color"], bsdf.inputs["Base Color"])

        if os.path.exists(rgh_path):
            img_r = bpy.data.images.load(rgh_path, check_existing=True)
            img_r.colorspace_settings.name = "Non-Color"
            tex_r = nt.nodes.new("ShaderNodeTexImage")
            tex_r.image = img_r
            nt.links.new(mp.outputs["Vector"], tex_r.inputs["Vector"])
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

        if os.path.exists(nrm_path):
            img_n = bpy.data.images.load(nrm_path, check_existing=True)
            img_n.colorspace_settings.name = "Non-Color"
            tex_n = nt.nodes.new("ShaderNodeTexImage")
            tex_n.image = img_n
            nt.links.new(mp.outputs["Vector"], tex_n.inputs["Vector"])
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = normal_str
            nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def finalize_obj(obj, mat, subsurf=0, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def loft_tube(bm, rings, closed_u=True, cap_start=False, cap_end=False,
              u_scale=1.0, v_scale=1.0, uv_layer=None, mat_index=0):
    n_rings = len(rings)
    n_seg = len(rings[0])
    vert_rings = []
    for ring in rings:
        vr = [bm.verts.new(Vector(p)) for p in ring]
        vert_rings.append(vr)

    for r in range(n_rings - 1):
        v0 = (r / max(1, n_rings - 1)) * v_scale
        v1 = ((r + 1) / max(1, n_rings - 1)) * v_scale
        seg_count = n_seg if closed_u else (n_seg - 1)
        for s in range(seg_count):
            sn = (s + 1) % n_seg
            u0 = (s / max(1, seg_count)) * u_scale
            u1 = ((s + 1) / max(1, seg_count)) * u_scale
            try:
                f = bm.faces.new((vert_rings[r][s], vert_rings[r][sn], vert_rings[r + 1][sn], vert_rings[r + 1][s]))
                f.smooth = True
                f.material_index = mat_index
                if uv_layer is not None:
                    f.loops[0][uv_layer].uv = (u0, v0)
                    f.loops[1][uv_layer].uv = (u1, v0)
                    f.loops[2][uv_layer].uv = (u1, v1)
                    f.loops[3][uv_layer].uv = (u0, v1)
            except ValueError:
                pass

    cap_start_vert = None
    if cap_start and closed_u:
        center = sum((Vector(p) for p in rings[0]), Vector((0, 0, 0))) / n_seg
        vc = bm.verts.new(center)
        cap_start_vert = vc
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            try:
                f = bm.faces.new((vc, vert_rings[0][sn], vert_rings[0][s]))
                f.smooth = True
                f.material_index = mat_index
                if uv_layer is not None:
                    for lp in f.loops:
                        lp[uv_layer].uv = (0.5, 0.0)
            except ValueError:
                pass

    cap_end_vert = None
    if cap_end and closed_u:
        center = sum((Vector(p) for p in rings[-1]), Vector((0, 0, 0))) / n_seg
        vc = bm.verts.new(center)
        cap_end_vert = vc
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            try:
                f = bm.faces.new((vc, vert_rings[-1][s], vert_rings[-1][sn]))
                f.smooth = True
                f.material_index = mat_index
                if uv_layer is not None:
                    for lp in f.loops:
                        lp[uv_layer].uv = (0.5, v_scale)
            except ValueError:
                pass

    return vert_rings, cap_start_vert, cap_end_vert


def frame_along_curve(pts):
    n = len(pts)
    tangents = []
    for i in range(n):
        if i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = (pts[i + 1] - pts[i - 1]).normalized()
        tangents.append(t)

    up_ref = Vector((0, 0, 1))
    if abs(tangents[0].dot(up_ref)) > 0.92:
        up_ref = Vector((0, 1, 0))
    n0 = (up_ref - tangents[0] * tangents[0].dot(up_ref)).normalized()
    b0 = tangents[0].cross(n0).normalized()
    frames = [(tangents[0], n0, b0)]

    for i in range(1, n):
        t_prev, n_prev, _ = frames[-1]
        t_cur = tangents[i]
        rot = t_prev.rotation_difference(t_cur)
        n_cur = (rot @ n_prev)
        n_cur = (n_cur - t_cur * n_cur.dot(t_cur)).normalized()
        b_cur = t_cur.cross(n_cur).normalized()
        frames.append((t_cur, n_cur, b_cur))
    return frames


def create_mesh_obj(name, bm, materials=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    # CRITICAL: Append material slots BEFORE bm.to_mesh(me), otherwise Blender clamps all face.material_index to 0!
    if materials:
        for m in materials:
            me.materials.append(m)
    bm.to_mesh(me)
    bm.free()
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


# ==============================================================================
# 1. SCULPTED RANGER TUNIC (SPLIT COATTAILS!) & LOTHLORIEN WOOL CLOAK DRAPERY
# ==============================================================================
def build_tunic_and_cloak(mats):
    bm_t = bmesh.new()
    uv_t = bm_t.loops.layers.uv.new("UVMap")

    # Smooth sloped chest/clavicle contour with ZERO protruding neck rim or bowl cavity!
    n_seg = 28
    torso_levels = [
        (0.355, -0.64, 0.212, 0.140, 0.136, 0.006),
        (0.420, -0.63, 0.192, 0.132, 0.126, 0.006),
        (0.495, -0.62, 0.178, 0.124, 0.118, 0.004),  # Cinched leather belt waist
        (0.575, -0.61, 0.196, 0.134, 0.122, 0.007),
        (0.665, -0.60, 0.214, 0.140, 0.120, 0.008),
        (0.745, -0.60, 0.218, 0.134, 0.116, 0.006),
        (0.805, -0.61, 0.190, 0.114, 0.106, 0.004),
        (0.840, -0.62, 0.120, 0.082, 0.080, 0.002),
    ]
    rings = []
    for idx, (z, yc, rx, ryf, ryb, famp) in enumerate(torso_levels):
        ring = []
        for s in range(n_seg):
            ang = (s / n_seg) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            ry = ryf if sa >= 0 else ryb
            fold = math.sin(ang * 7.0 + idx * 0.45) * famp + math.cos(ang * 13.0) * famp * 0.35
            z_off = -0.032 * max(0.0, sa) ** 3 if idx in (6, 7) else 0.0
            ring.append((ca * (rx + fold), yc + sa * (ry + fold), z + z_off))
        rings.append(ring)
    loft_tube(bm_t, rings, closed_u=True, cap_start=True, cap_end=True, u_scale=2.2, v_scale=1.6, uv_layer=uv_t)

    # Authentic Aragorn/Strider SPLIT-FRONT Ranger Tunic Coattails draping over outer thighs
    # so the belt, buckle, breeches, knees, AND leather riding boots remain clearly visible!
    for side in (-1, 1):
        lu, lv = 12, 14
        flap_rings = []
        for iv in range(lv):
            v = iv / (lv - 1)  # 0 below belt (y=-0.49) -> 1 draping beside knee (y=-0.16)
            ring = []
            # Parts organically in the middle (gap opens cleanly from 0.015 at belt -> 0.115 at mid-thigh!)
            inner_x = 0.014 + (v ** 1.15) * 0.105
            outer_x = 0.215 + v * 0.065
            for iu in range(lu):
                u = iu / (lu - 1)  # 0 inner split edge -> 1 outer thigh drape
                x = side * (inner_x + u * (outer_x - inner_x))
                # Hugs the contoured thigh profile cleanly
                thigh_crest = 0.036 * math.exp(-((abs(x) - 0.165) / 0.088) ** 2)
                outer_drop = -0.095 * (max(0.0, u - 0.55) / 0.45) ** 1.65
                pleat = (math.sin(u * math.pi * 3.0 + v * 2.2) * 0.0085 + math.cos(u * 13.0) * 0.003) * (0.2 + 0.8 * v)
                y = -0.495 + v * 0.335 - u * 0.055
                z = 0.478 - (v ** 1.3) * 0.042 + thigh_crest + outer_drop + pleat
                ring.append((x, y, z))
            flap_rings.append(ring)
        loft_tube(bm_t, flap_rings, closed_u=False, u_scale=0.8, v_scale=1.0, uv_layer=uv_t)

    obj_tunic = create_mesh_obj("FP_Tunic", bm_t)
    finalize_obj(obj_tunic, mats["tunic"], subsurf=1, smooth=True)

    # --- B. Sculpted Lothlorien Cloak Mantle, Draped Shawl Collar & Side Skirts ---
    bm_c = bmesh.new()
    uv_c = bm_c.loops.layers.uv.new("UVMap")

    # 1) Smooth Draped Lothlorien Cloak Shoulder Capelet (covers deltoid caps cleanly — ZERO blocky shoulder kinks!)
    nu, nv = 34, 14
    mantle_rings = []
    for iv in range(nv):
        v = iv / (nv - 1)
        ring = []
        gap = 0.20 + v * 0.44
        ang_start = math.pi * 0.5 - gap
        ang_end = -math.pi * 1.5 + gap
        for iu in range(nu):
            u = iu / (nu - 1)
            ang = ang_start + (ang_end - ang_start) * u
            ca, sa = math.cos(ang), math.sin(ang)
            # Sweeps smoothly out past deltoids (rx -> 0.305) so upper sleeves emerge organically underneath!
            rx = 0.130 + (v ** 0.64) * 0.175
            ry = (0.105 if sa >= 0 else 0.112) + (v ** 0.72) * 0.095
            fold = (
                math.sin(ang * 10.0 + v * 2.8) * 0.008
                + math.cos(ang * 17.0 - v * 2.0) * 0.004
            ) * (0.25 + 0.75 * v)
            z_base = 0.890 - (v ** 1.12) * 0.32
            shoulder_arch = 0.022 * (ca * ca) * (1.0 - v * 0.55)
            lapel_drop = -0.042 * max(0.0, sa) * v
            ring.append((
                ca * (rx + fold),
                -0.61 + sa * (ry + fold),
                z_base + shoulder_arch + lapel_drop + fold * 0.35,
            ))
        mantle_rings.append(ring)
    loft_tube(bm_c, mantle_rings, closed_u=False, u_scale=2.6, v_scale=1.3, uv_layer=uv_c)

    # 2) ICONIC POINTED LOTHLORIEN ELVEN CLOAK HOOD (pulled gently over the crown so dark wavy hair peeks out beneath the thick folded cowl brim!)
    hu, hv = 32, 22
    hood_rings = []
    for iv in range(hv):
        v = iv / (hv - 1)  # 0 = thick folded front hood brim -> 0.50 = draped crown -> 1.0 = pointed Elven cowl tail!
        ring = []
        arch_span = math.pi * (0.72 + 0.28 * min(1.0, v * 1.45))
        for iu in range(hu):
            u = (iu / (hu - 1)) * 2.0 - 1.0  # -1 (left cheek/shoulder) .. 0 (top crest) .. +1 (right cheek/shoulder)
            theta = u * arch_span
            sx = math.sin(theta)
            sz = math.cos(theta)

            # Front hood brim sits naturally over the mid-forehead/crown (-0.535) so dark wavy ranger hair peeks realistically out in front!
            # Back tapers gracefully into an unmistakable pointed Lothlorien Elven cowl peak draping back to -0.89!
            y_c = -0.538 - v * 0.355
            crown_lift = math.sin(min(1.0, v * 1.25) * math.pi) * 0.036
            tail_drop = -0.235 * (max(0.0, v - 0.46) / 0.54) ** 1.48
            z_c = 1.002 + crown_lift + tail_drop

            if v < 0.42:
                t_f = v / 0.42
                rad_x = 0.120 + math.sin(t_f * math.pi) * 0.024
                rad_z = 0.132 + math.sin(t_f * math.pi) * 0.018
            else:
                t_b = (v - 0.42) / 0.58
                # Concave taper creates a sharp, unmistakably Elven pointed hood peak!
                taper = max(0.0, 1.0 - t_b) ** 0.92
                rad_x = 0.012 + 0.118 * taper
                rad_z = 0.012 + 0.126 * taper

            # Thick double-rolled front cowl cuff rim right at v = 0..0.14
            brim_roll = 0.016 * math.sin((v / 0.14) * math.pi) if v < 0.14 else 0.0

            # Deep, authentic sculpted medieval wool drapery folds (asymmetric natural creases across crown & temples!)
            fold_r = (
                math.sin(theta * 4.0 + v * 7.5 + 0.35) * 0.012
                + math.cos(theta * 7.0 - v * 5.2 - 0.2) * 0.0065
                + math.sin(v * math.pi * 5.0) * 0.0055 * (1.0 - abs(u) * 0.4)
            ) * (0.22 + 0.78 * math.sin(v * math.pi))

            # Crisp central medieval hood ridge seam running back into the pointed Elven tip
            crest_ridge = 0.013 * math.exp(-(theta / 0.20) ** 2) * (0.25 + 0.75 * v)

            # Lower edges flare smoothly out across the shoulder mantle
            shoulder_flare = 0.052 * max(0.0, -sz) * (1.0 - v * 0.72)

            px = sx * (rad_x + brim_roll + fold_r + shoulder_flare)
            # Slight graceful scalloped arch over the forehead + wavy draped brim
            brow_curve = 0.018 * max(0.0, sz) * (max(0.0, 1.0 - v) ** 1.5) - 0.012 * (sx * sx) * max(0.0, 1.0 - v)
            py = y_c + brow_curve + fold_r * 0.5
            pz = z_c + sz * (rad_z + brim_roll + fold_r) + crest_ridge

            if sz < -0.25:
                pz = max(0.845, pz)
            ring.append((px, py, pz))
        hood_rings.append(ring)
    loft_tube(bm_c, hood_rings, closed_u=False, u_scale=1.9, v_scale=1.7, uv_layer=uv_c)

    # Close pointed hood peak cleanly
    tip_c = sum((Vector(p) for p in hood_rings[-1]), Vector((0, 0, 0))) / len(hood_rings[-1])
    tip_v = bm_c.verts.new(tip_c + Vector((0.0, -0.022, -0.008)))
    last_ring_v = [bm_c.verts.new(Vector(p)) for p in hood_rings[-1]]
    for s in range(len(last_ring_v) - 1):
        try:
            f = bm_c.faces.new((tip_v, last_ring_v[s], last_ring_v[s + 1]))
            f.smooth = True
        except ValueError:
            pass

    # Subtle silver-olive woven border piping along the curved front hood opening (adds crisp rim definition!)
    trim_rings = []
    for t_off in (-0.005, 0.0, 0.005):
        tr = []
        for p in hood_rings[1]:
            v_p = Vector(p)
            tr.append((v_p.x * 1.015, v_p.y + 0.006 + t_off, v_p.z + 0.004 + abs(t_off) * -0.4))
        trim_rings.append(tr)
    loft_tube(bm_c, trim_rings, closed_u=False, u_scale=1.0, v_scale=0.1, uv_layer=uv_c)

    # 3) Folded Front Cloak Lapels crossing gently at the silver Leaf of Lorien clasp
    for side in (-1, 1):
        lu, lv = 9, 14
        l_rings = []
        for iv in range(lv):
            v = iv / (lv - 1)
            ring = []
            for iu in range(lu):
                u = iu / (lu - 1)
                fold = math.sin(u * math.pi * 2.2 + v * 3.4) * 0.0085
                edge_roll = math.sin(u * math.pi) * 0.010
                px = side * (0.032 + v * 0.130 + u * (0.115 + v * 0.042))
                py = -0.475 - u * 0.085 - v * 0.045 + edge_roll + fold
                pz = 0.815 - v * 0.345 + (1.0 - u) * 0.010 * (1.0 - v)
                ring.append((px, py, pz))
            l_rings.append(ring)
        loft_tube(bm_c, l_rings, closed_u=False, u_scale=0.6, v_scale=1.2, uv_layer=uv_c)

    # 3) Heavy Lothlorien Cloak Skirts pooling naturally onto the oak bench beside hips
    for side in (-1, 1):
        su, sv = 14, 16
        s_rings = []
        for iv in range(sv):
            v = iv / (sv - 1)
            ring = []
            for iu in range(su):
                u = iu / (su - 1)
                fold = (
                    math.sin(u * math.pi * 3.8 + v * 3.0) * 0.015
                    + math.cos(u * math.pi * 7.5 - v * 1.8) * 0.006
                ) * (0.25 + 0.75 * u)
                px = side * (0.195 + u * 0.245 + v * 0.045)
                py = -0.76 + v * 0.50 - u * 0.06
                on_bench = 1.0 / (1.0 + math.exp((py + 0.50) * 18.0))
                z_thigh = 0.475 - (u ** 1.32) * 0.145 - v * 0.055
                z_drop = -0.105 * (1.0 - on_bench) * (u ** 1.2)
                pz = max(0.328 * on_bench + 0.16 * (1.0 - on_bench), z_thigh + z_drop + fold)
                ring.append((px, py, pz))
            s_rings.append(ring)
        loft_tube(bm_c, s_rings, closed_u=False, u_scale=1.1, v_scale=1.4, uv_layer=uv_c)

    obj_cloak = create_mesh_obj("FP_Cloak", bm_c)
    # Give cloth real physical heavy-wool rim thickness so collar & lapel edges look rich and solid up close!
    sol = obj_cloak.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.007
    sol.offset = 0.0
    bpy.context.view_layer.objects.active = obj_cloak
    bpy.ops.object.modifier_apply(modifier=sol.name)
    finalize_obj(obj_cloak, mats["cloak"], subsurf=1, smooth=True)
    # --- C. Sculpted Head Crown & Dark Wavy Aragorn/Elven Ranger Hair peeking naturally out beneath the front hood brim ---
    bm_hd = bmesh.new()
    uv_hd = bm_hd.loops.layers.uv.new("UVMap")
    # Smoothly sculpted cranium & parted wavy dark ranger hair resting realistically inside the thick folded hood brim!
    head_slices = [
        (0.875, -0.595, 0.056, 0.062),
        (0.930, -0.578, 0.078, 0.092),
        (0.995, -0.568, 0.092, 0.108),  # Forehead / temples
        (1.055, -0.572, 0.096, 0.112),  # Parted wavy dark hair peeking cleanly beneath front hood rim
        (1.105, -0.590, 0.082, 0.095),  # Upper crown
        (1.132, -0.608, 0.044, 0.052),
    ]
    hd_rings = []
    for idx, (z, yc, rx, ry) in enumerate(head_slices):
        ring = []
        for s in range(32):
            ang = (s / 32) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            # Subtle realistic center-part & soft swept dark hair texture relief (zero cylindrical sticks!)
            part_dip = -0.005 * math.exp(-((ca - 0.06) / 0.12) ** 2) * max(0.0, sa) if idx >= 3 else 0.0
            sweep = (math.sin(ang * 14.0 + idx * 0.9) * 0.0032 + math.cos(ang * 24.0) * 0.0016) if idx >= 2 else 0.0
            ring.append((ca * (rx + sweep), yc + sa * (ry + sweep + part_dip), z + part_dip * 0.5))
        hd_rings.append(ring)
    loft_tube(bm_hd, hd_rings, closed_u=True, cap_start=True, cap_end=True, u_scale=2.2, v_scale=1.6, uv_layer=uv_hd)

    obj_head = create_mesh_obj("FP_HeadHair", bm_hd)
    finalize_obj(obj_head, mats["hair"], subsurf=1, smooth=True)

    return obj_tunic, obj_cloak, obj_head


# ==============================================================================
# 2. TAILORED BREECHES, CUFFED RANGER RIDING BOOTS, BELT, DAGGER & LEAF BROOCH
# ==============================================================================
def build_legs_and_boots(mats):
    bm_br = bmesh.new()
    uv_br = bm_br.loops.layers.uv.new("UVMap")

    bm_bt = bmesh.new()
    uv_bt = bm_bt.loops.layers.uv.new("UVMap")

    bm_hw = bmesh.new()
    uv_hw = bm_hw.loops.layers.uv.new("UVMap")

    bm_sl = bmesh.new()
    uv_sl = bm_sl.loops.layers.uv.new("UVMap")

    bm_em = bmesh.new()
    uv_em = bm_em.loops.layers.uv.new("UVMap")

    for side in (-1, 1):
        # --- A. Tailored Wool Ranger Breeches (Hip -> Thigh -> Creased Knee -> Upper Calf) ---
        leg_pts = [
            Vector((side * 0.135, -0.63, 0.418)),
            Vector((side * 0.155, -0.49, 0.414)),
            Vector((side * 0.174, -0.34, 0.410)),
            Vector((side * 0.186, -0.20, 0.402)),
            Vector((side * 0.190, -0.11, 0.365)),
            Vector((side * 0.188, -0.04, 0.292)),
            Vector((side * 0.185, +0.02, 0.222)),
        ]
        leg_rads = [
            (0.098, 0.088, 0.004),
            (0.094, 0.086, 0.006),
            (0.088, 0.084, 0.007),
            (0.078, 0.078, 0.009),
            (0.074, 0.076, 0.008),
            (0.068, 0.070, 0.006),
            (0.060, 0.062, 0.004),
        ]
        frames = frame_along_curve(leg_pts)
        rings = []
        for idx, (pt, (T, N, B), (rx, rz, wamp)) in enumerate(zip(leg_pts, frames, leg_rads)):
            ring = []
            for s in range(22):
                ang = (s / 22) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                wrinkle = math.sin(ang * 5.0 + idx * 1.5) * wamp + math.cos(ang * 9.0) * wamp * 0.4
                p = pt + B * (ca * (rx + wrinkle)) + N * (sa * (rz + wrinkle))
                if idx <= 2 and p.z < 0.326:
                    p.z = 0.326 + (p.z - 0.326) * 0.15
                ring.append(p)
            rings.append(ring)
        loft_tube(bm_br, rings, closed_u=True, cap_start=True, cap_end=True, u_scale=1.6, v_scale=2.2, uv_layer=uv_br)

        # --- B. Tall Cuffed Medieval Ranger Riding Boot ---
        turn = side * -0.18
        boot_origin = Vector((side * 0.184, +0.085, 0.075))
        rot_z = Matrix.Rotation(turn, 4, "Z")

        def bpt(lx, ly, lz):
            return boot_origin + (rot_z @ Vector((lx, ly, lz)))

        shaft_pts = [
            Vector((side * 0.184, +0.075, 0.115)),
            Vector((side * 0.185, +0.056, 0.148)),
            Vector((side * 0.186, +0.036, 0.184)),
            Vector((side * 0.187, +0.018, 0.218)),
            Vector((side * 0.188, +0.005, 0.244)),
        ]
        shaft_rads = [
            (0.054, 0.058, 0.003),
            (0.057, 0.060, 0.005),
            (0.061, 0.063, 0.005),
            (0.064, 0.065, 0.004),
            (0.066, 0.067, 0.003),
        ]
        s_frames = frame_along_curve(shaft_pts)
        s_rings = []
        for idx, (pt, (T, N, B), (rx, rz, wamp)) in enumerate(zip(shaft_pts, s_frames, shaft_rads)):
            ring = []
            for s in range(20):
                ang = (s / 20) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                slouch = math.sin(ang * 4.0 + idx * 1.9) * wamp
                ring.append(pt + B * (ca * (rx + slouch)) + N * (sa * (rz + slouch)))
            s_rings.append(ring)
        loft_tube(bm_bt, s_rings, closed_u=True, cap_start=False, cap_end=False, u_scale=1.5, v_scale=1.4, uv_layer=uv_bt)

        # Folded-down soft leather cuff collar tucked cleanly mid-shin below the knee!
        cuff_top_pt = shaft_pts[-1]
        cuff_dir = (shaft_pts[-1] - shaft_pts[-2]).normalized()
        up_r = Vector((0, 0, 1))
        cn = (up_r - cuff_dir * cuff_dir.dot(up_r)).normalized()
        cb = cuff_dir.cross(cn).normalized()
        cuff_profile = [(-0.058, 0.066), (-0.054, 0.074), (-0.026, 0.076), (0.003, 0.074), (0.009, 0.067), (-0.004, 0.062)]
        c_rings = []
        for prof_idx, (along, rad) in enumerate(cuff_profile):
            ring = []
            for s in range(22):
                ang = (s / 22) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                wave_z = math.sin(ang * 2.0 + side * 0.4) * 0.009 + math.cos(ang * 5.0) * 0.004
                wave_r = math.sin(ang * 3.0 + prof_idx * 0.7) * 0.004
                ring.append(cuff_top_pt + cuff_dir * (along + wave_z) + cb * (ca * (rad + wave_r)) + cn * (sa * (rad + wave_r)))
            c_rings.append(ring)
        loft_tube(bm_bt, c_rings, closed_u=True, u_scale=1.4, v_scale=0.5, uv_layer=uv_bt)

        # Anatomical Foot Vamp
        foot_slices = [
            (-0.052, 0.036, 0.038, 0.030, 0.095, 0.000),
            (-0.015, 0.046, 0.048, 0.024, 0.112, 0.002),
            (+0.035, 0.044, 0.050, 0.024, 0.106, 0.003),
            (+0.085, 0.048, 0.055, 0.022, 0.088, 0.005),
            (+0.135, 0.054, 0.058, 0.022, 0.074, 0.004),
            (+0.185, 0.049, 0.051, 0.024, 0.064, 0.002),
            (+0.222, 0.034, 0.032, 0.029, 0.054, 0.000),
            (+0.238, 0.016, 0.014, 0.035, 0.046, 0.000),
        ]
        f_rings = []
        for idx, (ly, wi, wo, zb, zt, cr) in enumerate(foot_slices):
            ring = []
            for s in range(18):
                ang = (s / 18) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                w = wo if (ca * side) >= 0 else wi
                lx = ca * w
                lz = (zb + (1.0 + sa) * 0.006) if sa < 0 else (zb + (zt - zb) * (sa ** 0.78) + math.sin(idx * 2.8) * cr * sa)
                ring.append(bpt(lx, ly, lz))
            f_rings.append(ring)
        loft_tube(bm_bt, f_rings, closed_u=True, cap_start=True, cap_end=True, u_scale=1.2, v_scale=1.4, uv_layer=uv_bt)

        # Stacked Dark Welt Sole + Block Heel
        sole_slices = [
            (-0.058, 0.041, 0.042, 0.000, 0.032),
            (+0.018, 0.044, 0.046, 0.000, 0.030),
            (+0.032, 0.042, 0.047, 0.011, 0.026),
            (+0.088, 0.048, 0.054, 0.003, 0.024),
            (+0.145, 0.057, 0.061, 0.000, 0.024),
            (+0.205, 0.048, 0.050, 0.003, 0.026),
            (+0.244, 0.022, 0.020, 0.009, 0.030),
        ]
        sl_rings = []
        for ly, wi, wo, zb, zt in sole_slices:
            ring = []
            for s in range(14):
                ang = (s / 14) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                w = wo if (ca * side) >= 0 else wi
                ring.append(bpt(ca * w, ly, zb if sa < 0 else zt))
            sl_rings.append(ring)
        loft_tube(bm_sl, sl_rings, closed_u=True, cap_start=True, cap_end=True, u_scale=1.0, v_scale=1.0, uv_layer=uv_sl)

        # Ankle Harness Strap + Silver Buckle
        strap_rings = []
        for dy in (-0.011, +0.011):
            ring = []
            for s in range(16):
                ang = (s / 16) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                ring.append(bpt(ca * 0.055, 0.035 + dy - sa * 0.016, 0.068 + sa * 0.042))
            strap_rings.append(ring)
        loft_tube(bm_sl, strap_rings, closed_u=True, u_scale=1.0, v_scale=0.3, uv_layer=uv_sl)

        bk_mat = Matrix.Translation(bpt(side * 0.057, 0.035, 0.072)) @ rot_z @ Matrix.Diagonal((0.008, 0.024, 0.022, 1.0))
        bmesh.ops.create_cube(bm_hw, size=1.0, matrix=bk_mat)

    # --- C. Ranger Leather Belt, Silver D-Buckle, Pouch, Elven Belt-Knife & Leaf of Lorien Cloak Brooch ---
    belt_rings = []
    for dz in (-0.023, -0.020, +0.020, +0.023):
        rad_bump = 0.006 if abs(dz) < 0.021 else 0.0
        ring = []
        for s in range(32):
            ang = (s / 32) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            rx = 0.192 + rad_bump
            ry = (0.142 if sa >= 0 else 0.132) + rad_bump
            ring.append(Vector((ca * rx, -0.62 + sa * ry, 0.495 + dz - max(0.0, sa) * 0.015)))
        belt_rings.append(ring)
    loft_tube(bm_bt, belt_rings, closed_u=True, u_scale=4.0, v_scale=0.4, uv_layer=uv_bt)

    for ox, oy, oz, sx, sy, sz in [
        (0.0, -0.470, 0.502, 0.064, 0.011, 0.009),
        (0.0, -0.470, 0.462, 0.064, 0.011, 0.009),
        (-0.028, -0.470, 0.482, 0.010, 0.011, 0.046),
        (+0.028, -0.470, 0.482, 0.010, 0.011, 0.046),
        (+0.003, -0.466, 0.482, 0.030, 0.006, 0.006),
    ]:
        m = Matrix.Translation((ox, oy, oz)) @ Matrix.Rotation(0.18, 4, "X") @ Matrix.Diagonal((sx, sy, sz, 1.0))
        bmesh.ops.create_cube(bm_hw, size=1.0, matrix=m)

    # Leather Belt Pouch (Right Hip)
    pm = Matrix.Translation((0.202, -0.495, 0.468)) @ Matrix.Rotation(-0.62, 4, "Z") @ Matrix.Diagonal((0.050, 0.092, 0.110, 1.0))
    bmesh.ops.create_icosphere(bm_bt, subdivisions=2, radius=0.5, matrix=pm)
    bmesh.ops.create_icosphere(bm_hw, subdivisions=1, radius=0.007, matrix=Matrix.Translation((0.224, -0.482, 0.455)))

    # Elven Ranger Dagger Hilt + Stitched Leather Sheath (Left Hip)
    kn_rot = Matrix.Translation((-0.205, -0.478, 0.478)) @ Matrix.Rotation(0.45, 4, "Z") @ Matrix.Rotation(0.75, 4, "X")
    bmesh.ops.create_cone(bm_sl, cap_ends=True, cap_tris=False, segments=10, radius1=0.018, radius2=0.008, depth=0.22,
                          matrix=kn_rot @ Matrix.Translation((0, 0, -0.11)))
    bmesh.ops.create_cube(bm_hw, size=1.0, matrix=kn_rot @ Matrix.Diagonal((0.080, 0.016, 0.011, 1.0)))
    bmesh.ops.create_cone(bm_bt, cap_ends=True, cap_tris=False, segments=10, radius1=0.013, radius2=0.011, depth=0.105,
                          matrix=kn_rot @ Matrix.Translation((0, 0, 0.055)))
    bmesh.ops.create_icosphere(bm_hw, subdivisions=2, radius=0.015,
                               matrix=kn_rot @ Matrix.Translation((0, 0, 0.112)) @ Matrix.Diagonal((0.8, 1.2, 1.3, 1.0)))

    # Refined Hammered Silver & Emerald Enamel LEAF OF LORIEN Cloak Brooch pinned flush on the upper chest lapel!
    br_rot = Matrix.Translation((0.0, -0.478, 0.778)) @ Matrix.Rotation(-0.48, 4, "X") @ Matrix.Rotation(0.18, 4, "Y")
    # Outer sculpted silver vine leaf bezel
    leaf_rings = []
    for iv in range(9):
        t = iv / 8.0
        w = (math.sin(t * math.pi) ** 0.78) * 0.022
        thick = 0.0032
        z_l = -0.028 + t * 0.056
        ring = []
        for s in range(10):
            ang = (s / 10) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            ring.append(br_rot @ Vector((ca * max(0.0015, w), sa * thick, z_l)))
        leaf_rings.append(ring)
    loft_tube(bm_hw, leaf_rings, closed_u=True, cap_start=True, cap_end=True, u_scale=1.0, v_scale=1.0, uv_layer=uv_hw)

    # Inner deep emerald-leaf enamel inlay protruding slightly on BOTH front/upper faces so emerald shines cleanly inside silver rim!
    em_rings = []
    for iv in range(7):
        t = iv / 6.0
        w = (math.sin(t * math.pi) ** 0.80) * 0.0155
        z_l = -0.020 + t * 0.040
        ring = []
        for s in range(10):
            ang = (s / 10) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            ring.append(br_rot @ Vector((ca * max(0.001, w), sa * 0.0052, z_l)))
        em_rings.append(ring)
    loft_tube(bm_em, em_rings, closed_u=True, cap_start=True, cap_end=True, u_scale=1.0, v_scale=1.0, uv_layer=uv_em)

    obj_breeches = create_mesh_obj("FP_Breeches", bm_br)
    finalize_obj(obj_breeches, mats["breeches"], subsurf=1, smooth=True)

    obj_boots = create_mesh_obj("FP_BootsAndBelt", bm_bt)
    finalize_obj(obj_boots, mats["leather"], subsurf=1, smooth=True)

    obj_soles = create_mesh_obj("FP_BootSoles", bm_sl)
    finalize_obj(obj_soles, mats["dark_leather"], subsurf=1, smooth=True)

    obj_hw = create_mesh_obj("FP_SilverHardware", bm_hw)
    finalize_obj(obj_hw, mats["silver"], subsurf=0, smooth=True)

    obj_em = create_mesh_obj("FP_LeafEnamel", bm_em)
    finalize_obj(obj_em, mats["emerald"], subsurf=0, smooth=True)

    return [obj_breeches, obj_boots, obj_soles, obj_hw, obj_em]


# ==============================================================================
# 3. CONTINUOUS SCULPTED & SKINNED ARMS + VAMBRACES + SLEEK 5-FINGERED GLOVES
# ==============================================================================
def build_skinned_arms_and_rig(mats, body_objs):
    arm_data = bpy.data.armatures.new("BoatmanArmature")
    arm_obj = bpy.data.objects.new("BoatmanArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    b_root = eb.new("Root")
    b_root.head = Vector((0.0, -0.64, 0.36))
    b_root.tail = Vector((0.0, -0.64, 0.50))

    b_spine = eb.new("Spine")
    b_spine.head = Vector((0.0, -0.64, 0.50))
    b_spine.tail = Vector((0.0, -0.61, 0.835))
    b_spine.parent = b_root

    joints = {}
    for side, tag in ((-1, "L"), (1, "R")):
        sh = Vector((side * 0.215, -0.595, 0.798))
        el = Vector((side * 0.335, -0.365, 0.655))
        wr = Vector((side * 0.405, -0.155, 0.588))
        gp = Vector((side * 0.412, -0.075, 0.576))

        b_up = eb.new(f"UpperArm.{tag}")
        b_up.head = sh
        b_up.tail = el
        b_up.parent = b_spine
        b_up.align_roll(Vector((0, 0, 1)))

        b_fo = eb.new(f"Forearm.{tag}")
        b_fo.head = el
        b_fo.tail = wr
        b_fo.parent = b_up
        b_fo.align_roll(Vector((0, 0, 1)))

        b_ha = eb.new(f"Hand.{tag}")
        b_ha.head = wr
        b_ha.tail = gp
        b_ha.parent = b_fo
        b_ha.align_roll(Vector((0, 0, 1)))

        joints[tag] = (side, sh, el, wr, gp)

    bpy.ops.object.mode_set(mode="OBJECT")

    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    dvert_layer = bm.verts.layers.deform.new()

    vgroup_names = ["Root", "Spine", "UpperArm.L", "Forearm.L", "Hand.L", "UpperArm.R", "Forearm.R", "Hand.R"]
    vg_idx = {n: i for i, n in enumerate(vgroup_names)}

    def add_weighted_ring_tube(rings, mat_idx, weights_per_ring, closed_u=True, cap_s=False, cap_e=False, us=1.4, vs=2.0):
        vrings, cap_s_v, cap_e_v = loft_tube(
            bm, rings, closed_u=closed_u, cap_start=cap_s, cap_end=cap_e,
            u_scale=us, v_scale=vs, uv_layer=uv, mat_index=mat_idx,
        )
        for vr, wdict in zip(vrings, weights_per_ring):
            for v in vr:
                dv = v[dvert_layer]
                for gname, w in wdict.items():
                    if w > 0.001:
                        dv[vg_idx[gname]] = w
        # CRITICAL: Always assign bone weights to start/end cap center vertices too so fingertips never spike to origin!
        if cap_s_v is not None:
            dv = cap_s_v[dvert_layer]
            for gname, w in weights_per_ring[0].items():
                if w > 0.001:
                    dv[vg_idx[gname]] = w
        if cap_e_v is not None:
            dv = cap_e_v[dvert_layer]
            for gname, w in weights_per_ring[-1].items():
                if w > 0.001:
                    dv[vg_idx[gname]] = w
        return vrings

    for tag, (side, sh, el, wr, gp) in joints.items():
        u_name = f"UpperArm.{tag}"
        f_name = f"Forearm.{tag}"
        h_name = f"Hand.{tag}"

        n_up, n_fo = 10, 12
        pts, t_param = [], []
        # Tuck upper sleeve origin softly inside the draped Lothlorien cloak capelet so ZERO shoulder slit appears!
        sh_tuck = sh + Vector((-side * 0.028, -0.015, -0.022))
        for i in range(n_up):
            t = i / n_up
            pts.append(sh_tuck.lerp(el, t))
            t_param.append(t)
        for i in range(n_fo + 1):
            t = i / n_fo
            pts.append(el.lerp(wr, t))
            t_param.append(1.0 + t)

        frames = frame_along_curve(pts)
        vambrace_start_idx = n_up + 5

        # --- A. Draped Lothlorien Wool Sleeve ---
        sleeve_rings, sleeve_weights = [], []
        for idx in range(vambrace_start_idx + 2):
            pt = pts[idx]
            T, N, B = frames[idx]
            tp = t_param[idx]
            if tp < 1.0:
                r_base = 0.072 - tp * 0.013
                sag = 0.016 * math.sin(tp * math.pi)
                fold_a = 0.0075
            else:
                tf = tp - 1.0
                r_base = 0.059 - tf * 0.015
                sag = 0.008 * (1.0 - tf)
                fold_a = 0.0050

            ring = []
            for s in range(22):
                ang = (s / 22) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                drop = -sag * max(0.0, -sa) ** 1.4
                crease = math.sin(ang * 5.0 + tp * 4.8) * fold_a + math.cos(ang * 9.0 - tp * 3.2) * fold_a * 0.45
                ring.append(pt + B * (ca * (r_base * 0.95 + crease)) + N * (sa * (r_base * 1.02 + crease) + drop))
            sleeve_rings.append(ring)

            if tp < 0.20:
                w_sp = 0.5 * (1.0 - tp / 0.20)
                sleeve_weights.append({"Spine": w_sp, u_name: 1.0 - w_sp})
            elif tp < 0.78:
                sleeve_weights.append({u_name: 1.0})
            elif tp <= 1.22:
                wf = 0.5 - 0.5 * math.cos(((tp - 0.78) / 0.44) * math.pi)
                sleeve_weights.append({u_name: 1.0 - wf, f_name: wf})
            else:
                sleeve_weights.append({f_name: 1.0})

        add_weighted_ring_tube(sleeve_rings, 0, sleeve_weights, closed_u=True, cap_s=True, cap_e=False, us=1.5, vs=2.0)

        # --- B. Embossed Stitched Chestnut Leather Vambrace + 3 Dark Buckled Straps ---
        vam_rings, vam_weights = [], []
        for idx in range(vambrace_start_idx, len(pts)):
            pt = pts[idx]
            T, N, B = frames[idx]
            local_i = idx - vambrace_start_idx
            total_v = len(pts) - 1 - vambrace_start_idx
            tv = local_i / max(1, total_v)
            edge_lip = 0.0040 if (local_i == 0 or local_i == total_v) else 0.0
            rx = (0.055 - tv * 0.014) + edge_lip
            rz = (0.051 - tv * 0.015) + edge_lip
            ring = []
            for s in range(20):
                ang = (s / 20) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                seam = 0.0022 if sa < -0.85 else 0.0
                ring.append(pt + B * (ca * (rx + seam)) + N * (sa * (rz + seam)))
            vam_rings.append(ring)
            if tv > 0.85:
                wh = (tv - 0.85) / 0.15 * 0.35
                vam_weights.append({f_name: 1.0 - wh, h_name: wh})
            else:
                vam_weights.append({f_name: 1.0})

        add_weighted_ring_tube(vam_rings, 1, vam_weights, closed_u=True, cap_s=False, cap_e=False, us=1.4, vs=1.0)

        for frac in (0.20, 0.50, 0.80):
            s_idx = min(len(pts) - 1, max(vambrace_start_idx, vambrace_start_idx + int(round(frac * (len(pts) - 1 - vambrace_start_idx)))))
            pt = pts[s_idx]
            T, N, B = frames[s_idx]
            rx = 0.058 - frac * 0.014
            rz = 0.054 - frac * 0.015
            str_rings = []
            for dt_s in (-0.0065, +0.0065):
                ring = []
                for s in range(18):
                    ang = (s / 18) * math.tau
                    ring.append(pt + T * dt_s + B * (math.cos(ang) * rx) + N * (math.sin(ang) * rz))
                str_rings.append(ring)
            add_weighted_ring_tube(str_rings, 2, [{f_name: 1.0}, {f_name: 1.0}], closed_u=True, us=1.2, vs=0.2)

            b_pos = pt + B * (side * rx * 1.01) + N * (rz * 0.15)
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(b_pos) @ Matrix.Diagonal((0.010, 0.013, 0.009, 1.0)))
            for v in ret["verts"]:
                v[dvert_layer][vg_idx[f_name]] = 1.0
                for f in v.link_faces:
                    f.material_index = 3

        # --- C. SLEEK ANATOMICAL 5-FINGERED DARK LEATHER RIDING GLOVE ---
        fwd_h = (gp - wr).normalized()
        up_tmp = Vector((side * 0.14, 0.0, 1.0)).normalized()
        right_h = fwd_h.cross(up_tmp).normalized()
        up_h = right_h.cross(fwd_h).normalized()
        out_h = right_h * side  # +out_h = pinky outer side, -out_h = thumb inner side!

        def hpt(x_out, y_fwd, z_up):
            return wr + out_h * x_out + fwd_h * y_fwd + up_h * z_up

        palm_slices = [
            (-0.022, 0.039, -0.028, 0.030, 0.000),  # Tapered gauntlet cuff seamlessly tucked inside vambrace!
            (+0.014, 0.039, -0.023, 0.024, 0.001),
            (+0.048, 0.045, -0.022, 0.022, 0.002),
            (+0.076, 0.046, -0.018, 0.021, 0.0038),
            (+0.092, 0.042, -0.010, 0.014, 0.002),
        ]
        p_rings, p_weights = [], []
        for idx, (yf, hw, zb, zt, kb) in enumerate(palm_slices):
            ring = []
            for s in range(18):
                ang = (s / 18) * math.tau
                ca, sa = math.cos(ang), math.sin(ang)
                knuckle = kb * (0.5 + 0.5 * math.cos(ca * math.pi * 4.0)) if sa > 0.25 else 0.0
                palm_cup = 0.007 * (1.0 - ca * ca) if (sa < -0.2 and idx >= 2) else 0.0
                zu = (zt * sa + knuckle) if sa >= 0 else (zb * (-sa) + palm_cup)
                ring.append(hpt(ca * hw, yf, zu))
            p_rings.append(ring)
            p_weights.append({f_name: 0.45, h_name: 0.55} if idx == 0 else {h_name: 1.0})

        add_weighted_ring_tube(p_rings, 2, p_weights, closed_u=True, cap_s=False, cap_e=True, us=1.2, vs=1.0)

        # 4 Individual Curled Leather Fingers rooted seamlessly into the knuckle bridge and wrapped around the 2.8cm oar grip!
        oar_cy, oar_cz, oar_r = 0.080, -0.024, 0.029
        finger_specs = [
            (-0.030, 0.0106, 0.0080, 2.55),  # Index
            (-0.009, 0.0110, 0.0082, 2.65),  # Middle
            (+0.011, 0.0104, 0.0078, 2.60),  # Ring
            (+0.030, 0.0092, 0.0070, 2.45),  # Pinky
        ]
        for fx_out, r0, r1, curl_tot in finger_specs:
            # Start cleanly anchored inside the dorsal knuckle bridge so ZERO gap shows between palm and fingers!
            f_pts = [hpt(fx_out, 0.072, 0.009)]
            f_rads = [r0 * 1.05]
            for k in range(7):
                u = k / 6.0
                ang = 1.46 - u * curl_tot
                cr = oar_r + r0 * (1.0 - 0.14 * u)
                f_pts.append(hpt(fx_out, oar_cy + math.cos(ang) * cr, oar_cz + math.sin(ang) * cr))
                jb = 0.0011 * (math.exp(-((u - 0.34) / 0.09) ** 2) + math.exp(-((u - 0.68) / 0.09) ** 2))
                f_rads.append(r0 + (r1 - r0) * u + jb)
            fframes = frame_along_curve(f_pts)
            frings = []
            for pt, (T, N, B), rad in zip(f_pts, fframes, f_rads):
                frings.append([pt + B * (math.cos(s / 10 * math.tau) * rad * 0.94) + N * (math.sin(s / 10 * math.tau) * rad) for s in range(10)])
            add_weighted_ring_tube(frings, 2, [{h_name: 1.0}] * len(frings), closed_u=True, cap_s=True, cap_e=True, us=0.5, vs=0.8)

        # Sleek Tapered Opposable Thumb pressing cleanly onto the INWARD side of the oar handle!
        th_pts = [
            hpt(-0.034, 0.030, -0.006),
            hpt(-0.044, 0.052, +0.000),
            hpt(-0.044, 0.076, +0.004),
            hpt(-0.035, 0.094, -0.004),
            hpt(-0.022, 0.100, -0.016),
        ]
        th_rads = [0.0128, 0.0114, 0.0102, 0.0090, 0.0076]
        tframes = frame_along_curve(th_pts)
        trings = []
        for pt, (T, N, B), rad in zip(th_pts, tframes, th_rads):
            trings.append([pt + B * (math.cos(s / 10 * math.tau) * rad) + N * (math.sin(s / 10 * math.tau) * rad * 0.90) for s in range(10)])
        add_weighted_ring_tube(trings, 2, [{h_name: 1.0}] * len(trings), closed_u=True, cap_s=True, cap_e=True, us=0.5, vs=0.6)

    arms_obj = create_mesh_obj(
        "FP_Arms_Skinned",
        bm,
        materials=[mats["cloak"], mats["leather"], mats["dark_leather"], mats["silver"]],
    )
    for p in arms_obj.data.polygons:
        p.use_smooth = True

    for gname in vgroup_names:
        arms_obj.vertex_groups.new(name=gname)

    arms_obj.parent = arm_obj
    mod_a = arms_obj.modifiers.new("Armature", "ARMATURE")
    mod_a.object = arm_obj

    for obj in body_objs:
        if obj.name in ("FP_Tunic", "FP_Cloak", "FP_HeadHair", "FP_SilverHardware", "FP_LeafEnamel"):
            for gname in ("Root", "Spine"):
                obj.vertex_groups.new(name=gname)
            vg_r = obj.vertex_groups["Root"]
            vg_s = obj.vertex_groups["Spine"]
            for v in obj.data.vertices:
                t_sw = max(0.0, min(1.0, (v.co.z - 0.46) / 0.22))
                if t_sw > 0.001:
                    vg_s.add([v.index], t_sw, "REPLACE")
                if 1.0 - t_sw > 0.001:
                    vg_r.add([v.index], 1.0 - t_sw, "REPLACE")
            obj.parent = arm_obj
            m = obj.modifiers.new("Armature", "ARMATURE")
            m.object = arm_obj
        else:
            obj.parent = arm_obj

    return arm_obj, arms_obj


def render_preview(arm_obj):
    bpy.ops.import_scene.gltf(filepath=BOAT_GLB)
    for o in list(bpy.data.objects):
        if o.name.startswith("Rower"):
            o.hide_render = True
            o.hide_viewport = True

    world = bpy.data.worlds.new("PrevWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.36, 0.42, 0.48, 1.0)
        bg.inputs[1].default_value = 0.90

    sun_data = bpy.data.lights.new("Sun", type="SUN")
    sun_data.energy = 3.4
    sun_data.color = (1.0, 0.90, 0.76)
    sun = bpy.data.objects.new("Sun", sun_data)
    sun.rotation_euler = Euler((0.68, 0.15, -0.55), "XYZ")
    bpy.context.collection.objects.link(sun)

    cam_data = bpy.data.cameras.new("PrevCam")
    cam_data.lens = 24.0
    cam = bpy.data.objects.new("PrevCam", cam_data)
    # Over-the-hood look-down camera matching Bow POV max downward tilt (0, -0.64, 1.80) looking down at boatman & oars!
    cam.location = Vector((0.0, -0.64, 1.80))
    direction = Vector((0.0, -0.18, 0.42)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 800
    scene.render.image_settings.media_type = "IMAGE"
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = PREVIEW_PNG
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Rendered {PREVIEW_PNG}")


def main():
    clear_scene()

    mats = {
        "cloak": make_pbr_mat(
            "RangerCloakWool", base_prefix="ranger_cloak",
            tint=(0.48, 0.56, 0.44, 1.0), roughness=0.90, uv_scale=4.2,
            normal_str=1.35, sheen=0.14, sheen_tint=(0.24, 0.30, 0.22, 1.0), double_sided=True,
        ),
        "tunic": make_pbr_mat(
            "RangerTunicHerringbone", base_prefix="ranger_tunic",
            tint=(0.40, 0.44, 0.38, 1.0), roughness=0.88, uv_scale=4.6,
            normal_str=1.20, sheen=0.10, sheen_tint=(0.20, 0.24, 0.20, 1.0), double_sided=True,
        ),
        "breeches": make_pbr_mat(
            "RangerBreechesCloth", base_prefix="ranger_tunic",
            tint=(0.26, 0.28, 0.27, 1.0), roughness=0.92, uv_scale=5.0,
            normal_str=1.05, sheen=0.06, sheen_tint=(0.16, 0.18, 0.18, 1.0), double_sided=False,
        ),
        "leather": make_pbr_mat(
            "RangerLeatherChestnut", base_prefix="ranger_leather",
            tint=(0.88, 0.72, 0.58, 1.0), roughness=0.52, uv_scale=3.6,
            normal_str=1.25, double_sided=False,
        ),
        "dark_leather": make_pbr_mat(
            "RangerLeatherEspresso", base_prefix="ranger_leather",
            tint=(0.38, 0.28, 0.22, 1.0), roughness=0.46, uv_scale=4.4,
            normal_str=1.30, double_sided=False,
        ),
        "silver": make_pbr_mat(
            "ElvenAgedSilver", base_prefix=None,
            tint=(0.64, 0.67, 0.65, 1.0), roughness=0.34, metallic=0.86,
        ),
        "emerald": make_pbr_mat(
            "LorienLeafEmerald", base_prefix=None,
            tint=(0.12, 0.42, 0.22, 1.0), roughness=0.22, metallic=0.18,
        ),
        "hair": make_pbr_mat(
            "RangerDarkHair", base_prefix="ranger_leather",
            tint=(0.18, 0.13, 0.10, 1.0), roughness=0.66, uv_scale=6.0, normal_str=1.1,
        ),
    }

    obj_tunic, obj_cloak, obj_head = build_tunic_and_cloak(mats)
    lower_objs = build_legs_and_boots(mats)
    all_body = [obj_tunic, obj_cloak, obj_head] + lower_objs
    arm_obj, arms_obj = build_skinned_arms_and_rig(mats, all_body)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_skins=True,
        export_all_influences=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=85,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_generic_quantization=12,
    )
    sz_kb = os.path.getsize(OUT_GLB) / 1024.0
    print(f"[EXPORT] Saved {OUT_GLB} ({sz_kb:.1f} KB)")

    render_preview(arm_obj)


if __name__ == "__main__":
    main()
