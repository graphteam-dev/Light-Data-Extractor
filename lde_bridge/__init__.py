# ======================================================================
# LDE Bridge — brings Light Data Extractor exports from After Effects into Blender
# Version : 1.0.0
# Author  : Graph Team
# Contact : graph.support@gmail.com
# ======================================================================

import json
import math
import os
import re
import bpy
from bpy.props import (
    BoolProperty,
    FloatProperty,
    StringProperty,
    PointerProperty,
)
from bpy.types import (
    Operator,
    Panel,
    PropertyGroup,
)
from bpy_extras.io_utils import ImportHelper


# ======================================================================
# COORDINATE & F-CURVE HELPERS
# ======================================================================

def ae_to_blender_coords(pos, comp_w, comp_h, scale):
    """
    Converts After Effects 3D coordinates:
      AE:      Origin at top-left [0, 0, 0], +X right, +Y down, +Z away from camera
      Blender: Origin at comp center [0, 0, 0], +X right, +Y depth, +Z up
    """
    px = float(pos[0]) if len(pos) > 0 else (comp_w * 0.5)
    py = float(pos[1]) if len(pos) > 1 else (comp_h * 0.5)
    pz = float(pos[2]) if len(pos) > 2 else 0.0

    bx = (px - (comp_w * 0.5)) * scale
    by = pz * scale
    bz = ((comp_h * 0.5) - py) * scale
    return (bx, by, bz)


def srgb_to_linear(value):
    """
    Converts one gamma-encoded sRGB channel to the linear value Blender expects.
    """
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def set_fcurve_channel(fcurves, data_path, index, frames, values, interpolation='LINEAR'):
    """
    Fast batch keyframe writer using foreach_set.
    """
    fcurve = fcurves.find(data_path, index=index)
    if fcurve is not None:
        fcurves.remove(fcurve)

    fcurve = fcurves.new(data_path, index=index)
    count = len(frames)
    if count == 0:
        return fcurve

    fcurve.keyframe_points.add(count)
    flat_co = [0.0] * (count * 2)
    flat_co[0::2] = frames
    flat_co[1::2] = values
    fcurve.keyframe_points.foreach_set("co", flat_co)

    for kp in fcurve.keyframe_points:
        kp.interpolation = interpolation

    fcurve.update()
    return fcurve


def ensure_fcurves(id_data, action_name):
    """
    Returns the F-Curve collection that animates id_data, creating what is missing.
    Blender 4.4+ stores F-Curves per action slot (Action.fcurves was removed in 5.0);
    Blender 4.2 and 4.3 store them directly on the action.
    """
    if id_data.animation_data is None:
        id_data.animation_data_create()
    anim_data = id_data.animation_data
    if anim_data.action is None:
        anim_data.action = bpy.data.actions.new(name=action_name)
    action = anim_data.action

    if not hasattr(action, "slots"):
        return action.fcurves

    slot = anim_data.action_slot
    if slot is None:
        for candidate in action.slots:
            if candidate.target_id_type == id_data.id_type:
                slot = candidate
                break
        if slot is None:
            slot = action.slots.new(id_data.id_type, id_data.name)
        anim_data.action_slot = slot

    layer = action.layers[0] if len(action.layers) > 0 else action.layers.new("Layer")
    strip = layer.strips[0] if len(layer.strips) > 0 else layer.strips.new(type='KEYFRAME')
    return strip.channelbag(slot, ensure=True).fcurves


def get_or_create_collection(name, parent_collection):
    coll = bpy.data.collections.get(name)
    if coll is None:
        coll = bpy.data.collections.new(name)
    if coll.name not in parent_collection.children:
        parent_collection.children.link(coll)
    return coll


def find_existing_by_tag(collection, tag_key, tag_val):
    for obj in collection.objects:
        if obj.get(tag_key) == tag_val:
            return obj
    return None


