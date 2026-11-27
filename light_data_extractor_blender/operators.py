# ======================================================================
# Light Data Extractor for Blender - operators
# ======================================================================

import os

import bpy
from bpy.props import StringProperty
from bpy.types import Operator
from bpy_extras.io_utils import ImportHelper

from . import core


def _progress(context):
    wm = context.window_manager
    started = {"total": None}

    def report(done, total):
        if started["total"] != total:
            if started["total"] is not None:
                wm.progress_end()
            wm.progress_begin(0, total)
            started["total"] = total
        wm.progress_update(done)

    def finish():
        if started["total"] is not None:
            wm.progress_end()

    return report, finish


def _view_through_camera(context):
    screen = context.screen
    if screen is None:
        return
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            for space in area.spaces:
                if space.type == 'VIEW_3D' and space.region_3d is not None:
                    space.region_3d.view_perspective = 'CAMERA'
                    space.shading.type = 'MATERIAL'


class LDEB_OT_load_footage(Operator, ImportHelper):
    bl_idname = "ldeb.load_footage"
    bl_label = "Load Footage"
    bl_description = "Choose a movie, image sequence, or image to sample light from"
    bl_options = {'REGISTER', 'UNDO'}

    filter_glob: StringProperty(
        default="*.mp4;*.mov;*.mkv;*.avi;*.webm;*.mxf;*.m4v;*.png;*.jpg;*.jpeg;*.tif;*.tiff;*.exr;*.dpx;*.tga;*.bmp;*.hdr;*.webp",
        options={'HIDDEN'})

    def execute(self, context):
        scene = context.scene
        settings = scene.ldeb
        try:
            info = core.inspect_footage(self.filepath)
        except ValueError as exc:
            self.report({'ERROR'}, str(exc))
            return {'CANCELLED'}

        settings.footage_path = self.filepath
        settings.footage_kind = info["kind"]
        settings.footage_width = info["width"]
        settings.footage_height = info["height"]
        settings.footage_frames = info["frames"]
        settings.footage_fps = info["fps"]
        settings.first_number = info["first_number"]
        settings.cache_file = ""
        settings["start_frame"] = scene.frame_start
        settings["skip_frames"] = 0

        if info["fps"] > 0:
            scene.render.fps = max(1, int(round(info["fps"])))
            scene.render.fps_base = scene.render.fps / info["fps"]
        if info["kind"] != "STILL":
            scene.frame_end = scene.frame_start + info["frames"] - 1

        core.build_plate(scene, info, self.filepath)
        core.build_camera(scene)
        _view_through_camera(context)

        report, finish = _progress(context)
        try:
            core.build_cache(scene, report)
        except Exception as exc:
            finish()
            self.report({'WARNING'}, f"Footage loaded, but its colors couldn't be read: {exc}")
            return {'FINISHED'}
        finish()

        for sample in core.get_samples(scene):
            core.update_square_size(sample)
        core.apply_preview(scene)
        name = os.path.basename(self.filepath)
        self.report({'INFO'}, f"Loaded {name}.")
        return {'FINISHED'}


class LDEB_OT_add_lights(Operator):
    bl_idname = "ldeb.add_lights"
    bl_label = "Add Lights"
    bl_description = "Add lights with sample points on the footage. Move a sample point to choose where its color comes from"
    bl_options = {'REGISTER', 'UNDO'}

    @classmethod
    def poll(cls, context):
        return core.find_role(context.scene, core.PLATE_ROLE) is not None

    def execute(self, context):
        scene = context.scene
        settings = scene.ldeb
        cols, rows = core.GRID_LAYOUTS[settings.grid]
        added = []
        for r in range(rows):
            for c in range(cols):
                x = settings.footage_width * (c + 0.5) / cols
                y = settings.footage_height * (r + 0.5) / rows
                added.append(core.add_rig(scene, x, y, settings.light_type))
        for obj in context.view_layer.objects:
            obj.select_set(False)
        for sample in added:
            sample.select_set(True)
        context.view_layer.objects.active = added[-1]
        if settings.live_preview:
            core.apply_preview(scene)
        else:
            settings.needs_bake = True
        self.report({'INFO'}, f"Added {len(added)} light{'' if len(added) == 1 else 's'}. Move each square over the part of the footage it should sample.")
        return {'FINISHED'}


