"""Renders the rooms used by the "See it in your home" preview on painting pages.

    pip install bpy numpy pillow          (Blender as a Python module, needs Python 3.13)
    python scripts/rooms/render.py living [--draft] [--out DIR]

Rooms: living, bedroom, kitchen, dining. Everything is modelled here, so there are no
third-party models or textures to license. Units are metres. The wall is the plane y = 0 and the
camera looks straight at it, so anything flat on the wall keeps one scale: the picture is
FRAME_W metres wide at the wall. src/lib/rooms.ts relies on these frame numbers.

Two files are written per room:
    <room>.webp        the room with a near-white wall
    <room>-wall.webp   transparent except for the wall, used to tint the wall and to keep the
                       painting behind lamps and plants
"""
import argparse
import math
import os
import random
import tempfile

import bpy  # first: it provides bmesh and mathutils
import bmesh
import numpy as np
from mathutils import Vector, noise
from PIL import Image

FRAME_W, FRAME_BOTTOM, FRAME_TOP = 4.0, -0.42, 2.58
CAMERA_Y, CAMERA_Z = -7.0, 1.3
FRAME_H = FRAME_TOP - FRAME_BOTTOM

# ---------------------------------------------------------------- materials


def material(name, color, rough=0.6, metallic=0.0, **inputs):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metallic
    for k, v in inputs.items():
        bsdf.inputs[k.replace('_', ' ')].default_value = v
    return m


def add_noise(m, scale, stretch=(1, 1, 1), detail=6.0, colors=None, bump=0.0, distance=0.002):
    """Noise that drives the colour (between two colours) and/or fine surface bump."""
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    coord = nt.nodes.new('ShaderNodeTexCoord')
    mapping = nt.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = stretch
    tex = nt.nodes.new('ShaderNodeTexNoise')
    tex.inputs['Scale'].default_value = scale
    tex.inputs['Detail'].default_value = detail
    nt.links.new(coord.outputs['Object'], mapping.inputs['Vector'])
    nt.links.new(mapping.outputs['Vector'], tex.inputs['Vector'])
    if colors:
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.32, 0.68
        ramp.color_ramp.elements[0].color = (*colors[0], 1)
        ramp.color_ramp.elements[1].color = (*colors[1], 1)
        nt.links.new(tex.outputs['Fac'], ramp.inputs['Fac'])
        nt.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    if bump:
        b = nt.nodes.new('ShaderNodeBump')
        b.inputs['Strength'].default_value = bump
        b.inputs['Distance'].default_value = distance
        nt.links.new(tex.outputs['Fac'], b.inputs['Height'])
        nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def fabric(name, color, rough=0.95):
    lo, hi = [c * 0.82 for c in color], [min(1, c * 1.12) for c in color]
    return add_noise(material(name, color, rough, Sheen_Weight=0.25), 420, colors=(lo, hi), bump=0.55, distance=0.0015)


def wood(name, dark, light, along='x', rough=0.45):
    stretch = {'x': (1.2, 14, 14), 'y': (14, 1.2, 14), 'z': (14, 14, 1.2)}[along]
    return add_noise(material(name, light, rough), 3.2, stretch, 9, (dark, light), 0.08)


def emitter(name, color, strength):
    m = material(name, color)
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Emission Color'].default_value = (*color, 1)
    bsdf.inputs['Emission Strength'].default_value = strength
    return m


def plank_floor(name, dark, light, plank=(1.7, 0.17), gap=0.0025):
    m = material(name, light, 0.42)
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    coord = nt.nodes.new('ShaderNodeTexCoord')
    brick = nt.nodes.new('ShaderNodeTexBrick')
    brick.offset = 0.37
    for key, value in {'Scale': 1, 'Mortar Size': gap, 'Brick Width': plank[0], 'Row Height': plank[1], 'Mortar Smooth': 0.3}.items():
        brick.inputs[key].default_value = value
    brick.inputs['Color1'].default_value = (*dark, 1)
    brick.inputs['Color2'].default_value = (*light, 1)
    brick.inputs['Mortar'].default_value = (*[c * 0.35 for c in dark], 1)
    mapping = nt.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (1.3, 22, 1)
    grain = nt.nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 3
    grain.inputs['Detail'].default_value = 8
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.7
    ramp.color_ramp.elements[0].color = (0.72, 0.72, 0.72, 1)
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
    mix.inputs[0].default_value = 1
    link = nt.links.new
    link(coord.outputs['Object'], brick.inputs['Vector'])
    link(coord.outputs['Object'], mapping.inputs['Vector'])
    link(mapping.outputs['Vector'], grain.inputs['Vector'])
    link(grain.outputs['Fac'], ramp.inputs['Fac'])
    link(brick.outputs['Color'], mix.inputs[6])
    link(ramp.outputs['Color'], mix.inputs[7])
    link(mix.outputs[2], bsdf.inputs['Base Color'])
    return m


# ---------------------------------------------------------------- shapes