def create_or_update_comp_guide(collection, comp_name, comp_w, comp_h, scale):
    guide_tag = f"GUIDE_{comp_name}"
    guide_obj = find_existing_by_tag(collection, "lde_role", guide_tag)

    half_w = (comp_w * scale) * 0.5
    half_h = (comp_h * scale) * 0.5
    verts = [
        (-half_w, 0.0, -half_h),
        (half_w, 0.0, -half_h),
        (half_w, 0.0, half_h),
        (-half_w, 0.0, half_h),
    ]
    edges = [(0, 1), (1, 2), (2, 3), (3, 0)]

    if guide_obj is None or guide_obj.type != 'MESH':
        mesh = bpy.data.meshes.new(f"{comp_name}_Frame_Mesh")
        mesh.from_pydata(verts, edges, [])
        mesh.update()
        guide_obj = bpy.data.objects.new(f"{comp_name}_Frame", mesh)
        guide_obj["lde_role"] = guide_tag
        guide_obj.display_type = 'WIRE'
        guide_obj.hide_render = True
        collection.objects.link(guide_obj)
    else:
        mesh = guide_obj.data
        mesh.clear_geometry()
        mesh.from_pydata(verts, edges, [])
        mesh.update()

    return guide_obj


# ======================================================================
# FOOTAGE PLANE & CAMERA
# ======================================================================

FOOTAGE_NODE_NAME = "LDE Footage"


def resolve_footage_path(raw_path, json_dir):
    """
    Finds the footage file: first at the path After Effects saved, then next to the .json file.
    """
    if raw_path and os.path.isfile(raw_path):
        return raw_path
    file_name = re.split(r"[\\/]", raw_path or "")[-1]
    if file_name and json_dir:
        candidate = os.path.join(json_dir, file_name)
        if os.path.isfile(candidate):
            return candidate
    return None


def find_sequence_start(path):
    """
    Returns (first_file_path, first_number) for the image sequence that contains path.
    """
    folder, base = os.path.split(path)
    match = re.match(r"^(.*?)(\d+)(\.[^.]+)$", base)
    if not match:
        return path, 1
    prefix, digits, ext = match.groups()
    pattern = re.compile(r"^" + re.escape(prefix) + r"(\d+)" + re.escape(ext) + r"$", re.IGNORECASE)
    best = None
    for name in os.listdir(folder or "."):
        found = pattern.match(name)
        if found:
            number = int(found.group(1))
            if best is None or number < best[0]:
                best = (number, name)
    if best is None:
        return path, int(digits)
    return os.path.join(folder, best[1]), best[0]


def disable_secondary_rays(obj):
    """
    Keeps the footage visible to the camera without it lighting or shadowing the scene.
    """
    for attr in ("visible_diffuse", "visible_glossy", "visible_transmission",
                 "visible_volume_scatter", "visible_shadow"):
        if hasattr(obj, attr):
            setattr(obj, attr, False)


def keyframe_changes(fcurves, data_path, start_frame, values):
    """
    Keys only the frames where the value changes, with constant interpolation.
    """
    frames, keyed = [], []
    previous = None
    for i, value in enumerate(values):
        if value != previous:
            frames.append(float(start_frame + i))
            keyed.append(float(value))
            previous = value
    set_fcurve_channel(fcurves, data_path, 0, frames, keyed, interpolation='CONSTANT')