class LDEB_OT_bake(Operator):
    bl_idname = "ldeb.bake"
    bl_label = "Bake Lights"
    bl_description = "Read the footage under every sample point and keyframe each light's color and power"
    bl_options = {'REGISTER', 'UNDO'}

    @classmethod
    def poll(cls, context):
        return bool(core.get_samples(context.scene))

    def execute(self, context):
        scene = context.scene
        settings = scene.ldeb
        report, finish = _progress(context)
        try:
            if not core.cache_is_current(scene):
                core.build_cache(scene, report)
            lights, frames = core.analyze(scene, report)
        except (ValueError, OSError, RuntimeError) as exc:
            finish()
            self.report({'ERROR'}, f"Couldn't bake: {exc}")
            return {'CANCELLED'}
        finish()
        settings["live_preview"] = False
        settings.needs_bake = False
        scene.frame_set(scene.frame_current)
        self.report({'INFO'}, f"Baked {lights} light{'' if lights == 1 else 's'} over {frames} frames.")
        return {'FINISHED'}


class LDEB_OT_select_light(Operator):
    bl_idname = "ldeb.select_light"
    bl_label = "Select Light"
    bl_description = "Select this light's sample point"
    bl_options = {'REGISTER', 'UNDO'}

    name: StringProperty()

    def execute(self, context):
        sample = context.scene.objects.get(self.name)
        if sample is None:
            return {'CANCELLED'}
        for obj in context.view_layer.objects:
            obj.select_set(False)
        sample.select_set(True)
        context.view_layer.objects.active = sample
        return {'FINISHED'}


class LDEB_OT_remove_light(Operator):
    bl_idname = "ldeb.remove_light"
    bl_label = "Remove Light"
    bl_description = "Delete this light and its sample point"
    bl_options = {'REGISTER', 'UNDO'}

    name: StringProperty()

    def execute(self, context):
        sample = context.scene.objects.get(self.name)
        if sample is None or sample.get(core.ROLE_KEY) != core.SAMPLE_ROLE:
            return {'CANCELLED'}
        core.remove_rig(sample)
        return {'FINISHED'}


class LDEB_OT_copy_settings(Operator):
    bl_idname = "ldeb.copy_settings"
    bl_label = "Copy to All Lights"
    bl_description = "Give every light the same settings as the selected one"
    bl_options = {'REGISTER', 'UNDO'}

    @classmethod
    def poll(cls, context):
        return core.sample_for_object(context.active_object) is not None

    def execute(self, context):
        source = core.sample_for_object(context.active_object)
        names = ("brightness", "saturation", "distance", "sample_width", "sample_height",
                 "smooth", "offset", "black_point", "white_point")
        targets = [s for s in core.get_samples(context.scene) if s != source]
        for sample in targets:
            for name in names:
                setattr(sample.ldeb, name, getattr(source.ldeb, name))
        self.report({'INFO'}, f"Copied settings to {len(targets)} light{'' if len(targets) == 1 else 's'}.")
        return {'FINISHED'}


class LDEB_OT_rebuild_cache(Operator):
    bl_idname = "ldeb.rebuild_cache"
    bl_label = "Read Footage Again"
    bl_description = "Read the footage colors again, for example after changing Analysis Width or editing the footage file"
    bl_options = {'REGISTER'}

    @classmethod
    def poll(cls, context):
        return bool(context.scene.ldeb.footage_path)

    def execute(self, context):
        report, finish = _progress(context)
        try:
            core.build_cache(context.scene, report)
        except (ValueError, OSError, RuntimeError) as exc:
            finish()
            self.report({'ERROR'}, f"Couldn't read the footage: {exc}")
            return {'CANCELLED'}
        finish()
        core.apply_preview(context.scene)
        self.report({'INFO'}, "Footage read again.")
        return {'FINISHED'}


classes = (
    LDEB_OT_load_footage,
    LDEB_OT_add_lights,
    LDEB_OT_bake,
    LDEB_OT_select_light,
    LDEB_OT_remove_light,
    LDEB_OT_copy_settings,
    LDEB_OT_rebuild_cache,
)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)
