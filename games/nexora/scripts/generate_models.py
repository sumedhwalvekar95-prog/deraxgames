"""Headless Blender script to generate stylized articulated 3D hero & bot GLB models for NEXORA."""
import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler

OUT_DIR = "/workspace/assets/models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_rgba, metallic=0.35, roughness=0.38, emission_rgba=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    # Wire vertex color attribute ("Col") multiplied with base color for crisp baked AO/shading
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "Col"
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.inputs[6].default_value = base_rgba
    nt.links.new(attr.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    if emission_rgba is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = emission_rgba
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_uv_and_vcol(obj, top_tint=1.08, bot_tint=0.68):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)

    # Box-project UVs cleanly so every mesh has valid TEXCOORD_0
    uv_layer = bm.loops.layers.uv.verify()
    xs = [v.co.x for v in bm.verts] or [0.0]
    ys = [v.co.y for v in bm.verts] or [0.0]
    zs = [v.co.z for v in bm.verts] or [0.0]
    min_z, max_z = min(zs), max(zs)
    span_z = max(max_z - min_z, 1e-4)

    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.y * 0.5 + 0.5)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * 0.5 + 0.5, co.z * 0.5 + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.z * 0.5 + 0.5)

    # Baked vertical gradient + slight normal AO in COLOR_0 ("Col")
    color_layer = bm.loops.layers.color.new("Col")
    for face in bm.faces:
        nz = face.normal.z
        face_ao = 0.88 + 0.12 * max(min(nz, 1.0), -1.0)
        for loop in face.loops:
            h = (loop.vert.co.z - min_z) / span_z
            shade = (bot_tint + (top_tint - bot_tint) * h) * face_ao
            shade = max(0.35, min(1.15, shade))
            loop[color_layer] = (shade, shade, shade, 1.0)

    bm.to_mesh(mesh)
    bm.free()
    mesh.color_attributes.active_color_index = 0


def create_box(name, size, center=(0, 0, 0), bevel=0.018, mat=None, taper_top=1.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    for v in bm.verts:
        t = taper_top if v.co.z > 0 else 1.0
        v.co.x = v.co.x * sx * t + center[0]
        v.co.y = v.co.y * sy * t + center[1]
        v.co.z = v.co.z * sz + center[2]
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.25), segments=2, affect='EDGES')
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    add_uv_and_vcol(obj)
    return obj


def create_cyl(name, radius_bot, radius_top, depth, center=(0, 0, 0), segs=12, rot=(0, 0, 0), mat=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius_bot,
        radius2=radius_top,
        depth=depth,
    )
    rot_m = Euler(rot, 'XYZ').to_matrix()
    for v in bm.verts:
        v.co = rot_m @ v.co + Vector(center)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    add_uv_and_vcol(obj)
    return obj


def join_parts(parts, name, origin=(0, 0, 0)):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    # Shift vertices so object origin sits cleanly at the joint pivot!
    ox, oy, oz = origin
    for v in obj.data.vertices:
        v.co.x -= ox
        v.co.y -= oy
        v.co.z -= oz
    obj.location = (ox, oy, oz)
    return obj