def create_or_update_footage_plate(collection, comp_name, comp_w, comp_h, footage,
                                   settings, start_frame, end_frame, json_dir):
    """
    Puts the After Effects footage on a plane with the same placement, cut, and timing.
    Returns (created, note): note explains anything the user needs to fix.
    """
    raw_path = str(footage.get("path", ""))
    path = resolve_footage_path(raw_path, json_dir)
    file_name = re.split(r"[\\/]", raw_path)[-1] or "footage"
    if path is None:
        return False, f"Couldn't find {file_name}. Put it next to the .json file, then click Reload."

    kind = str(footage.get("kind", "movie"))
    first_number = 1
    if kind == "sequence":
        path, first_number = find_sequence_start(path)

    try:
        image = bpy.data.images.load(path, check_existing=True)
    except RuntimeError:
        return False, f"Blender can't open {file_name}."
    # Read the size before switching to a sequence: Blender reports 0 for sequences until a frame
    # is set. A sequence reused from an earlier import was already checked then.
    readable = image.source == 'SEQUENCE' or image.size[0] > 0
    image.source = {"movie": 'MOVIE', "sequence": 'SEQUENCE'}.get(kind, 'FILE')
    if not readable:
        return False, f"Blender can't read {file_name}. Convert it to an image sequence or an H.264 or ProRes movie."

    scale = settings.unit_scale
    corners = footage.get("corners") or [[0, 0], [comp_w, 0], [comp_w, comp_h], [0, comp_h]]
    points = [ae_to_blender_coords([c[0], c[1], 0.0], comp_w, comp_h, scale) for c in corners]
    # After Effects order is top-left, top-right, bottom-right, bottom-left. Reverse it so the
    # face points toward the camera.
    verts = [points[0], points[3], points[2], points[1]]
    uvs = [(0.0, 1.0), (0.0, 0.0), (1.0, 0.0), (1.0, 1.0)]

    tag = f"PLATE_{comp_name}"
    plate = find_existing_by_tag(collection, "lde_role", tag)
    if plate is None or plate.type != 'MESH':
        mesh = bpy.data.meshes.new(f"{comp_name}_Footage_Mesh")
        plate = bpy.data.objects.new(f"{comp_name}_Footage", mesh)
        plate["lde_role"] = tag
        collection.objects.link(plate)
    mesh = plate.data
    mesh.clear_geometry()
    mesh.from_pydata(verts, [], [(0, 1, 2, 3)])
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for i, uv in enumerate(uvs):
        uv_layer.data[i].uv = uv
    mesh.update()
    disable_secondary_rays(plate)

    mat_name = f"{comp_name}_Footage"
    mat = bpy.data.materials.get(mat_name) or bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    tex = nodes.new("ShaderNodeTexImage")
    tex.name = FOOTAGE_NODE_NAME
    tex.location = (-400, 0)
    tex.image = image
    emission = nodes.new("ShaderNodeEmission")
    emission.location = (-100, 0)
    output = nodes.new("ShaderNodeOutputMaterial")
    output.location = (150, 0)
    mat.node_tree.links.new(tex.outputs["Color"], emission.inputs["Color"])
    mat.node_tree.links.new(emission.outputs["Emission"], output.inputs["Surface"])
    mesh.materials.clear()
    mesh.materials.append(mat)

    frame_count = end_frame - start_frame + 1
    if kind in ("movie", "sequence"):
        # With frame_start at the first scene frame, frame_offset picks which source frame shows.
        # After Effects sends the source frame for every comp frame, which also covers speed
        # changes and time remapping.
        user = tex.image_user
        user.frame_start = start_frame
        user.frame_duration = frame_count
        user.use_cyclic = False
        user.use_auto_refresh = True
        source_frames = list(footage.get("sourceFrames") or range(frame_count))[:frame_count]
        base = first_number - 1 if kind == "sequence" else 0
        offsets = [int(src) + base - i for i, src in enumerate(source_frames)]
        user.frame_offset = offsets[0] if offsets else base
        timing = ensure_fcurves(mat.node_tree, f"{comp_name}_FootageTiming")
        keyframe_changes(timing, f'nodes["{FOOTAGE_NODE_NAME}"].image_user.frame_offset', start_frame, offsets)

    # Hide the plane outside the layer's in and out points.
    visible = list(footage.get("visible") or [])[:frame_count]
    plate_fcurves = ensure_fcurves(plate, f"{comp_name}_FootageVisibility")
    hidden = [0 if v else 1 for v in visible]
    if hidden and any(hidden):
        keyframe_changes(plate_fcurves, "hide_render", start_frame, hidden)
        keyframe_changes(plate_fcurves, "hide_viewport", start_frame, hidden)
    else:
        for data_path in ("hide_render", "hide_viewport"):
            existing = plate_fcurves.find(data_path, index=0)
            if existing is not None:
                plate_fcurves.remove(existing)
        plate.hide_render = False
        plate.hide_viewport = False

    return True, None


