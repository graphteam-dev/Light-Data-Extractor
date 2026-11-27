# ======================================================================
# Light Data Extractor for Blender - settings
# ======================================================================

import bpy
from bpy.props import BoolProperty, EnumProperty, FloatProperty, IntProperty, StringProperty
from bpy.types import PropertyGroup

from . import core


def _rig_changed(self, context):
    scene = context.scene
    if scene is None:
        return
    if not scene.ldeb.live_preview:
        scene.ldeb.needs_bake = True
    core.apply_preview(scene)


def _size_changed(self, context):
    sample = self.id_data
    if sample.get(core.ROLE_KEY) == core.SAMPLE_ROLE:
        core.update_square_size(sample)
    _rig_changed(self, context)


def _distance_changed(self, context):
    sample = self.id_data
    if sample.get(core.ROLE_KEY) == core.SAMPLE_ROLE:
        core.update_light_distance(sample)


def _timing_changed(self, context):
    core.configure_footage_timing(context.scene)
    _rig_changed(self, context)


def _power_changed(self, context):
    _rig_changed(self, context)


def _live_preview_changed(self, context):
    if self.live_preview:
        core.clear_baked(context.scene)
        core.apply_preview(context.scene)


class LDEB_LightSettings(PropertyGroup):
    brightness: FloatProperty(
        name="Brightness", description="Light level when the sampled footage is fully bright, as a percentage of Power",
        default=150.0, min=0.0, soft_max=500.0, subtype='PERCENTAGE', update=_rig_changed)
    saturation: FloatProperty(
        name="Saturation", description="Makes the light color more or less colorful than the footage",
        default=100.0, min=0.0, soft_max=300.0, subtype='PERCENTAGE', update=_rig_changed)
    distance: FloatProperty(
        name="Distance From Footage", description="How far the light sits in front of the footage, toward the camera",
        default=2.5, min=0.0, soft_max=50.0, subtype='DISTANCE', unit='LENGTH', update=_distance_changed)
    sample_width: FloatProperty(
        name="Sample Width", description="Width of the footage area to average, in footage pixels",
        default=50.0, min=1.0, soft_max=2000.0, update=_size_changed)
    sample_height: FloatProperty(
        name="Sample Height", description="Height of the footage area to average, in footage pixels",
        default=50.0, min=1.0, soft_max=2000.0, update=_size_changed)
    smooth: IntProperty(
        name="Smooth", description="Averages the color over this many frames before and after, to reduce flicker",
        default=0, min=0, max=30, update=_rig_changed)
    offset: IntProperty(
        name="Offset", description="Samples the footage this many frames earlier (positive) or later (negative)",
        default=0, min=-200, max=200, update=_rig_changed)
    black_point: FloatProperty(
        name="Black Point", description="Footage at or below this brightness turns the light off",
        default=0.0, min=0.0, max=100.0, subtype='PERCENTAGE', update=_rig_changed)
    white_point: FloatProperty(
        name="White Point", description="Footage at or above this brightness gives the full light level",
        default=100.0, min=0.0, max=100.0, subtype='PERCENTAGE', update=_rig_changed)


class LDEB_SceneSettings(PropertyGroup):
    footage_path: StringProperty(name="Footage", subtype='FILE_PATH')
    footage_kind: StringProperty(default="")
    footage_width: IntProperty(default=1920)
    footage_height: IntProperty(default=1080)
    footage_frames: IntProperty(default=1)
    footage_fps: FloatProperty(default=0.0)
    first_number: IntProperty(default=1)

    start_frame: IntProperty(
        name="Start Frame", description="Timeline frame where the footage starts",
        default=1, update=_timing_changed)
    skip_frames: IntProperty(
        name="Skip Frames", description="Skip this many frames at the start of the footage",
        default=0, min=0, update=_timing_changed)

    grid: EnumProperty(
        name="Lights", description="How many lights to add, and how to arrange them",
        items=[
            ("1", "1 light (center)", ""),
            ("4", "4 lights (2×2 grid)", ""),
            ("9", "9 lights (3×3 grid)", ""),
            ("3ROW", "3 lights (row)", ""),
            ("3COL", "3 lights (column)", ""),
            ("8", "8 lights (4×2 grid)", ""),
        ], default="1")
    light_type: EnumProperty(
        name="Type", items=[("POINT", "Point", ""), ("SPOT", "Spot", "")], default="POINT")

    power: FloatProperty(
        name="Power", description="Light power in watts at 100% brightness",
        default=100.0, min=0.0, soft_max=10000.0, unit='POWER', update=_power_changed)
    live_preview: BoolProperty(
        name="Live Preview",
        description="Update lights from the footage as you scrub or change settings. Turning this on removes baked keyframes until you bake again",
        default=True, update=_live_preview_changed)
    needs_bake: BoolProperty(default=False)

    unit_scale: FloatProperty(
        name="Scene Scale", description="Meters per footage pixel. Set this before loading footage",
        default=0.01, min=0.0001, max=1.0, precision=4)
    cache_width: IntProperty(
        name="Analysis Width", description="Width the footage is shrunk to for reading colors. Higher is more precise but slower",
        default=160, min=16, max=1920)
    cache_file: StringProperty(default="")
    cache_width_used: IntProperty(default=0)
    last_message: StringProperty(default="", options={'SKIP_SAVE'})


classes = (LDEB_LightSettings, LDEB_SceneSettings)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)
    bpy.types.Scene.ldeb = bpy.props.PointerProperty(type=LDEB_SceneSettings)
    bpy.types.Object.ldeb = bpy.props.PointerProperty(type=LDEB_LightSettings)


def unregister():
    del bpy.types.Object.ldeb
    del bpy.types.Scene.ldeb
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)
