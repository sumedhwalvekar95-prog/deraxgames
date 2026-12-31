import bpy
import bmesh
import math
import mathutils
import os
import shutil

WORKSPACE = "/workspace"
OUT_DIR = os.path.join(WORKSPACE, "assets", "models")
HULL_TEX_SRC = os.path.join(WORKSPACE, "assets", "textures", "hull_albedo.png")
FACE_TEX_SRC = os.path.join(WORKSPACE, "assets", "textures", "astronaut_face.png")
SUIT_TEX_SRC = os.path.join(WORKSPACE, "assets", "textures", "suit_fabric.png")

HULL_TEX_TMP = "/tmp/hull_albedo.png"
FACE_TEX_TMP = "/tmp/astronaut_face.png"
SUIT_TEX_TMP = "/tmp/suit_fabric.png"

os.makedirs(OUT_DIR, exist_ok=True)
for src, dst in ((HULL_TEX_SRC, HULL_TEX_TMP), (FACE_TEX_SRC, FACE_TEX_TMP), (SUIT_TEX_SRC, SUIT_TEX_TMP)):
    if os.path.exists(src):
        shutil.copy2(src, dst)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_img(path):
    if os.path.exists(path):
        img = bpy.data.images.load(path, check_existing=True)
        img.pack()
        return img
    return None


def make_pbr_mat(
    name,
    base_color,
    metallic=0.6,
    roughness=0.35,
    emission=None,
    emission_strength=0.0,
    tex_img=None,
    tex_scale=2.0,
    alpha=1.0,
    tex_mix=0.85,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "HASHED"
    if emission is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emission, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    if tex_img is not None:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (tex_scale, tex_scale, tex_scale)
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = tex_img
        if tex_mix >= 0.99:
            nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])
            nt.links.new(mapping.outputs["Vector"], tex_node.inputs["Vector"])
            nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = tex_mix
            mix.inputs[6].default_value = (*base_color, 1.0)
            nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])
            nt.links.new(mapping.outputs["Vector"], tex_node.inputs["Vector"])
            nt.links.new(tex_node.outputs["Color"], mix.inputs[7])
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def add_box_uv(obj, scale=1.0):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def add_frontal_face_uv(obj, rx=0.095, rz=0.115):
    """Map front-facing (+Y) head vertices cleanly onto the centered portrait texture."""
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            if co.y > -0.02:
                # Frontal projection: X -> U [0.14..0.86], Z -> V [0.14..0.86]
                u = 0.5 + (co.x / (rx * 2.25))
                v = 0.5 + (co.z / (rz * 2.25))
                u = max(0.06, min(0.94, u))
                v = max(0.06, min(0.94, v))
            else:
                # Back of head maps to skin-tone border edge
                u, v = 0.04, 0.04
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0), uv_scale=0.5, custom_uv=False):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    if mat:
        obj.data.materials.append(mat)
    if not custom_uv:
        add_box_uv(obj, scale=uv_scale)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def make_beveled_box(sx, sy, sz, bevel=0.05):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    return bm