def create_or_update_camera(scene, collection, comp_name, comp_w, comp_h, scale):
    """
    Matches After Effects' default 50 mm comp camera, which frames the comp exactly at Z = 0.
    """
    tag = f"CAMERA_{comp_name}"
    cam_obj = find_existing_by_tag(collection, "lde_role", tag)
    if cam_obj is None or cam_obj.type != 'CAMERA':
        cam_data = bpy.data.cameras.new(f"{comp_name}_Camera")
        cam_obj = bpy.data.objects.new(f"{comp_name}_Camera", cam_data)
        cam_obj["lde_role"] = tag
        collection.objects.link(cam_obj)

    cam = cam_obj.data
    cam.type = 'PERSP'
    cam.lens = 50.0
    cam.sensor_width = 36.0
    cam.sensor_fit = 'HORIZONTAL'
    # After Effects' zoom (camera distance in pixels) is comp width x 50 mm / 36 mm film.
    distance = comp_w * (50.0 / 36.0) * scale
    cam.clip_end = max(cam.clip_end, distance * 10.0)
    cam_obj.location = (0.0, -distance, 0.0)
    cam_obj.rotation_euler = (math.pi / 2.0, 0.0, 0.0)

    scene.camera = cam_obj
    scene.render.resolution_x = int(round(comp_w))
    scene.render.resolution_y = int(round(comp_h))
    scene.render.resolution_percentage = 100
    return cam_obj


# ======================================================================
# CORE JSON IMPORTER
# ======================================================================

