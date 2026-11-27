# ======================================================================
# Light Data Extractor for Blender - panels
# ======================================================================

import os

import bpy
from bpy.types import Panel

from . import core


class _LDEBPanel:
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "LDE"


def _footage_summary(settings):
    size = f"{settings.footage_width}×{settings.footage_height}"
    if settings.footage_kind == "STILL":
        return f"{size}, still image"
    parts = [size, f"{settings.footage_frames} frames"]
    if settings.footage_fps > 0:
        parts.append(f"{settings.footage_fps:g} fps")
    return ", ".join(parts)


class LDEB_PT_main(_LDEBPanel, Panel):
    bl_label = "Light Data Extractor"
    bl_idname = "LDEB_PT_main"

    def draw(self, context):
        layout = self.layout
        scene = context.scene
        settings = scene.ldeb
        has_plate = core.find_role(scene, core.PLATE_ROLE) is not None
        samples = core.get_samples(scene)

        # 1 Footage
        box = layout.box()
        box.label(text="1  Footage", icon='FILE_MOVIE')
        if not has_plate:
            row = box.row()
            row.scale_y = 1.4
            row.operator("ldeb.load_footage", text="Load Footage", icon='FILEBROWSER')
            box.label(text="A movie, image sequence, or image.")
        else:
            box.label(text=os.path.basename(bpy.path.abspath(settings.footage_path)), icon='CHECKMARK')
            box.label(text=_footage_summary(settings))
            if settings.footage_kind != "STILL":
                col = box.column(align=True)
                col.prop(settings, "start_frame")
                col.prop(settings, "skip_frames")
            box.operator("ldeb.load_footage", text="Change Footage", icon='FILEBROWSER')

        # 2 Lights
        box = layout.box()
        box.label(text="2  Lights", icon='LIGHT')
        if not has_plate:
            box.label(text="Load footage first.")
        else:
            col = box.column(align=True)
            col.prop(settings, "grid", text="")
            col.row(align=True).prop(settings, "light_type", expand=True)
            row = box.row()
            row.scale_y = 1.3
            row.operator("ldeb.add_lights", icon='ADD')
            active = core.sample_for_object(context.active_object)
            if samples:
                col = box.column(align=True)
                for sample in samples:
                    light = core.light_for_sample(sample)
                    row = col.row(align=True)
                    label = light.name if light else sample.name
                    op = row.operator("ldeb.select_light", text=label,
                                      icon='RADIOBUT_ON' if sample == active else 'RADIOBUT_OFF',
                                      depress=(sample == active))
                    op.name = sample.name
                    row.operator("ldeb.remove_light", text="", icon='X').name = sample.name
                box.label(text="Move a square over the footage to sample there.", icon='INFO')

        # 3 Adjust
        box = layout.box()
        box.label(text="3  Adjust", icon='MODIFIER')
        active = core.sample_for_object(context.active_object)
        if active is None:
            box.label(text="Select a light to adjust it.")
        else:
            rig = active.ldeb
            light = core.light_for_sample(active)
            box.label(text=light.name if light else active.name)
            col = box.column(align=True)
            col.prop(rig, "brightness")
            col.prop(rig, "saturation")
            col.prop(rig, "distance")
            sub = box.column(align=True)
            sub.label(text="Sampling")
            row = sub.row(align=True)
            row.prop(rig, "sample_width", text="Width")
            row.prop(rig, "sample_height", text="Height")
            row = sub.row(align=True)
            row.prop(rig, "smooth")
            row.prop(rig, "offset")
            row = sub.row(align=True)
            row.prop(rig, "black_point", text="Black")
            row.prop(rig, "white_point", text="White")
            box.operator("ldeb.copy_settings", icon='DUPLICATE')

        # 4 Bake
        box = layout.box()
        box.label(text="4  Bake", icon='KEYINGSET')
        box.prop(settings, "power")
        box.prop(settings, "live_preview")
        row = box.row()
        row.scale_y = 1.4
        row.operator("ldeb.bake", icon='REC')
        if settings.needs_bake:
            box.label(text="Settings changed. Bake again to update.", icon='ERROR')
        elif settings.live_preview and samples:
            box.label(text="Previewing. Bake to save keyframes.", icon='HIDE_OFF')
        elif samples:
            box.label(text="Lights are baked.", icon='CHECKMARK')


class LDEB_PT_advanced(_LDEBPanel, Panel):
    bl_label = "Advanced"
    bl_idname = "LDEB_PT_advanced"
    bl_parent_id = "LDEB_PT_main"
    bl_options = {'DEFAULT_CLOSED'}

    def draw(self, context):
        settings = context.scene.ldeb
        col = self.layout.column()
        col.prop(settings, "cache_width")
        col.operator("ldeb.rebuild_cache", icon='FILE_REFRESH')
        col.separator()
        col.prop(settings, "unit_scale")


classes = (LDEB_PT_main, LDEB_PT_advanced)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)
