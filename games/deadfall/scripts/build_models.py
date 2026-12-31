#!/usr/bin/env python3
"""Build high-detail sculpted, articulated, UV-unwrapped & vertex-colored .glb models for Deadfall Protocol."""
import os
import math
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_DIR = "/workspace/assets/models"
TEX_DIR = "/workspace/assets/textures"
TMP_DIR = "/tmp/deadfall_tex"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)

RUST_TEX = os.path.join(TMP_DIR, "rusted_metal.png")
if os.path.exists(os.path.join(TEX_DIR, "rusted_metal.png")):
    shutil.copy2(os.path.join(TEX_DIR, "rusted_metal.png"), RUST_TEX)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(
    name,
    base_color,
    roughness=0.65,
    metallic=0.1,
    emission=None,
    emission_strength=0.0,
    image_path=None,
    tex_mix=0.65,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    # Note: glTF 2.0 automatically multiplies baseColorFactor * COLOR_0 (vertex AO) at runtime.
    # For untextured materials, leave Base Color unlinked so glTF exports exact baseColorFactor!
    if image_path and os.path.exists(image_path):
        img = bpy.data.images.load(image_path, check_existing=True)
        img.pack()
        tex_node = nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        mix_tex = nodes.new("ShaderNodeMix")
        mix_tex.data_type = "RGBA"
        mix_tex.blend_type = "MULTIPLY"
        mix_tex.inputs["Factor"].default_value = tex_mix
        mix_tex.inputs[7].default_value = (*base_color, 1.0)
        links.new(tex_node.outputs["Color"], mix_tex.inputs[6])
        links.new(mix_tex.outputs[2], bsdf.inputs["Base Color"])

    return mat


def set_smooth(obj, smooth=True):
    mesh = obj.data
    if not isinstance(mesh, bpy.types.Mesh):
        return
    for poly in mesh.polygons:
        poly.use_smooth = smooth


def add_uv_and_ao(obj, top_tint=(1.0, 1.0, 1.0), bot_tint=(0.56, 0.54, 0.58), smooth=False):
    """Ensure every mesh has valid TEXCOORD_0 (cubic UV projection) and COLOR_0 vertical + normal AO."""
    mesh = obj.data
    if not isinstance(mesh, bpy.types.Mesh):
        return
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    col_layer = bm.loops.layers.color.verify()

    zs = [v.co.z for v in bm.verts]
    zmin = min(zs) if zs else 0.0
    zmax = max(zs) if zs else 1.0
    zspan = max(zmax - zmin, 1e-4)

    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        # Subtle upward normal brightening for sculptural readability
        n_boost = 0.88 + 0.14 * max(0.0, n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * 0.5, co.y * 0.5
            elif ax >= ay:
                u, v = co.y * 0.5, co.z * 0.5
            else:
                u, v = co.x * 0.5, co.z * 0.5
            loop[uv_layer].uv = (u, v)
            t = max(0.0, min(1.0, (co.z - zmin) / zspan))
            r = min(1.0, (bot_tint[0] + (top_tint[0] - bot_tint[0]) * t) * n_boost)
            g = min(1.0, (bot_tint[1] + (top_tint[1] - bot_tint[1]) * t) * n_boost)
            b = min(1.0, (bot_tint[2] + (top_tint[2] - bot_tint[2]) * t) * n_boost)
            loop[col_layer] = (r, g, b, 1.0)

    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    if smooth:
        set_smooth(obj, True)


def create_beveled_box(
    name,
    size,
    location,
    mat,
    bevel=0.04,
    rotation=(0, 0, 0),
    taper_top=1.0,
    taper_y_top=None,
    smooth=False,
):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    ty = taper_y_top if taper_y_top is not None else taper_top
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
        if v.co.z > 0:
            v.co.x *= taper_top
            v.co.y *= ty
    if bevel > 0:
        bmesh.ops.bevel(
            bm,
            geom=bm.edges[:],
            offset=bevel,
            segments=2,
            affect="EDGES",
            clamp_overlap=True,
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    add_uv_and_ao(obj, smooth=smooth)
    return obj


def create_cylinder_part(
    name, radius_bot, radius_top, depth, location, mat, segments=14, rotation=(0, 0, 0), smooth=True
):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius_bot,
        radius2=radius_top,
        depth=depth,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    add_uv_and_ao(obj, smooth=smooth)
    return obj


def create_organic_tube(name, rings, mat, segs=12, location=(0, 0, 0), rotation=(0, 0, 0)):
    """Create a sculpted organic lofted mesh from a list of (x_off, y_off, z, rx, ry) rings."""
    bm = bmesh.new()
    ring_verts = []
    for cx, cy, z, rx, ry in rings:
        rv = []
        for i in range(segs):
            ang = 2.0 * math.pi * i / segs
            x = cx + math.cos(ang) * rx
            y = cy + math.sin(ang) * ry
            rv.append(bm.verts.new((x, y, z)))
        ring_verts.append(rv)

    for r_idx in range(len(ring_verts) - 1):
        r0 = ring_verts[r_idx]
        r1 = ring_verts[r_idx + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    bm.faces.new(list(reversed(ring_verts[0])))
    bm.faces.new(ring_verts[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    add_uv_and_ao(obj, smooth=True)
    return obj


def join_objects(objs, name, keep_origin=(0.0, 0.0, 0.0)):
    """Join meshes into one object whose origin sits at keep_origin."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = name
    # Shift vertices so object origin is exactly keep_origin
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ox, oy, oz = keep_origin
    if ox != 0.0 or oy != 0.0 or oz != 0.0:
        for v in res.data.vertices:
            v.co.x -= ox
            v.co.y -= oy
            v.co.z -= oz
        res.data.update()
        res.location = (ox, oy, oz)
    return res


def ground_root(objs):
    """Shift all top-level objects so global minimum Z is exactly 0.0."""
    min_z = 1e9
    for obj in objs:
        if obj.type == "MESH":
            for v in obj.data.vertices:
                wz = (obj.matrix_world @ v.co).z
                if wz < min_z:
                    min_z = wz
    if min_z < 1e8 and abs(min_z) > 1e-5:
        for obj in objs:
            if obj.parent is None:
                obj.location.z -= min_z


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_lights=False,
        export_image_format="WEBP",
        export_image_quality=85,
        export_attributes=True,
    )
    print(f"Exported {filename} ({os.path.getsize(path) // 1024} KB)")


# =============================================================================
# 1. DESTROYED VEHICLES (Abandoned Car, Police Cruiser, Military Truck)
# =============================================================================
def build_abandoned_car(filename="abandoned_car.glb", body_col=(0.44, 0.36, 0.32), is_police=False):
    clear_scene()
    m_body = make_mat("CarBody", body_col, roughness=0.68, metallic=0.45, image_path=RUST_TEX, tex_mix=0.58)
    m_roof = make_mat(
        "CarRoof",
        (0.75, 0.76, 0.78) if is_police else (body_col[0] * 0.9, body_col[1] * 0.9, body_col[2] * 0.9),
        roughness=0.62,
        metallic=0.42,
        image_path=RUST_TEX,
        tex_mix=0.45,
    )
    m_dark = make_mat("CarDark", (0.14, 0.15, 0.17), roughness=0.78, metallic=0.35)
    m_glass = make_mat("CarGlass", (0.16, 0.22, 0.28), roughness=0.14, metallic=0.35)
    m_tire = make_mat("CarTire", (0.10, 0.10, 0.11), roughness=0.92, metallic=0.05)
    m_rim = make_mat("CarRim", (0.52, 0.53, 0.56), roughness=0.35, metallic=0.82)
    m_head = make_mat("CarHead", (0.85, 0.80, 0.65), roughness=0.25, metallic=0.2)
    m_tail = make_mat("CarTail", (0.65, 0.14, 0.12), roughness=0.30, metallic=0.2)
    m_red_bar = make_mat("PolRed", (1.0, 0.12, 0.12), roughness=0.2, metallic=0.1, emission=(1.0, 0.12, 0.12), emission_strength=2.4)
    m_blue_bar = make_mat("PolBlue", (0.15, 0.45, 1.0), roughness=0.2, metallic=0.1, emission=(0.15, 0.45, 1.0), emission_strength=2.4)

    parts = []
    # Main lower body / fenders
    parts.append(create_beveled_box("LowerBody", (1.88, 4.42, 0.52), (0, 0.0, 0.58), m_body, bevel=0.08))
    # Slightly popped/dented front hood
    parts.append(create_beveled_box("Hood", (1.76, 1.38, 0.14), (0, 1.46, 0.87), m_body, bevel=0.04, rotation=(0.045, 0.02, 0)))
    # Rear trunk deck
    parts.append(create_beveled_box("Trunk", (1.78, 1.02, 0.18), (0, -1.62, 0.86), m_body, bevel=0.05))
    # Cabin roof & pillars (creates real hollow-looking greenhouse instead of a solid brick)
    parts.append(create_beveled_box("Roof", (1.52, 1.72, 0.10), (0, -0.15, 1.44), m_roof, bevel=0.04))
    # A, B, C Pillars
    for sx in (-0.72, 0.72):
        parts.append(create_beveled_box(f"PillarA_{sx}", (0.10, 0.12, 0.66), (sx, 0.72, 1.13), m_body, bevel=0.02, rotation=(-0.45, 0, 0)))
        parts.append(create_beveled_box(f"PillarB_{sx}", (0.10, 0.14, 0.58), (sx, -0.12, 1.15), m_body, bevel=0.02))
        parts.append(create_beveled_box(f"PillarC_{sx}", (0.12, 0.18, 0.64), (sx, -1.00, 1.13), m_body, bevel=0.02, rotation=(0.42, 0, 0)))
    # Recessed dark cabin interior & shattered windshield/rear glass
    parts.append(create_beveled_box("CabinInterior", (1.42, 1.56, 0.48), (0, -0.15, 1.12), m_dark, bevel=0.03))
    parts.append(create_beveled_box("Windshield", (1.44, 0.06, 0.62), (0, 0.74, 1.14), m_glass, bevel=0.01, rotation=(-0.46, 0, 0)))
    parts.append(create_beveled_box("RearGlass", (1.42, 0.06, 0.58), (0, -1.02, 1.14), m_glass, bevel=0.01, rotation=(0.44, 0, 0)))
    # Side mirrors
    for sx in (-0.98, 0.98):
        parts.append(create_beveled_box(f"Mirror_{sx}", (0.18, 0.12, 0.10), (sx, 0.58, 0.96), m_dark, bevel=0.02))

    # Front grille, bumper, headlights & rear bumper, taillights
    parts.append(create_beveled_box("FrontBumper", (1.94, 0.24, 0.24), (0, 2.24, 0.42), m_dark, bevel=0.04))
    parts.append(create_beveled_box("RearBumper", (1.94, 0.22, 0.24), (0, -2.24, 0.42), m_dark, bevel=0.04))
    parts.append(create_beveled_box("Grille", (1.12, 0.08, 0.22), (0, 2.22, 0.68), m_dark, bevel=0.02))
    for sx in (-0.68, 0.68):
        parts.append(create_beveled_box(f"HL_{sx}", (0.34, 0.10, 0.16), (sx, 2.21, 0.70), m_head, bevel=0.02))
        parts.append(create_beveled_box(f"TL_{sx}", (0.36, 0.09, 0.15), (sx, -2.21, 0.70), m_tail, bevel=0.02))
    # Wheel arch flares
    for wx in (-0.93, 0.93):
        for wy in (-1.36, 1.36):
            parts.append(create_beveled_box(f"Arch_{wx}_{wy}", (0.14, 0.86, 0.12), (wx, wy, 0.74), m_dark, bevel=0.03))
            # Detailed Wheel + Rim + Hub
            parts.append(create_cylinder_part(f"Tire_{wx}_{wy}", 0.36, 0.36, 0.26, (wx, wy, 0.36), m_tire, 18, (0, math.pi / 2, 0)))
            parts.append(create_cylinder_part(f"Rim_{wx}_{wy}", 0.22, 0.22, 0.28, (wx, wy, 0.36), m_rim, 12, (0, math.pi / 2, 0)))
            parts.append(create_cylinder_part(f"Hub_{wx}_{wy}", 0.08, 0.08, 0.30, (wx, wy, 0.36), m_dark, 8, (0, math.pi / 2, 0)))

    if is_police:
        # Push-bar on front + roof lightbar
        parts.append(create_beveled_box("PushBarL", (0.08, 0.14, 0.48), (-0.42, 2.38, 0.58), m_dark, bevel=0.02))
        parts.append(create_beveled_box("PushBarR", (0.08, 0.14, 0.48), (0.42, 2.38, 0.58), m_dark, bevel=0.02))
        parts.append(create_beveled_box("PushBarH", (0.94, 0.08, 0.08), (0, 2.40, 0.72), m_dark, bevel=0.015))
        parts.append(create_beveled_box("LightBarBase", (1.20, 0.24, 0.08), (0, -0.05, 1.52), m_dark, bevel=0.02))
        parts.append(create_beveled_box("LightBarRed", (0.48, 0.20, 0.11), (-0.34, -0.05, 1.59), m_red_bar, bevel=0.02))
        parts.append(create_beveled_box("LightBarBlue", (0.48, 0.20, 0.11), (0.34, -0.05, 1.59), m_blue_bar, bevel=0.02))

    car = join_objects(parts, "PoliceCar" if is_police else "AbandonedCar")
    bpy.context.view_layer.update()
    ground_root([car])
    export_glb(filename)


def build_military_truck():
    clear_scene()
    m_olive = make_mat("MilOlive", (0.30, 0.35, 0.25), roughness=0.68, metallic=0.35, image_path=RUST_TEX, tex_mix=0.55)
    m_canvas = make_mat("MilCanvas", (0.34, 0.33, 0.27), roughness=0.90, metallic=0.02)
    m_dark = make_mat("MilDark", (0.14, 0.15, 0.14), roughness=0.78, metallic=0.38)
    m_glass = make_mat("MilGlass", (0.14, 0.20, 0.22), roughness=0.18, metallic=0.3)
    m_tire = make_mat("MilTire", (0.09, 0.09, 0.10), roughness=0.95, metallic=0.05)
    m_head = make_mat("MilHead", (0.88, 0.84, 0.70), roughness=0.25, metallic=0.2)

    parts = []
    parts.append(create_beveled_box("Frame", (2.22, 6.35, 0.42), (0, 0, 0.80), m_dark, bevel=0.05))
    parts.append(create_beveled_box("Hood", (2.12, 1.82, 0.88), (0, 2.28, 1.36), m_olive, bevel=0.06, taper_top=0.92))
    parts.append(create_beveled_box("Cab", (2.26, 1.58, 1.42), (0, 0.82, 1.78), m_olive, bevel=0.06))
    parts.append(create_beveled_box("CabGlass", (2.06, 1.62, 0.56), (0, 0.82, 2.02), m_glass, bevel=0.03))
    parts.append(create_beveled_box("RoofHatch", (0.72, 0.65, 0.10), (0.35, 0.82, 2.52), m_dark, bevel=0.02))
    parts.append(create_cylinder_part("Exhaust", 0.08, 0.08, 1.95, (-1.18, 0.06, 1.72), m_dark, 10))
    # Rear cargo bed + ribbed canvas canopy
    parts.append(create_beveled_box("CargoBed", (2.38, 3.55, 0.74), (0, -1.52, 1.38), m_olive, bevel=0.05))
    parts.append(create_beveled_box("Canopy", (2.30, 3.42, 1.30), (0, -1.52, 2.34), m_canvas, bevel=0.18, taper_top=0.86))
    # Canvas support ribs
    for ry in (-2.9, -2.0, -1.1, -0.2):
        parts.append(create_beveled_box(f"Rib_{ry}", (2.34, 0.08, 1.32), (0, ry, 2.35), m_dark, bevel=0.02, taper_top=0.86))
    # Bullbar & headlights
    parts.append(create_beveled_box("Bullbar", (2.28, 0.24, 0.58), (0, 3.24, 1.05), m_dark, bevel=0.03))
    for sx in (-0.82, 0.82):
        parts.append(create_beveled_box(f"MHL_{sx}", (0.28, 0.10, 0.20), (sx, 3.18, 1.32), m_head, bevel=0.02))
    # Fuel tanks on sides
    for sx in (-1.15, 1.15):
        parts.append(create_cylinder_part(f"Fuel_{sx}", 0.24, 0.24, 0.92, (sx, 0.35, 0.76), m_dark, 12, (math.pi / 2, 0, 0)))
    # 6 heavy off-road wheels
    for wx in (-1.14, 1.14):
        for wy in (-2.28, -0.96, 2.18):
            parts.append(create_cylinder_part(f"MTire_{wx}_{wy}", 0.54, 0.54, 0.38, (wx, wy, 0.54), m_tire, 18, (0, math.pi / 2, 0)))
            parts.append(create_cylinder_part(f"MRim_{wx}_{wy}", 0.28, 0.28, 0.41, (wx, wy, 0.54), m_olive, 12, (0, math.pi / 2, 0)))
            parts.append(create_cylinder_part(f"MHub_{wx}_{wy}", 0.11, 0.11, 0.44, (wx, wy, 0.54), m_dark, 8, (0, math.pi / 2, 0)))

    truck = join_objects(parts, "MilitaryTruck")
    bpy.context.view_layer.update()
    ground_root([truck])
    export_glb("military_truck.glb")


def build_supply_crate():
    clear_scene()
    m_case = make_mat("CrateCase", (0.28, 0.35, 0.26), roughness=0.60, metallic=0.35, image_path=RUST_TEX, tex_mix=0.45)
    m_trim = make_mat("CrateTrim", (0.16, 0.18, 0.18), roughness=0.48, metallic=0.72)
    m_glow = make_mat("CrateGlow", (0.25, 0.95, 0.55), roughness=0.25, metallic=0.1, emission=(0.2, 1.0, 0.55), emission_strength=2.2)

    parts = [
        create_beveled_box("CrateBody", (0.98, 0.68, 0.52), (0, 0, 0.26), m_case, bevel=0.04),
        create_beveled_box("CrateLid", (1.04, 0.74, 0.12), (0, 0, 0.54), m_trim, bevel=0.03),
        create_beveled_box("StrapL", (0.10, 0.76, 0.58), (-0.30, 0, 0.30), m_trim, bevel=0.015),
        create_beveled_box("StrapR", (0.10, 0.76, 0.58), (0.30, 0, 0.30), m_trim, bevel=0.015),
        create_beveled_box("LatchL", (0.08, 0.08, 0.14), (-0.30, 0.37, 0.48), m_trim, bevel=0.01),
        create_beveled_box("LatchR", (0.08, 0.08, 0.14), (0.30, 0.37, 0.48), m_trim, bevel=0.01),
        create_beveled_box("GlowStrip", (0.44, 0.75, 0.08), (0, 0, 0.40), m_glow, bevel=0.01),
    ]
    crate = join_objects(parts, "SupplyCrate")
    bpy.context.view_layer.update()
    ground_root([crate])
    export_glb("supply_crate.glb")


# =============================================================================
# 2. DETAILED ANATOMICAL ZOMBIE MODELS (Walker, Runner, Crawler, Tank, Boss)
# =============================================================================
def build_zombie(
    filename,
    scale_w=1.0,
    scale_h=1.0,
    skin_col=(0.44, 0.48, 0.40),
    cloth_col=(0.24, 0.26, 0.28),
    pants_col=(0.18, 0.20, 0.24),
    eye_col=(1.0, 0.28, 0.10),
    armored=False,
    boss=False,
    runner=False,
    crawler=False,
):
    """Build articulated multi-part anatomical zombie with named pivots:
    Torso, Head, ArmL, ForearmL, ArmR, ForearmR, LegL, ShinL, LegR, ShinR.
    Forward direction is -Y in Blender -> +Z in Three.js (matching lookAt).
    """
    clear_scene()
    m_skin = make_mat("ZSkin", skin_col, roughness=0.72, metallic=0.04)
    m_wound = make_mat("ZWound", (0.34, 0.07, 0.06), roughness=0.35, metallic=0.08)
    m_bone = make_mat("ZBone", (0.72, 0.68, 0.58), roughness=0.58, metallic=0.05)
    m_cloth = make_mat("ZCloth", cloth_col, roughness=0.88, metallic=0.04)
    m_pants = make_mat("ZPants", pants_col, roughness=0.90, metallic=0.04)
    m_boot = make_mat("ZBoot", (0.12, 0.11, 0.10), roughness=0.78, metallic=0.12)
    m_armor = make_mat("ZArmor", (0.20, 0.23, 0.26), roughness=0.45, metallic=0.68, image_path=RUST_TEX, tex_mix=0.45)
    m_eye = make_mat("ZEye", eye_col, roughness=0.2, metallic=0.1, emission=eye_col, emission_strength=2.6)
    m_bio = make_mat("ZBio", (0.98, 0.22, 0.12), roughness=0.30, metallic=0.1, emission=(1.0, 0.18, 0.08), emission_strength=2.6)
    m_mouth = make_mat("ZMouth", (0.16, 0.04, 0.04), roughness=0.5, metallic=0.0)

    hip_z = 0.24 if crawler else 0.88 * scale_h

    root = bpy.data.objects.new("ZombieRoot", None)
    bpy.context.collection.objects.link(root)

    # --- TORSO (Origin at pelvis/hip pivot) ---
    torso_parts = []
    torso_h = 0.62 * scale_h

    # Sculpted anatomical torso loft (pelvis -> gaunt waist -> broad ribcage -> shoulders)
    torso_rings = [
        (0, 0.0, 0.00, 0.17 * scale_w, 0.12 * scale_w),
        (0, 0.01, torso_h * 0.16, 0.18 * scale_w, 0.13 * scale_w),
        (0, 0.02, torso_h * 0.36, 0.15 * scale_w, 0.11 * scale_w),  # narrow decayed waist
        (0, -0.01, torso_h * 0.64, 0.23 * scale_w, 0.15 * scale_w),  # ribcage
        (0, -0.02, torso_h * 0.88, 0.25 * scale_w, 0.14 * scale_w),  # upper chest / shoulders
        (0, 0.00, torso_h * 1.00, 0.15 * scale_w, 0.10 * scale_w),  # collar
    ]
    torso_parts.append(create_organic_tube("TorsoCore", torso_rings, m_armor if armored else m_cloth, segs=12))

    # Tattered jacket lapels / hanging cloth shreds
    if not armored and not boss:
        torso_parts.append(create_beveled_box("ShredL", (0.14 * scale_w, 0.16 * scale_w, 0.24 * scale_h), (-0.13 * scale_w, -0.04 * scale_w, 0.06 * scale_h), m_cloth, bevel=0.02, rotation=(0.12, 0.08, 0)))
        torso_parts.append(create_beveled_box("ShredR", (0.13 * scale_w, 0.14 * scale_w, 0.20 * scale_h), (0.12 * scale_w, 0.03 * scale_w, 0.08 * scale_h), m_cloth, bevel=0.02, rotation=(-0.10, -0.06, 0)))

    # Exposed bloodied chest cavity & ribs
    torso_parts.append(create_beveled_box("ChestWound", (0.20 * scale_w, 0.08 * scale_w, 0.22 * scale_h), (0.02 * scale_w, -0.12 * scale_w, torso_h * 0.56), m_wound, bevel=0.025, smooth=True))
    for r_i in range(3):
        rz = torso_h * (0.47 + r_i * 0.08)
        torso_parts.append(create_beveled_box(f"Rib_{r_i}", (0.22 * scale_w, 0.04 * scale_w, 0.024 * scale_h), (0.02 * scale_w, -0.14 * scale_w, rz), m_bone, bevel=0.006))

    # Spine ridge along back
    for s_i in range(4):
        sz = torso_h * (0.25 + s_i * 0.18)
        torso_parts.append(create_beveled_box(f"Vert_{s_i}", (0.055 * scale_w, 0.06 * scale_w, 0.065 * scale_h), (0, 0.14 * scale_w, sz), m_bone if not armored else m_armor, bevel=0.012))

    # Shoulder deltoid caps so arms blend seamlessly into torso
    for sx in (-0.24 * scale_w, 0.24 * scale_w):
        torso_parts.append(create_beveled_box(f"Delt_{sx}", (0.14 * scale_w, 0.15 * scale_w, 0.14 * scale_h), (sx, -0.01 * scale_w, torso_h * 0.86), m_armor if armored else m_cloth, bevel=0.045, smooth=True))

    if armored:
        torso_parts.append(create_beveled_box("RiotPlate", (0.44 * scale_w, 0.30 * scale_w, 0.38 * scale_h), (0, -0.02 * scale_w, torso_h * 0.64), m_armor, bevel=0.05))
        torso_parts.append(create_beveled_box("PauldronL", (0.20 * scale_w, 0.24 * scale_w, 0.18 * scale_h), (-0.28 * scale_w, 0, torso_h * 0.88), m_armor, bevel=0.04))
        torso_parts.append(create_beveled_box("PauldronR", (0.20 * scale_w, 0.24 * scale_w, 0.18 * scale_h), (0.28 * scale_w, 0, torso_h * 0.88), m_armor, bevel=0.04))
        torso_parts.append(create_beveled_box("Belt", (0.40 * scale_w, 0.28 * scale_w, 0.09 * scale_h), (0, 0, torso_h * 0.16), m_boot, bevel=0.02))

    if boss:
        for i in range(5):
            torso_parts.append(create_cylinder_part(f"Spine_{i}", 0.08 * scale_w, 0.012, 0.42 * scale_h, (0, 0.19 * scale_w, (0.20 + i * 0.10) * scale_h), m_bio, 8, (0.58, 0, 0)))
        torso_parts.append(create_beveled_box("BioCore", (0.28 * scale_w, 0.15 * scale_w, 0.26 * scale_h), (0, -0.14 * scale_w, torso_h * 0.58), m_bio, bevel=0.05, smooth=True))
        torso_parts.append(create_beveled_box("MutHump", (0.34 * scale_w, 0.24 * scale_w, 0.24 * scale_h), (0.14 * scale_w, 0.06 * scale_w, torso_h * 0.92), m_skin, bevel=0.06, smooth=True))

    if crawler:
        # Mangled bloody lower torso shreds trailing behind
        torso_parts.append(create_beveled_box("CrawlerStump", (0.28 * scale_w, 0.20 * scale_w, 0.16 * scale_h), (0, 0.04 * scale_w, -0.06), m_wound, bevel=0.04, smooth=True))
        torso_parts.append(create_beveled_box("TrailCloth", (0.26 * scale_w, 0.24 * scale_w, 0.22 * scale_h), (0, 0.08 * scale_w, -0.14), m_pants, bevel=0.03))

    torso = join_objects(torso_parts, "Torso")
    torso.parent = root
    torso.location = (0, 0, hip_z)

    # --- HEAD (Origin at neck pivot, parented to Torso) ---
    head_parts = []
    hr = 0.135 * scale_w
    # Neck column
    head_parts.append(create_cylinder_part("Neck", hr * 0.52, hr * 0.46, hr * 0.85, (0, 0.02 * hr, hr * 0.32), m_skin, 10))
    # Sculpted cranium
    cranium_rings = [
        (0, 0.0, hr * 0.65, hr * 0.72, hr * 0.82),
        (0, -0.05 * hr, hr * 1.15, hr * 0.88, hr * 0.96),
        (0, -0.02 * hr, hr * 1.65, hr * 0.86, hr * 0.94),
        (0, 0.04 * hr, hr * 2.02, hr * 0.66, hr * 0.74),
        (0, 0.05 * hr, hr * 2.18, hr * 0.35, hr * 0.40),
    ]
    head_parts.append(create_organic_tube("Cranium", cranium_rings, m_skin, segs=12))
    # Prominent brow ridge
    head_parts.append(create_beveled_box("Brow", (hr * 1.48, hr * 0.42, hr * 0.26), (0, -hr * 0.86, hr * 1.44), m_skin, bevel=hr * 0.08, smooth=True))
    # Sunken dark eye sockets + small intense glowing eyes
    for ex in (-hr * 0.35, hr * 0.35):
        head_parts.append(create_beveled_box(f"Socket_{ex}", (hr * 0.36, hr * 0.16, hr * 0.24), (ex, -hr * 0.88, hr * 1.24), m_mouth, bevel=0.008))
        head_parts.append(create_beveled_box(f"Eye_{ex}", (hr * 0.18, hr * 0.10, hr * 0.12), (ex, -hr * 0.95, hr * 1.24), m_eye, bevel=0.004))
    # Gaunt open jaw + dark mouth cavity + teeth strip
    head_parts.append(create_beveled_box("MouthCav", (hr * 0.72, hr * 0.32, hr * 0.32), (0, -hr * 0.78, hr * 0.74), m_mouth, bevel=0.01))
    head_parts.append(create_beveled_box("Teeth", (hr * 0.62, hr * 0.10, hr * 0.08), (0, -hr * 0.92, hr * 0.86), m_bone, bevel=0.004))
    head_parts.append(create_beveled_box("Jaw", (hr * 1.02, hr * 0.96, hr * 0.36), (0, -hr * 0.24, hr * 0.46), m_skin, bevel=hr * 0.12, rotation=(0.18, 0, 0), smooth=True))
    # Blood around mouth/chin
    head_parts.append(create_beveled_box("BloodChin", (hr * 0.64, hr * 0.22, hr * 0.24), (0, -hr * 0.72, hr * 0.48), m_wound, bevel=0.015, smooth=True))

    if armored:
        head_parts.append(create_beveled_box("RiotHelmet", (hr * 1.92, hr * 2.08, hr * 1.18), (0, 0.04 * hr, hr * 1.66), m_armor, bevel=hr * 0.36, smooth=True))
        head_parts.append(create_beveled_box("VisorRim", (hr * 1.68, hr * 0.32, hr * 0.18), (0, -hr * 0.98, hr * 1.54), m_boot, bevel=0.01))
    if boss:
        for sx in (-hr * 0.65, hr * 0.65):
            head_parts.append(create_cylinder_part(f"Horn_{sx}", hr * 0.24, hr * 0.04, hr * 1.2, (sx, -hr * 0.15, hr * 2.25), m_bone, 8, (0.35, -0.35 if sx > 0 else 0.35, 0)))

    head = join_objects(head_parts, "Head")
    head.parent = torso
    head.location = (0, -0.03 * scale_w, torso_h + 0.01)

    # --- ARTICULATED ARMS (Upper Arm -> Forearm + Clawed Hand) ---
    upper_len = 0.34 * scale_h
    fore_len = 0.34 * scale_h
    for side_tag, sx in (("L", -0.29 * scale_w), ("R", 0.29 * scale_w)):
        # Boss has an asymmetrically huge right smasher arm
        arm_scale = 1.38 if (boss and side_tag == "R") else (0.88 if runner else 1.0)
        u_rings = [
            (0, 0, 0.0, 0.075 * scale_w * arm_scale, 0.075 * scale_w * arm_scale),
            (0, 0, -upper_len * 0.45, 0.068 * scale_w * arm_scale, 0.064 * scale_w * arm_scale),
            (0, 0, -upper_len, 0.056 * scale_w * arm_scale, 0.054 * scale_w * arm_scale),
        ]
        u_mat = m_armor if armored else m_cloth
        upper = create_organic_tube(f"Arm{side_tag}", u_rings, u_mat, segs=10)
        upper.parent = torso
        upper.location = (sx, -0.01 * scale_w, torso_h * 0.86)

        # Forearm + Hand (parented to Upper Arm at elbow!)
        f_parts = []
        f_rings = [
            (0, 0, 0.0, 0.058 * scale_w * arm_scale, 0.056 * scale_w * arm_scale),
            (0, -0.01, -fore_len * 0.55, 0.050 * scale_w * arm_scale, 0.048 * scale_w * arm_scale),
            (0, -0.02, -fore_len * 0.92, 0.042 * scale_w * arm_scale, 0.036 * scale_w * arm_scale),
        ]
        f_parts.append(create_organic_tube(f"ForeMesh_{side_tag}", f_rings, m_skin, segs=10))
        # Bloodied clawed hand
        f_parts.append(create_beveled_box(f"Hand_{side_tag}", (0.075 * scale_w * arm_scale, 0.055 * scale_w * arm_scale, 0.11 * scale_h), (0, -0.03, -fore_len - 0.04 * scale_h), m_wound, bevel=0.016, rotation=(0.25, 0, 0), smooth=True))
        if boss and side_tag == "R":
            f_parts.append(create_cylinder_part("BossClaw1", 0.04 * scale_w, 0.008, 0.24 * scale_h, (0.04, -0.06, -fore_len - 0.08), m_bone, 6, (0.3, 0, 0)))
            f_parts.append(create_cylinder_part("BossClaw2", 0.035 * scale_w, 0.008, 0.22 * scale_h, (-0.04, -0.06, -fore_len - 0.08), m_bone, 6, (0.3, 0, 0)))
        forearm = join_objects(f_parts, f"Forearm{side_tag}")
        forearm.parent = upper
        forearm.location = (0, 0, -upper_len)

    # --- ARTICULATED LEGS (Thigh -> Shin + Boot) ---
    if not crawler:
        thigh_len = hip_z * 0.50
        shin_len = hip_z * 0.50
        for side_tag, sx in (("L", -0.125 * scale_w), ("R", 0.125 * scale_w)):
            t_rings = [
                (0, 0, 0.0, 0.10 * scale_w, 0.10 * scale_w),
                (0, -0.01, -thigh_len * 0.5, 0.088 * scale_w, 0.086 * scale_w),
                (0, 0, -thigh_len, 0.072 * scale_w, 0.072 * scale_w),
            ]
            thigh = create_organic_tube(f"Leg{side_tag}", t_rings, m_pants, segs=10)
            thigh.parent = root
            thigh.location = (sx, 0, hip_z)

            s_parts = []
            s_rings = [
                (0, 0, 0.0, 0.072 * scale_w, 0.072 * scale_w),
                (0, 0.01, -shin_len * 0.45, 0.066 * scale_w, 0.068 * scale_w),
                (0, 0.0, -shin_len * 0.88, 0.052 * scale_w, 0.052 * scale_w),
            ]
            s_parts.append(create_organic_tube(f"ShinMesh_{side_tag}", s_rings, m_pants, segs=10))
            # Sturdy boot/shoe facing -Y (forward)
            s_parts.append(create_beveled_box(f"Boot_{side_tag}", (0.115 * scale_w, 0.23 * scale_w, 0.10 * scale_h), (0, -0.05 * scale_w, -shin_len + 0.05 * scale_h), m_boot, bevel=0.024))
            shin = join_objects(s_parts, f"Shin{side_tag}")
            shin.parent = thigh
            shin.location = (0, 0, -thigh_len)

    bpy.context.view_layer.update()
    export_glb(filename)


# =============================================================================
# 3. TACTICAL FIRST-PERSON WEAPONS (Clean ADS sight alignment + PBR details)
# =============================================================================
def build_weapons():
    """Build all 7 FPS weapon viewmodels as named child meshes in weapons.glb.
    Forward is +Y in Blender -> -Z in Three.js.
    """
    clear_scene()
    m_gunmetal = make_mat("GunMetal", (0.28, 0.30, 0.34), roughness=0.34, metallic=0.86)
    m_darkmetal = make_mat("GunDarkMetal", (0.18, 0.19, 0.22), roughness=0.44, metallic=0.78)
    m_polymer = make_mat("GunPolymer", (0.15, 0.16, 0.18), roughness=0.68, metallic=0.18)
    m_tan = make_mat("GunTan", (0.44, 0.39, 0.31), roughness=0.66, metallic=0.14)
    m_steel = make_mat("GunSteel", (0.60, 0.63, 0.68), roughness=0.24, metallic=0.94)
    m_wood = make_mat("GunWood", (0.44, 0.26, 0.15), roughness=0.62, metallic=0.06)
    m_sight_g = make_mat("GunSightGreen", (0.20, 1.0, 0.45), roughness=0.2, metallic=0.1, emission=(0.20, 1.0, 0.45), emission_strength=3.0)
    m_sight_r = make_mat("GunSightRed", (1.0, 0.22, 0.18), roughness=0.2, metallic=0.1, emission=(1.0, 0.22, 0.18), emission_strength=3.2)
    m_gren = make_mat("GrenOlive", (0.26, 0.36, 0.22), roughness=0.58, metallic=0.35)
    m_brass = make_mat("GunBrass", (0.78, 0.62, 0.26), roughness=0.28, metallic=0.90)

    def make_weapon(name, parts):
        obj = join_objects(parts, name)
        obj.location = (0, 0, 0)
        return obj

    def add_picatinny_rail(parts, prefix, y_start, y_end, z_top, width=0.022):
        length = y_end - y_start
        parts.append(create_beveled_box(f"{prefix}_RailBase", (width, length, 0.008), (0, (y_start + y_end) * 0.5, z_top), m_darkmetal, bevel=0.001))
        steps = max(2, int(length / 0.026))
        for i in range(steps):
            ry = y_start + (i + 0.5) * (length / steps)
            parts.append(create_beveled_box(f"{prefix}_Slot_{i}", (width + 0.003, 0.012, 0.006), (0, ry, z_top + 0.005), m_gunmetal, bevel=0.001))

    def add_open_reflex_sight(parts, prefix, y_pos, z_base, dot_mat):
        """Open-frame holographic reflex sight centered at x=0, reticle dot at z = z_base + 0.026."""
        parts.append(create_beveled_box(f"{prefix}_Base", (0.036, 0.068, 0.012), (0, y_pos, z_base), m_darkmetal, bevel=0.002))
        # Left, right, top thin arch frame (open window!)
        parts.append(create_beveled_box(f"{prefix}_SideL", (0.005, 0.044, 0.034), (-0.017, y_pos + 0.004, z_base + 0.022), m_gunmetal, bevel=0.001))
        parts.append(create_beveled_box(f"{prefix}_SideR", (0.005, 0.044, 0.034), (0.017, y_pos + 0.004, z_base + 0.022), m_gunmetal, bevel=0.001))
        parts.append(create_beveled_box(f"{prefix}_Top", (0.038, 0.040, 0.005), (0, y_pos + 0.004, z_base + 0.040), m_gunmetal, bevel=0.001))
        # Crisp glowing reticle dot floating in center of open frame
        parts.append(create_beveled_box(f"{prefix}_Dot", (0.0045, 0.0045, 0.0045), (0, y_pos + 0.008, z_base + 0.024), dot_mat, bevel=0.001))

    # 1. Pistol (M9 Tactical) — sight center at z = 0.070
    p_parts = [
        create_beveled_box("P_Slide", (0.040, 0.24, 0.040), (0, 0.06, 0.044), m_gunmetal, bevel=0.006),
        create_beveled_box("P_Port", (0.042, 0.055, 0.016), (0.002, 0.07, 0.056), m_steel, bevel=0.002),
        create_beveled_box("P_Frame", (0.036, 0.21, 0.024), (0, 0.045, 0.012), m_polymer, bevel=0.004),
        create_beveled_box("P_Grip", (0.036, 0.058, 0.12), (0, -0.038, -0.055), m_polymer, bevel=0.006, rotation=(-0.22, 0, 0)),
        create_beveled_box("P_Guard", (0.014, 0.062, 0.038), (0, 0.042, -0.016), m_polymer, bevel=0.003),
        create_beveled_box("P_UnderRail", (0.026, 0.075, 0.016), (0, 0.12, -0.002), m_darkmetal, bevel=0.002),
        create_cylinder_part("P_Barrel", 0.011, 0.011, 0.065, (0, 0.19, 0.044), m_steel, 12, (math.pi / 2, 0, 0)),
        # Open 3-dot tritium iron sights
        create_beveled_box("P_RearL", (0.008, 0.012, 0.012), (-0.012, -0.048, 0.068), m_darkmetal, bevel=0.001),
        create_beveled_box("P_RearR", (0.008, 0.012, 0.012), (0.012, -0.048, 0.068), m_darkmetal, bevel=0.001),
        create_beveled_box("P_RearDotL", (0.004, 0.004, 0.004), (-0.012, -0.054, 0.070), m_sight_g, bevel=0.001),
        create_beveled_box("P_RearDotR", (0.004, 0.004, 0.004), (0.012, -0.054, 0.070), m_sight_g, bevel=0.001),
        create_beveled_box("P_FrontPost", (0.006, 0.012, 0.014), (0, 0.168, 0.069), m_darkmetal, bevel=0.001),
        create_beveled_box("P_FrontDot", (0.005, 0.005, 0.005), (0, 0.162, 0.071), m_sight_g, bevel=0.001),
    ]
    make_weapon("Weapon_Pistol", p_parts)

    # 2. SMG (MP-7 Compact) — open reflex dot at z = 0.115
    s_parts = [
        create_beveled_box("S_Body", (0.052, 0.34, 0.070), (0, 0.08, 0.032), m_polymer, bevel=0.008),
        create_beveled_box("S_Upper", (0.048, 0.33, 0.032), (0, 0.08, 0.072), m_gunmetal, bevel=0.005),
        create_cylinder_part("S_Suppressor", 0.019, 0.019, 0.19, (0, 0.34, 0.044), m_darkmetal, 14, (math.pi / 2, 0, 0)),
        create_beveled_box("S_Mag", (0.026, 0.040, 0.18), (0, 0.14, -0.085), m_darkmetal, bevel=0.004, rotation=(0.14, 0, 0)),
        create_beveled_box("S_Grip", (0.038, 0.052, 0.115), (0, -0.03, -0.055), m_polymer, bevel=0.006, rotation=(-0.20, 0, 0)),
        create_beveled_box("S_Foregrip", (0.030, 0.034, 0.085), (0, 0.21, -0.038), m_tan, bevel=0.005),
        create_beveled_box("S_StockWireL", (0.008, 0.18, 0.010), (-0.024, -0.14, 0.045), m_steel, bevel=0.001),
        create_beveled_box("S_StockWireR", (0.008, 0.18, 0.010), (0.024, -0.14, 0.045), m_steel, bevel=0.001),
        create_beveled_box("S_StockPad", (0.046, 0.026, 0.085), (0, -0.23, 0.024), m_polymer, bevel=0.005),
    ]
    add_picatinny_rail(s_parts, "S", -0.06, 0.22, 0.088)
    add_open_reflex_sight(s_parts, "S_Opt", 0.06, 0.094, m_sight_g)
    make_weapon("Weapon_SMG", s_parts)

    # 3. Assault Rifle (M4A1-X) — open reflex dot at z = 0.115
    r_parts = [
        create_beveled_box("R_Lower", (0.052, 0.28, 0.060), (0, 0.03, 0.018), m_darkmetal, bevel=0.006),
        create_beveled_box("R_Upper", (0.050, 0.30, 0.042), (0, 0.04, 0.064), m_gunmetal, bevel=0.006),
        create_beveled_box("R_Port", (0.008, 0.072, 0.018), (0.026, 0.06, 0.064), m_steel, bevel=0.002),
        create_beveled_box("R_Handguard", (0.050, 0.30, 0.058), (0, 0.34, 0.052), m_tan, bevel=0.007),
        create_beveled_box("R_GasBlock", (0.028, 0.032, 0.046), (0, 0.50, 0.058), m_darkmetal, bevel=0.003),
        create_cylinder_part("R_Barrel", 0.014, 0.013, 0.24, (0, 0.58, 0.056), m_steel, 14, (math.pi / 2, 0, 0)),
        create_cylinder_part("R_Brake", 0.018, 0.018, 0.055, (0, 0.71, 0.056), m_darkmetal, 10, (math.pi / 2, 0, 0)),
        create_cylinder_part("R_Buffer", 0.018, 0.018, 0.18, (0, -0.18, 0.054), m_darkmetal, 12, (math.pi / 2, 0, 0)),
        create_beveled_box("R_Stock", (0.044, 0.18, 0.105), (0, -0.24, 0.022), m_tan, bevel=0.008),
        create_beveled_box("R_Mag", (0.030, 0.062, 0.185), (0, 0.12, -0.088), m_darkmetal, bevel=0.005, rotation=(0.18, 0, 0)),
        create_beveled_box("R_Grip", (0.038, 0.050, 0.115), (0, -0.055, -0.058), m_polymer, bevel=0.006, rotation=(-0.24, 0, 0)),
        create_beveled_box("R_AngledGrip", (0.036, 0.095, 0.032), (0, 0.34, 0.014), m_polymer, bevel=0.005),
        create_beveled_box("R_Laser", (0.026, 0.075, 0.024), (0.034, 0.42, 0.056), m_darkmetal, bevel=0.003),
    ]
    add_picatinny_rail(r_parts, "R", -0.08, 0.48, 0.086)
    add_open_reflex_sight(r_parts, "R_Opt", 0.05, 0.092, m_sight_r)
    make_weapon("Weapon_Rifle", r_parts)

    # 4. Shotgun (M870 Combat) — sight bead at z = 0.082
    sg_parts = [
        create_beveled_box("SG_Rec", (0.056, 0.28, 0.076), (0, 0.04, 0.030), m_gunmetal, bevel=0.008),
        create_beveled_box("SG_Port", (0.008, 0.082, 0.024), (0.029, 0.06, 0.042), m_steel, bevel=0.002),
        create_cylinder_part("SG_Barrel", 0.018, 0.017, 0.54, (0, 0.42, 0.056), m_steel, 14, (math.pi / 2, 0, 0)),
        create_cylinder_part("SG_Tube", 0.015, 0.015, 0.46, (0, 0.38, 0.020), m_darkmetal, 14, (math.pi / 2, 0, 0)),
        create_beveled_box("SG_Clamp", (0.038, 0.026, 0.058), (0, 0.54, 0.038), m_darkmetal, bevel=0.003),
        create_beveled_box("SG_Pump", (0.056, 0.19, 0.052), (0, 0.34, 0.018), m_wood, bevel=0.010),
        create_beveled_box("SG_Stock", (0.046, 0.28, 0.105), (0, -0.21, -0.005), m_wood, bevel=0.012, rotation=(-0.10, 0, 0)),
        # Side shell saddle with brass shells
        create_beveled_box("SG_Saddle", (0.012, 0.13, 0.042), (-0.034, 0.05, 0.030), m_polymer, bevel=0.002),
        create_cylinder_part("SG_Bead", 0.004, 0.004, 0.012, (0, 0.67, 0.078), m_sight_g, 8),
    ]
    for si in range(4):
        sg_parts.append(create_cylinder_part(f"SG_Sh_{si}", 0.009, 0.009, 0.046, (-0.041, 0.00 + si * 0.032, 0.032), m_brass, 8))
    make_weapon("Weapon_Shotgun", sg_parts)

    # 5. Sniper Rifle (M24 Marksman)
    sn_parts = [
        create_beveled_box("SN_Chassis", (0.052, 0.48, 0.072), (0, 0.10, 0.024), m_polymer, bevel=0.008),
        create_beveled_box("SN_Rec", (0.046, 0.24, 0.046), (0, 0.06, 0.062), m_gunmetal, bevel=0.006),
        create_cylinder_part("SN_Bolt", 0.007, 0.007, 0.055, (0.038, 0.00, 0.056), m_steel, 8, (0, math.pi / 2, 0)),
        create_cylinder_part("SN_Barrel", 0.016, 0.013, 0.58, (0, 0.58, 0.054), m_steel, 14, (math.pi / 2, 0, 0)),
        create_beveled_box("SN_Muzzle", (0.036, 0.068, 0.028), (0, 0.88, 0.054), m_darkmetal, bevel=0.004),
        create_beveled_box("SN_Stock", (0.044, 0.28, 0.105), (0, -0.24, 0.012), m_polymer, bevel=0.008),
        create_beveled_box("SN_Cheek", (0.046, 0.14, 0.032), (0, -0.20, 0.072), m_darkmetal, bevel=0.006),
        create_cylinder_part("SN_ScopeTube", 0.020, 0.020, 0.30, (0, 0.12, 0.112), m_darkmetal, 14, (math.pi / 2, 0, 0)),
        create_cylinder_part("SN_ScopeBell", 0.020, 0.030, 0.08, (0, 0.28, 0.112), m_gunmetal, 14, (math.pi / 2, 0, 0)),
        create_beveled_box("SN_Mount1", (0.026, 0.022, 0.034), (0, 0.04, 0.090), m_gunmetal, bevel=0.002),
        create_beveled_box("SN_Mount2", (0.026, 0.022, 0.034), (0, 0.18, 0.090), m_gunmetal, bevel=0.002),
        create_beveled_box("SN_Mag", (0.032, 0.080, 0.105), (0, 0.10, -0.056), m_darkmetal, bevel=0.004),
        # Folded bipod legs
        create_cylinder_part("SN_BipodL", 0.008, 0.008, 0.20, (-0.034, 0.42, 0.004), m_darkmetal, 8, (math.pi / 2, 0, 0)),
        create_cylinder_part("SN_BipodR", 0.008, 0.008, 0.20, (0.034, 0.42, 0.004), m_darkmetal, 8, (math.pi / 2, 0, 0)),
    ]
    make_weapon("Weapon_Sniper", sn_parts)

    # 6. Combat Knife
    k_parts = [
        create_beveled_box("K_Handle", (0.028, 0.036, 0.132), (0, 0, -0.02), m_polymer, bevel=0.007),
        create_beveled_box("K_Pommel", (0.030, 0.038, 0.018), (0, 0, -0.092), m_gunmetal, bevel=0.003),
        create_beveled_box("K_Guard", (0.062, 0.024, 0.016), (0, 0.004, 0.050), m_darkmetal, bevel=0.003),
        create_beveled_box("K_Blade", (0.009, 0.036, 0.22), (0, 0.010, 0.165), m_steel, bevel=0.003, taper_top=0.25),
        create_beveled_box("K_Fuller", (0.011, 0.009, 0.12), (0, 0.002, 0.13), m_darkmetal, bevel=0.001),
    ]
    make_weapon("Weapon_Knife", k_parts)

    # 7. Frag Grenade
    g_parts = [
        create_organic_tube(
            "G_Body",
            [
                (0, 0, -0.052, 0.028, 0.028),
                (0, 0, -0.025, 0.044, 0.044),
                (0, 0, 0.015, 0.044, 0.044),
                (0, 0, 0.048, 0.026, 0.026),
            ],
            m_gren,
            segs=14,
        ),
        create_cylinder_part("G_Band1", 0.046, 0.046, 0.008, (0, 0, -0.012), m_darkmetal, 14),
        create_cylinder_part("G_Band2", 0.046, 0.046, 0.008, (0, 0, 0.014), m_darkmetal, 14),
        create_beveled_box("G_Fuse", (0.026, 0.028, 0.036), (0, 0, 0.064), m_steel, bevel=0.004),
        create_beveled_box("G_Spoon", (0.014, 0.022, 0.088), (0.032, 0, 0.024), m_gunmetal, bevel=0.002),
        create_cylinder_part("G_Ring", 0.014, 0.014, 0.004, (-0.024, 0, 0.068), m_brass, 10, (math.pi / 2, 0, 0)),
    ]
    make_weapon("Weapon_Grenade", g_parts)

    bpy.context.view_layer.update()
    export_glb("weapons.glb")


if __name__ == "__main__":
    build_abandoned_car("abandoned_car.glb", body_col=(0.46, 0.36, 0.32), is_police=False)
    build_abandoned_car("police_car.glb", body_col=(0.20, 0.24, 0.30), is_police=True)
    build_military_truck()
    build_supply_crate()

    build_zombie(
        "zombie_walker.glb",
        scale_w=1.0,
        scale_h=1.0,
        skin_col=(0.46, 0.50, 0.42),
        cloth_col=(0.26, 0.28, 0.31),
        pants_col=(0.18, 0.20, 0.24),
        eye_col=(0.95, 0.32, 0.12),
    )
    build_zombie(
        "zombie_runner.glb",
        scale_w=0.88,
        scale_h=0.98,
        skin_col=(0.50, 0.44, 0.40),
        cloth_col=(0.36, 0.16, 0.16),
        pants_col=(0.16, 0.17, 0.20),
        eye_col=(1.0, 0.55, 0.12),
        runner=True,
    )
    build_zombie(
        "zombie_crawler.glb",
        scale_w=0.96,
        scale_h=0.94,
        skin_col=(0.44, 0.48, 0.40),
        cloth_col=(0.24, 0.27, 0.24),
        pants_col=(0.22, 0.12, 0.12),
        eye_col=(0.95, 0.22, 0.14),
        crawler=True,
    )
    build_zombie(
        "zombie_tank.glb",
        scale_w=1.38,
        scale_h=1.20,
        skin_col=(0.38, 0.42, 0.36),
        cloth_col=(0.18, 0.20, 0.23),
        pants_col=(0.14, 0.16, 0.18),
        eye_col=(1.0, 0.58, 0.10),
        armored=True,
    )
    build_zombie(
        "zombie_boss.glb",
        scale_w=1.62,
        scale_h=1.48,
        skin_col=(0.36, 0.28, 0.28),
        cloth_col=(0.18, 0.12, 0.14),
        pants_col=(0.14, 0.11, 0.12),
        eye_col=(1.0, 0.12, 0.08),
        boss=True,
    )
    build_weapons()
    print("All upgraded .glb models built successfully!")