def import_lde_comp_payload(context, payload, settings, json_dir=""):
    """
    Imports one comp. Returns {"lights": count, "footage": bool, "notes": [messages]}.
    """
    scene = context.scene
    comp_name = str(payload.get("comp", "LDE_Comp"))
    comp_w = float(payload.get("compWidth", 1920.0))
    comp_h = float(payload.get("compHeight", 1080.0))
    fps = float(payload.get("fps", 24.0))
    start_frame = int(payload.get("startFrame", 0))
    end_frame = int(payload.get("endFrame", 100))
    sources = payload.get("sources", [])

    result = {"lights": 0, "footage": False, "notes": []}
    if not isinstance(sources, list) or len(sources) == 0:
        return result

    scale = settings.unit_scale
    energy_mult = settings.energy_multiplier
    radius_scale = settings.radius_scale

    if settings.sync_timeline:
        scene.render.fps = int(round(fps))
        scene.render.fps_base = int(round(fps)) / fps if fps > 0 else 1.0
        scene.frame_start = start_frame
        scene.frame_end = end_frame

    coll = get_or_create_collection(f"LDE_{comp_name}", scene.collection)

    if settings.create_comp_guide:
        create_or_update_comp_guide(coll, comp_name, comp_w, comp_h, scale)

    footage = payload.get("footage")
    if settings.create_footage_plane and isinstance(footage, dict):
        created, note = create_or_update_footage_plate(
            coll, comp_name, comp_w, comp_h, footage, settings, start_frame, end_frame, json_dir)
        result["footage"] = created
        if note:
            result["notes"].append(note)

    if settings.create_camera:
        create_or_update_camera(scene, coll, comp_name, comp_w, comp_h, scale)

    imported_count = 0

    for idx, src in enumerate(sources):
        rig_name = str(src.get("name", f"LDE_Light_{idx + 1}"))
        rig_id = str(src.get("rigId", f"rig_{idx + 1}"))
        raw_type = str(src.get("lightType", "POINT")).upper()
        has_target = bool(src.get("hasTarget", False))
        src_settings = src.get("settings", {}) or {}
        frames_data = src.get("frames", []) or []

        is_spot = "SPOT" in raw_type
        bl_light_type = 'SPOT' if is_spot else 'POINT'

        # 1. Find or create Light Object
        light_obj = None
        if settings.update_existing:
            light_obj = find_existing_by_tag(coll, "lde_rig_id", rig_id)

        if light_obj is not None and light_obj.type == 'LIGHT':
            light_data = light_obj.data
            light_data.type = bl_light_type
            light_obj.name = rig_name
        else:
            light_data = bpy.data.lights.new(name=rig_name, type=bl_light_type)
            light_obj = bpy.data.objects.new(name=rig_name, object_data=light_data)
            light_obj["lde_rig_id"] = rig_id
            coll.objects.link(light_obj)

        # Configure static light properties
        falloff_radius = float(src_settings.get("falloffRadius", 500.0))
        light_data.shadow_soft_size = max(0.01, falloff_radius * scale * radius_scale)

        if is_spot:
            cone_deg = float(src_settings.get("coneAngle", 45.0))
            cone_feather = float(src_settings.get("coneFeather", 50.0))
            light_data.spot_size = math.radians(max(1.0, min(180.0, cone_deg)))
            light_data.spot_blend = max(0.0, min(1.0, cone_feather / 100.0))

        # 2. Find or create Target Empty if Spotlight or hasTarget
        target_obj = None
        target_tag = f"{rig_id}_target"
        needs_target = has_target or is_spot

        if needs_target:
            if settings.update_existing:
                target_obj = find_existing_by_tag(coll, "lde_target_id", target_tag)
            if target_obj is None:
                target_obj = bpy.data.objects.new(name=f"{rig_name}_Target", object_data=None)
                target_obj.empty_display_type = 'PLAIN_AXES'
                target_obj.empty_display_size = max(0.1, 40.0 * scale)
                target_obj["lde_target_id"] = target_tag
                coll.objects.link(target_obj)

            # Ensure Track To constraint on Light
            track_con = None
            for c in light_obj.constraints:
                if c.type == 'TRACK_TO' and c.name == "LDE_Track_Target":
                    track_con = c
                    break
            if track_con is None:
                track_con = light_obj.constraints.new(type='TRACK_TO')
                track_con.name = "LDE_Track_Target"
            track_con.target = target_obj
            track_con.track_axis = 'TRACK_NEGATIVE_Z'
            track_con.up_axis = 'UP_Y'

        # 3. Extract frame arrays & batch-insert keyframes
        if len(frames_data) > 0:
            f_nums = []
            lx_vals, ly_vals, lz_vals = [], [], []
            r_vals, g_vals, b_vals = [], [], []
            energy_vals = []
            tx_nums, tx_vals, ty_vals, tz_vals = [], [], [], []

            for fr in frames_data:
                f_num = float(fr.get("frame", 0))
                f_nums.append(f_num)

                pos = fr.get("position", [comp_w * 0.5, comp_h * 0.5, -250.0])
                bx, by, bz = ae_to_blender_coords(pos, comp_w, comp_h, scale)
                lx_vals.append(bx)
                ly_vals.append(by)
                lz_vals.append(bz)

                rgb = fr.get("rgb", [1.0, 1.0, 1.0])
                channels = [max(0.0, float(rgb[c])) if len(rgb) > c else 1.0 for c in range(3)]
                if settings.colors_are_srgb:
                    channels = [srgb_to_linear(c) for c in channels]
                r_vals.append(channels[0])
                g_vals.append(channels[1])
                b_vals.append(channels[2])

                intensity_pct = float(fr.get("intensity", 100.0))
                energy_vals.append(max(0.0, (intensity_pct / 100.0) * energy_mult))

                t_pos = fr.get("targetPosition")
                if t_pos is not None and target_obj is not None:
                    tbx, tby, tbz = ae_to_blender_coords(t_pos, comp_w, comp_h, scale)
                    tx_nums.append(f_num)
                    tx_vals.append(tbx)
                    ty_vals.append(tby)
                    tz_vals.append(tbz)

            # Keyframe Light Object Location
            obj_fcurves = ensure_fcurves(light_obj, f"{rig_name}_TransformAction")
            set_fcurve_channel(obj_fcurves, "location", 0, f_nums, lx_vals)
            set_fcurve_channel(obj_fcurves, "location", 1, f_nums, ly_vals)
            set_fcurve_channel(obj_fcurves, "location", 2, f_nums, lz_vals)

            # Keyframe Light Data Color & Energy
            data_fcurves = ensure_fcurves(light_data, f"{rig_name}_LightAction")
            set_fcurve_channel(data_fcurves, "color", 0, f_nums, r_vals)
            set_fcurve_channel(data_fcurves, "color", 1, f_nums, g_vals)
            set_fcurve_channel(data_fcurves, "color", 2, f_nums, b_vals)
            set_fcurve_channel(data_fcurves, "energy", 0, f_nums, energy_vals)

            # Keyframe Target Empty Location
            if target_obj is not None and len(tx_nums) > 0:
                tgt_fcurves = ensure_fcurves(target_obj, f"{rig_name}_TargetAction")
                set_fcurve_channel(tgt_fcurves, "location", 0, tx_nums, tx_vals)
                set_fcurve_channel(tgt_fcurves, "location", 1, tx_nums, ty_vals)
                set_fcurve_channel(tgt_fcurves, "location", 2, tx_nums, tz_vals)

        imported_count += 1

    result["lights"] = imported_count
    return result