def finish(obj, mat, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def from_mesh(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return finish(obj, mat, smooth)


def box(center, size, mat, bevel=0.004, segments=3, rot=(0, 0, 0)):
    x, y, z = (s / 2 for s in size)
    verts = [(sx * x, sy * y, sz * z) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = from_mesh('box', verts, faces, mat, bevel > 0)
    o.location, o.rotation_euler = center, rot
    if bevel:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width, mod.segments = bevel, segments
        mod.harden_normals = True
    return o


def lathe(center, profile, mat, steps=64):
    """Turned object (vase, lamp, bowl). profile is a list of (radius, height)."""
    verts, faces = [], []
    for r, z in profile:
        verts += [(r * math.cos(2 * math.pi * i / steps), r * math.sin(2 * math.pi * i / steps), z) for i in range(steps)]
    for k in range(len(profile) - 1):
        for i in range(steps):
            j = (i + 1) % steps
            faces.append((k * steps + i, k * steps + j, (k + 1) * steps + j, (k + 1) * steps + i))
    o = from_mesh('lathe', verts, faces, mat)
    o.location = center
    return o


def smooth_profile(points, n=8):
    """Catmull-Rom through the points, so turned objects have soft curves."""
    out = []
    p = [points[0], *points, points[-1]]
    for i in range(1, len(p) - 2):
        for s in range(n):
            t = s / n
            out.append(tuple(0.5 * (2 * p[i][k] + (p[i + 1][k] - p[i - 1][k]) * t
                             + (2 * p[i - 1][k] - 5 * p[i][k] + 4 * p[i + 1][k] - p[i + 2][k]) * t * t
                             + (3 * p[i][k] - p[i - 1][k] - 3 * p[i + 1][k] + p[i + 2][k]) * t ** 3) for k in (0, 1)))
    return out + [points[-1]]


def tube(points, radius, mat, end_radius=None):
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = '3D', 1.0, 5, True
    sp = cu.splines.new('NURBS')
    sp.points.add(len(points) - 1)
    sp.use_endpoint_u, sp.order_u = True, min(4, len(points))
    end_radius = radius if end_radius is None else end_radius
    for i, p in enumerate(points):
        sp.points[i].co = (*p, 1)
        sp.points[i].radius = radius + (end_radius - radius) * i / (len(points) - 1)
    o = bpy.data.objects.new('tube', cu)
    bpy.context.collection.objects.link(o)
    cu.materials.append(mat)
    return o


def pillow(center, w, h, t, mat, rot=(0, 0, 0), pinch=0.07, power=0.42, seed=0, wrinkle=0.012, n=48):
    """Soft cushion lying in its local xy plane: w x h, t thick, with gentle creases."""
    verts, faces = [], []
    for side in (1, -1):
        for j in range(n + 1):
            for i in range(n + 1):
                u, v = 2 * i / n - 1, 2 * j / n - 1
                u, v = math.sin(u * math.pi / 2), math.sin(v * math.pi / 2)
                puff = max(0.0, (1 - abs(u) ** 2.6) * (1 - abs(v) ** 2.6)) ** power
                x = u * w / 2 * (1 - pinch * (1 - v * v))
                y = v * h / 2 * (1 - pinch * (1 - u * u))
                crease = noise.noise(Vector((x * 5 + seed, y * 5, side * 3))) + 0.5 * noise.noise(Vector((x * 13, y * 11 + seed, side)))
                verts.append((x, y, side * (t / 2 * puff + wrinkle * crease * puff) + side * 0.001))
    m = n + 1
    for s in range(2):
        for j in range(n):
            for i in range(n):
                a = s * m * m + j * m + i
                quad = (a, a + 1, a + m + 1, a + m)
                faces.append(quad if s == 0 else quad[::-1])
    rim = [i for i in range(n)] + [n + j * m for j in range(n)] + [n * m + i for i in range(n, 0, -1)] + [j * m for j in range(n, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        faces.append((b, a, a + m * m, b + m * m))
    o = from_mesh('pillow', verts, faces, mat)
    o.location, o.rotation_euler = center, rot
    return o


def drape(size, center, height, colliders, mat, frames=55, thickness=0.03, cuts=90, seed=1):
    """Drops a sheet over the colliders with Blender's cloth solver and keeps the result."""
    nx = cuts
    ny = round(cuts * size[1] / size[0])
    rnd = random.Random(seed)
    verts = [(center[0] + size[0] * (i / nx - 0.5), center[1] + size[1] * (j / ny - 0.5), height + rnd.uniform(0, 0.006))
             for j in range(ny + 1) for i in range(nx + 1)]
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    o = from_mesh('cloth', verts, faces, mat)
    for c in colliders:
        c.modifiers.new('collision', 'COLLISION')
        c.collision.thickness_outer = 0.012
        c.collision.cloth_friction = 25
    mod = o.modifiers.new('cloth', 'CLOTH')
    s = mod.settings
    s.quality, s.mass = 8, 0.5
    s.tension_stiffness = s.compression_stiffness = 18
    s.shear_stiffness, s.bending_stiffness = 8, 1.2
    s.air_damping = 2
    mod.collision_settings.collision_quality = 3
    mod.collision_settings.distance_min = 0.008
    mod.point_cache.frame_start, mod.point_cache.frame_end = 1, frames
    scene = bpy.context.scene
    for f in range(1, frames + 1):
        scene.frame_set(f)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o.modifiers.clear()
    o.data = me
    for c in colliders:
        c.modifiers.remove(c.modifiers['collision'])
    scene.frame_set(1)
    if thickness:
        so = o.modifiers.new('solid', 'SOLIDIFY')
        so.thickness, so.offset = thickness, 1
    su = o.modifiers.new('sub', 'SUBSURF')
    su.levels = su.render_levels = 1
    return finish(o, mat)


def strip_of(cloth, keep, lift, mat, thickness=0.012):
    """A throw that follows the folds of the cloth under it."""
    o = cloth.copy()
    o.data = cloth.data.copy()
    bpy.context.collection.objects.link(o)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median())], context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * lift
    bm.to_mesh(o.data)
    bm.free()
    o.modifiers['solid'].thickness = thickness
    return finish(o, mat)


def leaf_mesh(length, width, mat, bend=0.25, fold=0.18):
    n, verts, faces = 9, [], []
    for i in range(n + 1):
        t = i / n
        half = width / 2 * math.sin(math.pi * t ** 0.8) ** 0.85 if 0 < t < 1 else 0.0005
        z = -bend * length * t * t
        verts += [(-half, length * t, z + half * fold), (0, length * t, z), (half, length * t, z + half * fold)]
    for i in range(n):
        a = i * 3
        faces += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
    me = bpy.data.meshes.new('leaf')
    me.from_pydata(verts, [], faces)
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    return me


def plant(base, height, spread, leaves, stems, leaf, mat_stem, seed=3, start=0.3, thick=0.011):
    rnd = random.Random(seed)
    for s in range(stems):
        ang = 2 * math.pi * s / stems + rnd.uniform(-0.5, 0.5)
        reach, tall = spread * rnd.uniform(0.35, 1), height * rnd.uniform(0.72, 1)
        pts = [Vector(base) + Vector((math.cos(ang) * reach * t ** 1.6 + rnd.uniform(-0.012, 0.012),
                                      math.sin(ang) * reach * t ** 1.6 * 0.7, tall * t)) for t in (0, 0.2, 0.4, 0.6, 0.8, 1)]
        tube(pts, thick, mat_stem, thick * 0.25)
        for k in range(leaves):
            t = start + (1 - start) * (k + rnd.random()) / leaves
            i = min(4, int(t * 5))
            pos = pts[i].lerp(pts[i + 1], t * 5 - i)
            o = bpy.data.objects.new('leaf', leaf)
            bpy.context.collection.objects.link(o)
            o.location = pos
            o.rotation_euler = (rnd.uniform(-0.15, 0.95), rnd.uniform(-0.5, 0.5), k * 2.4 + rnd.uniform(-0.4, 0.4))
            o.scale = [rnd.uniform(0.7, 1.12)] * 3


def books(x, y, z, sizes, colors):
    for i, ((w, d, h), c) in enumerate(zip(sizes, colors)):
        rot = (0, 0, (-1) ** i * 0.06 * (i + 1))
        box((x, y, z + h / 2), (w, d, h), material('cover', c, 0.6), 0.002, rot=rot)
        box((x + 0.004, y - 0.004, z + h / 2), (w - 0.002, d - 0.002, h - 0.007), material('pages', (0.85, 0.82, 0.74), 0.9), 0.001, rot=rot)
        z += h
    return z


# ---------------------------------------------------------------- rooms


def shell(floor_mat):
    wall_mat = material('wall', (0.8, 0.8, 0.8), 0.92)
    add_noise(wall_mat, 260, bump=0.12, distance=0.0008)
    wall = from_mesh('WALL', [(-6, 0, 0), (6, 0, 0), (6, 0, 2.7), (-6, 0, 2.7)], [(0, 1, 2, 3)], wall_mat, False)
    from_mesh('floor', [(-6, -9, 0), (6, -9, 0), (6, 0, 0), (-6, 0, 0)], [(0, 1, 2, 3)], floor_mat, False)
    from_mesh('ceiling', [(-6, -9, 2.7), (6, -9, 2.7), (6, 0, 2.7), (-6, 0, 2.7)], [(3, 2, 1, 0)], material('ceiling', (0.85, 0.85, 0.84), 0.9), False)
    white = material('skirting', (0.8, 0.79, 0.77), 0.4)
    box((0, -0.009, 0.06), (12, 0.018, 0.12), white, 0.005)
    return wall


def light(loc, target, size, power, color):
    data = bpy.data.lights.new('area', 'AREA')
    data.shape, data.size, data.size_y, data.energy, data.color = 'RECTANGLE', size[0], size[1], power, color
    o = bpy.data.objects.new('area', data)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False
    return o


def daylight(power=1.0):
    light((-4.6, -3.4, 1.75), (0.6, -0.2, 1.0), (2.6, 2.0), 330 * power, (1.0, 0.965, 0.92))
    light((3.5, -5.5, 2.3), (0, -0.4, 1.0), (3.5, 2.0), 85 * power, (0.93, 0.96, 1.0))
    light((0, -4.5, 2.62), (0, -1.6, 0), (6, 4), 70 * power, (1, 0.98, 0.95))


GREEN = (0.055, 0.12, 0.045)
OAK = ((0.30, 0.17, 0.085), (0.52, 0.34, 0.19))


def rug(center, size, mat):
    o = box((center[0], center[1], 0.008), (size[0], size[1], 0.016), mat, 0.006)
    return o


def living():
    wall = shell(plank_floor('oak floor', (0.40, 0.25, 0.14), (0.55, 0.37, 0.22)))
    cloth = fabric('oatmeal', (0.52, 0.47, 0.40))
    leg = wood('leg', *OAK, 'z')
    # Sofa: 2.1 m wide.
    box((0, -0.55, 0.235), (2.04, 0.84, 0.17), cloth, 0.035, 5)
    box((0, -0.2, 0.52), (1.98, 0.17, 0.6), cloth, 0.06, 6)
    for s in (-1, 1):
        box((s * 0.965, -0.56, 0.38), (0.17, 0.88, 0.46), cloth, 0.055, 6)
        for y in (-0.2, -0.9):
            lathe((s * 0.92, y, 0), [(0.0, 0), (0.014, 0), (0.024, 0.15)], leg, 24)
        pillow((s * 0.44, -0.585, 0.40), 0.92, 0.80, 0.26, cloth, pinch=0.015, power=0.2, seed=s * 4, wrinkle=0.007)
        pillow((s * 0.44, -0.355, 0.67), 0.91, 0.50, 0.27, cloth, (math.radians(77), 0, 0), 0.03, 0.27, seed=s * 9 + 1, wrinkle=0.014)
    rust, ink, cream = fabric('rust', (0.42, 0.15, 0.07)), fabric('ink', (0.06, 0.09, 0.13)), fabric('cream', (0.70, 0.65, 0.56))
    pillow((-0.70, -0.53, 0.70), 0.47, 0.47, 0.19, ink, (math.radians(70), 0.06, 0.22), seed=5)
    pillow((-0.43, -0.62, 0.66), 0.42, 0.42, 0.18, cream, (math.radians(66), -0.12, 0.1), seed=8)
    pillow((0.70, -0.55, 0.67), 0.45, 0.45, 0.19, rust, (math.radians(69), 0.10, -0.22), seed=11)
    rug((0, -1.35), (2.7, 1.9), add_noise(material('rug', (0.7, 0.66, 0.58), 1), 160, colors=((0.55, 0.51, 0.44), (0.76, 0.72, 0.65)), bump=1, distance=0.006))
    # Side table, books, lamp.
    lathe((1.45, -0.45, 0), [(0, 0), (0.15, 0), (0.15, 0.012), (0.013, 0.02), (0.013, 0.50), (0.21, 0.50), (0.215, 0.51), (0.21, 0.522), (0, 0.522)], material('black metal', (0.02, 0.02, 0.02), 0.4, 0.6))
    ceramic = add_noise(material('ceramic', (0.62, 0.55, 0.46), 0.55), 60, bump=0.2)
    lathe((1.45, -0.42, 0.522), smooth_profile([(0.001, 0), (0.07, 0.0), (0.105, 0.07), (0.10, 0.15), (0.045, 0.225), (0.016, 0.25), (0.012, 0.32)]), ceramic)
    shade = emitter('shade', (0.95, 0.80, 0.60), 1.25)
    lathe((1.45, -0.42, 0.80), [(0.17, 0), (0.125, 0.23), (0.123, 0.23), (0.168, 0)], shade)
    books(1.36, -0.60, 0.522, [(0.17, 0.12, 0.022), (0.15, 0.11, 0.02)], [(0.55, 0.50, 0.42), (0.10, 0.16, 0.18)])
    # Plant.
    pot = add_noise(material('pot', (0.72, 0.69, 0.64), 0.7), 40, bump=0.3)
    lathe((-1.52, -0.42, 0), smooth_profile([(0.001, 0), (0.12, 0.0), (0.165, 0.16), (0.17, 0.32), (0.16, 0.33), (0.15, 0.29), (0.001, 0.28)]), pot)
    leaf = leaf_mesh(0.21, 0.095, add_noise(material('leaf', GREEN, 0.38), 9, colors=((0.035, 0.085, 0.03), (0.09, 0.17, 0.06))))
    plant((-1.52, -0.42, 0.27), 1.25, 0.33, 17, 6, leaf, material('stem', (0.16, 0.11, 0.06), 0.8), seed=4, start=0.25)
    daylight()
    return wall


def bedroom():
    wall = shell(plank_floor('pale floor', (0.46, 0.33, 0.22), (0.60, 0.45, 0.31)))
    linen, sage = fabric('linen', (0.80, 0.78, 0.74)), fabric('sage', (0.27, 0.31, 0.25))
    head = fabric('headboard', (0.42, 0.37, 0.31))
    # King size bed, 1.5 m wide, with a channelled headboard 1.1 m high.
    for i in range(8):
        box((-0.735 + i * 0.21, -0.07, 0.62), (0.208, 0.11, 0.96), head, 0.035, 5)
    base = box((0, -1.12, 0.21), (1.56, 2.0, 0.22), head, 0.03, 4)
    mattress = box((0, -1.12, 0.45), (1.50, 1.98, 0.27), linen, 0.06, 6)
    for i, s in enumerate((-1, 1)):
        pillow((s * 0.37, -0.27, 0.80), 0.70, 0.48, 0.20, linen, (math.radians(66), 0, 0), 0.05, 0.4, seed=s * 3, wrinkle=0.02)
        pillow((s * 0.36, -0.47, 0.745), 0.66, 0.44, 0.19, sage if i else sage, (math.radians(55), 0, -s * 0.05), 0.05, 0.4, seed=s * 7, wrinkle=0.02)
    pillow((0.02, -0.64, 0.70), 0.52, 0.30, 0.15, fabric('clay', (0.48, 0.24, 0.15)), (math.radians(58), 0, 0.04), 0.05, 0.42, seed=2, wrinkle=0.014)
    duvet = drape((2.35, 1.75), (0, -1.55), 0.63, [mattress, base], fabric('duvet', (0.83, 0.82, 0.79)), thickness=0.045)
    strip_of(duvet, lambda c: -2.0 < c.y < -1.45, 0.052, add_noise(fabric('throw', (0.40, 0.19, 0.12)), 90, bump=1, distance=0.006))
    oak = wood('oak', *OAK)
    brass = material('brass', (0.62, 0.42, 0.17), 0.28, 1)
    shade = emitter('shade', (0.95, 0.80, 0.60), 1.35)
    for s in (-1, 1):
        x = s * 1.17
        box((x, -0.24, 0.36), (0.46, 0.38, 0.34), oak, 0.006)
        for k in (0.275, 0.445):
            box((x, -0.436, k), (0.435, 0.014, 0.155), oak, 0.003)
            lathe((x, -0.452, k), [(0, 0), (0.012, 0), (0.012, 0.012), (0, 0.012)], brass, 24)
        for dx in (-0.19, 0.19):
            for dy in (-0.09, -0.39):
                tube([(x + dx, dy, 0.2), (x + dx * 1.05, dy, 0)], 0.013, oak, 0.009)
        lathe((x, -0.22, 0.53), smooth_profile([(0.001, 0), (0.065, 0), (0.07, 0.012), (0.02, 0.03), (0.011, 0.12), (0.011, 0.25)]), brass)
        lathe((x, -0.22, 0.75), [(0.135, 0), (0.095, 0.19), (0.093, 0.19), (0.133, 0)], shade)
    books(-1.05, -0.36, 0.53, [(0.15, 0.11, 0.022), (0.14, 0.10, 0.02)], [(0.1, 0.13, 0.17), (0.6, 0.55, 0.46)])
    rug((0, -1.9), (2.9, 1.9), add_noise(material('rug', (0.6, 0.57, 0.51), 1), 160, colors=((0.5, 0.47, 0.42), (0.7, 0.67, 0.61)), bump=1, distance=0.006))
    daylight()
    return wall


def kitchen():
    wall = shell(plank_floor('tile', (0.50, 0.47, 0.42), (0.56, 0.53, 0.48), (0.6, 0.6), 0.004))
    paint = material('cabinet', (0.075, 0.115, 0.115), 0.42)
    brass = material('brass', (0.62, 0.42, 0.17), 0.3, 1)
    steel = material('steel', (0.62, 0.62, 0.62), 0.22, 1)
    black = material('black glass', (0.012, 0.012, 0.013), 0.08)
    stone = add_noise(material('stone', (0.78, 0.76, 0.72), 0.22), 2.2, detail=12, colors=((0.62, 0.60, 0.57), (0.84, 0.82, 0.79)))
    box((0, -0.30, 0.05), (4.8, 0.50, 0.10), material('plinth', (0.03, 0.045, 0.045), 0.6), 0)
    box((0, -0.29, 0.48), (4.8, 0.56, 0.77), paint, 0)
    box((0, -0.31, 0.885), (4.8, 0.65, 0.04), stone, 0.004)
    box((0, -0.011, 0.955), (4.8, 0.022, 0.10), stone, 0.003)
    w = 0.6
    for i in range(-3, 5):
        x = (i - 0.5) * w
        if i == 2:  # oven
            box((x, -0.585, 0.48), (w - 0.006, 0.03, 0.75), black, 0.004)
            box((x, -0.602, 0.80), (w - 0.006, 0.012, 0.10), steel, 0.003)
            tube([(x - 0.23, -0.65, 0.70), (x + 0.23, -0.65, 0.70)], 0.009, steel)
            for d in (-0.22, 0.22):
                tube([(x + d, -0.65, 0.70), (x + d, -0.60, 0.70)], 0.006, steel)
            box((x, -0.31, 0.909), (0.56, 0.50, 0.007), black, 0.002)
            continue
        box((x, -0.578, 0.48), (w - 0.006, 0.014, 0.75), paint, 0.002)
        for dx in (-1, 1):  # shaker frame
            box((x + dx * (w / 2 - 0.038), -0.588, 0.48), (0.07, 0.012, 0.75), paint, 0.002)
        for z in (0.14, 0.82):
            box((x, -0.588, z), (w - 0.146, 0.012, 0.07), paint, 0.002)
        hx = x + (0.23 if i % 2 else -0.23)
        tube([(hx, -0.625, 0.68), (hx, -0.625, 0.80)], 0.006, brass)
        for z in (0.69, 0.79):
            tube([(hx, -0.625, z), (hx, -0.59, z)], 0.0045, brass)
    # Sink tap.
    tube([(-0.9, -0.10, 0.9), (-0.9, -0.10, 1.15), (-0.9, -0.10, 1.27), (-0.9, -0.17, 1.31), (-0.9, -0.27, 1.29), (-0.9, -0.29, 1.19)], 0.012, brass)
    lathe((-0.9, -0.10, 0.905), [(0, 0), (0.026, 0), (0.026, 0.03), (0.014, 0.035)], brass)
    box((-0.9, -0.33, 0.9055), (0.52, 0.38, 0.003), material('sink', (0.25, 0.25, 0.25), 0.3, 1), 0.001)
    # Boards, pan, jars, herbs.
    oak = wood('oak', *OAK, 'z')
    box((1.62, -0.055, 1.12), (0.30, 0.02, 0.42), oak, 0.008, rot=(-0.11, 0, 0))
    box((1.45, -0.09, 1.06), (0.21, 0.018, 0.31), wood('walnut', (0.10, 0.05, 0.028), (0.22, 0.12, 0.065), 'z'), 0.007, rot=(-0.13, 0, 0))
    lathe((0.98, -0.33, 0.913), smooth_profile([(0.001, 0), (0.10, 0), (0.108, 0.01), (0.11, 0.09), (0.112, 0.10), (0.10, 0.108), (0.02, 0.122), (0.014, 0.135), (0.018, 0.15), (0.001, 0.155)]), material('enamel', (0.62, 0.24, 0.12), 0.25))
    cream = add_noise(material('jar', (0.74, 0.69, 0.60), 0.45), 50, bump=0.15)
    lathe((1.76, -0.27, 0.905), smooth_profile([(0.001, 0), (0.055, 0), (0.062, 0.02), (0.062, 0.13), (0.05, 0.16), (0.053, 0.165), (0.045, 0.165), (0.045, 0.05), (0.001, 0.05)]), cream)
    for k, (dx, dz) in enumerate(((-0.03, 0.31), (0.0, 0.34), (0.035, 0.30))):
        tube([(1.76 + dx * 0.4, -0.27, 0.96), (1.76 + dx, -0.26 - k * 0.01, 0.905 + dz)], 0.006, oak, 0.009)
        pillow((1.76 + dx, -0.26 - k * 0.01, 0.92 + dz), 0.045, 0.075, 0.014, oak, (math.radians(90), 0, 0.2), 0, 0.4, wrinkle=0)
    lathe((-1.66, -0.26, 0.905), smooth_profile([(0.001, 0), (0.07, 0), (0.09, 0.08), (0.095, 0.15), (0.085, 0.155), (0.08, 0.13), (0.001, 0.12)]), material('terracotta', (0.52, 0.26, 0.15), 0.8))
    leaf = leaf_mesh(0.075, 0.042, add_noise(material('herb', GREEN, 0.5), 20, colors=((0.06, 0.15, 0.04), (0.14, 0.27, 0.08))))
    plant((-1.66, -0.26, 1.02), 0.32, 0.17, 16, 11, leaf, material('stem', (0.12, 0.2, 0.06), 0.7), seed=9, start=0.15, thick=0.003)
    lathe((-1.36, -0.24, 0.905), smooth_profile([(0.001, 0), (0.04, 0), (0.042, 0.01), (0.042, 0.17), (0.018, 0.21), (0.016, 0.27), (0.001, 0.27)]), material('oil', (0.10, 0.12, 0.03), 0.08))
    daylight(1.05)
    return wall


def chair(x, y, facing, frame, seat):
    """Dining chair with a curved back. facing = 1 looks at the camera, -1 away from it."""
    f = facing
    for s in (-1, 1):
        tube([(x + s * 0.20, y - f * 0.20, 0), (x + s * 0.19, y - f * 0.19, 0.44)], 0.013, frame, 0.017)
        tube([(x + s * 0.21, y + f * 0.24, 0), (x + s * 0.20, y + f * 0.20, 0.42), (x + s * 0.205, y + f * 0.23, 0.66), (x + s * 0.215, y + f * 0.26, 0.76)], 0.013, frame, 0.014)
    for yy in (-0.19, 0.20):
        tube([(x - 0.19, y - yy * -f, 0.41), (x + 0.19, y - yy * -f, 0.41)], 0.013, frame)
    pillow((x, y, 0.455), 0.47, 0.45, 0.075, seat, pinch=0.0, power=0.2, wrinkle=0.002)
    # Curved top rail.
    n, verts, faces = 20, [], []
    for i in range(n + 1):
        t = 2 * i / n - 1
        bx, by = x + t * 0.245, y + f * (0.285 - 0.075 * t * t)
        for dz, dy in ((0, -0.011), (0.12, -0.011), (0.12, 0.011), (0, 0.011)):
            verts.append((bx, by + dy, 0.70 + dz - 0.015 * t * t))
    for i in range(n):
        for k in range(4):
            a, b = i * 4 + k, i * 4 + (k + 1) % 4
            faces.append((a, b, b + 4, a + 4))
    faces += [(3, 2, 1, 0), tuple(n * 4 + k for k in range(4))]
    rail = from_mesh('rail', verts, faces, frame)
    mod = rail.modifiers.new('bevel', 'BEVEL')
    mod.width, mod.segments, mod.limit_method = 0.008, 3, 'ANGLE'


def dining():
    wall = shell(plank_floor('oak floor', (0.27, 0.16, 0.09), (0.40, 0.25, 0.15)))
    top = wood('table', (0.33, 0.19, 0.10), (0.55, 0.36, 0.21))
    leg = wood('table leg', (0.33, 0.19, 0.10), (0.55, 0.36, 0.21), 'z')
    dark = wood('chair', (0.05, 0.03, 0.02), (0.12, 0.07, 0.045), 'z', 0.4)
    seat = fabric('seat', (0.62, 0.56, 0.47))
    # Table 1.8 m x 0.9 m, 0.75 m high.
    box((0, -1.02, 0.733), (1.8, 0.9, 0.034), top, 0.012, 4)
    box((0, -1.02, 0.68), (1.56, 0.70, 0.07), top, 0.004)
    for sx in (-1, 1):
        for sy in (-1, 1):
            tube([(sx * 0.76, -1.02 + sy * 0.33, 0.70), (sx * 0.83, -1.02 + sy * 0.39, 0)], 0.034, leg, 0.018)
    for x in (-0.46, 0.46):
        chair(x, -0.50, 1, dark, seat)
        chair(x, -1.60, -1, dark, seat)
    # Vase with branches, bowl, candlesticks.
    vase = add_noise(material('vase', (0.75, 0.71, 0.64), 0.6), 35, bump=0.35)
    lathe((-0.30, -1.0, 0.75), smooth_profile([(0.001, 0), (0.05, 0), (0.095, 0.06), (0.09, 0.13), (0.035, 0.185), (0.032, 0.215), (0.04, 0.225), (0.03, 0.22), (0.026, 0.18)]), vase)
    leaf = leaf_mesh(0.055, 0.02, add_noise(material('olive', (0.16, 0.20, 0.12), 0.55), 20, colors=((0.10, 0.14, 0.07), (0.25, 0.29, 0.18))))
    plant((-0.30, -1.0, 0.90), 0.42, 0.26, 24, 6, leaf, material('twig', (0.16, 0.11, 0.07), 0.9), seed=6, start=0.3, thick=0.004)
    bowl = add_noise(material('bowl', (0.10, 0.12, 0.13), 0.4), 50, bump=0.2)
    lathe((0.22, -1.05, 0.75), smooth_profile([(0.001, 0), (0.055, 0), (0.06, 0.01), (0.12, 0.05), (0.155, 0.085), (0.148, 0.085), (0.11, 0.05), (0.001, 0.02)]), bowl)
    lemon = add_noise(material('lemon', (0.80, 0.55, 0.06), 0.45), 120, bump=0.2)
    for dx, dy, dz in ((-0.05, 0.01, 0.07), (0.045, -0.035, 0.07), (0.03, 0.05, 0.068), (0.0, 0.0, 0.115)):
        lathe((0.22 + dx, -1.05 + dy, 0.75 + dz), smooth_profile([(0.001, -0.042), (0.012, -0.036), (0.03, -0.012), (0.03, 0.012), (0.012, 0.034), (0.001, 0.042)]), lemon).rotation_euler = (1.2, dx * 9, dy * 20)
    brass = material('brass', (0.62, 0.42, 0.17), 0.3, 1)
    wax = material('wax', (0.82, 0.78, 0.70), 0.5, Subsurface_Weight=0.3)
    for x, h in ((0.56, 0.16), (0.66, 0.10)):
        lathe((x, -0.98, 0.75), smooth_profile([(0.001, 0), (0.042, 0), (0.042, 0.008), (0.008, 0.016), (0.007, h - 0.02), (0.016, h - 0.01), (0.016, h), (0.001, h)], 6), brass)
        lathe((x, -0.98, 0.75 + h), [(0, 0), (0.0105, 0), (0.009, 0.2), (0, 0.203)], wax, 32)
    # Tall plant in the corner.
    lathe((-1.66, -0.42, 0), smooth_profile([(0.001, 0), (0.12, 0), (0.17, 0.12), (0.165, 0.30), (0.14, 0.34), (0.13, 0.33), (0.001, 0.30)]), add_noise(material('basket', (0.42, 0.29, 0.17), 0.9), 70, (1, 1, 3), bump=1, distance=0.01))
    big = leaf_mesh(0.27, 0.13, add_noise(material('leaf', GREEN, 0.38), 9, colors=((0.035, 0.085, 0.03), (0.09, 0.17, 0.06))))
    plant((-1.66, -0.42, 0.28), 1.5, 0.28, 12, 6, big, material('stem', (0.16, 0.11, 0.06), 0.8), seed=12, start=0.3)
    daylight()
    return wall


ROOMS = {'living': living, 'bedroom': bedroom, 'kitchen': kitchen, 'dining': dining}

# ---------------------------------------------------------------- rendering


def camera():
    cam = bpy.data.cameras.new('camera')
    o = bpy.data.objects.new('camera', cam)
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler = (0, CAMERA_Y, CAMERA_Z), (math.pi / 2, 0, 0)
    cam.sensor_width = 36
    cam.lens = 36 * -CAMERA_Y / FRAME_W
    cam.shift_y = ((FRAME_TOP + FRAME_BOTTOM) / 2 - CAMERA_Z) / FRAME_W
    bpy.context.scene.camera = o


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1, :, :3]


def wall_mask(wall, path):
    """Wall glows white, everything else is black. Anti-aliased by the renderer."""
    glow, black = emitter('mask on', (1, 1, 1), 1), material('mask off', (0, 0, 0), 1, Specular_IOR_Level=0)
    glow.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0, 0, 0, 1)
    for o in bpy.context.scene.objects:
        if o.type == 'LIGHT':
            o.hide_render = True
        elif o.type in {'MESH', 'CURVE'}:
            o.data.materials.clear()
            o.data.materials.append(glow if o == wall else black)
    c = bpy.context.scene.cycles
    c.samples, c.max_bounces, c.use_denoising = 32, 0, False
    return np.clip(render(path)[..., 0], 0, 1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('room', choices=ROOMS)
    ap.add_argument('--draft', action='store_true')
    ap.add_argument('--out', default='public/rooms')
    args = ap.parse_args()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('world')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.9, 0.95, 1, 1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.25
    wall = ROOMS[args.room]()
    camera()

    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 40 if args.draft else 48
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.sample_clamp_indirect = 6
    width = 720 if args.draft else 1600
    scene.render.resolution_x, scene.render.resolution_y = width, round(width * FRAME_H / FRAME_W)
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'

    with tempfile.TemporaryDirectory() as tmp:
        light_linear = render(os.path.join(tmp, 'room.exr'))
        mask = wall_mask(wall, os.path.join(tmp, 'mask.exr'))

    # Expose so a typical bit of wall is close to white: the wall colour is multiplied over it.
    solid = mask > 0.99
    exposed = light_linear * (0.85 / np.percentile(light_linear[solid].mean(axis=1), 65))
    toned = np.where(exposed < 0.7, exposed, 0.7 + 0.3 * (1 - np.exp(-(exposed - 0.7) / 0.3)))
    srgb = np.where(toned <= 0.0031308, toned * 12.92, 1.055 * np.maximum(toned, 1e-6) ** (1 / 2.4) - 0.055)
    # Take most of the light's own tint off the wall, so the colour people pick is the colour they see.
    grey = srgb.mean(axis=2, keepdims=True)
    srgb = srgb + mask[..., None] * 0.75 * (grey - srgb)
    os.makedirs(args.out, exist_ok=True)
    rgb8 = (np.clip(srgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(rgb8).save(os.path.join(args.out, f'{args.room}.webp'), quality=84, method=6)
    alpha = Image.fromarray((mask * 255 + 0.5).astype(np.uint8))
    out = Image.new('RGBA', alpha.size, (0, 0, 0, 0))
    out.putalpha(alpha)
    out.save(os.path.join(args.out, f'{args.room}-wall.webp'), quality=50, alpha_quality=90, method=6)


if __name__ == '__main__':
    main()
