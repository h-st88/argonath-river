import bpy
import os
import json
import struct

ROOT = "/Users/harisson/.gemini/antigravity/scratch/argonath-river"
SRC_DIR = os.path.join(ROOT, "work", "models_uncompressed")
DST_DIR = os.path.join(ROOT, "public", "models")


def read_glb_node_names(path):
    with open(path, "rb") as f:
        data = f.read()
    json_len = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + json_len].decode("utf-8"))
    return sorted(n.get("name", "") for n in gltf.get("nodes", []) if n.get("name"))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


total_before = 0
total_after = 0

for fname in sorted(os.listdir(SRC_DIR)):
    if not fname.endswith(".glb"):
        continue
    src = os.path.join(SRC_DIR, fname)
    dst = os.path.join(DST_DIR, fname)
    before_sz = os.path.getsize(src)
    before_nodes = read_glb_node_names(src)

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=src)

    bpy.ops.export_scene.gltf(
        filepath=dst,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=84,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=10,
        export_draco_generic_quantization=12,
    )

    after_sz = os.path.getsize(dst)
    after_nodes = read_glb_node_names(dst)
    total_before += before_sz
    total_after += after_sz
    pct = (1.0 - after_sz / max(1, before_sz)) * 100.0
    missing = set(before_nodes) - set(after_nodes)
    print(
        f"[COMPRESS] {fname:<24} {before_sz/1048576:5.2f} MB -> {after_sz/1048576:5.2f} MB "
        f"(-{pct:4.1f}%) | nodes ok={len(missing)==0} missing={sorted(missing)}"
    )

print(
    f"[COMPRESS] TOTAL: {total_before/1048576:.2f} MB -> {total_after/1048576:.2f} MB "
    f"(-{(1.0 - total_after/max(1, total_before))*100:.1f}%)"
)