# ======================================================================
# PROPERTIES, OPERATORS & UI PANEL
# ======================================================================

class LDE_PG_Settings(PropertyGroup):
    json_filepath: StringProperty(
        name="JSON File",
        description="Path to the exported After Effects LDE .json file",
        default="",
        subtype='FILE_PATH',
    )
    unit_scale: FloatProperty(
        name="Position Scale",
        description="Scale factor from After Effects pixels to Blender meters (0.01 = 100px per meter)",
        default=0.01,
        min=0.0001,
        max=10.0,
        precision=4,
    )
    energy_multiplier: FloatProperty(
        name="Power (W at 100%)",
        description="Blender Light Power in Watts corresponding to 100% intensity in After Effects",
        default=100.0,
        min=0.0,
        max=100000.0,
    )
    radius_scale: FloatProperty(
        name="Soft Radius Mult",
        description="Multiplier applied to the AE Falloff Radius for Blender's Shadow Soft Size",
        default=0.1,
        min=0.001,
        max=10.0,
    )
    colors_are_srgb: BoolProperty(
        name="Convert sRGB Colors to Linear",
        description="Convert sampled colors from gamma-encoded sRGB to linear. Turn off if the After Effects project uses a linearized working space",
        default=True,
    )
    sync_timeline: BoolProperty(
        name="Sync Scene FPS & Frame Range",
        description="Match Blender's frame rate and timeline start/end frames to the exported AE composition",
        default=True,
    )
    create_comp_guide: BoolProperty(
        name="Create Comp Frame Guide",
        description="Create a non-rendering wireframe rectangle showing the 2D footage boundaries at Y=0",
        default=True,
    )
    create_footage_plane: BoolProperty(
        name="Create Footage Plane",
        description="Put the After Effects footage on a plane, cut and timed the same as in the comp",
        default=True,
    )
    create_camera: BoolProperty(
        name="Create Matching Camera",
        description="Add a camera that matches After Effects' default 50 mm comp camera and frames the footage exactly",
        default=True,
    )
    update_existing: BoolProperty(
        name="Update Existing Lights",
        description="Update matching lights on re-import instead of creating duplicates",
        default=True,
    )
    last_summary: StringProperty(
        name="Last Import",
        description="Summary of the most recent import",
        default="",
        options={'SKIP_SAVE'},
    )


def build_summary(rig_count, payloads, has_footage=False):
    """
    Describes an import in one line, for example: 3 lights, footage, 48 frames, 24 fps
    """
    parts = [f"{rig_count} light{'' if rig_count == 1 else 's'}"]
    if has_footage:
        parts.append("footage")
    if len(payloads) == 1:
        payload = payloads[0]
        frame_count = int(payload.get("endFrame", 0)) - int(payload.get("startFrame", 0)) + 1
        parts.append(f"{frame_count} frame{'' if frame_count == 1 else 's'}")
        parts.append(f"{float(payload.get('fps', 24.0)):g} fps")
    else:
        parts.append(f"{len(payloads)} comps")
    return ", ".join(parts)


def run_import(operator, context, filepath, settings):
    """
    Reads a light data file, imports it, and reports the result to the user.
    """
    try:
        with open(filepath, "r", encoding="utf-8-sig") as f:
            data = json.load(f)
    except Exception as exc:
        operator.report({'ERROR'}, f"Couldn't read this file: {exc}")
        return {'CANCELLED'}

    if isinstance(data, dict) and "exportedComps" in data:
        payloads = data.get("exportedComps", [])
    elif isinstance(data, dict) and "sources" in data:
        payloads = [data]
    else:
        operator.report({'ERROR'}, "This isn't a Light Data Extractor file.")
        return {'CANCELLED'}

    json_dir = os.path.dirname(os.path.abspath(filepath))
    total_rigs, has_footage, notes = 0, False, []
    for comp_payload in payloads:
        result = import_lde_comp_payload(context, comp_payload, settings, json_dir)
        total_rigs += result["lights"]
        has_footage = has_footage or result["footage"]
        notes.extend(result["notes"])

    settings.last_summary = build_summary(total_rigs, payloads, has_footage)
    if notes:
        operator.report({'WARNING'}, f"Imported {settings.last_summary}. " + " ".join(notes))
    else:
        operator.report({'INFO'}, f"Imported {settings.last_summary}.")
    return {'FINISHED'}


