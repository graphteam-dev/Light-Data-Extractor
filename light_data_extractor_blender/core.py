# ======================================================================
# Light Data Extractor for Blender - core logic
# Footage plane, matching camera, frame cache, and color sampling.
# ======================================================================

import hashlib
import math
import os
import re
import shutil

import bpy
import numpy as np


ROLE_KEY = "ldeb_role"
PLATE_ROLE = "plate"
CAMERA_ROLE = "camera"
SAMPLE_ROLE = "sample"
LIGHT_ROLE = "light"
COLLECTION_NAME = "LDE Lights"
FOOTAGE_NODE_NAME = "LDE Footage"
SQUARE_MESH_NAME = "LDE Sample Square"

IMAGE_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".exr", ".dpx", ".tga", ".bmp",
    ".hdr", ".webp", ".cin", ".sgi", ".rgb", ".jp2",
}

GRID_LAYOUTS = {
    "1": (1, 1), "4": (2, 2), "9": (3, 3), "3ROW": (3, 1), "3COL": (1, 3), "8": (4, 2),
}


# ----------------------------------------------------------------------
# Animation helpers (Blender 4.2 to 5.x)
# ----------------------------------------------------------------------

def ensure_fcurves(id_data, action_name):
    """
    Returns the F-Curve collection that animates id_data, creating what is missing.
    Blender 4.4+ stores F-Curves per action slot; 4.2 and 4.3 store them on the action.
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


def set_fcurve_channel(fcurves, data_path, index, frames, values, interpolation='LINEAR'):
    """
    Replaces one channel with the given keys in a single batch.
    """
    fcurve = fcurves.find(data_path, index=index)
    if fcurve is not None:
        fcurves.remove(fcurve)
    fcurve = fcurves.new(data_path, index=index)
    count = len(frames)
    if count == 0:
        return fcurve
    fcurve.keyframe_points.add(count)
    flat = [0.0] * (count * 2)
    flat[0::2] = frames
    flat[1::2] = values
    fcurve.keyframe_points.foreach_set("co", flat)
    for point in fcurve.keyframe_points:
        point.interpolation = interpolation
    fcurve.update()
    return fcurve


def srgb_to_linear(values):
    values = np.asarray(values, dtype=np.float64)
    return np.where(values <= 0.04045, values / 12.92, ((values + 0.055) / 1.055) ** 2.4)


# ----------------------------------------------------------------------
# Scene objects
# ----------------------------------------------------------------------

def get_collection(scene):
    coll = bpy.data.collections.get(COLLECTION_NAME)
    if coll is None:
        coll = bpy.data.collections.new(COLLECTION_NAME)
    if coll.name not in scene.collection.children:
        scene.collection.children.link(coll)
    return coll


def find_role(scene, role):
    for obj in scene.objects:
        if obj.get(ROLE_KEY) == role:
            return obj
    return None


def get_samples(scene):
    return sorted((o for o in scene.objects if o.get(ROLE_KEY) == SAMPLE_ROLE), key=lambda o: o.name)


def light_for_sample(sample):
    light = sample.get("ldeb_light")
    return light if isinstance(light, bpy.types.Object) and light.type == 'LIGHT' else None


def sample_for_object(obj):
    """
    Returns the sample point for a selected sample point or its light.
    """
    if obj is None:
        return None
    if obj.get(ROLE_KEY) == SAMPLE_ROLE:
        return obj
    if obj.get(ROLE_KEY) == LIGHT_ROLE:
        sample = obj.get("ldeb_sample")
        if isinstance(sample, bpy.types.Object):
            return sample
    return None


def remove_rig(sample):
    light = light_for_sample(sample)
    if light is not None:
        data = light.data
        bpy.data.objects.remove(light)
        if data is not None and data.users == 0:
            bpy.data.lights.remove(data)
    bpy.data.objects.remove(sample)


# ----------------------------------------------------------------------
# Footage
# ----------------------------------------------------------------------

def list_sequence(path):
    """
    Returns [(number, file_path), ...] for the image sequence that contains path, sorted.
    """
    folder, base = os.path.split(path)
    match = re.match(r"^(.*?)(\d+)(\.[^.]+)$", base)
    if not match:
        return [(1, path)]
    prefix, _digits, ext = match.groups()
    pattern = re.compile(r"^" + re.escape(prefix) + r"(\d+)" + re.escape(ext) + r"$", re.IGNORECASE)
    files = []
    for name in os.listdir(folder or "."):
        found = pattern.match(name)
        if found:
            files.append((int(found.group(1)), os.path.join(folder, name)))
    files.sort()
    return files or [(1, path)]


def inspect_footage(path):
    """
    Reads the footage type, size, length, and frame rate.
    Returns a dict, or raises ValueError with a message for the user.
    """
    if not path or not os.path.isfile(path):
        raise ValueError("Choose a movie, image sequence, or image file.")
    ext = os.path.splitext(path)[1].lower()
    name = os.path.basename(path)

    if ext in IMAGE_EXTENSIONS:
        files = list_sequence(path)
        image = bpy.data.images.load(files[0][1], check_existing=False)
        try:
            width, height = image.size
        finally:
            bpy.data.images.remove(image)
        if width == 0:
            raise ValueError(f"Blender can't read {name}.")
        kind = "SEQUENCE" if len(files) > 1 else "STILL"
        return {
            "kind": kind, "width": width, "height": height,
            "frames": len(files), "fps": 0.0,
            "first_number": files[0][0], "first_file": files[0][1],
        }

    try:
        clip = bpy.data.movieclips.load(path, check_existing=False)
    except RuntimeError:
        raise ValueError(f"Blender can't open {name}.")
    try:
        width, height = clip.size
        frames = clip.frame_duration
        fps = float(getattr(clip, "fps", 0.0) or 0.0)
    finally:
        bpy.data.movieclips.remove(clip)
    if width == 0 or frames == 0:
        raise ValueError(f"Blender can't read {name}. Convert it to an image sequence or an H.264 or ProRes movie.")
    return {
        "kind": "MOVIE", "width": width, "height": height,
        "frames": frames, "fps": fps, "first_number": 1, "first_file": path,
    }


def plate_size_m(settings):
    return settings.footage_width * settings.unit_scale, settings.footage_height * settings.unit_scale


def configure_footage_timing(scene):
    """
    Lines the footage up with the timeline: source frame (skip + 1) plays at the start frame.
    """
    settings = scene.ldeb
    plate = find_role(scene, PLATE_ROLE)
    if plate is None or not plate.data.materials:
        return
    mat = plate.data.materials[0]
    node = mat.node_tree.nodes.get(FOOTAGE_NODE_NAME) if mat and mat.node_tree else None
    if node is None or settings.footage_kind == "STILL":
        return
    user = node.image_user
    user.frame_start = settings.start_frame
    user.frame_duration = max(1, settings.footage_frames - settings.skip_frames)
    user.use_cyclic = False
    user.use_auto_refresh = True
    base = settings.first_number - 1 if settings.footage_kind == "SEQUENCE" else 0
    user.frame_offset = settings.skip_frames + base


def disable_secondary_rays(obj):
    for attr in ("visible_diffuse", "visible_glossy", "visible_transmission",
                 "visible_volume_scatter", "visible_shadow"):
        if hasattr(obj, attr):
            setattr(obj, attr, False)


def build_plate(scene, info, path):
    """
    Creates or updates the footage plane, centered at the origin and facing the camera (-Y).
    """
    settings = scene.ldeb
    coll = get_collection(scene)
    width_m, height_m = plate_size_m(settings)
    hw, hh = width_m * 0.5, height_m * 0.5
    verts = [(-hw, 0.0, hh), (-hw, 0.0, -hh), (hw, 0.0, -hh), (hw, 0.0, hh)]
    uvs = [(0.0, 1.0), (0.0, 0.0), (1.0, 0.0), (1.0, 1.0)]

    plate = find_role(scene, PLATE_ROLE)
    if plate is None:
        mesh = bpy.data.meshes.new("LDE Footage")
        plate = bpy.data.objects.new("LDE Footage", mesh)
        plate[ROLE_KEY] = PLATE_ROLE
        coll.objects.link(plate)
    mesh = plate.data
    mesh.clear_geometry()
    mesh.from_pydata(verts, [], [(0, 1, 2, 3)])
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for i, uv in enumerate(uvs):
        uv_layer.data[i].uv = uv
    mesh.update()
    disable_secondary_rays(plate)
    plate.hide_select = True

    image = bpy.data.images.load(info["first_file"], check_existing=True)
    image.source = {"MOVIE": 'MOVIE', "SEQUENCE": 'SEQUENCE'}.get(info["kind"], 'FILE')

    mat = bpy.data.materials.get("LDE Footage") or bpy.data.materials.new("LDE Footage")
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
    configure_footage_timing(scene)
    return plate


def build_camera(scene):
    """
    A 50 mm camera that frames the footage plane exactly, like After Effects' default camera.
    """
    settings = scene.ldeb
    coll = get_collection(scene)
    width_m, _height_m = plate_size_m(settings)
    cam_obj = find_role(scene, CAMERA_ROLE)
    if cam_obj is None:
        cam_obj = bpy.data.objects.new("LDE Camera", bpy.data.cameras.new("LDE Camera"))
        cam_obj[ROLE_KEY] = CAMERA_ROLE
        coll.objects.link(cam_obj)
    cam = cam_obj.data
    cam.type = 'PERSP'
    cam.lens = 50.0
    cam.sensor_width = 36.0
    cam.sensor_fit = 'HORIZONTAL'
    distance = width_m * (50.0 / 36.0)
    cam.clip_end = max(cam.clip_end, distance * 10.0)
    cam_obj.location = (0.0, -distance, 0.0)
    cam_obj.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    scene.camera = cam_obj
    scene.render.resolution_x = settings.footage_width
    scene.render.resolution_y = settings.footage_height
    scene.render.resolution_percentage = 100
    return cam_obj


def get_square_mesh():
    mesh = bpy.data.meshes.get(SQUARE_MESH_NAME)
    if mesh is None:
        mesh = bpy.data.meshes.new(SQUARE_MESH_NAME)
        mesh.from_pydata(
            [(-0.5, 0.0, -0.5), (0.5, 0.0, -0.5), (0.5, 0.0, 0.5), (-0.5, 0.0, 0.5)],
            [(0, 1), (1, 2), (2, 3), (3, 0)], [])
        mesh.update()
    return mesh


def next_light_name(scene):
    used = {o.name for o in scene.objects}
    index = 1
    while f"LDE Light {index}" in used or f"LDE Light {index} Sample" in used:
        index += 1
    return f"LDE Light {index}"


def px_to_m(settings, px):
    return px * settings.unit_scale


def update_square_size(sample):
    settings = bpy.context.scene.ldeb
    rig = sample.ldeb
    sample.scale = (px_to_m(settings, rig.sample_width), 1.0, px_to_m(settings, rig.sample_height))


def update_light_distance(sample):
    light = light_for_sample(sample)
    if light is not None:
        light.location = (0.0, -sample.ldeb.distance, 0.0)


def add_rig(scene, x_px, y_px, light_type):
    """
    Adds a sample point at footage pixel (x_px, y_px) (top-left origin) and its light.
    """
    settings = scene.ldeb
    plate = find_role(scene, PLATE_ROLE)
    coll = get_collection(scene)
    width_m, height_m = plate_size_m(settings)
    name = next_light_name(scene)

    sample = bpy.data.objects.new(f"{name} Sample", get_square_mesh())
    sample[ROLE_KEY] = SAMPLE_ROLE
    sample.display_type = 'WIRE'
    sample.show_in_front = True
    sample.hide_render = True
    sample.color = (0.0, 1.0, 0.4, 1.0)
    coll.objects.link(sample)
    sample.parent = plate
    sample.location = ((x_px / settings.footage_width - 0.5) * width_m, -0.002,
                       (0.5 - y_px / settings.footage_height) * height_m)
    sample.lock_location[1] = True
    sample.lock_rotation = (True, True, True)
    sample.lock_scale = (True, True, True)

    light_data = bpy.data.lights.new(name, 'SPOT' if light_type == 'SPOT' else 'POINT')
    light_data.shadow_soft_size = 0.1
    if light_type == 'SPOT':
        light_data.spot_size = math.radians(45.0)
        light_data.spot_blend = 0.5
    light = bpy.data.objects.new(name, light_data)
    light[ROLE_KEY] = LIGHT_ROLE
    coll.objects.link(light)
    follow = light.constraints.new(type='COPY_LOCATION')
    follow.name = "LDE Follow Sample"
    follow.target = sample
    follow.use_offset = True
    if light_type == 'SPOT':
        light.rotation_euler = (math.pi / 2.0, 0.0, 0.0)

    sample["ldeb_light"] = light
    light["ldeb_sample"] = sample
    update_square_size(sample)
    update_light_distance(sample)
    return sample


# ----------------------------------------------------------------------
# Frame cache: small copies of every footage frame, used for sampling
# ----------------------------------------------------------------------

_loaded_caches = {}


def cache_folder():
    if bpy.data.filepath:
        return os.path.join(os.path.dirname(bpy.data.filepath), "LDE_cache")
    return os.path.join(bpy.app.tempdir or os.path.expanduser("~"), "LDE_cache")


def cache_key(path, width):
    stat = os.stat(path)
    raw = f"{os.path.abspath(path)}|{stat.st_size}|{int(stat.st_mtime)}|{width}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def read_image_pixels(path, width, height):
    """
    Loads an image, shrinks it, and returns (height, width, 3) float16 with row 0 at the bottom.
    """
    image = bpy.data.images.load(path, check_existing=False)
    try:
        image.scale(width, height)
        flat = np.empty(width * height * 4, dtype=np.float32)
        image.pixels.foreach_get(flat)
    finally:
        bpy.data.images.remove(image)
    return flat.reshape(height, width, 4)[:, :, :3].astype(np.float16)


def render_movie_frames(path, info, width, height, out_dir):
    """
    Uses the Video Sequencer to write every movie frame as a small PNG. Returns the file paths.
    """
    proxy = bpy.data.scenes.new("LDE Frame Cache")
    try:
        fps = info["fps"] or 24.0
        proxy.render.fps = max(1, int(round(fps)))
        proxy.render.fps_base = proxy.render.fps / fps
        editor = proxy.sequence_editor_create()
        strips = editor.strips if hasattr(editor, "strips") else editor.sequences
        strip = strips.new_movie("footage", path, 1, 1)
        count = strip.frame_final_duration
        proxy.frame_start = 1
        proxy.frame_end = count
        render = proxy.render
        render.resolution_x = width
        render.resolution_y = height
        render.resolution_percentage = 100
        render.use_sequencer = True
        render.use_compositing = False
        fmt = render.image_settings
        if hasattr(fmt, "media_type"):
            fmt.media_type = 'IMAGE'
        fmt.file_format = 'PNG'
        fmt.color_mode = 'RGB'
        fmt.color_depth = '8'
        proxy.view_settings.view_transform = 'Standard'
        proxy.view_settings.look = 'None'
        proxy.view_settings.exposure = 0.0
        proxy.view_settings.gamma = 1.0
        render.filepath = os.path.join(out_dir, "f_")
        render.use_file_extension = True
        bpy.ops.render.render(animation=True, scene=proxy.name)
    finally:
        bpy.data.scenes.remove(proxy)
    return [os.path.join(out_dir, "f_%04d.png" % (i + 1)) for i in range(count)]


def build_cache(scene, progress=None):
    """
    Builds the frame cache for the current footage and returns its file path.
    """
    settings = scene.ldeb
    path = bpy.path.abspath(settings.footage_path)
    info = inspect_footage(path)
    width = max(8, min(settings.cache_width, info["width"]))
    height = max(1, int(round(width * info["height"] / info["width"])))
    folder = cache_folder()
    os.makedirs(folder, exist_ok=True)
    target = os.path.join(folder, cache_key(path, width) + ".npy")

    if info["kind"] == "MOVIE":
        temp_dir = os.path.join(folder, "frames_tmp")
        shutil.rmtree(temp_dir, ignore_errors=True)
        os.makedirs(temp_dir)
        try:
            files = render_movie_frames(path, info, width, height, temp_dir)
            frames = np.zeros((len(files), height, width, 3), dtype=np.float16)
            for i, file_path in enumerate(files):
                if os.path.isfile(file_path):
                    frames[i] = read_image_pixels(file_path, width, height)
                if progress:
                    progress(i + 1, len(files))
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)
    else:
        files = [p for _n, p in list_sequence(path)] if info["kind"] == "SEQUENCE" else [path]
        frames = np.zeros((len(files), height, width, 3), dtype=np.float16)
        for i, file_path in enumerate(files):
            frames[i] = read_image_pixels(file_path, width, height)
            if progress:
                progress(i + 1, len(files))

    np.save(target, frames)
    _loaded_caches.pop(target, None)
    settings.cache_file = target
    settings.cache_width_used = width
    return target


def move_cache_next_to_blend(scene, blend_path=None):
    """
    On save, copies a cache from another folder to LDE_cache next to the .blend file,
    so it's still there after Blender restarts.
    """
    settings = scene.ldeb
    current = settings.cache_file
    blend_path = blend_path or bpy.data.filepath
    if not current or not blend_path or not os.path.isfile(current):
        return
    folder = os.path.join(os.path.dirname(os.path.abspath(blend_path)), "LDE_cache")
    if os.path.dirname(os.path.abspath(current)) == os.path.abspath(folder):
        return
    os.makedirs(folder, exist_ok=True)
    target = os.path.join(folder, os.path.basename(current))
    _loaded_caches.pop(current, None)
    shutil.copyfile(current, target)
    settings.cache_file = target


def get_cache(scene):
    """
    Returns the frame cache array, or None if it isn't built yet.
    """
    target = scene.ldeb.cache_file
    if not target or not os.path.isfile(target):
        return None
    cache = _loaded_caches.get(target)
    if cache is None:
        try:
            cache = np.load(target, mmap_mode='r')
        except (OSError, ValueError):
            return None
        _loaded_caches[target] = cache
    return cache


def cache_is_current(scene):
    settings = scene.ldeb
    if get_cache(scene) is None:
        return False
    try:
        path = bpy.path.abspath(settings.footage_path)
        width = max(8, min(settings.cache_width, settings.footage_width))
        return os.path.basename(settings.cache_file) == cache_key(path, width) + ".npy"
    except OSError:
        return False


def footage_is_srgb(scene):
    plate = find_role(scene, PLATE_ROLE)
    if plate is None or not plate.data.materials:
        return True
    node = plate.data.materials[0].node_tree.nodes.get(FOOTAGE_NODE_NAME)
    if node is None or node.image is None:
        return True
    # Movies are often tagged Rec.709 or similar rather than sRGB. Treat every display-encoded
    # space as gamma-encoded, and only skip the conversion for linear or data spaces.
    name = node.image.colorspace_settings.name.lower()
    linear_markers = ("linear", "acescg", "aces2065", "non-color", "raw", "xyz", "scene_linear")
    return not any(marker in name for marker in linear_markers)


# ----------------------------------------------------------------------
# Sampling
# ----------------------------------------------------------------------

def sample_uv(scene, sample):
    """
    Returns the sample point's center on the footage as (u, v), 0 to 1 from the bottom-left.
    """
    settings = scene.ldeb
    plate = find_role(scene, PLATE_ROLE)
    width_m, height_m = plate_size_m(settings)
    local = plate.matrix_world.inverted() @ sample.matrix_world.translation
    return local.x / width_m + 0.5, local.z / height_m + 0.5


def average_region(cache, index, u, v, half_u, half_v):
    count, height, width, _ = cache.shape
    index = max(0, min(count - 1, index))
    x0 = max(0, min(width - 1, int(math.floor((u - half_u) * width))))
    x1 = max(x0 + 1, min(width, int(math.ceil((u + half_u) * width))))
    y0 = max(0, min(height - 1, int(math.floor((v - half_v) * height))))
    y1 = max(y0 + 1, min(height, int(math.ceil((v + half_v) * height))))
    block = np.asarray(cache[index, y0:y1, x0:x1], dtype=np.float32)
    return block.reshape(-1, 3).mean(axis=0)


def source_index(settings, frame, rig):
    return frame - settings.start_frame + settings.skip_frames - rig.offset


def sample_color(scene, cache, sample, frame, uv=None):
    """
    The averaged footage color under a sample point on a timeline frame, with smoothing.
    """
    settings = scene.ldeb
    rig = sample.ldeb
    u, v = uv if uv is not None else sample_uv(scene, sample)
    half_u = rig.sample_width / settings.footage_width * 0.5
    half_v = rig.sample_height / settings.footage_height * 0.5
    center = source_index(settings, frame, rig) if settings.footage_kind != "STILL" else 0
    total = np.zeros(3, dtype=np.float64)
    taps = range(-rig.smooth, rig.smooth + 1) if settings.footage_kind != "STILL" else range(1)
    for tap in taps:
        total += average_region(cache, center + tap, u, v, half_u, half_v)
    return total / len(taps)


def light_values(rgb, rig, power, is_srgb):
    """
    Turns a sampled color into a light color and power, the same way as the After Effects panel.
    Returns (linear_rgb, watts).
    """
    r, g, b = (float(c) for c in rgb)
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    sat = rig.saturation / 100.0
    rgb = [max(0.0, luma + (c - luma) * sat) for c in (r, g, b)]
    black = rig.black_point / 100.0
    white = max(rig.white_point / 100.0, black + 0.001)
    level = max(0.0, min(1.0, (luma - black) / (white - black)))
    watts = level * rig.brightness / 100.0 * power
    if is_srgb:
        rgb = [float(c) for c in srgb_to_linear([min(1.0, c) for c in rgb])]
    return rgb, watts


def sample_is_animated(scene, sample):
    plate = find_role(scene, PLATE_ROLE)
    for obj in (sample, plate):
        if obj is not None and obj.animation_data and (obj.animation_data.action or obj.animation_data.drivers):
            return True
    return False


def analyze(scene, progress=None):
    """
    Keyframes every light's color and power over the timeline. Returns (lights, frames).
    """
    cache = get_cache(scene)
    if cache is None:
        raise ValueError("The footage hasn't been read yet.")
    settings = scene.ldeb
    samples = get_samples(scene)
    is_srgb = footage_is_srgb(scene)
    frames = list(range(scene.frame_start, scene.frame_end + 1))
    original_frame = scene.frame_current

    animated = [s for s in samples if sample_is_animated(scene, s)]
    static_uv = {s.name: sample_uv(scene, s) for s in samples if s not in animated}
    animated_uv = {s.name: [] for s in animated}
    if animated:
        for frame in frames:
            scene.frame_set(frame)
            for s in animated:
                animated_uv[s.name].append(sample_uv(scene, s))
        scene.frame_set(original_frame)

    for done, sample in enumerate(samples):
        light = light_for_sample(sample)
        if light is None:
            continue
        reds, greens, blues, watts = [], [], [], []
        for i, frame in enumerate(frames):
            uv = animated_uv[sample.name][i] if sample in animated else static_uv[sample.name]
            rgb, power = light_values(sample_color(scene, cache, sample, frame, uv), sample.ldeb,
                                      settings.power, is_srgb)
            reds.append(rgb[0])
            greens.append(rgb[1])
            blues.append(rgb[2])
            watts.append(power)
        fcurves = ensure_fcurves(light.data, f"{light.name} Light")
        keyed = [float(f) for f in frames]
        set_fcurve_channel(fcurves, "color", 0, keyed, reds)
        set_fcurve_channel(fcurves, "color", 1, keyed, greens)
        set_fcurve_channel(fcurves, "color", 2, keyed, blues)
        set_fcurve_channel(fcurves, "energy", 0, keyed, watts)
        if progress:
            progress(done + 1, len(samples))
    return len(samples), len(frames)


def clear_baked(scene):
    """
    Removes baked color and power keys, so live preview can drive the lights again.
    """
    for sample in get_samples(scene):
        light = light_for_sample(sample)
        if light is None or light.data.animation_data is None or light.data.animation_data.action is None:
            continue
        fcurves = ensure_fcurves(light.data, f"{light.name} Light")
        for data_path, index in (("color", 0), ("color", 1), ("color", 2), ("energy", 0)):
            fcurve = fcurves.find(data_path, index=index)
            if fcurve is not None:
                fcurves.remove(fcurve)


_preview_busy = False


def apply_preview(scene):
    """
    Sets each light from the footage on the current frame, so changes show before analyzing.
    """
    global _preview_busy
    if _preview_busy or not scene.ldeb.live_preview:
        return
    cache = get_cache(scene)
    if cache is None or find_role(scene, PLATE_ROLE) is None:
        return
    _preview_busy = True
    try:
        is_srgb = footage_is_srgb(scene)
        for sample in get_samples(scene):
            light = light_for_sample(sample)
            if light is None:
                continue
            rgb, watts = light_values(sample_color(scene, cache, sample, scene.frame_current),
                                      sample.ldeb, scene.ldeb.power, is_srgb)
            if any(abs(a - b) > 1e-5 for a, b in zip(light.data.color, rgb)):
                light.data.color = rgb
            if abs(light.data.energy - watts) > 1e-4:
                light.data.energy = watts
    finally:
        _preview_busy = False