def make_capsule_limb(r_top, r_bot, length, segs=16, rings=6):
    """Smooth organic tapered limb/cylinder with rounded caps."""
    bm = bmesh.new()
    # Create a lofted multi-ring tube for realistic anatomical taper
    ring_verts = []
    for r_idx in range(rings + 1):
        t = r_idx / rings  # 0 at top, 1 at bottom
        z = -t * length
        # Slight organic muscle bulge in upper third
        bulge = 1.0 + 0.12 * math.sin(t * math.pi)
        rad = (r_top * (1.0 - t) + r_bot * t) * bulge
        if r_idx == 0:
            rad *= 0.72
        elif r_idx == rings:
            rad *= 0.72
        verts = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            verts.append(bm.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        ring_verts.append(verts)

    for r_idx in range(rings):
        r0 = ring_verts[r_idx]
        r1 = ring_verts[r_idx + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    # Cap top and bottom
    bm.faces.new(list(reversed(ring_verts[0])))
    bm.faces.new(ring_verts[-1])
    return bm


def make_tapered_hull(length, width_front, width_back, height_front, height_back, bevel=0.08):
    bm = bmesh.new()
    hf = height_front * 0.5
    hb = height_back * 0.5
    wf = width_front * 0.5
    wb = width_back * 0.5
    lf = length * 0.5
    lb = -length * 0.5

    v = [
        bm.verts.new((-wf, lf, -hf * 0.6)),
        bm.verts.new((wf, lf, -hf * 0.6)),
        bm.verts.new((wf * 0.75, lf, hf)),
        bm.verts.new((-wf * 0.75, lf, hf)),
        bm.verts.new((-wb, lb, -hb * 0.7)),
        bm.verts.new((wb, lb, -hb * 0.7)),
        bm.verts.new((wb * 0.85, lb, hb)),
        bm.verts.new((-wb * 0.85, lb, hb)),
    ]
    bm.faces.new((v[0], v[1], v[2], v[3]))
    bm.faces.new((v[5], v[4], v[7], v[6]))
    bm.faces.new((v[4], v[0], v[3], v[7]))
    bm.faces.new((v[1], v[5], v[6], v[2]))
    bm.faces.new((v[3], v[2], v[6], v[7]))
    bm.faces.new((v[4], v[5], v[1], v[0]))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    return bm


def make_tube_curve(points, radius=0.016, segs=8):
    """Build a smooth braided hose/cable along 3D waypoints."""
    bm = bmesh.new()
    rings = []
    for idx, pt in enumerate(points):
        p = mathutils.Vector(pt)
        if idx == 0:
            tangent = (mathutils.Vector(points[1]) - p).normalized()
        elif idx == len(points) - 1:
            tangent = (p - mathutils.Vector(points[idx - 1])).normalized()
        else:
            tangent = (mathutils.Vector(points[idx + 1]) - mathutils.Vector(points[idx - 1])).normalized()
        up = mathutils.Vector((0, 0, 1)) if abs(tangent.z) < 0.9 else mathutils.Vector((1, 0, 0))
        binorm = tangent.cross(up).normalized()
        norm = binorm.cross(tangent).normalized()
        ring = []
        for s in range(segs):
            a = (s / segs) * math.tau
            offset = (binorm * math.cos(a) + norm * math.sin(a)) * radius
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return bm


def ground_and_export(filename, root_obj=None):
    bpy.context.view_layer.update()
    all_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    min_z = float("inf")
    for o in all_meshes:
        for corner in o.bound_box:
            wc = o.matrix_world @ mathutils.Vector(corner)
            if wc.z < min_z:
                min_z = wc.z
    if min_z != float("inf") and abs(min_z) > 1e-4:
        targets = [root_obj] if root_obj else [o for o in bpy.context.scene.objects if o.parent is None]
        for t in targets:
            t.location.z -= min_z
    bpy.context.view_layer.update()

    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_lights=False,
        export_image_format="WEBP",
        export_image_quality=88,
        export_apply=True,
    )
    print(f"Exported {out_path}")


def build_astronaut():
    """Ultra-realistic anatomically proportioned human astronaut with visible face inside reflective glass visor,
    articulated joints, individual fingers, layered spacesuit armor, fabric seams, oxygen tanks & cables."""
    reset_scene()
    suit_img = load_img(SUIT_TEX_TMP)
    face_img = load_img(FACE_TEX_TMP)
    hull_img = load_img(HULL_TEX_TMP)

    # Named materials for live in-game Suit Customization
    mat_primary = make_pbr_mat("SuitPrimary", (0.90, 0.92, 0.95), metallic=0.14, roughness=0.46, tex_img=suit_img, tex_scale=4.0, tex_mix=0.72)
    mat_armor = make_pbr_mat("SuitArmor", (0.80, 0.84, 0.90), metallic=0.62, roughness=0.28, tex_img=hull_img, tex_scale=3.0, tex_mix=0.45)
    mat_joints = make_pbr_mat("SuitJoints", (0.14, 0.17, 0.22), metallic=0.42, roughness=0.58, tex_img=suit_img, tex_scale=5.0, tex_mix=0.5)
    mat_accent = make_pbr_mat("SuitAccent", (0.10, 0.48, 0.86), metallic=0.55, roughness=0.28)
    mat_metal = make_pbr_mat("SuitMetal", (0.68, 0.72, 0.78), metallic=0.88, roughness=0.24)
    mat_visor = make_pbr_mat("HelmetVisor", (0.55, 0.78, 0.95), metallic=0.18, roughness=0.05, alpha=0.26)
    mat_led = make_pbr_mat("SuitLED", (0.22, 0.95, 1.0), metallic=0.1, roughness=0.18, emission=(0.22, 0.95, 1.0), emission_strength=3.2)
    mat_face = make_pbr_mat("SkinFace", (1.0, 1.0, 1.0), metallic=0.0, roughness=0.52, tex_img=face_img, tex_scale=1.0, tex_mix=1.0)
    mat_hair = make_pbr_mat("AstronautHair", (0.12, 0.09, 0.07), metallic=0.05, roughness=0.78)

    root = bpy.data.objects.new("AstronautRoot", None)
    bpy.context.collection.objects.link(root)

    # ===== 1. ANATOMICAL TORSO & LAYERED SPACESUIT =====
    # Sculpted upper chest / ribcage (organic tapered profile)
    bm_chest = bmesh.new()
    bmesh.ops.create_uvsphere(bm_chest, u_segments=24, v_segments=16, radius=0.21)
    for v in bm_chest.verts:
        v.co.x *= 1.08
        v.co.y *= 0.74
        v.co.z *= 1.18
        if v.co.z < 0:
            v.co.x *= 0.88
            v.co.y *= 0.92
    chest = create_mesh_obj("Torso_Upper", bm_chest, mat_primary, location=(0, 0, 1.26), uv_scale=2.2)
    chest.parent = root

    # Protective sculpted pectoral/shoulder cuirass armor
    cuirass = create_mesh_obj("ChestArmor", make_tapered_hull(0.28, 0.36, 0.42, 0.24, 0.28, bevel=0.04), mat_armor, location=(0, 0.02, 1.32), uv_scale=2.0)
    cuirass.parent = root

    # Ribbed abdominal flex bellows (3 stacked segments)
    for idx, z_pos in enumerate((1.09, 1.02, 0.96)):
        scale_r = 0.96 - idx * 0.03
        bm_ab = bmesh.new()
        bmesh.ops.create_cone(bm_ab, cap_ends=True, cap_tris=False, segments=20, radius1=0.165 * scale_r, radius2=0.175 * scale_r, depth=0.065)
        bmesh.ops.scale(bm_ab, vec=(1.12, 0.82, 1.0), verts=bm_ab.verts)
        ab = create_mesh_obj(f"AbSegment_{idx}", bm_ab, mat_joints if idx % 2 == 1 else mat_primary, location=(0, 0, z_pos), uv_scale=3.0)
        ab.parent = root

    # Pelvis & hip harness
    bm_pelvis = bmesh.new()
    bmesh.ops.create_uvsphere(bm_pelvis, u_segments=20, v_segments=14, radius=0.17)
    bmesh.ops.scale(bm_pelvis, vec=(1.12, 0.84, 0.82), verts=bm_pelvis.verts)
    pelvis = create_mesh_obj("Pelvis", bm_pelvis, mat_primary, location=(0, 0, 0.91), uv_scale=2.5)
    pelvis.parent = root

    # Utility belt + metallic buckle + side gear pouches
    bm_belt = bmesh.new()
    bmesh.ops.create_cone(bm_belt, cap_ends=True, cap_tris=False, segments=24, radius1=0.195, radius2=0.195, depth=0.065)
    bmesh.ops.scale(bm_belt, vec=(1.12, 0.85, 1.0), verts=bm_belt.verts)
    belt = create_mesh_obj("UtilityBelt", bm_belt, mat_joints, location=(0, 0, 0.97), uv_scale=3.0)
    belt.parent = root

    buckle = create_mesh_obj("BeltBuckle", make_beveled_box(0.08, 0.04, 0.07, bevel=0.01), mat_metal, location=(0, 0.165, 0.97))
    buckle.parent = root
    for side in (-1, 1):
        pouch = create_mesh_obj(f"BeltPouch_{side}", make_beveled_box(0.06, 0.08, 0.10, bevel=0.015), mat_armor, location=(side * 0.21, 0.04, 0.96))
        pouch.parent = root

    # Chest Display & Control Module (DCM) + telemetry LED strip
    dcm = create_mesh_obj("ChestDCM", make_beveled_box(0.21, 0.085, 0.18, bevel=0.018), mat_armor, location=(0, 0.165, 1.24))
    dcm.parent = root
    dcm_screen = create_mesh_obj("ChestScreen", make_beveled_box(0.13, 0.018, 0.065, bevel=0.004), mat_led, location=(0, 0.208, 1.27))
    dcm_screen.parent = root
    for bx in (-0.055, 0.0, 0.055):
        knob = create_mesh_obj(f"DCMKnob_{bx:.2f}", make_beveled_box(0.025, 0.025, 0.025, bevel=0.005), mat_metal, location=(bx, 0.208, 1.195))
        knob.parent = root

    # ===== 2. DETAILED PLSS LIFE-SUPPORT BACKPACK, OXYGEN TANKS & CABLES =====
    pack_main = create_mesh_obj("PLSS_Backpack", make_beveled_box(0.32, 0.15, 0.44, bevel=0.035), mat_armor, location=(0, -0.20, 1.24))
    pack_main.parent = root
    pack_trim = create_mesh_obj("PLSS_Trim", make_beveled_box(0.26, 0.04, 0.06, bevel=0.008), mat_accent, location=(0, -0.28, 1.38))
    pack_trim.parent = root
    pack_led = create_mesh_obj("PLSS_LED", make_beveled_box(0.18, 0.025, 0.035, bevel=0.005), mat_led, location=(0, -0.285, 1.31))
    pack_led.parent = root

    # Twin pressurized oxygen cylinders mounted on backpack sides
    for side in (-1, 1):
        bm_tank = bmesh.new()
        bmesh.ops.create_cone(bm_tank, cap_ends=True, cap_tris=False, segments=18, radius1=0.055, radius2=0.055, depth=0.38)
        tank = create_mesh_obj(f"O2Tank_{side}", bm_tank, mat_metal, location=(side * 0.175, -0.22, 1.22))
        tank.parent = root

        # Tank dome cap
        bm_cap = bmesh.new()
        bmesh.ops.create_uvsphere(bm_cap, u_segments=14, v_segments=10, radius=0.054)
        cap = create_mesh_obj(f"O2Cap_{side}", bm_cap, mat_accent, location=(side * 0.175, -0.22, 1.41))
        cap.parent = root

        # Coiled umbilical hose from backpack to chest DCM
        hose_pts = [
            (side * 0.15, -0.18, 1.10),
            (side * 0.24, -0.08, 1.06),
            (side * 0.23, 0.07, 1.09),
            (side * 0.12, 0.16, 1.17),
        ]
        hose = create_mesh_obj(f"LifeHose_{side}", make_tube_curve(hose_pts, radius=0.015, segs=8), mat_joints)
        hose.parent = root

    # Comm antenna on backpack
    bm_ant = bmesh.new()
    bmesh.ops.create_cone(bm_ant, cap_ends=True, cap_tris=False, segments=10, radius1=0.01, radius2=0.004, depth=0.36)
    ant = create_mesh_obj("CommAntenna", bm_ant, mat_metal, location=(0.13, -0.22, 1.62))
    ant.parent = root

    # ===== 3. NECK RING, REALISTIC HUMAN HEAD & REFLECTIVE GLASS HELMET =====
    head_pivot = bpy.data.objects.new("HeadPivot", None)
    bpy.context.collection.objects.link(head_pivot)
    head_pivot.location = (0, 0, 1.50)
    head_pivot.parent = root

    # Metallic helmet locking collar
    bm_collar = bmesh.new()
    bmesh.ops.create_cone(bm_collar, cap_ends=True, cap_tris=False, segments=24, radius1=0.145, radius2=0.135, depth=0.055)
    collar = create_mesh_obj("NeckCollar", bm_collar, mat_metal, location=(0, 0, 0.01))
    collar.parent = head_pivot

    # Sculpted human neck
    bm_neck = bmesh.new()
    bmesh.ops.create_cone(bm_neck, cap_ends=True, cap_tris=False, segments=16, radius1=0.058, radius2=0.054, depth=0.08)
    neck = create_mesh_obj("HumanNeck", bm_neck, mat_joints, location=(0, 0, 0.05))
    neck.parent = head_pivot

    # Sculpted Realistic Human Head inside the transparent glass helmet
    bm_head = bmesh.new()
    bmesh.ops.create_uvsphere(bm_head, u_segments=28, v_segments=22, radius=0.098)
    for v in bm_head.verts:
        # Realistic human cranial & jaw proportions
        v.co.x *= 0.88
        v.co.y *= 1.02
        v.co.z *= 1.16
        # Taper jawline below eyes
        if v.co.z < -0.02:
            taper = max(0.68, 1.0 + (v.co.z + 0.02) * 2.4)
            v.co.x *= taper
        # Subtle nose bridge protrusion at front center (+Y)
        if v.co.y > 0.06 and abs(v.co.x) < 0.022 and -0.025 < v.co.z < 0.028:
            v.co.y += 0.016 * (1.0 - abs(v.co.x) / 0.022)
        # Subtle brow ridge
        if v.co.y > 0.05 and abs(v.co.x) < 0.06 and 0.025 < v.co.z < 0.052:
            v.co.y += 0.008
    human_head = create_mesh_obj("HumanHead", bm_head, mat_face, location=(0, 0.01, 0.145), custom_uv=True)
    add_frontal_face_uv(human_head)
    human_head.parent = head_pivot

    # Close-cropped astronaut comm-cap / hair on upper-back cranium
    bm_hair = bmesh.new()
    bmesh.ops.create_uvsphere(bm_hair, u_segments=20, v_segments=14, radius=0.102)
    for v in list(bm_hair.verts):
        v.co.x *= 0.89
        v.co.y *= 1.03
        v.co.z *= 1.14
        if v.co.y > 0.03 and v.co.z < 0.065:
            v.co.y = 0.03
    hair_cap = create_mesh_obj("AstronautCap", bm_hair, mat_hair, location=(0, -0.004, 0.152))
    hair_cap.parent = head_pivot

    # Outer Pressure Helmet Shell (cut open in front for the clear glass visor!)
    bm_shell = bmesh.new()
    bmesh.ops.create_uvsphere(bm_shell, u_segments=28, v_segments=20, radius=0.158)
    for f in list(bm_shell.faces):
        c = f.calc_center_median()
        # Open the front face aperture so the reflective glass visor & face are visible
        if c.y > 0.052 and abs(c.x) < 0.118 and -0.072 < c.z < 0.092:
            bm_shell.faces.remove(f)
    bmesh.ops.solidify(bm_shell, geom=bm_shell.faces[:], thickness=0.014)
    helmet_shell = create_mesh_obj("HelmetShell", bm_shell, mat_armor, location=(0, 0, 0.145), uv_scale=2.5)
    helmet_shell.parent = head_pivot

    # Helmet accent brow stripe & dual side tactical headlamps
    brow = create_mesh_obj("HelmetBrow", make_beveled_box(0.18, 0.08, 0.03, bevel=0.008), mat_accent, location=(0, 0.085, 0.255))
    brow.parent = head_pivot
    for side in (-1, 1):
        lamp_body = create_mesh_obj(f"HelmetLamp_{side}", make_beveled_box(0.038, 0.065, 0.038, bevel=0.008), mat_joints, location=(side * 0.158, 0.03, 0.16))
        lamp_body.parent = head_pivot
        lamp_led = create_mesh_obj(f"HelmetLampLED_{side}", make_beveled_box(0.022, 0.012, 0.022, bevel=0.004), mat_led, location=(side * 0.158, 0.065, 0.16))
        lamp_led.parent = head_pivot

    # Smooth Curved Transparent Reflective Glass Helmet Visor
    bm_visor = bmesh.new()
    bmesh.ops.create_uvsphere(bm_visor, u_segments=26, v_segments=18, radius=0.151)
    for f in list(bm_visor.faces):
        c = f.calc_center_median()
        if c.y < 0.025:
            bm_visor.faces.remove(f)
    visor = create_mesh_obj("HelmetVisor", bm_visor, mat_visor, location=(0, 0.006, 0.145), uv_scale=1.5)
    visor.parent = head_pivot

    # ===== 4. ARTICULATED ARMS, ELBOWS, HANDS & 5 INDIVIDUAL FINGERS =====
    for side, name, fore_name in ((-1, "ArmL", "ForearmL"), (1, "ArmR", "ForearmR")):
        shoulder = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(shoulder)
        shoulder.location = (side * 0.255, 0.0, 1.38)
        shoulder.parent = root

        # Sculpted pauldron / shoulder armor
        bm_pauldron = bmesh.new()
        bmesh.ops.create_uvsphere(bm_pauldron, u_segments=16, v_segments=12, radius=0.088)
        bmesh.ops.scale(bm_pauldron, vec=(1.05, 1.05, 0.92), verts=bm_pauldron.verts)
        pauldron = create_mesh_obj(f"{name}_Pauldron", bm_pauldron, mat_accent, location=(side * 0.01, 0, -0.02))
        pauldron.parent = shoulder

        # Upper arm
        upper_arm = create_mesh_obj(f"{name}_Upper", make_capsule_limb(0.068, 0.056, 0.28, segs=16, rings=5), mat_primary, location=(side * 0.015, 0, -0.02), uv_scale=3.0)
        upper_arm.parent = shoulder

        # Elbow joint pivot
        forearm_pivot = bpy.data.objects.new(fore_name, None)
        bpy.context.collection.objects.link(forearm_pivot)
        forearm_pivot.location = (side * 0.015, 0, -0.29)
        forearm_pivot.parent = shoulder

        bm_elbow = bmesh.new()
        bmesh.ops.create_uvsphere(bm_elbow, u_segments=14, v_segments=10, radius=0.056)
        elbow = create_mesh_obj(f"{fore_name}_Elbow", bm_elbow, mat_joints, location=(0, 0, 0))
        elbow.parent = forearm_pivot

        # Forearm + cuff ring
        forearm = create_mesh_obj(f"{fore_name}_Mesh", make_capsule_limb(0.058, 0.044, 0.25, segs=16, rings=5), mat_primary, location=(0, 0, -0.01), uv_scale=3.0)
        forearm.parent = forearm_pivot

        bm_wrist = bmesh.new()
        bmesh.ops.create_cone(bm_wrist, cap_ends=True, cap_tris=False, segments=16, radius1=0.048, radius2=0.048, depth=0.028)
        wrist = create_mesh_obj(f"{fore_name}_Wrist", bm_wrist, mat_metal, location=(0, 0, -0.255))
        wrist.parent = forearm_pivot

        # Sculpted EVA Glove Palm + 5 Individual Articulated Fingers
        palm = create_mesh_obj(f"{fore_name}_Palm", make_beveled_box(0.042, 0.078, 0.082, bevel=0.014), mat_joints, location=(0, 0.004, -0.305))
        palm.parent = forearm_pivot

        # 4 fingers along palm edge
        for f_idx, fy in enumerate((-0.026, -0.009, 0.009, 0.026)):
            f_len = 0.068 if f_idx in (1, 2) else 0.056
            finger = create_mesh_obj(
                f"{fore_name}_Finger_{f_idx}",
                make_capsule_limb(0.010, 0.007, f_len, segs=8, rings=3),
                mat_joints,
                location=(0, fy + 0.004, -0.342),
                rotation=(0, side * math.radians(-8), 0),
            )
            finger.parent = forearm_pivot

        # Opposable Thumb
        thumb = create_mesh_obj(
            f"{fore_name}_Thumb",
            make_capsule_limb(0.011, 0.008, 0.052, segs=8, rings=3),
            mat_joints,
            location=(-side * 0.012, 0.042, -0.302),
            rotation=(math.radians(32), side * math.radians(-16), 0),
        )
        thumb.parent = forearm_pivot

    # ===== 5. ARTICULATED LEGS, KNEES & MAGNETIC EVA BOOTS =====
    for side, name, shin_name in ((-1, "LegL", "ShinL"), (1, "LegR", "ShinR")):
        hip = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(hip)
        hip.location = (side * 0.115, 0.0, 0.89)
        hip.parent = root

        # Sculpted thigh
        thigh = create_mesh_obj(f"{name}_Thigh", make_capsule_limb(0.095, 0.074, 0.41, segs=18, rings=6), mat_primary, location=(0, 0, -0.01), uv_scale=2.8)
        thigh.parent = hip

        # Thigh armor plate / pocket
        thigh_pad = create_mesh_obj(f"{name}_Pad", make_beveled_box(0.045, 0.11, 0.16, bevel=0.014), mat_armor, location=(side * 0.075, 0.01, -0.20))
        thigh_pad.parent = hip

        # Knee pivot
        shin_pivot = bpy.data.objects.new(shin_name, None)
        bpy.context.collection.objects.link(shin_pivot)
        shin_pivot.location = (0, 0, -0.42)
        shin_pivot.parent = hip

        # Knee joint + protective kneecap
        bm_knee = bmesh.new()
        bmesh.ops.create_uvsphere(bm_knee, u_segments=14, v_segments=10, radius=0.072)
        knee = create_mesh_obj(f"{shin_name}_Knee", bm_knee, mat_joints, location=(0, 0, 0))
        knee.parent = shin_pivot

        kneecap = create_mesh_obj(f"{shin_name}_KneeCap", make_beveled_box(0.09, 0.045, 0.10, bevel=0.015), mat_accent, location=(0, 0.058, 0.0))
        kneecap.parent = shin_pivot

        # Lower leg / shin
        shin = create_mesh_obj(f"{shin_name}_Mesh", make_capsule_limb(0.074, 0.058, 0.36, segs=18, rings=5), mat_primary, location=(0, 0, -0.02), uv_scale=2.8)
        shin.parent = shin_pivot

        # Magnetic EVA Boot with sculpted toe & ribbed sole
        boot_ankle = create_mesh_obj(f"{shin_name}_BootAnkle", make_beveled_box(0.125, 0.14, 0.11, bevel=0.022), mat_armor, location=(0, 0.01, -0.39))
        boot_ankle.parent = shin_pivot
        boot_foot = create_mesh_obj(f"{shin_name}_BootFoot", make_beveled_box(0.135, 0.25, 0.085, bevel=0.024), mat_joints, location=(0, 0.055, -0.445))
        boot_foot.parent = shin_pivot
        boot_sole = create_mesh_obj(f"{shin_name}_BootSole", make_beveled_box(0.142, 0.26, 0.028, bevel=0.008), mat_metal, location=(0, 0.055, -0.485))
        boot_sole.parent = shin_pivot

    ground_and_export("astronaut.glb", root)


def build_explorer_ship():
    """Massive, ultra-detailed Vanguard-IX deep-space exploration vessel with greebles, glass cockpit,
    visible interior pilot console, 4 ion nacelles, radiator fins, sensor arrays, and railgun turrets."""
    reset_scene()
    hull_img = load_img(HULL_TEX_TMP)
    mat_hull = make_pbr_mat("ExplorerHull", (0.80, 0.84, 0.90), metallic=0.72, roughness=0.30, tex_img=hull_img, tex_scale=2.2)
    mat_dark = make_pbr_mat("ExplorerDark", (0.16, 0.19, 0.25), metallic=0.84, roughness=0.38, tex_img=hull_img, tex_scale=2.8)
    mat_titanium = make_pbr_mat("ExplorerTitanium", (0.52, 0.56, 0.64), metallic=0.88, roughness=0.25, tex_img=hull_img, tex_scale=2.5)
    mat_accent = make_pbr_mat("ExplorerAccent", (0.10, 0.48, 0.84), metallic=0.55, roughness=0.28)
    mat_glass = make_pbr_mat("CanopyGlass", (0.10, 0.28, 0.42), metallic=0.25, roughness=0.06, alpha=0.36)
    mat_glow = make_pbr_mat("IonGlow", (0.25, 0.88, 1.0), metallic=0.1, roughness=0.15, emission=(0.25, 0.88, 1.0), emission_strength=3.8)
    mat_amber = make_pbr_mat("NavLight", (1.0, 0.68, 0.18), metallic=0.1, roughness=0.2, emission=(1.0, 0.68, 0.18), emission_strength=2.8)

    root = bpy.data.objects.new("ExplorerShipRoot", None)
    bpy.context.collection.objects.link(root)

    # Core sculpted fuselage
    fuselage = create_mesh_obj("Fuselage", make_tapered_hull(12.6, 1.8, 4.4, 1.25, 2.55, bevel=0.18), mat_hull, location=(0, 0, 1.65))
    fuselage.parent = root

    # Armor hull ribs & dorsal mechanical spine greebles
    for z_idx, y_pos in enumerate((-4.2, -2.4, -0.6, 1.2, 3.0)):
        rib = create_mesh_obj(f"HullRib_{z_idx}", make_beveled_box(3.8 - z_idx * 0.35, 0.38, 0.35, bevel=0.05), mat_titanium, location=(0, y_pos, 2.75 - z_idx * 0.12))
        rib.parent = root

    # Forward armored nose & sensor array
    nose = create_mesh_obj("Nose", make_tapered_hull(4.2, 0.55, 1.8, 0.42, 1.2, bevel=0.09), mat_dark, location=(0, 8.0, 1.35))
    nose.parent = root
    nose_probe = create_mesh_obj("SensorProbe", make_beveled_box(0.22, 1.6, 0.18, bevel=0.03), mat_titanium, location=(0, 10.4, 1.28))
    nose_probe.parent = root

    # Cockpit Interior (visible through transparent glass canopy!)
    cockpit_tub = create_mesh_obj("CockpitTub", make_beveled_box(1.55, 2.8, 0.65, bevel=0.06), mat_dark, location=(0, 3.6, 2.12))
    cockpit_tub.parent = root
    cockpit_console = create_mesh_obj("CockpitConsole", make_beveled_box(1.25, 0.45, 0.25, bevel=0.03), mat_glow, location=(0, 4.75, 2.38))
    cockpit_console.parent = root
    for sx in (-0.38, 0.38):
        seat = create_mesh_obj(f"PilotSeat_{sx:.2f}", make_beveled_box(0.42, 0.45, 0.65, bevel=0.05), mat_accent, location=(sx, 3.5, 2.42))
        seat.parent = root

    # Glass Cockpit Canopy + Structural Mullion Struts
    canopy = create_mesh_obj("Canopy", make_tapered_hull(3.9, 1.15, 2.1, 0.55, 1.15, bevel=0.18), mat_glass, location=(0, 3.65, 2.62))
    canopy.parent = root
    for sx in (-0.65, 0.0, 0.65):
        strut = create_mesh_obj(f"CanopyStrut_{sx:.2f}", make_beveled_box(0.08, 3.6, 0.08, bevel=0.015), mat_dark, location=(sx, 3.7, 2.98), rotation=(math.radians(-12), 0, 0))
        strut.parent = root

    # Dorsal Engineering Spine, Reactor Radiators & Comm Dish
    spine = create_mesh_obj("Spine", make_beveled_box(1.35, 6.2, 0.78, bevel=0.1), mat_dark, location=(0, -1.8, 2.95))
    spine.parent = root
    spine_glow = create_mesh_obj("ReactorVent", make_beveled_box(0.45, 3.8, 0.14, bevel=0.02), mat_glow, location=(0, -2.0, 3.36))
    spine_glow.parent = root

    bm_dish = bmesh.new()
    bmesh.ops.create_cone(bm_dish, cap_ends=True, cap_tris=False, segments=18, radius1=0.65, radius2=0.15, depth=0.25)
    dish = create_mesh_obj("CommDish", bm_dish, mat_titanium, location=(0.65, -0.5, 3.55), rotation=(math.radians(-22), math.radians(15), 0))
    dish.parent = root

    # Swept Multi-Layered Wings, 4 Ion Nacelles, Radiator Fins, Turrets & Landing Skids
    for side in (-1, 1):
        # Main wing
        wing = create_mesh_obj(
            f"Wing_{side}",
            make_tapered_hull(5.2, 1.6, 4.4, 0.42, 0.62, bevel=0.07),
            mat_hull,
            location=(side * 3.6, -1.4, 1.38),
            rotation=(0, side * math.radians(-7), side * math.radians(-18)),
        )
        wing.parent = root

        # Outer wingtip stabilizer + accent stripe
        winglet = create_mesh_obj(
            f"Winglet_{side}",
            make_beveled_box(2.9, 2.1, 0.28, bevel=0.05),
            mat_accent,
            location=(side * 6.0, -2.4, 1.72),
            rotation=(0, side * math.radians(14), side * math.radians(-24)),
        )
        winglet.parent = root

        # Vertical tail fin
        fin = create_mesh_obj(
            f"TailFin_{side}",
            make_tapered_hull(2.4, 0.18, 0.32, 0.9, 1.7, bevel=0.04),
            mat_titanium,
            location=(side * 3.2, -4.6, 2.55),
            rotation=(0, side * math.radians(18), 0),
        )
        fin.parent = root

        # Primary Heavy Ion Nacelle + Secondary Outboard Thruster
        for n_idx, (nx, ny, nz, rad) in enumerate(((2.55, -3.0, 1.50, 0.68), (4.65, -3.4, 1.48, 0.44))):
            nac = create_mesh_obj(
                f"Nacelle_{side}_{n_idx}",
                make_tapered_hull(5.8 if n_idx == 0 else 4.0, rad * 1.8, rad * 2.1, rad * 1.7, rad * 2.0, bevel=0.11),
                mat_dark,
                location=(side * nx, ny, nz),
            )
            nac.parent = root

            # Nozzle shroud
            bm_noz = bmesh.new()
            bmesh.ops.create_cone(bm_noz, cap_ends=True, cap_tris=False, segments=22, radius1=rad, radius2=rad * 0.84, depth=1.05)
            bmesh.ops.rotate(bm_noz, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(math.radians(90), 3, "X"), verts=bm_noz.verts)
            noz = create_mesh_obj(f"Nozzle_{side}_{n_idx}", bm_noz, mat_titanium, location=(side * nx, ny - (3.1 if n_idx == 0 else 2.2), nz))
            noz.parent = root

            # Glowing ion plasma core
            bm_core = bmesh.new()
            bmesh.ops.create_cone(bm_core, cap_ends=True, cap_tris=False, segments=18, radius1=rad * 0.74, radius2=rad * 0.58, depth=0.38)
            bmesh.ops.rotate(bm_core, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(math.radians(90), 3, "X"), verts=bm_core.verts)
            core = create_mesh_obj(f"IonCore_{side}_{n_idx}", bm_core, mat_glow, location=(side * nx, ny - (3.5 if n_idx == 0 else 2.55), nz))
            core.parent = root

        # Twin Forward Plasma Railguns
        bm_gun = bmesh.new()
        bmesh.ops.create_cone(bm_gun, cap_ends=True, cap_tris=False, segments=12, radius1=0.14, radius2=0.09, depth=2.8)
        bmesh.ops.rotate(bm_gun, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(math.radians(90), 3, "X"), verts=bm_gun.verts)
        gun = create_mesh_obj(f"Cannon_{side}", bm_gun, mat_titanium, location=(side * 2.25, 4.1, 1.0))
        gun.parent = root

        # Wingtip navigation strobe
        nav = create_mesh_obj(f"NavLight_{side}", make_beveled_box(0.26, 0.55, 0.16, bevel=0.03), mat_amber, location=(side * 7.2, -2.9, 2.05))
        nav.parent = root

        # Heavy landing gear skids
        skid = create_mesh_obj(f"Skid_{side}", make_beveled_box(0.62, 2.5, 0.36, bevel=0.05), mat_dark, location=(side * 2.35, -2.5, 0.2))
        skid.parent = root

    fskid = create_mesh_obj("FrontSkid", make_beveled_box(0.85, 1.8, 0.34, bevel=0.05), mat_dark, location=(0, 4.6, 0.18))
    fskid.parent = root

    ground_and_export("explorer_ship.glb", root)


def build_raider_fighter():
    reset_scene()
    hull_img = load_img(HULL_TEX_TMP)
    mat_body = make_pbr_mat("RaiderHull", (0.18, 0.14, 0.17), metallic=0.82, roughness=0.32, tex_img=hull_img, tex_scale=2.2)
    mat_trim = make_pbr_mat("RaiderTrim", (0.62, 0.10, 0.13), metallic=0.68, roughness=0.28)
    mat_glow = make_pbr_mat("RaiderGlow", (1.0, 0.22, 0.10), metallic=0.1, roughness=0.15, emission=(1.0, 0.22, 0.10), emission_strength=3.8)

    root = bpy.data.objects.new("RaiderRoot", None)
    bpy.context.collection.objects.link(root)

    body = create_mesh_obj("RaiderBody", make_tapered_hull(6.8, 0.65, 2.3, 0.55, 1.4, bevel=0.08), mat_body, location=(0, 0, 1.05))
    body.parent = root
    cockpit = create_mesh_obj("RaiderCockpit", make_tapered_hull(2.2, 0.48, 0.95, 0.32, 0.65, bevel=0.06), mat_glow, location=(0, 1.0, 1.62))
    cockpit.parent = root

    for side in (-1, 1):
        blade = create_mesh_obj(
            f"Blade_{side}",
            make_tapered_hull(5.2, 0.45, 1.75, 0.18, 0.38, bevel=0.03),
            mat_trim,
            location=(side * 2.25, 0.9, 1.0),
            rotation=(0, side * math.radians(16), side * math.radians(24)),
        )
        blade.parent = root

        bm_eng = bmesh.new()
        bmesh.ops.create_cone(bm_eng, cap_ends=True, cap_tris=False, segments=16, radius1=0.40, radius2=0.30, depth=0.65)
        bmesh.ops.rotate(bm_eng, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(math.radians(90), 3, "X"), verts=bm_eng.verts)
        eng = create_mesh_obj(f"RaiderEng_{side}", bm_eng, mat_glow, location=(side * 0.72, -3.5, 1.0))
        eng.parent = root

    ground_and_export("raider_fighter.glb", root)


def build_space_station():
    reset_scene()
    hull_img = load_img(HULL_TEX_TMP)
    mat_hull = make_pbr_mat("StationHull", (0.70, 0.74, 0.80), metallic=0.76, roughness=0.36, tex_img=hull_img, tex_scale=2.5)
    mat_dark = make_pbr_mat("StationDark", (0.18, 0.22, 0.28), metallic=0.84, roughness=0.42, tex_img=hull_img, tex_scale=3.0)
    mat_solar = make_pbr_mat("SolarPanel", (0.07, 0.18, 0.44), metallic=0.90, roughness=0.16)
    mat_beacon = make_pbr_mat("StationBeacon", (0.2, 0.9, 1.0), metallic=0.1, roughness=0.15, emission=(0.2, 0.9, 1.0), emission_strength=3.2)
    mat_amber = make_pbr_mat("StationAmber", (1.0, 0.65, 0.15), metallic=0.1, roughness=0.15, emission=(1.0, 0.65, 0.15), emission_strength=2.8)

    root = bpy.data.objects.new("SpaceStationRoot", None)
    bpy.context.collection.objects.link(root)

    bm_core = bmesh.new()
    bmesh.ops.create_cone(bm_core, cap_ends=True, cap_tris=False, segments=20, radius1=3.4, radius2=2.7, depth=20.0)
    core = create_mesh_obj("StationCore", bm_core, mat_hull, location=(0, 0, 10.0))
    core.parent = root

    collar = create_mesh_obj("DockCollar", make_beveled_box(8.0, 8.0, 3.0, bevel=0.28), mat_dark, location=(0, 0, 15.5))
    collar.parent = root

    bm_b = bmesh.new()
    bmesh.ops.create_cone(bm_b, cap_ends=True, cap_tris=False, segments=16, radius1=1.3, radius2=0.4, depth=3.2)
    beacon = create_mesh_obj("BeaconTower", bm_b, mat_beacon, location=(0, 0, 21.0))
    beacon.parent = root

    ring_pivot = bpy.data.objects.new("HabitatRing", None)
    bpy.context.collection.objects.link(ring_pivot)
    ring_pivot.location = (0, 0, 10.0)
    ring_pivot.parent = root

    segs = 16
    ring_r = 14.0
    for i in range(segs):
        ang = (i / segs) * math.tau
        nx = math.cos(ang) * ring_r
        ny = math.sin(ang) * ring_r
        seg = create_mesh_obj(
            f"RingSeg_{i}",
            make_beveled_box(2.8, 5.8, 2.5, bevel=0.18),
            mat_hull if i % 2 == 0 else mat_dark,
            location=(nx, ny, 0),
            rotation=(0, 0, ang),
        )
        seg.parent = ring_pivot

        if i % 4 == 0:
            spoke = create_mesh_obj(
                f"Spoke_{i}",
                make_beveled_box(ring_r - 2.6, 1.35, 1.25, bevel=0.08),
                mat_dark,
                location=(math.cos(ang) * (ring_r * 0.5), math.sin(ang) * (ring_r * 0.5), 0),
                rotation=(0, 0, ang),
            )
            spoke.parent = ring_pivot
            win = create_mesh_obj(
                f"RingLight_{i}",
                make_beveled_box(0.32, 3.2, 0.58, bevel=0.02),
                mat_amber,
                location=(math.cos(ang) * (ring_r + 1.4), math.sin(ang) * (ring_r + 1.4), 0),
                rotation=(0, 0, ang),
            )
            win.parent = ring_pivot

    for side in (-1, 1):
        panel = create_mesh_obj(f"SolarArray_{side}", make_beveled_box(12.5, 4.2, 0.18, bevel=0.02), mat_solar, location=(side * 10.5, 0, 3.5))
        panel.parent = root

    ground_and_export("space_station.glb", root)


def build_mineral_crystal():
    reset_scene()
    mat_rock = make_pbr_mat("CrystalBase", (0.18, 0.20, 0.24), metallic=0.32, roughness=0.82)
    mat_crys = make_pbr_mat("AlienCrystal", (0.18, 0.92, 0.98), metallic=0.25, roughness=0.10, emission=(0.14, 0.88, 0.98), emission_strength=2.8)

    root = bpy.data.objects.new("CrystalRoot", None)
    bpy.context.collection.objects.link(root)

    base = create_mesh_obj("BaseRock", make_beveled_box(1.15, 1.05, 0.36, bevel=0.12), mat_rock, location=(0, 0, 0.18))
    base.parent = root

    spires = [
        (0.0, 0.0, 0.88, 0.24, 1.55, (0.05, -0.04, 0.1)),
        (0.28, 0.14, 0.64, 0.17, 1.08, (0.22, 0.3, 0.5)),
        (-0.26, 0.18, 0.60, 0.16, 0.98, (-0.28, 0.25, 1.1)),
        (0.12, -0.26, 0.54, 0.15, 0.88, (0.3, -0.25, 2.0)),
    ]
    for idx, (x, y, z, r, h, rot) in enumerate(spires):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=r, radius2=0.02, depth=h)
        sp = create_mesh_obj(f"Spire_{idx}", bm, mat_crys, location=(x, y, z), rotation=rot)
        sp.parent = root

    ground_and_export("mineral_crystal.glb", root)


if __name__ == "__main__":
    build_astronaut()
    build_explorer_ship()
    build_raider_fighter()
    build_space_station()
    build_mineral_crystal()
    print("All upgraded AAA GLB models generated successfully.")