class LDE_OT_ImportJSON(Operator, ImportHelper):
    bl_idname = "lde.import_json"
    bl_label = "Import LDE Light Data (.json)"
    bl_description = "Import animated 3D lights from an After Effects Light Data Extractor (.json) file"
    bl_options = {'REGISTER', 'UNDO'}

    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={'HIDDEN'})

    def execute(self, context):
        settings = context.scene.lde_settings
        filepath = self.filepath or bpy.path.abspath(settings.json_filepath)

        if not filepath or not os.path.isfile(filepath):
            self.report({'ERROR'}, "Choose a light data file exported from After Effects.")
            return {'CANCELLED'}

        settings.json_filepath = filepath
        return run_import(self, context, filepath, settings)


class LDE_OT_ReloadLastJSON(Operator):
    bl_idname = "lde.reload_json"
    bl_label = "Reload JSON"
    bl_description = "Re-import and update rigs from the currently selected JSON file path"
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        settings = context.scene.lde_settings
        filepath = bpy.path.abspath(settings.json_filepath)

        if not filepath or not os.path.isfile(filepath):
            self.report({'WARNING'}, "Choose a light data file first.")
            return {'CANCELLED'}

        return run_import(self, context, filepath, settings)


class LDE_PT_MainPanel(Panel):
    bl_label = "LDE Bridge"
    bl_idname = "LDE_PT_main_panel"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "LDE Bridge"

    def draw(self, context):
        layout = self.layout
        settings = context.scene.lde_settings

        box_file = layout.box()
        box_file.label(text="Light Data File", icon='FILE_SCRIPT')
        box_file.prop(settings, "json_filepath", text="")

        row_btns = box_file.row(align=True)
        row_btns.scale_y = 1.3
        row_btns.operator("lde.import_json", text="Import", icon='IMPORT')
        row_reload = row_btns.row(align=True)
        row_reload.enabled = bool(settings.json_filepath)
        row_reload.operator("lde.reload_json", text="Reload", icon='FILE_REFRESH')

        if settings.last_summary:
            box_file.label(text=settings.last_summary, icon='CHECKMARK')

        box_opts = layout.box()
        box_opts.label(text="Import Options", icon='SCENE_DATA')
        col_opts = box_opts.column(align=True)
        col_opts.prop(settings, "sync_timeline")
        col_opts.prop(settings, "create_footage_plane")
        col_opts.prop(settings, "create_camera")
        col_opts.prop(settings, "create_comp_guide")
        col_opts.prop(settings, "update_existing")
        col_opts.prop(settings, "colors_are_srgb")


class LDE_PT_AdvancedPanel(Panel):
    bl_label = "Advanced"
    bl_idname = "LDE_PT_advanced_panel"
    bl_parent_id = "LDE_PT_main_panel"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "LDE Bridge"
    bl_options = {'DEFAULT_CLOSED'}

    def draw(self, context):
        settings = context.scene.lde_settings
        col = self.layout.column(align=True)
        col.prop(settings, "unit_scale")
        col.prop(settings, "energy_multiplier")
        col.prop(settings, "radius_scale")


def menu_func_import(self, context):
    self.layout.operator(LDE_OT_ImportJSON.bl_idname, text="LDE Bridge: After Effects Lights (.json)")


classes = (
    LDE_PG_Settings,
    LDE_OT_ImportJSON,
    LDE_OT_ReloadLastJSON,
    LDE_PT_MainPanel,
    LDE_PT_AdvancedPanel,
)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)
    bpy.types.Scene.lde_settings = PointerProperty(type=LDE_PG_Settings)
    bpy.types.TOPBAR_MT_file_import.append(menu_func_import)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(menu_func_import)
    del bpy.types.Scene.lde_settings
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)