def build_weapon(style, m_dark, m_metal, m_accent):
    parts = []
    if style == "volt":
        # Sleek Energy Rifle with dual arc rails
        parts.append(create_box("w_body", (0.09, 0.52, 0.14), (0, 0.18, 0.0), 0.012, m_dark))
        parts.append(create_box("w_top", (0.06, 0.44, 0.05), (0, 0.24, 0.085), 0.008, m_metal))
        parts.append(create_box("w_rail_l", (0.025, 0.42, 0.03), (-0.048, 0.34, 0.02), 0.005, m_accent))
        parts.append(create_box("w_rail_r", (0.025, 0.42, 0.03), (0.048, 0.34, 0.02), 0.005, m_accent))
        parts.append(create_box("w_mag", (0.055, 0.10, 0.16), (0, 0.14, -0.11), 0.008, m_metal))
        parts.append(create_box("w_stock", (0.06, 0.22, 0.11), (0, -0.14, -0.02), 0.01, m_dark))
    elif style == "phantom":
        # Long Suppressed Tactical Rifle with scope
        parts.append(create_box("w_body", (0.08, 0.56, 0.12), (0, 0.18, 0.0), 0.01, m_dark))
        parts.append(create_cyl("w_supp", 0.028, 0.026, 0.34, (0, 0.60, 0.02), 10, (math.pi / 2, 0, 0), m_metal))
        parts.append(create_cyl("w_scope", 0.026, 0.030, 0.24, (0, 0.16, 0.10), 10, (math.pi / 2, 0, 0), m_dark))
        parts.append(create_box("w_strip", (0.088, 0.26, 0.025), (0, 0.22, 0.02), 0.004, m_accent))
        parts.append(create_box("w_stock", (0.055, 0.26, 0.10), (0, -0.18, -0.02), 0.008, m_dark))
    elif style == "titan":
        # Heavy Twin-Barrel Cannon
        parts.append(create_box("w_body", (0.18, 0.58, 0.22), (0, 0.20, 0.0), 0.02, m_dark))
        parts.append(create_cyl("w_bar1", 0.042, 0.038, 0.44, (-0.045, 0.56, 0.04), 10, (math.pi / 2, 0, 0), m_metal))
        parts.append(create_cyl("w_bar2", 0.042, 0.038, 0.44, (0.045, 0.56, 0.04), 10, (math.pi / 2, 0, 0), m_metal))
        parts.append(create_box("w_core", (0.20, 0.22, 0.09), (0, 0.24, 0.02), 0.008, m_accent))
        parts.append(create_box("w_drum", (0.16, 0.18, 0.16), (0, 0.14, -0.15), 0.015, m_metal))
    elif style == "pyro":
        # Thermal Rifle / Plasma Igniter with glowing heat coils & fuel canister
        parts.append(create_box("w_body", (0.12, 0.54, 0.17), (0, 0.18, 0.0), 0.016, m_dark))
        parts.append(create_cyl("w_nozzle", 0.048, 0.036, 0.28, (0, 0.52, 0.02), 12, (math.pi / 2, 0, 0), m_metal))
        parts.append(create_cyl("w_coil1", 0.056, 0.056, 0.045, (0, 0.42, 0.02), 12, (math.pi / 2, 0, 0), m_accent))
        parts.append(create_cyl("w_coil2", 0.052, 0.052, 0.045, (0, 0.50, 0.02), 12, (math.pi / 2, 0, 0), m_accent))
        parts.append(create_cyl("w_fuel", 0.046, 0.046, 0.22, (0, 0.20, -0.11), 10, (math.pi / 2, 0, 0), m_accent))
        parts.append(create_box("w_guard", (0.14, 0.24, 0.06), (0, 0.26, 0.09), 0.01, m_metal))
        parts.append(create_box("w_stock", (0.07, 0.22, 0.12), (0, -0.14, -0.02), 0.01, m_dark))
    elif style == "frost":
        # Cryo Lance Rifle with crystalline ice emitter prongs & cryo core
        parts.append(create_box("w_body", (0.10, 0.54, 0.15), (0, 0.18, 0.0), 0.014, m_metal))
        parts.append(create_box("w_shroud", (0.12, 0.30, 0.07), (0, 0.26, 0.06), 0.01, m_dark))
        parts.append(create_box("w_prong_l", (0.028, 0.36, 0.045), (-0.052, 0.50, 0.02), 0.006, m_accent, taper_top=0.4))
        parts.append(create_box("w_prong_r", (0.028, 0.36, 0.045), (0.052, 0.50, 0.02), 0.006, m_accent, taper_top=0.4))
        parts.append(create_cyl("w_cryo_core", 0.044, 0.044, 0.22, (0, 0.22, -0.09), 10, (math.pi / 2, 0, 0), m_accent))
        parts.append(create_box("w_stock", (0.06, 0.22, 0.11), (0, -0.15, -0.02), 0.01, m_dark))
    else:
        # Nova Burst Rifle (sleek white/teal bullpup)
        parts.append(create_box("w_body", (0.09, 0.50, 0.15), (0, 0.16, 0.0), 0.015, m_metal))
        parts.append(create_box("w_shroud", (0.10, 0.28, 0.08), (0, 0.26, 0.05), 0.012, m_dark))
        parts.append(create_box("w_cell", (0.105, 0.16, 0.045), (0, 0.22, 0.0), 0.006, m_accent))
        parts.append(create_cyl("w_muzzle", 0.024, 0.024, 0.18, (0, 0.46, 0.02), 10, (math.pi / 2, 0, 0), m_dark))

    return join_parts(parts, "WeaponMesh", origin=(0, 0, 0))


def build_hero(hero_id, primary_rgba, secondary_rgba, accent_rgba, scale_w=1.0, scale_h=1.0):
    clear_scene()

    m_pri = make_material(f"{hero_id}_pri", primary_rgba, metallic=0.45, roughness=0.35)
    m_sec = make_material(f"{hero_id}_sec", secondary_rgba, metallic=0.25, roughness=0.52)
    m_metal = make_material(f"{hero_id}_metal", (0.35, 0.39, 0.46, 1.0), metallic=0.72, roughness=0.28)
    m_glow = make_material(
        f"{hero_id}_glow",
        accent_rgba,
        metallic=0.1,
        roughness=0.2,
        emission_rgba=accent_rgba,
        emission_strength=2.2,
    )

    # Root empty at ground (0,0,0)
    root = bpy.data.objects.new(f"Hero_{hero_id}", None)
    bpy.context.collection.objects.link(root)

    # Proportions (facing +Y in Blender => +Z forward in Three.js after glTF Y-up conversion!
    # Wait: in Blender glTF export (Y-up), Blender +X -> glTF +X, Blender +Z -> glTF +Y, Blender -Y -> glTF +Z.
    # Let's build facing -Y in Blender so the character faces +Z in Three.js cleanly?
    # Actually let's check: Blender +Y maps to glTF -Z. So facing +Y in Blender faces -Z in Three.js (which is standard camera forward!).
    # Let's orient all heroes facing +Y in Blender so in Three.js they face -Z (away from over-the-shoulder camera!).
    w = scale_w
    h = scale_h

    # --- TORSO (pivot at pelvis z = 0.88*h) ---
    torso_parts = [
        create_box("pelvis", (0.34 * w, 0.22 * w, 0.16 * h), (0, 0, 0.90 * h), 0.02, m_sec),
        create_box("abdomen", (0.30 * w, 0.20 * w, 0.20 * h), (0, 0, 1.06 * h), 0.02, m_sec),
        create_box("chest", (0.44 * w, 0.28 * w, 0.32 * h), (0, 0.02, 1.28 * h), 0.03, m_pri, taper_top=1.12),
        create_box("chest_core", (0.14 * w, 0.06, 0.10 * h), (0, 0.15 * w, 1.30 * h), 0.01, m_glow),
        create_box("back_pack", (0.28 * w, 0.14 * w, 0.28 * h), (0, -0.15 * w, 1.28 * h), 0.02, m_metal),
    ]
    # Unique silhouette details per hero
    if hero_id == "volt":
        # Swept-back electric shoulder fins
        torso_parts.append(create_box("fin_l", (0.06, 0.22, 0.16), (-0.28 * w, -0.06, 1.44 * h), 0.01, m_glow))
        torso_parts.append(create_box("fin_r", (0.06, 0.22, 0.16), (0.28 * w, -0.06, 1.44 * h), 0.01, m_glow))
    elif hero_id == "phantom":
        # Asymmetric stealth cape/collar
        torso_parts.append(create_box("collar", (0.36 * w, 0.24 * w, 0.12 * h), (0, -0.02, 1.46 * h), 0.015, m_pri))
        torso_parts.append(create_box("cape_l", (0.24 * w, 0.05, 0.56 * h), (-0.12 * w, -0.18 * w, 1.06 * h), 0.01, m_pri))
    elif hero_id == "titan":
        # Massive armored collar + twin back reactor vents
        torso_parts.append(create_box("titan_collar", (0.52 * w, 0.34 * w, 0.16 * h), (0, 0.0, 1.46 * h), 0.025, m_metal))
        torso_parts.append(create_cyl("vent_l", 0.07, 0.06, 0.24, (-0.12 * w, -0.20 * w, 1.44 * h), 10, (0.2, 0, 0), m_glow))
        torso_parts.append(create_cyl("vent_r", 0.07, 0.06, 0.24, (0.12 * w, -0.20 * w, 1.44 * h), 10, (0.2, 0, 0), m_glow))
    elif hero_id == "nova":
        # Glowing medic halo ring behind shoulders
        torso_parts.append(create_box("halo_l", (0.04, 0.05, 0.24), (-0.22 * w, -0.20 * w, 1.46 * h), 0.008, m_glow))
        torso_parts.append(create_box("halo_r", (0.04, 0.05, 0.24), (0.22 * w, -0.20 * w, 1.46 * h), 0.008, m_glow))
        torso_parts.append(create_box("halo_t", (0.48 * w, 0.05, 0.05), (0, -0.20 * w, 1.58 * h), 0.008, m_glow))
    elif hero_id == "pyro":
        # Jagged fiery shoulder exhaust fins, molten chest furnace grill, and twin back fuel canisters
        torso_parts.append(create_box("furnace_grill", (0.24 * w, 0.07, 0.16 * h), (0, 0.145 * w, 1.27 * h), 0.012, m_glow))
        torso_parts.append(create_box("flame_fin_l", (0.08, 0.26, 0.20), (-0.30 * w, -0.05, 1.48 * h), 0.012, m_glow, taper_top=0.45))
        torso_parts.append(create_box("flame_fin_r", (0.08, 0.26, 0.20), (0.30 * w, -0.05, 1.48 * h), 0.012, m_glow, taper_top=0.45))
        torso_parts.append(create_cyl("fuel_can_l", 0.068, 0.064, 0.34, (-0.11 * w, -0.22 * w, 1.28 * h), 12, (0.12, 0, 0), m_metal))
        torso_parts.append(create_cyl("fuel_can_r", 0.068, 0.064, 0.34, (0.11 * w, -0.22 * w, 1.28 * h), 12, (0.12, 0, 0), m_metal))
        torso_parts.append(create_cyl("fuel_glow_l", 0.056, 0.032, 0.10, (-0.11 * w, -0.24 * w, 1.47 * h), 10, (0.12, 0, 0), m_glow))
        torso_parts.append(create_cyl("fuel_glow_r", 0.056, 0.032, 0.10, (0.11 * w, -0.24 * w, 1.47 * h), 10, (0.12, 0, 0), m_glow))
    elif hero_id == "frost":
        # Crystalline ice shoulder spires, frosted collar, and cryo core tank
        torso_parts.append(create_box("ice_spire_l", (0.09, 0.18, 0.28), (-0.31 * w, -0.04, 1.50 * h), 0.01, m_glow, taper_top=0.25))
        torso_parts.append(create_box("ice_spire_r", (0.09, 0.18, 0.28), (0.31 * w, -0.04, 1.50 * h), 0.01, m_glow, taper_top=0.25))
        torso_parts.append(create_box("cryo_collar", (0.42 * w, 0.24 * w, 0.10 * h), (0, -0.02, 1.45 * h), 0.015, m_pri))
        torso_parts.append(create_cyl("cryo_tank", 0.09, 0.08, 0.36, (0, -0.22 * w, 1.28 * h), 10, (0.08, 0, 0), m_glow))

    torso = join_parts(torso_parts, "Torso", origin=(0, 0, 0.88 * h))
    torso.parent = root

    # --- HEAD (pivot at neck z = 1.48*h) ---
    head_parts = [
        create_box("neck", (0.12 * w, 0.12 * w, 0.10 * h), (0, 0, 1.50 * h), 0.01, m_sec),
        create_box("helm", (0.24 * w, 0.26 * w, 0.25 * h), (0, 0.01, 1.66 * h), 0.04, m_pri, taper_top=0.90),
        create_box("visor", (0.21 * w, 0.08, 0.08 * h), (0, 0.12 * w, 1.66 * h), 0.012, m_glow),
    ]
    if hero_id == "volt":
        head_parts.append(create_box("crest", (0.05, 0.24, 0.10), (0, -0.02, 1.80 * h), 0.01, m_glow))
    elif hero_id == "phantom":
        head_parts.append(create_box("hood", (0.28 * w, 0.30 * w, 0.14 * h), (0, -0.02, 1.76 * h), 0.02, m_sec))
    elif hero_id == "titan":
        head_parts.append(create_box("brow", (0.28 * w, 0.28 * w, 0.08 * h), (0, 0.02, 1.75 * h), 0.015, m_metal))
    elif hero_id == "pyro":
        # Fiery dual crown horns + glowing central flame ridge
        head_parts.append(create_box("pyro_horn_l", (0.05, 0.16, 0.14), (-0.11 * w, -0.02, 1.81 * h), 0.008, m_glow, taper_top=0.35))
        head_parts.append(create_box("pyro_horn_r", (0.05, 0.16, 0.14), (0.11 * w, -0.02, 1.81 * h), 0.008, m_glow, taper_top=0.35))
        head_parts.append(create_box("pyro_crest", (0.045, 0.24, 0.09), (0, -0.03, 1.80 * h), 0.008, m_pri, taper_top=0.5))
    elif hero_id == "frost":
        # Crystalline triple ice crown
        head_parts.append(create_box("frost_crown_c", (0.05, 0.10, 0.16), (0, 0.02, 1.82 * h), 0.006, m_glow, taper_top=0.22))
        head_parts.append(create_box("frost_crown_l", (0.045, 0.10, 0.12), (-0.10 * w, 0.0, 1.79 * h), 0.006, m_glow, taper_top=0.25))
        head_parts.append(create_box("frost_crown_r", (0.045, 0.10, 0.12), (0.10 * w, 0.0, 1.79 * h), 0.006, m_glow, taper_top=0.25))
    head = join_parts(head_parts, "Head", origin=(0, 0, 1.48 * h))
    head.parent = root

    # --- ARMS (pivot at shoulders) ---
    sh_x = 0.30 * w
    sh_z = 1.38 * h
    for side, sgn in (("L", -1), ("R", 1)):
        arm_parts = [
            create_box(f"pauldron_{side}", (0.17 * w, 0.20 * w, 0.16 * h), (sgn * (sh_x + 0.03 * w), 0, sh_z + 0.02), 0.025, m_pri),
            create_box(f"uarm_{side}", (0.12 * w, 0.12 * w, 0.28 * h), (sgn * (sh_x + 0.03 * w), 0.02, sh_z - 0.16 * h), 0.02, m_sec),
            create_box(f"farm_{side}", (0.11 * w, 0.12 * w, 0.28 * h), (sgn * (sh_x + 0.02 * w), 0.14, sh_z - 0.34 * h), 0.02, m_pri),
            create_box(f"gauntlet_glow_{side}", (0.12 * w, 0.06, 0.06), (sgn * (sh_x + 0.02 * w), 0.18, sh_z - 0.38 * h), 0.008, m_glow),
        ]
        arm = join_parts(arm_parts, f"Arm{side}", origin=(sgn * sh_x, 0, sh_z))
        arm.parent = root
        if side == "R":
            weapon = build_weapon(hero_id, m_sec, m_metal, m_glow)
            weapon.parent = arm
            weapon.location = (0.02 * w, 0.28, -0.34 * h)

    # --- LEGS (pivot at hips z = 0.84*h, feet grounded cleanly at z = 0.0) ---
    hip_x = 0.12 * w
    hip_z = 0.84 * h
    for side, sgn in (("L", -1), ("R", 1)):
        leg_parts = [
            create_box(f"thigh_{side}", (0.15 * w, 0.17 * w, 0.38 * h), (sgn * hip_x, 0, 0.65 * h), 0.02, m_sec),
            create_box(f"knee_{side}", (0.14 * w, 0.14 * w, 0.11 * h), (sgn * hip_x, 0.05, 0.44 * h), 0.015, m_metal),
            create_box(f"shin_{side}", (0.14 * w, 0.16 * w, 0.36 * h), (sgn * hip_x, -0.01, 0.24 * h), 0.02, m_pri),
            create_box(f"boot_{side}", (0.16 * w, 0.26 * w, 0.11 * h), (sgn * hip_x, 0.05, 0.055 * h), 0.015, m_metal),
        ]
        leg = join_parts(leg_parts, f"Leg{side}", origin=(sgn * hip_x, 0, hip_z))
        leg.parent = root

    # Verify min_z == 0 across all mesh vertices in world space
    bpy.context.view_layer.update()
    min_z = 999.0
    for obj in bpy.data.objects:
        if obj.type == 'MESH':
            for v in obj.data.vertices:
                wz = (obj.matrix_world @ v.co).z
                if wz < min_z:
                    min_z = wz
    if abs(min_z) > 1e-4:
        root.location.z -= min_z

    out_path = os.path.join(OUT_DIR, f"hero_{hero_id}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_lights=False,
        export_vertex_color='ACTIVE',
        export_apply=False,
    )
    print("Exported", out_path)


def build_training_bot():
    clear_scene()
    m_white = make_material("bot_white", (0.78, 0.82, 0.88, 1.0), metallic=0.3, roughness=0.35)
    m_dark = make_material("bot_dark", (0.16, 0.19, 0.24, 1.0), metallic=0.55, roughness=0.4)
    m_target = make_material("bot_target", (1.0, 0.38, 0.08, 1.0), metallic=0.1, roughness=0.2, emission_rgba=(1.0, 0.35, 0.06, 1.0), emission_strength=2.2)

    root = bpy.data.objects.new("TrainingBot", None)
    bpy.context.collection.objects.link(root)

    base = join_parts([
        create_cyl("base_disc", 0.36, 0.32, 0.10, (0, 0, 0.05), 16, (0, 0, 0), m_dark),
        create_cyl("post", 0.10, 0.08, 0.78, (0, 0, 0.48), 12, (0, 0, 0), m_dark),
    ], "Base", origin=(0, 0, 0))
    base.parent = root

    torso = join_parts([
        create_box("body", (0.46, 0.26, 0.56), (0, 0, 1.14), 0.03, m_white),
        create_cyl("bullseye", 0.14, 0.14, 0.05, (0, 0.14, 1.16), 16, (math.pi / 2, 0, 0), m_target),
        create_box("sh_l", (0.14, 0.18, 0.18), (-0.30, 0, 1.32), 0.02, m_dark),
        create_box("sh_r", (0.14, 0.18, 0.18), (0.30, 0, 1.32), 0.02, m_dark),
    ], "Torso", origin=(0, 0, 0.88))
    torso.parent = root

    head = join_parts([
        create_box("head_box", (0.26, 0.24, 0.26), (0, 0, 1.62), 0.04, m_white),
        create_box("head_eye", (0.18, 0.05, 0.08), (0, 0.12, 1.62), 0.01, m_target),
    ], "Head", origin=(0, 0, 1.48))
    head.parent = root

    out_path = os.path.join(OUT_DIR, "training_bot.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_lights=False,
        export_vertex_color='ACTIVE',
        export_apply=False,
    )
    print("Exported", out_path)


if __name__ == "__main__":
    build_hero("volt", (0.10, 0.20, 0.38, 1.0), (0.08, 0.10, 0.16, 1.0), (0.05, 0.90, 1.0, 1.0), scale_w=0.95, scale_h=1.0)
    build_hero("phantom", (0.18, 0.10, 0.30, 1.0), (0.07, 0.07, 0.11, 1.0), (0.72, 0.25, 1.0, 1.0), scale_w=0.92, scale_h=1.02)
    build_hero("titan", (0.30, 0.24, 0.20, 1.0), (0.14, 0.15, 0.18, 1.0), (1.0, 0.45, 0.08, 1.0), scale_w=1.24, scale_h=1.08)
    build_hero("nova", (0.82, 0.88, 0.90, 1.0), (0.12, 0.18, 0.22, 1.0), (0.08, 0.95, 0.62, 1.0), scale_w=0.94, scale_h=0.98)
    build_hero("pyro", (0.52, 0.09, 0.06, 1.0), (0.14, 0.08, 0.08, 1.0), (1.0, 0.28, 0.04, 1.0), scale_w=1.04, scale_h=1.02)
    build_hero("frost", (0.68, 0.88, 0.98, 1.0), (0.09, 0.18, 0.30, 1.0), (0.28, 0.94, 1.0, 1.0), scale_w=1.00, scale_h=1.02)
    build_training_bot()
