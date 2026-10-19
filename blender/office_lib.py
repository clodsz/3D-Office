# Helpers for building the Bengkelin 3D office. Executed inside live Blender via the Blender MCP:
#   exec(open(r"<this file>", encoding="utf-8").read())
# Follows "Panduan Lengkap Rigging Robot dan Furnitur": opaque materials, recalculated normals,
# Solidify 0.005 m, applied transforms, rigid Parent-to-Bone (no automatic weights), Local-space limits.
import bpy, math, os
from mathutils import Vector, Matrix, Euler, Quaternion

# Two folders since 2026-10-19 (owner: the raw files stay in OneDrive, the code moved out): BASE holds the raw sources
# (agen/ and furnitur/ originals, office.blend), REPO is the git repo the dashboard runs from - the export goes there.
# Load this file from REPO: exec(open(r"C:\Users\Rifqi I. Haque\Projects\3D-Office-Bengkelin\blender\office_lib.py", ...))
BASE = r"C:\Users\Rifqi I. Haque\OneDrive\Documents\3d agent bengkelin"
REPO = r"C:\Users\Rifqi I. Haque\Projects\3D-Office-Bengkelin"
OUT_GLB = os.path.join(REPO, "dashboard", "public", "office.glb")
OUT_BLEND = os.path.join(BASE, "blender", "office.blend")
R = math.radians


def coll(name, parent=None):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    p = parent or bpy.context.scene.collection
    if c.name not in [x.name for x in p.children]:
        p.children.link(c)
    return c


def move_to(ob, cname):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    coll(cname).objects.link(ob)


def _co(ob):
    import numpy as np
    me = ob.data
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    mw = np.array(ob.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


def bbox(ob):
    co = _co(ob)
    return Vector(co.min(0)), Vector(co.max(0))


def import_glb(path, name, cname):
    """Imports the asset exactly as delivered: no vertex merging, the file's own normals, UVs and textures."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path, merge_vertices=False)
    new = [o for o in bpy.data.objects if o not in before]
    ob = [o for o in new if o.type == 'MESH'][0]
    mw = ob.matrix_world.copy()
    ob.parent = None
    ob.matrix_world = mw
    for o in new:
        if o is not ob:
            bpy.data.objects.remove(o)
    ob.name = name
    ob.data.name = name
    move_to(ob, cname)
    ob.data.transform(ob.matrix_world)          # freeze transforms (guide §2D)
    ob.matrix_world = Matrix.Identity(4)
    return ob


def check_normals(ob):
    """Guide §2B (Shift+N). Counts faces whose winding disagrees with the file's shading normals.
    Only if some exist do we run the consistency fix — otherwise the asset's own normals stay untouched."""
    import numpy as np
    me = ob.data
    n = len(me.polygons)
    fn = np.empty(n * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    cn = np.empty(len(me.loops) * 3); me.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
    ls = np.empty(n, dtype=np.int64); me.polygons.foreach_get('loop_start', ls)
    flipped = int(((fn * cn[ls]).sum(1) < 0).sum())
    if flipped:
        # flip ONLY the faces that disagree with the file's own normals. normals_make_consistent (Shift+N)
        # guessed per island on these non-manifold AI meshes and turned whole shards inside out (dark triangles).
        fix_winding(ob)
    return flipped


def fix_materials(ob, tag):
    """Guide §2A: opaque, alpha link cut, no backface show. Colours and textures are left exactly as delivered."""
    for i, mat in enumerate(ob.data.materials):
        if not mat:
            continue
        mat.name = f"M_{tag}" if i == 0 else f"M_{tag}_{i}"
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = 'DITHERED'
        for attr in ("blend_method", "shadow_method"):
            if hasattr(mat, attr):
                try:
                    setattr(mat, attr, 'OPAQUE')
                except Exception:
                    pass
        if hasattr(mat, "show_transparent_back"):
            mat.show_transparent_back = False
        mat.use_backface_culling = False
        if not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            for l in list(nt.links):
                if l.to_node == bsdf and l.to_socket.identifier == 'Alpha':
                    nt.links.remove(l)
            bsdf.inputs['Alpha'].default_value = 1.0
        for n in nt.nodes:
            if n.type == 'TEX_IMAGE' and n.image:
                n.image.name = f"T_{tag}_{n.name}"
                if not n.image.packed_file:
                    n.image.pack()


def solidify(ob, t=0.005):
    m = ob.modifiers.get("Solidify") or ob.modifiers.new("Solidify", 'SOLIDIFY')
    m.thickness = t
    m.offset = -1.0                                         # guide §2C
    m.use_rim = False      # a rim on every split cut shows up as white sawteeth at the part seams
    # The 5 mm inner shell pokes through thin areas of the AI mesh as white scratches. It gets its own copy of
    # the material with backface culling: from outside those poke-throughs face away and vanish, from inside
    # (an opened hinge) the shell faces the camera and closes the hole — guide-compliant, asset look unchanged.
    me = ob.data
    base = me.materials[0]
    if base and len(me.materials) < 2:
        sm = bpy.data.materials.get(base.name + "_SolidifyShell") or base.copy()
        sm.name = base.name + "_SolidifyShell"
        sm.use_backface_culling = True
        me.materials.append(sm)
    m.material_offset = 1
    m.show_viewport = True
    m.show_render = True


def normalize(ob, height=None, size=None, axis=2):
    """Origin to bottom-centre on the floor, uniform scale so the given axis matches height/size (shape unchanged)."""
    mn, mx = bbox(ob)
    dims = mx - mn
    s = (height / dims.z) if height else (size / dims[axis])
    c = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    ob.data.transform(Matrix.Scale(s, 4) @ Matrix.Translation(-c))
    ob.data.update()
    return s


def prep(file_rel, name, tag, height=None, size=None, axis=2, cname="Office"):
    ob = import_glb(os.path.join(BASE, file_rel), name, cname)
    flipped = check_normals(ob)
    fix_materials(ob, tag)
    normalize(ob, height=height, size=size, axis=axis)
    mn, mx = bbox(ob)
    imgs = sorted({n.image.size[0] for m in ob.data.materials if m and m.use_nodes for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image})
    print(f"{name}: faces {len(ob.data.polygons)} (full), flipped {flipped}, textures {imgs}px, dims {tuple(round(v, 3) for v in (mx - mn))}")
    return ob


def profile(ob, bins=20, axis=2):
    """Width/depth extents per slice — used to find neck/shoulder/hip lines before splitting."""
    co = _co(ob)
    lo, hi = co[:, axis].min(), co[:, axis].max()
    step = (hi - lo) / bins
    for b in range(bins):
        sl = co[(co[:, axis] >= lo + b * step) & (co[:, axis] < lo + (b + 1) * step)]
        if len(sl):
            print(f"{lo + b * step:6.3f}..{lo + (b + 1) * step:6.3f}  n={len(sl):6d}  x[{sl[:, 0].min():6.3f},{sl[:, 0].max():6.3f}]  y[{sl[:, 1].min():6.3f},{sl[:, 1].max():6.3f}]")


def face_centres(ob):
    import numpy as np
    me = ob.data
    c = np.empty(len(me.polygons) * 3); me.polygons.foreach_get('center', c)
    c = c.reshape(-1, 3)
    mw = np.array(ob.matrix_world)
    return c @ mw[:3, :3].T + mw[:3, 3]


def split(ob, classify=None, prefix="", names_by_face=None):
    """Separate faces into objects by part name. Uses Blender's own Separate-by-Material so million-face
    assets split fast, and every face keeps its original vertices, UVs and custom normals (nothing is rebuilt)."""
    import numpy as np
    me = ob.data
    if names_by_face is None:
        names_by_face = [classify(Vector(p)) for p in face_centres(ob)]
    names, idx = [], {}
    mi = np.empty(len(names_by_face), dtype=np.int32)
    for i, nm in enumerate(names_by_face):
        k = idx.get(nm)
        if k is None:
            k = idx[nm] = len(names)
            names.append(nm)
        mi[i] = k
    base = me.materials[0] if len(me.materials) else None
    # one temporary marker material per part: Blender 5 drops unused slots on separate, so slot indices
    # don't survive — the marker's name tells us which part an object is, then the real material goes back
    markers = [bpy.data.materials.new(f"__part_{k}") for k in range(len(names))]
    me.materials.clear()
    for m in markers:
        me.materials.append(m)
    me.polygons.foreach_set('material_index', mi)
    me.update()
    for o in bpy.context.selected_objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.mode_set(mode='OBJECT')
    parts = {}
    for o in list(bpy.context.selected_objects):
        if not len(o.data.polygons):
            bpy.data.objects.remove(o)
            continue
        mk = o.data.materials[o.data.polygons[0].material_index]
        nm = names[int(mk.name.split('_')[-1])]
        o.data.materials.clear()
        o.data.materials.append(base)
        o.data.polygons.foreach_set('material_index', np.zeros(len(o.data.polygons), dtype=np.int32))
        o.name = o.data.name = prefix + nm
        parts[nm] = o
    for m in markers:
        bpy.data.materials.remove(m)
    return parts


def set_origin(ob, world_pt):
    """Guide §3B: pivot on the joint, not at a random spot."""
    local = ob.matrix_world.inverted() @ Vector(world_pt)
    ob.data.transform(Matrix.Translation(-local))
    ob.matrix_world = ob.matrix_world @ Matrix.Translation(local)


def make_armature(name, bones, cname):
    """bones: list of (bone, head, tail, parent_or_None). World-space heads/tails; armature at origin."""
    ad = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, ad)
    coll(cname).objects.link(arm)
    ad.display_type = 'STICK'
    vl = bpy.context.view_layer
    for o in bpy.context.selected_objects:
        o.select_set(False)
    vl.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for bn, head, tail, parent, *roll in bones:
        eb = ad.edit_bones.new(bn)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.roll = roll[0] if roll else 0
        if parent:
            eb.parent = ad.edit_bones[parent]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def parent_to_bone(ob, arm, bone):
    """Guide §3C: rigid Ctrl+P > Bone. World transform is kept; no Armature modifier, no weights."""
    mw = ob.matrix_world.copy()
    b = arm.data.bones[bone]
    ob.parent = arm
    ob.parent_type = 'BONE'
    ob.parent_bone = bone
    bone_world = arm.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))
    ob.matrix_parent_inverse = bone_world.inverted()
    ob.matrix_basis = mw


def limit_rot(arm, bone, x=(0, 0), y=(0, 0), z=(0, 0), free=()):
    """Degrees, Local Space (guide §5). Axes in `free` are left unlimited."""
    c = arm.pose.bones[bone].constraints.new('LIMIT_ROTATION')
    c.owner_space = 'LOCAL'
    for ax, (lo, hi) in (('x', x), ('y', y), ('z', z)):
        if ax in free:
            continue
        setattr(c, f"use_limit_{ax}", True)
        setattr(c, f"min_{ax}", R(lo))
        setattr(c, f"max_{ax}", R(hi))
    return c


def limit_loc(arm, bone, x=(0, 0), y=(0, 0), z=(0, 0), free=()):
    """Metres, Local Space. Unfree axes are clamped to their range."""
    c = arm.pose.bones[bone].constraints.new('LIMIT_LOCATION')
    c.owner_space = 'LOCAL'
    for ax, (lo, hi) in (('x', x), ('y', y), ('z', z)):
        if ax in free:
            continue
        setattr(c, f"use_min_{ax}", True)
        setattr(c, f"use_max_{ax}", True)
        setattr(c, f"min_{ax}", lo)
        setattr(c, f"max_{ax}", hi)
    return c


def islands(ob):
    """Connected pieces, treating vertices at the same position as joined (glTF splits them at UV seams).
    Returns (island id per face, stats{id: dict(c, mn, mx, n)}) in world space."""
    import numpy as np
    me = ob.data
    co = _co(ob)
    _, rep = np.unique(np.round(co / 1e-5).astype(np.int64), axis=0, return_inverse=True)
    rep = rep.ravel()
    ed = np.empty(len(me.edges) * 2, dtype=np.int64); me.edges.foreach_get('vertices', ed)
    a, b = rep[ed[0::2]], rep[ed[1::2]]
    parent = np.arange(rep.max() + 1)
    def find(x):
        r = x
        while parent[r] != r:
            r = parent[r]
        while parent[x] != r:
            parent[x], x = r, parent[x]
        return r
    for u, v in zip(a.tolist(), b.tolist()):
        ru, rv = find(u), find(v)
        if ru != rv:
            parent[ru] = rv
    lab = np.array([find(x) for x in range(len(parent))])[rep]
    ls = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('loop_start', ls)
    lv = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get('vertex_index', lv)
    face_isl = lab[lv[ls]]
    st = {}
    for k in np.unique(lab):
        pts = co[lab == k]
        st[int(k)] = {'c': Vector(pts.mean(0)), 'mn': Vector(pts.min(0)), 'mx': Vector(pts.max(0)), 'n': len(pts)}
    return face_isl, st

# ---------------- robots (guide §3) ----------------
# Lines measured on the normalized (1.0 m) Meshy chibi robot: legs split below the crotch, arms outside the torso.
ROBOT = dict(foot=0.07, knee=0.17, crotch=0.27, waist=0.35, chest=0.45, neck=0.615, arm_x=0.205,
             hand=0.27, elbow=0.38, shoulder=0.46)


def robot_part(p, L=ROBOT):
    x, z = p.x, p.z
    side = 'L' if x > 0 else 'R'          # robot faces -Y, so its left hand is +X
    if z >= L['neck']:
        return 'Head_Assembly'
    if abs(x) > L['arm_x'] and L['hand'] - 0.12 < z < L['neck']:
        if z < L['hand']:
            return f'Hand_{side}'
        if z < L['elbow']:
            return f'Forearm_{side}'
        if z < L['shoulder']:
            return f'UpperArm_{side}'
        return f'Shoulder_{side}'
    if z < L['crotch']:
        if z < L['foot']:
            return f'Foot_{side}'
        if z < L['knee']:
            return f'Calf_{side}'
        return f'Thigh_{side}'
    if z < L['waist']:
        return 'Pelvis'
    return 'Torso_Chest'


def _ring_centre(objs, z, band=0.02):
    import numpy as np
    pts = np.concatenate([_co(o) for o in objs])
    near = pts[np.abs(pts[:, 2] - z) < band]
    return Vector((near if len(near) else pts).mean(0))


def _centroid(o):
    return Vector(_co(o).mean(0))


def robot_lines(src):
    """Per-robot neck: the narrowest horizontal slice between chest and helmet (robots differ in proportions)."""
    import numpy as np
    co = _co(src)
    best = None
    for z in np.arange(0.54, 0.70, 0.005):
        sl = co[(co[:, 2] >= z) & (co[:, 2] < z + 0.01) & (np.abs(co[:, 0]) < 0.2)]
        if len(sl) < 20:
            continue
        w = sl[:, 0].max() - sl[:, 0].min()
        if best is None or w < best[0]:
            best = (w, z + 0.005)
    L = dict(ROBOT)
    if best:
        L['neck'] = float(best[1])
    return L


# Bone_Head pivot moved back onto the neck ring's axis (armature y, m) where the ring sits off the spine line: Green_Gear's
# ring is a circle r 5.09 cm round (0, 0.045) (fitted, 0.5 mm), so look / nod swung its top round a point 4.5 cm in front
# (owner 2026-10-18, "rumbai" under the helmet; LBS stretch of the ring's 15 mm Head <- Chest band p99 nod 2.38 -> 1.58,
# error 3.17 -> 2.04, look 3.35 -> 2.39; 0.023 first, the guessed axis of SH_NECK_W, gave 1.95 / 2.54 / 2.67). Only the
# pivot's y moves - its height made no difference (3.39 -> 3.38 at z .600 -> .615) - and the bone stays upright, so the
# clips' rotations keep their axes. The rest of the stretch hides under NECK_GAITER
HEAD_PIVOT_Y = {'Green_Gear': 0.045}


def rig_robot(src, tag, cname, L=None):
    # Meshy robots are one fused surface, so parts are cut per face; the neck line is measured per robot
    # (a fixed line cut collar plates into the head on some variants, so they swung with Bone_Head)
    L = L or robot_lines(src)
    parts = split(src, lambda p: robot_part(p, L), prefix="GEO_")
    for n, o in parts.items():
        o.name = o.data.name = f"GEO_{n}_{tag}"
    P = lambda n: parts.get(n)
    J = {}
    for s, sx in (('L', 1), ('R', -1)):
        arm = [o for o in (P(f'Shoulder_{s}'), P(f'UpperArm_{s}'), P(f'Forearm_{s}'), P(f'Hand_{s}')) if o]
        J[f'shoulder_{s}'] = _ring_centre([P(f'UpperArm_{s}') or arm[0]], L['shoulder'])
        J[f'elbow_{s}'] = _ring_centre([P(f'Forearm_{s}') or arm[0]], L['elbow'])
        J[f'wrist_{s}'] = _ring_centre([P(f'Hand_{s}') or arm[0]], L['hand'])
        J[f'hand_end_{s}'] = J[f'wrist_{s}'] + Vector((0.01 * sx, 0, -0.08))
        leg = [o for o in (P(f'Thigh_{s}'), P(f'Calf_{s}'), P(f'Foot_{s}')) if o]
        J[f'hip_{s}'] = _ring_centre([P(f'Thigh_{s}') or leg[0]], L['crotch'])
        J[f'knee_{s}'] = _ring_centre([P(f'Calf_{s}') or leg[0]], L['knee'])
        J[f'ankle_{s}'] = _ring_centre([P(f'Foot_{s}') or leg[0]], L['foot'])
        J[f'toe_{s}'] = J[f'ankle_{s}'] + Vector((0, -0.1, -0.04))
    c = lambda z: Vector((0, 0, z))
    bones = [
        ('Bone_Root', c(0), c(0.08), None),
        ('Bone_Hips', c(L['crotch']), c(L['waist']), 'Bone_Root'),
        ('Bone_Spine', c(L['waist']), c(L['chest']), 'Bone_Hips'),
        ('Bone_Chest', c(L['chest']), c(L['neck'] - 0.03), 'Bone_Spine'),
        ('Bone_Neck', c(L['neck'] - 0.03), c(L['neck']), 'Bone_Chest'),
        ('Bone_Head', c(L['neck']) + Vector((0, HEAD_PIVOT_Y.get(tag, 0), 0)), c(0.9) + Vector((0, HEAD_PIVOT_Y.get(tag, 0), 0)), 'Bone_Neck'),
    ]
    for s in 'LR':
        bones += [
            # roll pi: +X local bends the elbow forward and -X bends the knee backward, matching the guide's ranges
            (f'Bone_UpperArm_{s}', J[f'shoulder_{s}'], J[f'elbow_{s}'], 'Bone_Chest', math.pi),
            (f'Bone_Forearm_{s}', J[f'elbow_{s}'], J[f'wrist_{s}'], f'Bone_UpperArm_{s}', math.pi),
            (f'Bone_Hand_{s}', J[f'wrist_{s}'], J[f'hand_end_{s}'], f'Bone_Forearm_{s}', math.pi),
            (f'Bone_Thigh_{s}', J[f'hip_{s}'], J[f'knee_{s}'], 'Bone_Hips', math.pi),
            (f'Bone_Calf_{s}', J[f'knee_{s}'], J[f'ankle_{s}'], f'Bone_Thigh_{s}', math.pi),
            (f'Bone_Foot_{s}', J[f'ankle_{s}'], J[f'toe_{s}'], f'Bone_Calf_{s}'),
        ]
    arm = make_armature(f"TPL_Robot_{tag}", bones, cname)
    owner = {'Head_Assembly': ('Bone_Head', c(L['neck'])), 'Torso_Chest': ('Bone_Chest', c(L['chest'])), 'Pelvis': ('Bone_Hips', c(L['crotch']))}
    for s in 'LR':
        owner.update({
            f'Shoulder_{s}': (f'Bone_UpperArm_{s}', J[f'shoulder_{s}']), f'UpperArm_{s}': (f'Bone_UpperArm_{s}', J[f'shoulder_{s}']),
            f'Forearm_{s}': (f'Bone_Forearm_{s}', J[f'elbow_{s}']), f'Hand_{s}': (f'Bone_Hand_{s}', J[f'wrist_{s}']),
            f'Thigh_{s}': (f'Bone_Thigh_{s}', J[f'hip_{s}']), f'Calf_{s}': (f'Bone_Calf_{s}', J[f'knee_{s}']),
            f'Foot_{s}': (f'Bone_Foot_{s}', J[f'ankle_{s}']),
        })
    for n, o in parts.items():
        bone, pivot = owner[n]
        set_origin(o, pivot)
        solidify(o)
        parent_to_bone(o, arm, bone)
    for s in 'LR':
        limit_rot(arm, f'Bone_Forearm_{s}', x=(0, 120))    # elbow (guide table)
        limit_rot(arm, f'Bone_Calf_{s}', x=(-110, 0))      # knee
    return arm, parts


ROBOT_FILES = {
    'Green_Chart': 'Green_C', 'Cyan_Code': 'Cyan_Co', 'Orange_Database': 'Orange_', 'Gold_Team': 'Gold_Te',
    'Purple_Card': 'Purple_', 'Green_Gear': 'Green_G', 'Red_Shield': 'Red_Shi', 'Pink_Headset': 'Pink_He',
}
# a robot whose statue the owner replaced (2026-10-18: Gold with a modelled round back of head, ears and back)
ROBOT_GLB = {'Gold_Team': 'gold fix.glb'}


def robot_glb(tag):
    """path of tag's statue in agen/"""
    import glob
    if tag in ROBOT_GLB:
        return os.path.join(BASE, 'agen', ROBOT_GLB[tag])
    return glob.glob(os.path.join(BASE, 'agen', f"*_{ROBOT_FILES[tag]}*.glb"))[0]


def bend_test(arm):
    pb = arm.pose.bones
    tip = lambda n: (bpy.context.view_layer.update(), arm.matrix_world @ pb[n].tail)[1]
    out = {}
    for bone, probe, ang, want in (('Bone_Forearm_L', 'Bone_Hand_L', 60, 'fwd'), ('Bone_Calf_L', 'Bone_Foot_L', -60, 'back')):
        pb[bone].rotation_mode = 'XYZ'
        y0 = tip(probe).y
        pb[bone].rotation_euler.x = math.radians(ang)
        y1 = tip(probe).y
        pb[bone].rotation_euler.x = 0
        ok = (y1 < y0) if want == 'fwd' else (y1 > y0)
        out[bone] = 'OK' if ok else 'WRONG'
    bpy.context.view_layer.update()
    return out


def build_robot(tag, index):
    path = robot_glb(tag)
    for o in [o for o in bpy.data.objects if o.name.endswith(tag) and (o.name.startswith('GEO_') or o.name.startswith('TPL_') or o.name.startswith('SRC_'))]:
        bpy.data.objects.remove(o)
    src = prep(os.path.relpath(path, BASE), f"SRC_Robot_{tag}", f"Robot_{tag}", height=1.0, cname="Robots")
    arm, parts = rig_robot(src, tag, "Robots")
    for b in arm.pose.bones:                           # every pose / clip writes rotation_euler (place_robots set it)
        b.rotation_mode = 'XYZ'
    arm.location = (index * 1.1 - 3.85, -16, 0)        # template row, outside the room
    print(tag, len(parts), "parts", bend_test(arm))
    return arm


# ---------------- furniture (guide §4, constraint table §5) ----------------
# Every hinge/slide bone is oriented so the axis NAMED in the guide is the real motion axis in Blender:
# horizontal bones with roll 0 have local Z pointing up, so "Limit Rotation Z lokal" is a true vertical hinge.
# All rigs are built with the source mesh at the world origin; the armature is then moved as one unit.
def _at_origin(ob):
    ob.location = (0, 0, 0)
    bpy.context.view_layer.update()
    return ob


def _finish(arm, parts, owner, cname, loc):
    for n, o in parts.items():
        bone, pivot = owner[n]
        set_origin(o, pivot)
        solidify(o)
        parent_to_bone(o, arm, bone)
    arm.location = loc
    return arm


def _bone_dir(head, direction, length=0.25):
    return Vector(head), Vector(head) + Vector(direction).normalized() * length


H = lambda head, d, l=0.2: (Vector(head), Vector(head) + Vector(d).normalized() * l)   # head, tail


def axes(arm, bone):
    """World directions of a bone's local X/Y/Z (rest) — used to prove the guide's axis is the motion axis."""
    m = (arm.matrix_world @ arm.data.bones[bone].matrix_local).to_3x3()
    r = lambda v: tuple(round(c, 2) for c in v.normalized())
    return {'X': r(m.col[0]), 'Y': r(m.col[1]), 'Z': r(m.col[2])}


def rig_workstation(loc=(0, 0, 0), cname="Furniture", name="TPL_Workstation"):
    src = _at_origin(bpy.data.objects['SRC_Workstation'])
    def cls(p):
        if p.y < -0.02 and abs(p.x) < 0.37:
            return 'Chair_Integrated'                              # guide: one chair part
        if p.y > 0.35 and abs(p.x) < 0.7 and p.z > 0.86:
            return 'Screen'
        if p.y > 0.5 and abs(p.x) < 0.7 and 0.765 < p.z <= 0.86:
            return 'Monitor_Arm'
        return 'Desk_Main'
    parts = split(src, cls, prefix="GEO_")
    for n, o in parts.items():
        o.name = o.data.name = f"GEO_{n}_WS"
    cy = _centroid(parts['Chair_Integrated']).y
    sy = _centroid(parts['Screen']).y
    bones = [
        ('Bone_Desk_Root', (0, 0, 0), (0, 0, 0.3), None),
        ('Bone_Monitor_Arm', *H((0, sy, 0.765), (0, -1, 0)), 'Bone_Desk_Root'),
        ('Bone_Monitor_Screen', *H((0, sy, 0.86), (0, -1, 0)), 'Bone_Monitor_Arm'),     # X = tilt, Z = pan
        ('Bone_Chair_Arm', *H((0, cy, 0.02), (0, 1, 0)), 'Bone_Desk_Root'),
        ('Bone_Chair_Seat', *H((0, cy, 0.45), (0, 1, 0)), 'Bone_Chair_Arm'),             # Z = swivel, Y = toward desk
    ]
    arm = make_armature(name, bones, cname)
    owner = {'Desk_Main': ('Bone_Desk_Root', (0, 0, 0)), 'Monitor_Arm': ('Bone_Monitor_Arm', (0, sy, 0.765)),
             'Screen': ('Bone_Monitor_Screen', (0, sy, 0.86)), 'Chair_Integrated': ('Bone_Chair_Seat', (0, cy, 0.45))}
    limit_rot(arm, 'Bone_Monitor_Screen', x=(-15, 25), z=(-45, 45), y=(0, 0))   # guide §4A
    limit_rot(arm, 'Bone_Chair_Seat', free=('z',))                              # Z lokal: putar 360°
    limit_loc(arm, 'Bone_Chair_Seat', y=(0, 0.3))                               # geser ke meja maks 0,3 m
    return _finish(arm, parts, owner, cname, loc), cy


def rig_conference(loc=(0, 0, 0), cname="Furniture"):
    src = _at_origin(bpy.data.objects['SRC_Conference'])
    fi, st = islands(src)
    total = sum(s['n'] for s in st.values())
    chair_isl = {k for k, s in st.items() if s['n'] > 0.03 * total and (abs(s['c'].y) > 0.9 or abs(s['c'].x) > 1.3)}
    centres = [Vector((st[k]['c'].x, st[k]['c'].y, 0)) for k in chair_isl] + [Vector((1.5, -0.08, 0))]   # 8th chair is fused to the top
    centres.sort(key=lambda c: round(math.atan2(c.y, c.x), 2))
    names = []
    for p, k in zip(face_centres(src), fi.tolist()):
        x, y, z = p
        if k in chair_isl or x > 1.38 or (x > 1.10 and not (0.68 < z < 0.80)):
            i = min(range(8), key=lambda j: (x - centres[j].x) ** 2 + (y - centres[j].y) ** 2)
            names.append(f"Chair_Seat_{i + 1:02d}" if z >= 0.4 else f"Chair_Base_{i + 1:02d}")
        else:
            names.append('Table')
    parts = split(src, prefix="GEO_", names_by_face=names)
    for n, o in parts.items():
        o.name = o.data.name = f"GEO_{n}_Conf"
    bones = [('Bone_Table_Base', (0, 0, 0), (0, 0, 0.4), None)]
    owner = {'Table': ('Bone_Table_Base', (0, 0, 0))}
    for i, c in enumerate(centres, 1):
        inward = (Vector((0, 0, 0)) - c).normalized()
        bones.append((f'Bone_Chair_Base_{i:02d}', *H((c.x, c.y, 0), inward), 'Bone_Table_Base'))
        bones.append((f'Bone_Chair_Seat_{i:02d}', *H((c.x, c.y, 0.4), inward), f'Bone_Chair_Base_{i:02d}'))
        owner[f'Chair_Base_{i:02d}'] = (f'Bone_Chair_Base_{i:02d}', (c.x, c.y, 0))
        owner[f'Chair_Seat_{i:02d}'] = (f'Bone_Chair_Seat_{i:02d}', (c.x, c.y, 0.4))
    arm = make_armature("RIG_Conference_Table", bones, cname)
    for i in range(1, 9):
        limit_loc(arm, f'Bone_Chair_Base_{i:02d}', z=(0, 0), free=('x', 'y'))   # §4B: Z lokal dikunci, X/Y bebas
        limit_rot(arm, f'Bone_Chair_Seat_{i:02d}', free=('z',))                 # §4B: hanya putar Z lokal
    return _finish(arm, {k: v for k, v in parts.items() if k in owner}, owner, cname, loc)


def rig_storage(loc=(0, 0, 0), cname="Furniture"):
    src = _at_origin(bpy.data.objects['SRC_Storage'])
    wheels = [(-0.66, -0.2), (0.66, -0.2), (-0.66, 0.2), (0.66, 0.2)]
    def cls(p):
        if p.z < 0.07:
            i = min(range(4), key=lambda j: (p.x - wheels[j][0]) ** 2 + (p.y - wheels[j][1]) ** 2)
            return f"Wheel_{i + 1:02d}"
        if p.y < 0.12 and 0.15 < p.z < 0.39:
            if -0.62 < p.x < -0.32:
                return 'Drawer_01'
            if -0.31 < p.x < -0.02:
                return 'Drawer_02'
            if 0.01 < p.x < 0.64:
                return 'Drawer_03'                                   # big bottom-right front
        if p.y < 0.0 and -0.69 < p.x < -0.47 and 0.66 < p.z < 1.36:
            return 'Door_Slider'                                     # tall side panel "NEXUS SYSTEMS"
        return 'Storage_Body'
    parts = split(src, cls, prefix="GEO_")
    for n, o in parts.items():
        o.name = o.data.name = f"GEO_{n}_Storage"
    bones = [('Bone_Storage_Root', (0, 0, 0), (0, 0, 0.4), None)]
    owner = {'Storage_Body': ('Bone_Storage_Root', (0, 0, 0))}
    for n in sorted(parts):
        if n == 'Storage_Body':
            continue
        c = _centroid(parts[n])
        if n.startswith('Wheel'):
            h, t = H((c.x, c.y, c.z), (1, 0, 0), 0.06)              # axle along X
        elif n.startswith('Drawer'):
            h, t = H((c.x, c.y, c.z), (0, -1, 0))                   # local Y = rel laci, menarik ke depan
        else:
            h, t = H((c.x, c.y, c.z), (1, 0, 0))                    # local Y = rel pintu geser (horizontal)
        bones.append((f'Bone_{n}', tuple(h), tuple(t), 'Bone_Storage_Root'))
        owner[n] = (f'Bone_{n}', tuple(h))
    arm = make_armature("RIG_Mobile_Storage", bones, cname)
    for n in parts:
        if n.startswith('Drawer'):
            limit_loc(arm, f'Bone_{n}', y=(0, 0.35))                # §4C: Y 0..0,35 m, X/Z dikunci
            limit_rot(arm, f'Bone_{n}')                             # semua rotasi dikunci
        elif n == 'Door_Slider':
            limit_loc(arm, f'Bone_{n}', y=(0, 0.4))                 # §4C: 0..0,4 m sejajar rel
    return _finish(arm, parts, owner, cname, loc)


def rig_safe(loc=(0, 0, 0), cname="Furniture"):
    src = _at_origin(bpy.data.objects['SRC_Safe'])
    def cls(p):
        if p.y < -0.295 and (p.x + 0.012) ** 2 + (p.z - 0.55) ** 2 < 0.135 ** 2:
            return 'Lock_Dial'
        if p.y < -0.255 and -0.36 < p.x < 0.38 and 0.08 < p.z < 0.94:
            return 'Door'
        return 'Safe_Body'
    parts = split(src, cls, prefix="GEO_")
    for n, o in parts.items():
        o.name = o.data.name = f"GEO_{n}_Safe"
    hinge = (0.40, -0.28, 0.1)
    dial = (-0.012, -0.32, 0.55)
    bones = [
        ('Bone_Safe_Base', (0, 0, 0), (0, 0, 0.4), None),
        ('Bone_Door_Hinge', *H(hinge, (-1, 0, 0), 0.3), 'Bone_Safe_Base'),          # on the hinge line; Z = hinge axis
        ('Bone_Lock_Dial', *H(dial, (0, -1, 0), 0.08), 'Bone_Door_Hinge'),          # Y = tegak lurus muka pintu
        ('Bone_Lock_Bolts', *H((-0.30, -0.29, 0.52), (-1, 0, 0), 0.08), 'Bone_Door_Hinge'),   # Y = arah pasak
    ]
    arm = make_armature("RIG_Security_Safe", bones, cname)
    limit_rot(arm, 'Bone_Door_Hinge', z=(0, 115))      # §5: Pintu Brankas Z lokal 0..115°
    limit_rot(arm, 'Bone_Lock_Dial', y=(0, 90))        # §5: Tuas Kunci Y lokal 0..90°
    limit_loc(arm, 'Bone_Lock_Bolts', y=(0, 0.04))     # §4D: 0..0,04 m horizontal
    owner = {'Safe_Body': ('Bone_Safe_Base', (0, 0, 0)), 'Door': ('Bone_Door_Hinge', hinge), 'Lock_Dial': ('Bone_Lock_Dial', dial)}
    return _finish(arm, parts, owner, cname, loc)


def rig_turnstile(loc=(0, 0, 0), cname="Furniture"):
    src = _at_origin(bpy.data.objects['SRC_Turnstile'])
    def cls(p):
        if -0.45 < p.x < 0.38 and abs(p.y) < 0.07 and p.z > 0.2:
            return 'Flap_Wing_L' if p.x < -0.035 else 'Flap_Wing_R'
        return 'Turnstile_Housing'
    parts = split(src, cls, prefix="GEO_")
    for n, o in parts.items():
        o.name = o.data.name = f"GEO_{n}_Turnstile"
    bones = [
        ('Bone_Turnstile_Housing', (0, 0, 0), (0, 0, 0.4), None),
        ('Bone_Flap_Wing_L', *H((-0.45, 0, 0.24), (1, 0, 0), 0.3), 'Bone_Turnstile_Housing'),
        # mirrored wing: roll pi flips local Z downward so the same 0..90° range folds it into its own pillar
        ('Bone_Flap_Wing_R', *H((0.38, 0, 0.24), (-1, 0, 0), 0.3), 'Bone_Turnstile_Housing', math.pi),
    ]
    arm = make_armature("RIG_Security_Turnstile", bones, cname)
    limit_rot(arm, 'Bone_Flap_Wing_L', z=(0, 90))      # §5: Flap Turnstile Z lokal 0..90°
    limit_rot(arm, 'Bone_Flap_Wing_R', z=(0, 90))
    owner = {'Turnstile_Housing': ('Bone_Turnstile_Housing', (0, 0, 0)), 'Flap_Wing_L': ('Bone_Flap_Wing_L', (-0.45, 0, 0.24)),
             'Flap_Wing_R': ('Bone_Flap_Wing_R', (0.38, 0, 0.24))}
    return _finish(arm, parts, owner, cname, loc)


def rig_board(src_name, rig_name, loc=(0, 0, 0), rot_z=0, cname="Furniture"):
    """Nexus boards are wall panels with no stand in the asset: Base/Pillar bones exist (guide) but carry no mesh."""
    src = _at_origin(bpy.data.objects[src_name])
    src.name = src.data.name = f"GEO_Panel_{rig_name}"
    mn, mx = bbox(src)
    yc = (mn.y + mx.y) / 2
    hinge = (0, yc, mn.z)
    bones = [
        ('Bone_Board_Base', (0, yc, 0), (0, yc, 0.2), None),
        ('Bone_Pillar_Telescopic', *H((0, yc, 0.2), (0, -1, 0)), 'Bone_Board_Base'),   # Z = vertical lift
        # points to the back so local X = +X world: X -15° tips the top back (layar mendongak), as §4F-H says
        ('Bone_Panel_Tilt', *H(hinge, (0, 1, 0)), 'Bone_Pillar_Telescopic'),
    ]
    arm = make_armature(f"RIG_{rig_name}", bones, cname)
    limit_loc(arm, 'Bone_Pillar_Telescopic', z=(0, 0.35))   # §5: Tiang Layar Nexus Z lokal 0..0,35 m
    limit_rot(arm, 'Bone_Panel_Tilt', x=(-15, 0))           # §5: Kemiringan Layar X lokal -15..0°
    _finish(arm, {'p': src}, {'p': ('Bone_Panel_Tilt', hinge)}, cname, loc)
    arm.rotation_euler.z = rot_z
    return arm


def rig_room(cname="Environment", k=0.75):
    """k = room scale relative to the 18 m layout the split lines were measured on.
    §4I: each explode bone moves along its LOCAL Z — vertical bones have local Z horizontal (roll picks which way)."""
    src = _at_origin(bpy.data.objects['SRC_Room'])
    def cls(p):
        x, y, z = p.x / k, p.y / k, p.z / k
        if z < 0.22:
            return 'Floor'
        if x < -8.6:
            return 'Wall_Left'
        if (abs(y - 0.9) < 0.4 and x < 2.2) or y > 5.9 or x > 8.6:
            return 'Wall_Back'
        return 'Partitions'
    parts = split(src, cls, prefix="GEO_")
    for n, o in parts.items():
        o.name = o.data.name = f"GEO_{n}_Room"
    K = lambda *v: tuple(c * k for c in v)
    bones = [
        ('Bone_Environment_Master', K(0, 0, 0), K(0, 0, 0.5), None),
        ('Bone_Explode_Ceiling', *H(K(0, 0, 2.65), (0, -1, 0), 0.4), 'Bone_Environment_Master'),       # Z up
        ('Bone_Explode_Wall_Back', K(0, 1, 0.2), K(0, 1, 0.6), 'Bone_Environment_Master'),           # vertical, roll 0: Z = -Y (toward front)
        ('Bone_Explode_Wall_Left', K(-9, 0, 0.2), K(-9, 0, 0.6), 'Bone_Environment_Master', math.pi / 2),    # Z = +X: -2 m moves it out (-X)
        ('Bone_Explode_Partitions', *H(K(2.4, 0, 0.2), (0, -1, 0), 0.4), 'Bone_Environment_Master'),  # Z up
    ]
    arm = make_armature("RIG_Room", bones, cname)
    limit_loc(arm, 'Bone_Explode_Ceiling', z=(0, 3.0))       # plafon naik +3 m
    limit_loc(arm, 'Bone_Explode_Wall_Back', z=(-2.0, 0))    # dinding belakang mundur -2 m
    limit_loc(arm, 'Bone_Explode_Wall_Left', z=(-2.0, 0))    # dinding kiri menjauh -2 m
    limit_loc(arm, 'Bone_Explode_Partitions', z=(0, 2.7))    # partisi kaca terangkat
    owner = {'Floor': ('Bone_Environment_Master', K(0, 0, 0)), 'Wall_Back': ('Bone_Explode_Wall_Back', K(0, 1, 0.2)),
             'Wall_Left': ('Bone_Explode_Wall_Left', K(-9, 0, 0.2)), 'Partitions': ('Bone_Explode_Partitions', K(2.4, 0, 0.2))}
    return _finish(arm, parts, owner, cname, (0, 0, 0))


# ---------------- robot stations (layout = owner's SAMS reference image) ----------------
HIP = 0.27   # robot hip line above its feet (rig crotch line)


def floor_z(x, y):
    """Height of the visible floor surface at (x, y). The room's floor is a slab ~0.12 m thick, so z=0 is
    INSIDE it — anything placed at z=0 sinks (feet through the floor)."""
    fl = bpy.data.objects['GEO_Floor_Room']
    inv = fl.matrix_world.inverted()
    ok, loc, n, i = fl.ray_cast(inv @ Vector((x, y, 5)), (inv.to_3x3() @ Vector((0, 0, -1))).normalized())
    return (fl.matrix_world @ loc).z if ok else 0.0


def glass_partitions():
    """Meshy baked the glass opaque (no alpha in the texture): give the pale panes and the dark window panes a
    see-through copy of the room material. Frames stay opaque; the texture is untouched."""
    import numpy as np
    part = bpy.data.objects['GEO_Partitions_Room']
    me = part.data
    base = me.materials[0]
    bsdf = next(n for n in base.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    img = next(l.from_node.image for l in base.node_tree.links
               if l.to_node == bsdf and l.to_socket.identifier == 'Base Color' and l.from_node.type == 'TEX_IMAGE')
    W, Hh = img.size
    px = np.empty(W * Hh * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(Hh, W, 4)
    uv = np.empty(len(me.loops) * 2, dtype=np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    ls = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('loop_total', lt)
    cu = np.array([uv[s:s + t].mean(0) for s, t in zip(ls, lt)])
    lum = px[np.clip((cu[:, 1] * Hh).astype(int), 0, Hh - 1), np.clip((cu[:, 0] * W).astype(int), 0, W - 1), :3].mean(1)
    fc = face_centres(part)
    glass = ((lum >= 0.62) & (fc[:, 2] > 0.3) & (fc[:, 2] < 1.85)) | ((lum < 0.3) & (fc[:, 2] > 1.25) & (fc[:, 2] < 1.9) & (fc[:, 0] > 1.6))
    gm = bpy.data.materials.get('M_Room_Glass') or base.copy()
    gm.name = 'M_Room_Glass'
    next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Alpha'].default_value = 0.3
    if hasattr(gm, 'surface_render_method'):
        gm.surface_render_method = 'BLENDED'
    gm.use_backface_culling = False
    if 'M_Room_Glass' not in [m.name for m in me.materials]:
        me.materials.append(gm)
    gi = [m.name for m in me.materials].index('M_Room_Glass')
    mi = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get('material_index', mi)
    mi[glass] = gi
    me.polygons.foreach_set('material_index', mi)
    me.update()
    return int(glass.sum())


def cushion(seat_obj, near_xy, r=0.3):
    """Top of a chair cushion: centre (x, y) and height of the upward-facing faces near the chair."""
    import numpy as np
    me = seat_obj.data
    n = len(me.polygons)
    fn = np.empty(n * 3); me.polygons.foreach_get('normal', fn)
    wn = fn.reshape(-1, 3) @ np.array(seat_obj.matrix_world)[:3, :3].T
    fc = face_centres(seat_obj)
    ar = np.empty(n); me.polygons.foreach_get('area', ar)
    d = np.hypot(fc[:, 0] - near_xy[0], fc[:, 1] - near_xy[1])
    sel = (d < r) & (wn[:, 2] > 0.85) & (fc[:, 2] > 0.3) & (fc[:, 2] < 0.58)   # armrest tops sit ~0.65 m
    zs, w = fc[sel, 2], ar[sel]
    h, e = np.histogram(zs, bins=30, weights=w)
    z = float(e[h.argmax()] + (e[1] - e[0]) / 2)
    band = sel & (np.abs(fc[:, 2] - z) < 0.03)
    xy = (fc[band, :2] * ar[band, None]).sum(0) / ar[band].sum()
    return float(xy[0]), float(xy[1]), z


def _sit_pose(arm):
    pb = arm.pose.bones
    for s in 'LR':
        pb[f'Bone_Thigh_{s}'].rotation_euler.x = math.radians(90)     # hips fold forward (bend_test convention)
        pb[f'Bone_Calf_{s}'].rotation_euler.x = math.radians(-90)     # knees fold back, inside the guide's -110..0
        pb[f'Bone_UpperArm_{s}'].rotation_euler.x = math.radians(35)
        pb[f'Bone_Forearm_{s}'].rotation_euler.x = math.radians(55)


def place_robots():
    """8 robots, one per variant, at the stations of the reference image. Seated robots sit on the cushion."""
    bpy.context.view_layer.update()
    face = lambda frm, to: math.atan2(to[0] - frm[0], -(to[1] - frm[1]))
    ws = bpy.data.objects['TPL_Workstation']
    conf = bpy.data.objects['RIG_Conference_Table']
    safe = bpy.data.objects['RIG_Security_Safe']
    gate = bpy.data.objects['RIG_Security_Turnstile']
    def seated(seat_obj, near, facing):
        cx, cy, cz = cushion(seat_obj, near)
        back = Vector((math.sin(facing), -math.cos(facing), 0))      # robot front (-Y local) in world
        p = Vector((cx, cy, 0)) - back * 0.04                         # a little toward the backrest
        return (p.x, p.y, cz - HIP + 0.02), facing
    desk_chair = ws.matrix_world @ Vector((0, -0.388, 0))
    desk_face = ws.rotation_euler.z + math.pi
    def council(i):
        w = conf.matrix_world @ conf.pose.bones[f'Bone_Chair_Seat_{i:02d}'].head
        f = face((w.x, w.y), (conf.location.x, conf.location.y))
        return seated(bpy.data.objects[f'GEO_Chair_Seat_{i:02d}_Conf'], (w.x, w.y), f)
    gx, gy = gate.location.x, gate.location.y
    kanban = bpy.data.objects['RIG_Nexus_Flow_Board'].location
    board = bpy.data.objects['RIG_Nexus_Review_Board'].location
    stations = {
        # positions read off the reference image (SAMS slide): room corner = back-left
        # whiteboard spot: left wall, front half of the work room (no whiteboard asset exists)
        'Gold_Team': ('Whiteboard', ((-5.75, -3.4, 0), math.radians(-90)), False),
        'Orange_Database': ('Vault', ((safe.location.x + 1.0, safe.location.y - 0.7, 0),
                                      face((safe.location.x + 1.0, safe.location.y - 0.7), (safe.location.x, safe.location.y))), False),
        'Green_Chart': ('Design Board', ((board.x + 0.55, -0.95, 0), face((board.x + 0.55, -0.95), (board.x, board.y))), False),
        # kanban stands on the work room's right side, facing into the room
        'Purple_Card': ('Kanban Wall', ((kanban.x - 1.0, kanban.y - 0.35, 0), face((kanban.x - 1.0, kanban.y - 0.35), (kanban.x, kanban.y))), False),
        'Cyan_Code': ('Desk 01', seated(bpy.data.objects['GEO_Chair_Integrated_WS'], (desk_chair.x, desk_chair.y), desk_face), True),
        'Red_Shield': ('Security Gate', ((gx - 0.95, gy - 0.3, 0), face((gx - 0.95, gy - 0.3), (gx, gy))), False),
        'Green_Gear': ('Council Table', council(8), True),
        'Pink_Headset': ('Council Table', council(6), True),
    }
    for tag, (station, (loc, rot), sit) in stations.items():
        a = bpy.data.objects[f'TPL_Robot_{tag}']
        a.location = loc if sit else (loc[0], loc[1], floor_z(loc[0], loc[1]))   # standing: feet ON the floor
        a.rotation_euler = (0, 0, rot)
        a['station'], a['sit'] = station, sit
        for b in a.pose.bones:
            b.rotation_mode = 'XYZ'; b.rotation_euler = (0, 0, 0); b.location = (0, 0, 0)
        if sit:
            _sit_pose(a)
    bpy.context.view_layer.update()
    return stations


# ---------------- furniture clean-up (owner-approved 2026-10-16: furniture only, robots untouched) ----------------
def fix_winding(ob):
    """Guide §2B (normals facing out) done from the file's own truth: flip exactly the faces whose winding
    disagrees with the normals stored in the asset. (Blender's Recalculate Outside guesses per mesh island and
    got whole shards of these non-manifold AI meshes backwards — dark triangles.)"""
    import numpy as np
    me = ob.data
    n = len(me.polygons)
    fn = np.empty(n * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    cn = np.empty(len(me.loops) * 3); me.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
    ls = np.empty(n, dtype=np.int64); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(n, dtype=np.int64); me.polygons.foreach_get('loop_total', lt)
    avg = np.add.reduceat(cn, ls) / lt[:, None]
    bad = (fn * avg).sum(1) < 0
    if bad.any():
        me.polygons.foreach_set('select', bad)
        for o in bpy.context.selected_objects:
            o.select_set(False)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_mode(type='FACE')
        bpy.ops.mesh.flip_normals(only_clnors=False)
        bpy.ops.mesh.select_all(action='DESELECT')
        bpy.ops.object.mode_set(mode='OBJECT')
    return int(bad.sum())


def orient_outward(ob):
    """Make the part's faces point OUT (signed-volume test), so the guide's Solidify offset -1 really builds the
    shell inside. Several Meshy furniture meshes come wound inside-out, which put the shell in front of the
    surface (crystal-like shards)."""
    import numpy as np
    me = ob.data
    n = len(me.polygons)
    fn = np.empty(n * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    fc = np.empty(n * 3); me.polygons.foreach_get('center', fc); fc = fc.reshape(-1, 3)
    ar = np.empty(n); me.polygons.foreach_get('area', ar)
    c = (fc * ar[:, None]).sum(0) / ar.sum()
    vol = float((((fc - c) * fn).sum(1) * ar).sum())
    if vol < 0:
        for o in bpy.context.selected_objects:
            o.select_set(False)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.flip_normals(only_clnors=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    return vol >= 0


def clean_normals(ob, iters=15, factor=0.6, angle=32):
    """Even out the AI mesh's dents in the SHADING only — vertices don't move. A welded, smoothed copy supplies
    the normals (welding first: Meshy splits verts at every UV seam, and an unwelded copy tears apart)."""
    import bmesh
    me2 = ob.data.copy()
    bm = bmesh.new(); bm.from_mesh(me2)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for _ in range(iters):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=factor, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me2); bm.free()
    tmp = bpy.data.objects.new(ob.name + '_NSRC', me2)
    bpy.context.scene.collection.objects.link(tmp)
    tmp.matrix_world = ob.matrix_world.copy()
    with bpy.context.temp_override(object=tmp, active_object=tmp, selected_objects=[tmp], selected_editable_objects=[tmp]):
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    dt = ob.modifiers.new('CleanNormals', 'DATA_TRANSFER')
    dt.object = tmp
    dt.use_loop_data = True
    dt.data_types_loops = {'CUSTOM_NORMAL'}
    dt.loop_mapping = 'POLYINTERP_NEAREST'
    while list(ob.modifiers).index(dt) > 0:
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.object.modifier_move_up(modifier=dt.name)
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
        bpy.ops.object.modifier_apply(modifier=dt.name)
    bpy.data.objects.remove(tmp)
    bpy.data.meshes.remove(me2)


PALETTE = {  # linear RGB. White = the room's wall colour so furniture and room read as one set
    'white': (0.863, 0.875, 0.894),
    'metal': (0.60, 0.615, 0.635),
    'frame': (0.40, 0.41, 0.43),
}


def clean_material(mat, keep_detail=0.25, sat_max=0.10, dark=0.30):
    """Clean copy of a furniture material's textures (originals in furnitur/ stay untouched):
    neutral areas (whites/greys/silver) are pulled to one palette tone with their blotches compressed to
    `keep_detail`; dark details (text, screens, black parts) and coloured parts are left as they are.
    Surfaces get more matte (roughness >= 0.5, metallic x0.4) and the noisy Meshy normal map is unplugged."""
    import numpy as np
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    base_node = next(l.from_node for l in nt.links if l.to_node == bsdf and l.to_socket.identifier == 'Base Color')
    img = base_node.image
    W, H = img.size
    px = np.empty(W * H * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(-1, 4)
    rgb = px[:, :3]
    lum = rgb.mean(1)
    sat = rgb.max(1) - rgb.min(1)
    neutral = (sat < sat_max) & (lum >= dark)
    m = float(np.median(lum[neutral])) if neutral.any() else 0.0
    tone = 'white' if m > 0.70 else 'metal' if m > 0.45 else 'frame'
    target = np.array(PALETTE[tone], dtype=np.float32)
    tlum = target.mean()
    delta = (lum[neutral] - m) * keep_detail
    rgb[neutral] = np.clip(target[None, :] * ((tlum + delta) / tlum)[:, None], 0, 1)
    px[:, :3] = rgb
    new = bpy.data.images.new(img.name.replace('T_', 'C_', 1) + '_clean', W, H, alpha=True, float_buffer=False)
    new.colorspace_settings.name = img.colorspace_settings.name
    new.pixels.foreach_set(px.ravel()); new.pack()
    base_node.image = new
    # metallic/roughness (glTF packing: G = roughness, B = metallic)
    sep = next((l.from_node for l in nt.links if l.to_node == bsdf and l.to_socket.identifier == 'Roughness'), None)
    if sep and sep.type == 'SEPARATE_COLOR':
        mr_node = next(l.from_node for l in nt.links if l.to_node == sep)
        mi = mr_node.image
        mw, mh = mi.size
        q = np.empty(mw * mh * 4, dtype=np.float32); mi.pixels.foreach_get(q); q = q.reshape(-1, 4)
        # the AI baked shard-shaped metallic/roughness islands into flat panels: make neutral areas uniform
        nm = neutral.reshape(H, W)[(np.arange(mh) * H // mh)[:, None], (np.arange(mw) * W // mw)[None, :]].ravel()
        q[nm, 1] = 0.55
        q[nm, 2] = 0.05
        q[~nm, 1] = np.maximum(q[~nm, 1], 0.35)
        mnew = bpy.data.images.new(mi.name.replace('T_', 'C_', 1) + '_clean', mw, mh, alpha=True, float_buffer=False)
        mnew.colorspace_settings.name = 'Non-Color'
        mnew.pixels.foreach_set(q.ravel()); mnew.pack()
        mr_node.image = mnew
    for l in list(nt.links):
        if l.to_node == bsdf and l.to_socket.identifier == 'Normal':
            nt.links.remove(l)
    # the Solidify inner shell must look like the cleaned surface too (a stale copy showed through as chrome)
    old = bpy.data.materials.get(mat.name + '_SolidifyShell')
    shell = mat.copy()
    shell.use_backface_culling = True
    if old:
        old.user_remap(shell)
        bpy.data.materials.remove(old)
    shell.name = mat.name + '_SolidifyShell'
    return tone, round(m, 3), int(neutral.sum()), W


def flatten_planes(ob, tol=0.015, max_tilt=12, min_area=0.004, bin_w=0.004):
    """Make the surfaces that are MEANT to be flat actually flat (AI meshes are wavy everywhere): per local axis
    (+-X, +-Y, +-Z) find the planes that carry real area, then snap every vertex of the faces lying on such a plane
    exactly onto it. Curved and detailed areas (no dominant plane nearby) are left alone. Returns planes found."""
    import numpy as np
    me = ob.data
    n = len(me.polygons)
    fn = np.empty(n * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    fc = np.empty(n * 3); me.polygons.foreach_get('center', fc); fc = fc.reshape(-1, 3)
    ar = np.empty(n); me.polygons.foreach_get('area', ar)
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    ls = np.empty(n, dtype=np.int64); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(n, dtype=np.int64); me.polygons.foreach_get('loop_total', lt)
    lv = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get('vertex_index', lv)
    cos_tilt = math.cos(math.radians(max_tilt))
    target = np.full(co.shape, np.nan)
    planes = 0
    for axis in range(3):
        on_axis = np.abs(fn[:, axis]) >= cos_tilt
        if not on_axis.any():
            continue
        off = fc[on_axis, axis]
        lo, hi = off.min(), off.max()
        nb = max(1, int((hi - lo) / bin_w) + 1)
        hist = np.zeros(nb); idx = ((off - lo) / bin_w).astype(int); np.add.at(hist, idx, ar[on_axis])
        # peaks = local maxima with enough area, merged within tol
        peaks = []
        for b in np.argsort(-hist):
            if hist[b] < min_area:
                break
            p = lo + (b + 0.5) * bin_w
            if all(abs(p - q) > tol for q in peaks):
                peaks.append(p)
        if not peaks:
            continue
        planes += len(peaks)
        peaks = np.array(peaks)
        faces = np.nonzero(on_axis)[0]
        d = np.abs(fc[faces, axis][:, None] - peaks[None, :])
        best = d.argmin(1); ok = d[np.arange(len(faces)), best] <= tol
        for f, pk in zip(faces[ok], peaks[best[ok]]):
            for v in lv[ls[f]:ls[f] + lt[f]]:
                target[v, axis] = pk
    m = ~np.isnan(target)
    co[m] = target[m]
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    return planes, int(m.any(1).sum())


def _mat(name, rgb, rough=0.5, metal=0.0, emit=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Alpha'].default_value = alpha
    b.inputs['Emission Color'].default_value = (*rgb, 1)
    b.inputs['Emission Strength'].default_value = emit
    m.surface_render_method = 'BLENDED' if alpha < 1 else 'DITHERED'
    m.use_backface_culling = False
    return m


def _rrect(u0, u1, v0, v1, r, seg=6):
    """Rounded-rectangle outline (CCW in u,v)."""
    pts = []
    for cu, cv, a0 in ((u1 - r, v0 + r, -90), (u1 - r, v1 - r, 0), (u0 + r, v1 - r, 90), (u0 + r, v0 + r, 180)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cu + r * math.cos(a), cv + r * math.sin(a)))
    return pts


def _prism(bm, outline, y0, y1, xf, front_mat, side_mat=None, inset=None, inset_mat=None):
    """Closed slab from a 2D outline (u, v) between depth y0..y1; xf(u, y, v) -> local Vector.
    With `inset` (an inner outline of the same length) each cap becomes a ring (side_mat) around front_mat."""
    side_mat = front_mat if side_mat is None else side_mat
    caps = []
    for y in (y0, y1):
        P = [bm.verts.new(xf(u, y, v)) for u, v in outline]
        Q = [bm.verts.new(xf(u, y, v)) for u, v in inset] if inset else None
        caps.append(P)
        if Q:
            n = len(P)
            for i in range(n):
                bm.faces.new((P[i], P[(i + 1) % n], Q[(i + 1) % n], Q[i])).material_index = inset_mat
            bm.faces.new(Q).material_index = front_mat
        else:
            bm.faces.new(P).material_index = front_mat
    A, B = caps
    n = len(A)
    for i in range(n):
        bm.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i])).material_index = side_mat


def rebuild_flap(side):
    """Meshy's turnstile flap is a crumpled sheet with jagged shards. Replace it with a clean, exact
    glass panel (accent rim + chevrons), hinge bar with two brackets and a foot rail, laid out like the
    original Meshy render. The old mesh is kept as BACKUP_<name>. Same object, bone parent and modifiers."""
    import bmesh
    ob = bpy.data.objects[f'GEO_Flap_Wing_{side}_Turnstile']
    if 'BACKUP_' + ob.name not in bpy.data.meshes:
        ob.data.name = 'BACKUP_' + ob.name
        ob.data.use_fake_user = True
    hx = -0.85 if side == 'L' else -0.02          # hinge axis x (bone head)
    sx = 1.0 if side == 'L' else -1.0             # u runs from the hinge to the free edge
    py = -3.927                                   # panel mid-plane
    inv = ob.matrix_world.inverted()
    xf = lambda u, y, v: inv @ Vector((hx + sx * u, py + y, v))
    if sx < 0:  # mirrored side: flip outlines so they stay CCW in world
        flip = lambda pts: [(u, v) for u, v in reversed(pts)]
    else:
        flip = lambda pts: pts
    mats = [_mat('M_Turnstile_Glass', (0.30, 0.33, 0.35), rough=0.08, alpha=0.35),
            _mat('M_Turnstile_Accent', (0.55, 0.88, 0.96), rough=0.3, emit=0.6),
            _mat('M_Turnstile_Trim', PALETTE['white'], rough=0.55),
            _mat('M_Turnstile_Dark', (0.04, 0.045, 0.05), rough=0.4, metal=0.3)]
    bm = bmesh.new()
    U0, U1, V0, V1, T = 0.022, 0.405, 0.395, 1.06, 0.008      # panel
    _prism(bm, flip(_rrect(U0, U1, V0, V1, 0.025)), -T, T, xf, 0, 1,
           inset=flip(_rrect(U0 + 0.006, U1 - 0.006, V0 + 0.006, V1 - 0.006, 0.019)), inset_mat=1)
    box = lambda u0, u1, v0, v1: flip([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    _prism(bm, box(-0.010, 0.022, 0.36, 1.07), -0.014, 0.014, xf, 2)          # hinge bar
    for v0, v1 in ((0.41, 0.53), (0.94, 1.05)):                               # hinge brackets
        _prism(bm, box(-0.012, 0.032, v0, v1), -0.018, 0.018, xf, 3)
    _prism(bm, box(-0.010, 0.37, 0.36, 0.395), -0.025, 0.025, xf, 2)          # foot rail
    w, h, t = 0.035, 0.06, 0.012                                              # chevrons >> toward free edge
    for c in (0.255, 0.29):
        chev = [(c, h / 2), (c + t, h / 2), (c + w, 0), (c + t, -h / 2), (c, -h / 2), (c + w - t, 0)]
        _prism(bm, flip([(u, 0.77 + v) for u, v in reversed(chev)]), -T - 0.0015, T + 0.0015, xf, 1)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(ob.name)
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(m)
    ob.data = me
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(30))
    return len(me.polygons)


def _box(bm, x0, x1, y0, y1, z0, z1, xf, mat, bevel=0.0, seg=3):
    """World-aligned box (xf: world Vector -> local), optionally with rounded edges."""
    import bmesh
    vs = [bm.verts.new(xf(Vector((x, y, z)))) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    fs = [bm.faces.new([vs[i] for i in f]) for f in
          ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]
    for f in fs:
        f.material_index = mat
    if bevel:
        bmesh.ops.bevel(bm, geom=list({e for f in fs for e in f.edges}), offset=bevel, segments=seg,
                        profile=0.5, affect='EDGES', clamp_overlap=True)


def _circle(cu, cv, r, n=24):
    return [(cu + r * math.cos(2 * math.pi * i / n), cv + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def _bake_onto(target, sources, img_name, size=2048, extrusion=0.03):
    """Bake the sources' base colour (as emission) onto target's UVs: Meshy paint on clean geometry."""
    scn = bpy.context.scene
    img = bpy.data.images.get(img_name) or bpy.data.images.new(img_name, size, size)
    img.generated_color = (*[c ** (1 / 2.2) for c in PALETTE['white']], 1)
    tm = target.data.materials[0]
    tnode = next(n for n in tm.node_tree.nodes if n.type == 'TEX_IMAGE')
    tnode.image = img
    tm.node_tree.nodes.active = tnode
    undo = []
    for m in {m for s in sources for m in s.data.materials if m and not m.name.endswith('SolidifyShell')}:
        nt = m.node_tree
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        col = next(l.from_socket for l in nt.links if l.to_node == bsdf and l.to_socket.identifier == 'Base Color')
        em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(col, em.inputs['Color'])
        nt.links.new(em.outputs[0], out.inputs['Surface'])
        undo.append((nt, em, bsdf, out))
    prev = scn.render.engine
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = 1
    b = scn.render.bake
    b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance, b.margin = True, extrusion, extrusion * 2.5, 8
    try:
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        for o in sources:
            o.select_set(True)
        target.select_set(True)
        bpy.context.view_layer.objects.active = target
        bpy.ops.object.bake(type='EMIT')
    finally:
        scn.render.engine = prev
        for nt, em, bsdf, out in undo:
            nt.nodes.remove(em)
            nt.links.new(bsdf.outputs[0], out.inputs['Surface'])
    img.pack()
    return img


def _baked_mat(name, img, rough=0.45, metal=0.15):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t = next((n for n in nt.nodes if n.type == 'TEX_IMAGE'), None) or nt.nodes.new('ShaderNodeTexImage')
    t.image = img
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = rough, metal
    return m


def _bm_to_mesh(name, bm, *mats):
    """Clean mesh from bmesh: outward normals, smooth shading with sharp edges above 30 degrees."""
    import bmesh
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(30))
    for m in mats:
        me.materials.append(m)
    return me


def rebuild_safe(size=2048):
    """The Meshy safe body and door are crumpled (wavy shading, shards on the edges). Rebuild them as exact
    boxes laid out like the original render (rounded body, proud door, dial plate, 3 bolts, 2 hinges, 4 feet)
    and bake the (cleaned) Meshy paint onto them, so logo, keypad and text stay. The dial object is kept."""
    import bmesh
    body, door = bpy.data.objects['GEO_Safe_Body_Safe'], bpy.data.objects['GEO_Door_Safe']
    for ob in (body, door):  # always bake from the Meshy mesh (re-runnable)
        ob.data = bpy.data.meshes.get('BACKUP_' + ob.name, ob.data)
    out = {}
    for ob in (body, door):
        inv = ob.matrix_world.inverted()
        P = lambda v: inv @ v
        bm = bmesh.new()
        if ob is body:
            _box(bm, -6.364, -5.790, -0.954, -0.146, 0.150, 1.119, P, 0, bevel=0.02)
            for x in (-6.314, -5.840):
                for y in (-0.904, -0.196):
                    _box(bm, x - 0.035, x + 0.035, y - 0.035, y + 0.035, 0.121, 0.152, P, 0, bevel=0.006, seg=2)
        else:
            yz = lambda u, d, v: inv @ Vector((d, u, v))       # outline in (y, z), depth along x
            _prism(bm, _rrect(-0.880, -0.205, 0.235, 1.055, 0.02), -5.790, -5.748, yz, 0)              # door slab
            _prism(bm, _rrect(-0.830, -0.350, 0.445, 0.880, 0.015), -5.749, -5.742, yz, 0)             # dial plate
            xz = lambda u, d, v: inv @ Vector((u, d, v))       # bolts: outline in (x, z), depth along y
            for z in (0.42, 0.60, 0.80):
                _prism(bm, _circle(-5.769, z, 0.017), -0.905, -0.878, xz, 1)
            xy = lambda u, d, v: inv @ Vector((u, v, d))       # hinges: outline in (x, y), depth along z
            for z0, z1 in ((0.37, 0.54), (0.85, 1.02)):
                _prism(bm, _rrect(-5.792, -5.735, -0.215, -0.140, 0.012), z0, z1, xy, 0)
        tmp_me = _bm_to_mesh(ob.name + '_Clean', bm, _baked_mat(f'M_{ob.name}_Baked', None),
                             _mat('M_Safe_Metal', PALETTE['metal'], rough=0.35, metal=0.6))
        tmp = bpy.data.objects.new('TMP_' + ob.name, tmp_me)
        bpy.context.scene.collection.objects.link(tmp)
        tmp.matrix_world = ob.matrix_world
        out[ob] = tmp
    for ob, tmp in out.items():                      # UVs
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        tmp.select_set(True); bpy.context.view_layer.objects.active = tmp
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
        bpy.ops.object.mode_set(mode='OBJECT')
    for ob, tmp in out.items():                      # bake from both Meshy parts, then swap
        img = _bake_onto(tmp, [body, door], f'B_{ob.name}', size)
        _baked_mat(f'M_{ob.name}_Baked', img)
    for ob, tmp in out.items():
        if 'BACKUP_' + ob.name not in bpy.data.meshes:
            ob.data.name = 'BACKUP_' + ob.name
            ob.data.use_fake_user = True
        ob.data = tmp.data
        bpy.data.objects.remove(tmp)
    return {ob.name: len(ob.data.polygons) for ob in out}


FLOOR_TOP, WALL_TOP = 0.126, 1.986
FLOORS = {'A': ((-6.749, 2.018), (-4.717, -0.84)), 'B': ((-6.749, 1.823), (-0.84, 0.765)),
          'C': ((1.823, 6.749), (-0.84, 4.713))}
WALLS = {  # x-range, y-range, inner face (axis, side), interior span along the wall
    'Left': ((-6.749, -6.512), (-4.717, 0.765), ('x', 1), (-4.717, 0.579)),
    'Back': ((-6.749, 2.018), (0.579, 0.765), ('y', -1), (-6.512, 1.823)),
    'CouncilLeft': ((1.823, 2.018), (0.765, 4.713), ('x', 1), (0.765, 4.493)),
    'CouncilBack': ((2.018, 6.749), (4.493, 4.713), ('y', -1), (2.018, 6.749)),
}


def _strip(bm, xr, yr, face, span, d, z0, z1, P, mat):
    """Box on a wall's inner face, sticking out d metres, along the interior span."""
    axis, side = face
    if axis == 'x':
        f = xr[1] if side > 0 else xr[0]
        _box(bm, *sorted((f, f + side * d)), *span, z0, z1, P, mat)
    else:
        f = yr[1] if side > 0 else yr[0]
        _box(bm, *span, *sorted((f, f + side * d)), z0, z1, P, mat)


ROOM_CENTRES = ((-2.4, -2.0), (4.3, 1.9))   # workspace, council
FLOOR_X, FLOOR_Y = (-6.749, 6.749), (-4.717, 4.713)


def _floor_gradient(centre, edge, n=1024):
    """Seamless floor colour (sRGB): `centre` under each room's middle fading to `edge` at the walls, so the
    floor has light and depth instead of one flat tone. Covers the whole floor; UVs come from world x/y."""
    import numpy as np
    img = bpy.data.images.get('T_Floor_Gradient') or bpy.data.images.new('T_Floor_Gradient', n, n)
    u = np.linspace(*FLOOR_X, n)
    v = np.linspace(*FLOOR_Y, n)
    X, Y = np.meshgrid(u, v)
    d = np.min([np.hypot((X - cx) / 4.2, (Y - cy) / 3.0) for cx, cy in ROOM_CENTRES], axis=0)
    t = np.clip(d, 0, 1) ** 1.6                                   # 0 centre .. 1 edge
    px = np.ones((n, n, 4), np.float32)
    px[..., :3] = np.array(centre) * (1 - t[..., None]) + np.array(edge) * t[..., None]
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


def futuristic_room(centre=(0.361, 0.388, 0.420), edge=None, rough=0.2, metal=0.1, plinth=0.0):
    """Rebuild the clean room boxes (same objects and bone parents) with a futuristic finish:
    seamless polished floor (no tile grid / no floor LEDs: owner rejected both), optionally a centre-to-edge
    gradient and a dark plinth `plinth` m deep under the slab; charcoal skirting with a cyan LED line at the
    floor, charcoal wall caps with an LED line under them. Walls stay the room white. Colours are sRGB."""
    import bmesh
    plain, shell = bpy.data.materials['M_Room_Plain'], bpy.data.materials['M_Room_Plain_SolidifyShell']
    trim = _mat('M_Room_Trim', (0.03, 0.035, 0.04), rough=0.4, metal=0.2)
    led = _mat('M_Room_LED', (0.0, 0.62, 1.0), rough=0.3, emit=3.0)
    floor = _baked_mat('M_Floor', _floor_gradient(centre, edge or centre), rough=rough, metal=metal)
    for k, (xr, yr) in FLOORS.items():
        ob = bpy.data.objects[f'GEO_Floor_{k}_Clean']
        mw = ob.matrix_world.copy()
        P = lambda v, inv=mw.inverted(): inv @ v
        bm = bmesh.new()
        _box(bm, *xr, *yr, 0.0, FLOOR_TOP, P, 0)
        if plinth:
            _box(bm, *xr, *yr, -plinth, 0.0, P, 2)
        uv = bm.loops.layers.uv.new()
        for f in bm.faces:
            for l in f.loops:
                w = mw @ l.vert.co
                l[uv].uv = ((w.x - FLOOR_X[0]) / (FLOOR_X[1] - FLOOR_X[0]), (w.y - FLOOR_Y[0]) / (FLOOR_Y[1] - FLOOR_Y[0]))
        old = ob.data
        ob.data = _bm_to_mesh(ob.name, bm, floor, shell, trim)
        if not old.users:
            bpy.data.meshes.remove(old)
    for k, (xr, yr, face, span) in WALLS.items():
        ob = bpy.data.objects[f'GEO_Wall_{k}_Clean']
        P = lambda v, inv=ob.matrix_world.inverted(): inv @ v
        bm = bmesh.new()
        _box(bm, *xr, *yr, FLOOR_TOP, WALL_TOP, P, 0)                                        # wall
        _box(bm, *xr, *yr, WALL_TOP, WALL_TOP + 0.015, P, 2)                                 # cap
        _strip(bm, xr, yr, face, span, 0.012, FLOOR_TOP, FLOOR_TOP + 0.08, P, 2)            # skirting
        _strip(bm, xr, yr, face, span, 0.008, FLOOR_TOP + 0.08, FLOOR_TOP + 0.092, P, 3)    # LED on skirting
        _strip(bm, xr, yr, face, span, 0.006, WALL_TOP - 0.02, WALL_TOP - 0.008, P, 3)      # LED under cap
        old = ob.data
        ob.data = _bm_to_mesh(ob.name, bm, plain, shell, trim, led)
        if not old.users:
            bpy.data.meshes.remove(old)


FURNITURE = [  # rig object, source key in furnitur/, prep args, rig call, colour-detail kept
    ('TPL_Workstation', 'Workstation_Desk', ('SRC_Workstation', 'Workstation'), dict(size=1.8, axis=0), lambda: rig_workstation()[0], 0.25),
    ('RIG_Security_Safe', 'Security_Safe', ('SRC_Safe', 'Safe'), dict(height=1.0), lambda: rig_safe(), 0.25),
    ('RIG_Security_Turnstile', 'Security_Turnstile', ('SRC_Turnstile', 'Turnstile'), dict(height=1.05), lambda: rig_turnstile(), 0.25),
    ('RIG_Mobile_Storage', 'Mobile_Storage', ('SRC_Storage', 'Storage'), dict(height=1.4), lambda: rig_storage(), 0.35),
    ('RIG_Conference_Table', 'Conference_Table', ('SRC_Conference', 'Conference'), dict(size=3.6, axis=0), lambda: rig_conference(), 0.25),
    ('RIG_Nexus_Review_Board', 'Nexus_Display_Board_1', ('SRC_Board_Review', 'Board_Review'), dict(size=1.8, axis=0), lambda: rig_board('SRC_Board_Review', 'Nexus_Review_Board'), 0.6),
    ('RIG_Nexus_Flow_Board', 'Nexus_Display_Board_2', ('SRC_Board_Flow', 'Board_Flow'), dict(size=1.8, axis=0), lambda: rig_board('SRC_Board_Flow', 'Nexus_Flow_Board'), 0.6),
    ('RIG_Nexus_Meeting_Board', 'Nexus_Meeting_Board', ('SRC_Board_Meeting', 'Board_Meeting'), dict(size=1.8, axis=0), lambda: rig_board('SRC_Board_Meeting', 'Nexus_Meeting_Board'), 0.6),
]


def rebuild_clean(entry):
    """Furniture from its ORIGINAL file in furnitur/, rigged per guide, then cleaned (owner-approved), placed back
    exactly where it was."""
    import glob
    rig_name, key, (src, tag), kw, rig, keep = entry
    old = bpy.data.objects.get(rig_name)
    loc, rot = (tuple(old.location), tuple(old.rotation_euler)) if old else ((0, 0, 0), (0, 0, 0))
    if old:
        for c in list(old.children_recursive):
            bpy.data.objects.remove(c)
        bpy.data.objects.remove(old)
    for n in (f'M_{tag}', f'M_{tag}_SolidifyShell'):
        if bpy.data.materials.get(n):
            bpy.data.materials.remove(bpy.data.materials[n])
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    path = glob.glob(os.path.join(BASE, 'furnitur', f'*{key}*.glb'))[0]
    prep(os.path.relpath(path, BASE), src, tag, cname='Furniture', **kw)
    arm = rig()
    arm.location, arm.rotation_euler = loc, rot
    for c in arm.children:
        if c.type != 'MESH':
            continue
        orient_outward(c)
        clean_normals(c)
        # guide values kept, display off: on these AI meshes the shell garbles the shading (export never applies it)
        c.modifiers['Solidify'].show_viewport = c.modifiers['Solidify'].show_render = False
    res = clean_material(bpy.data.materials[f'M_{tag}'], keep_detail=keep)
    bpy.context.view_layer.update()
    return os.path.basename(path), res


# ---------------- verification against the original files in agen/ ----------------
CMP = 'PEMBANDING_tidak_diexport'


def save_robot_states():
    st = {}
    for o in bpy.data.objects:
        if o.name.startswith('TPL_Robot_'):
            st[o.name] = (tuple(o.location), tuple(o.rotation_euler),
                          {b.name: (tuple(b.rotation_euler), tuple(b.location)) for b in o.pose.bones})
    bpy.app.driver_namespace['robot_states'] = st
    return st


def restore_robot_states():
    for name, (loc, rot, pose) in bpy.app.driver_namespace['robot_states'].items():
        o = bpy.data.objects[name]
        o.location, o.rotation_euler = loc, rot
        for b, (r, l) in pose.items():
            o.pose.bones[b].rotation_mode = 'XYZ'
            o.pose.bones[b].rotation_euler, o.pose.bones[b].location = r, l
    bpy.context.view_layer.update()


def clear_compare():
    c = bpy.data.collections.get(CMP)
    if c:
        for o in list(c.all_objects):
            bpy.data.objects.remove(o)
        bpy.data.collections.remove(c)
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)


def compare_robot(tag, at=(0, -30)):
    """Original GLB from agen/ (imported as-is, only scaled to 1 m like the rig) beside the rigged robot in rest pose."""
    clear_compare()
    path = robot_glb(tag)
    raw = import_glb(path, f"ASLI_{tag}", CMP)
    normalize(raw, height=1.0)
    c = bpy.data.collections[CMP]
    c.hide_render = True
    raw.hide_render = True
    raw.location = (at[0] + 0.9, at[1] + 0.9, 0)          # diagonal offset: both visible from front, side and back
    a = bpy.data.objects[f'TPL_Robot_{tag}']
    a.location = (at[0], at[1], 0)
    a.rotation_euler = (0, 0, 0)
    for b in a.pose.bones:
        b.rotation_mode = 'XYZ'; b.rotation_euler = (0, 0, 0); b.location = (0, 0, 0)
    bpy.context.view_layer.update()
    rig_faces = sum(len(ch.data.polygons) for ch in a.children if ch.type == 'MESH')
    return os.path.basename(path), len(raw.data.polygons), rig_faces


def audit():
    """Guide §6 zero-error checklist over every mesh."""
    bad = []
    for o in bpy.data.objects:
        if o.type == 'ARMATURE' and any(abs(s - 1) > 1e-4 for s in o.scale):
            bad.append(f"{o.name}: armature scale {tuple(o.scale)}")
        if o.type != 'MESH':
            continue
        if any(m.type == 'ARMATURE' for m in o.modifiers):
            bad.append(f"{o.name}: armature modifier (weights)")
        if not any(m.type == 'SOLIDIFY' for m in o.modifiers):
            bad.append(f"{o.name}: no solidify")
        for mat in o.data.materials:
            if mat and not mat.name.endswith('_Glass') and getattr(mat, "surface_render_method", 'DITHERED') != 'DITHERED':
                bad.append(f"{o.name}: material {mat.name} not opaque")
    print("AUDIT", "OK" if not bad else f"{len(bad)} issue(s)")
    for b in bad[:40]:
        print("  ", b)
    return bad


# ---------- SAMS look (owner, 2026-10-16: "samakan dengan sams"): the office as in samsai.co + the SAMS app videos
# (3D Office Vault/kb/output/reverse-engineer-samsai.md). No walls: a floating rounded island with cyan LED edges, the
# four pedestal desks laid out like samsai.co's desk slots (x1.15, agents with their backs to the camera), a work-zone
# outline, a raised council platform at the back with a glossy black LED table, safe / whiteboard / glass boards on the
# edges, plants. Furniture is modelled here after the videos, not copied from SAMS assets. The old room and furniture
# are hidden (not deleted) so they stay out of the GLB export (use_visible); robots keep their own rig and pose, only
# their placement changes (first transform kept in custom props loc0/rotz0).
SAMS_HIDE = ('RIG_Room', 'TPL_Workstation', 'RIG_Conference_Table', 'RIG_Security_Safe', 'RIG_Security_Turnstile',
             'RIG_Mobile_Storage', 'RIG_Nexus_Review_Board', 'RIG_Nexus_Flow_Board', 'RIG_Nexus_Meeting_Board')
ISLAND = (-5.6, 6.2, -2.9, 7.4)          # x0, x1, y0, y1 (Blender axes; the camera looks from +x / -y) - the owner's size,
#                                          one metre deeper at the back (2026-10-17) for the row of hologram boards
# owner, 2026-10-17: every agent its own computer desk, inside the old work-zone outline (-3.7..3.7 x -2.0..2.4), agents
# facing each other but not close: two rows across a wide middle aisle, desks 1.9 m apart, staggered like the SAMS
# desks. Row f = +1 faces +Y (back to the dashboard camera), f = -1 faces -Y (toward it). No council table, platform,
# middle LED lines or memory cube.
SEATS = {
    'Cyan_Code': ((-2.85, -1.55), 1), 'Green_Chart': ((-0.95, -1.25), 1),
    'Purple_Card': ((0.95, -1.55), 1), 'Orange_Database': ((2.85, -1.25), 1),
    'Red_Shield': ((-2.85, 2.05), -1), 'Gold_Team': ((-0.95, 1.75), -1),
    'Green_Gear': ((0.95, 2.05), -1), 'Pink_Headset': ((2.85, 1.75), -1),
}
# samsai.co desk.glb as SAMS places it (normalised 0.39 m tall, x1.32 wide, x1.2 deep, instances x0.9): 0.66 x 0.44 m.
# Shape and colours measured from it (reverse engineered, modelled here; the asset itself is not used).
DESK_W, DESK_D = 0.66, 0.44
SRC_W, SRC_D, SRC_TOP = 1.9, 1.388, 1.307                  # desk.glb units: width, depth, top surface height
KB_SRC = (-0.506, 0.506, -0.464, -0.033)                  # keyboard x0, x1, y0, y1 in desk.glb units (-Y = agent)


def _srgb(h):
    """'#rrggbb' -> linear RGB for Principled Base Color."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def _slab(bm, outline, z0, z1, top, side, bevel=0.04, seg=3):
    import bmesh
    lo = [bm.verts.new((u, v, z0)) for u, v in outline]
    hi = [bm.verts.new((u, v, z1)) for u, v in outline]
    bm.faces.new(hi).material_index = top
    bm.faces.new(lo[::-1]).material_index = side
    n = len(outline)
    for i in range(n):
        bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])).material_index = side
    if bevel:
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if all(v in hi for v in e.verts) or all(v in lo for v in e.verts)],
                        offset=bevel, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)


def _band(bm, box, r, inset, width, z, mat, seg=10):
    """Flat ring between two rounded rectangles `inset` and `inset+width` inside `box` (x0,x1,y0,y1)."""
    x0, x1, y0, y1 = box
    a = _rrect(x0 + inset, x1 - inset, y0 + inset, y1 - inset, max(0.01, r - inset), seg)
    w = inset + width
    b = _rrect(x0 + w, x1 - w, y0 + w, y1 - w, max(0.01, r - w), seg)
    va = [bm.verts.new((u, v, z)) for u, v in a]
    vb = [bm.verts.new((u, v, z)) for u, v in b]
    for i in range(len(a)):
        j = (i + 1) % len(a)
        bm.faces.new((va[i], va[j], vb[j], vb[i])).material_index = mat


def _cyl(bm, x, y, z0, z1, r, mat, seg=32, rot=None):
    import bmesh
    before = set(bm.faces)
    m = Matrix.Translation((x, y, (z0 + z1) / 2)) @ (rot or Matrix())
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=z1 - z0, matrix=m)
    for f in set(bm.faces) - before:
        f.material_index = mat


def _blob(bm, m, mat):
    import bmesh
    before = set(bm.faces)
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1, matrix=m)
    for f in set(bm.faces) - before:
        f.material_index = mat


def _facing(f):
    """Yaw that turns local -Y (a robot's or a piece's front) toward world direction f."""
    return math.atan2(f[0], -f[1])


def _pelvis_bottom(ob):
    pel = next(c for c in ob.children_recursive if c.type == 'MESH' and 'Pelvis' in c.name)
    return min((pel.matrix_world @ Vector(b)).z for b in pel.bound_box)


# ---- furniture builders (local space: origin on the floor, front = -Y) ----
I = lambda v: v


def _b_desk(H, kb_c):
    """SAMS computer desk (samsai.co desk.glb, measured): two-tier rounded base on dark feet, one column set back with
    a framed front panel, a two-layer top - dark under-layer, light groove, white slab with a blue LED line round its
    side - and a white keyboard on a grey frame with a soft blue glow. H = top surface, kb_c = keyboard centre offset
    toward the agent (-Y). Materials: 0 white, 1 grey, 2 dark, 3 led, 4 kb frame, 5 keys, 6 feet."""
    sx, sy, sz = DESK_W / SRC_W, DESK_D / SRC_D, H / SRC_TOP
    rs = min(sx, sy)

    def R(x0, x1, y0, y1, r, seg=8):
        return _rrect(x0 * sx, x1 * sx, y0 * sy, y1 * sy, r * rs, seg)

    def b(bm):
        for fx, fy in ((-0.56, -0.40), (0.56, -0.40), (-0.56, 0.36), (0.56, 0.36)):            # feet
            _cyl(bm, fx * sx, fy * sy, 0, 0.034 * sz, 0.05 * rs, 6, seg=16)
        _slab(bm, R(-0.69, 0.69, -0.492, 0.447, 0.17), 0.034 * sz, 0.138 * sz, 0, 1, bevel=0.005)   # base
        _slab(bm, R(-0.545, 0.545, -0.358, 0.321, 0.12), 0.138 * sz, 0.172 * sz, 0, 1, bevel=0.003)
        _box(bm, -0.375 * sx, 0.375 * sx, -0.20 * sy, 0.321 * sy, 0.172 * sz, 1.10 * sz, I, 1, bevel=0.004)  # column
        _box(bm, -0.32 * sx, 0.32 * sx, -0.207 * sy, -0.199 * sy, 0.25 * sz, 1.03 * sz, I, 0, bevel=0.002)  # panel
        t = 0.012                                                                            # its LED frame
        for x0, x1, z0, z1 in ((-0.30, 0.30, 0.27, 0.27 + t), (-0.30, 0.30, 1.01 - t, 1.01),
                               (-0.30, -0.30 + t, 0.27, 1.01), (0.30 - t, 0.30, 0.27, 1.01)):
            _box(bm, x0 * sx, x1 * sx, -0.211 * sy, -0.206 * sy, z0 * sz, z1 * sz, I, 3)
        _slab(bm, R(-0.915, 0.915, -0.668, 0.668, 0.10), 1.10 * sz, 1.168 * sz, 2, 2, bevel=0.003)  # under-layer
        _slab(bm, R(-0.935, 0.935, -0.68, 0.68, 0.11), 1.168 * sz, 1.205 * sz, 1, 1, bevel=0.0)     # groove
        _slab(bm, R(-0.95, 0.95, -0.693, 0.693, 0.12, 10), 1.205 * sz, H, 0, 0, bevel=0.005)       # top
        _slab(bm, R(-0.954, 0.954, -0.697, 0.697, 0.122, 10), 1.238 * sz, 1.268 * sz, 3, 3, bevel=0.0)  # LED line
        hw, hd = (KB_SRC[1] - KB_SRC[0]) / 2 * sx, (KB_SRC[3] - KB_SRC[2]) / 2 * sy
        box = (-hw, hw, -kb_c - hd, -kb_c + hd)
        _band(bm, box, 0.012, -0.012, 0.01, H + 0.0006, 3, 6)                               # keyboard glow
        _keyboard(bm, *box, H, 4, 5)
    return b


def _ring(bm, cx, cy, r0, r1, z, mat, n=64):
    """Flat annulus r0..r1 at height z, facing up."""
    a = [bm.verts.new((cx + r0 * math.cos(2 * math.pi * i / n), cy + r0 * math.sin(2 * math.pi * i / n), z)) for i in range(n)]
    b = [bm.verts.new((cx + r1 * math.cos(2 * math.pi * i / n), cy + r1 * math.sin(2 * math.pi * i / n), z)) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i])).material_index = mat


def _rim(bm, outer, inner, y0, y1, mat):
    """Hollow frame in the XZ plane (outlines in x, z) between depths y0..y1."""
    n = len(outer)
    rings = [[bm.verts.new((u, y, v)) for u, v in o] for o in (outer, inner) for y in (y0, y1)]
    (o0, o1, i0, i1) = rings
    for i in range(n):
        j = (i + 1) % n
        for f in ((o0[i], o0[j], i0[j], i0[i]), (o1[j], o1[i], i1[i], i1[j]),       # front, back
                  (o0[j], o0[i], o1[i], o1[j]), (i0[i], i0[j], i1[j], i1[i])):     # outer, inner side
            bm.faces.new(f).material_index = mat


def _uv_band(bm, outer, inner, z, mat):
    """Flat band between two outlines of equal length; UV u = 0 on the outer edge, 1 on the inner."""
    uv = bm.loops.layers.uv.verify()
    n = len(outer)
    va = [bm.verts.new((u, v, z)) for u, v in outer]
    vb = [bm.verts.new((u, v, z)) for u, v in inner]
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((va[i], va[j], vb[j], vb[i]))
        f.material_index = mat
        for loop, c in zip(f.loops, ((0, i / n), (0, (i + 1) / n), (1, (i + 1) / n), (1, i / n))):
            loop[uv].uv = c


# samsai.co island (reverse engineered): slab 0.26 thick, 4.5 cm bevel, corner radius 1.15; the cyan strip is a flat
# quad +-0.34 m across a centre line 0.16 m in from the edge, drawn by a shader (3.4 cm core + gaussian/exponential glow)
ISL_R, ISL_H, ISL_BEVEL = 1.15, 0.26, 0.045
LED_INSET, LED_HALF, LED_CORE = 0.16, 0.34, 0.034


def _b_island_strip(bm):
    x0, x1, y0, y1 = ISLAND
    c = (x0 + LED_INSET, x1 - LED_INSET, y0 + LED_INSET, y1 - LED_INSET)
    rc = ISL_R - LED_INSET
    out = _rrect(c[0] - LED_HALF, c[1] + LED_HALF, c[2] - LED_HALF, c[3] + LED_HALF, rc + LED_HALF, 24)
    inn = _rrect(c[0] + LED_HALF, c[1] - LED_HALF, c[2] + LED_HALF, c[3] - LED_HALF, rc - LED_HALF, 24)
    _uv_band(bm, out, inn, FLOOR_TOP + 0.003, 0)


def _b_vault(bm):
    """Vault in the office's own style: white rounded body on dark feet, light-grey door with hinges, a dark dial with a
    cyan LED ring and three spokes, a keypad with a cyan screen line, and the desks' blue LED line round the top.
    Materials: 0 white, 1 grey, 2 dark, 3 led, 4 feet, 5 core, 6 glow. Front = -Y."""
    W, D, H = 0.42, 0.36, 1.12                                       # half width, half depth, height
    for fx in (-W + 0.07, W - 0.07):
        for fy in (-D + 0.07, D - 0.07):
            _cyl(bm, fx, fy, 0, 0.035, 0.035, 4, seg=16)
    _slab(bm, _rrect(-W + 0.03, W - 0.03, -D + 0.03, D - 0.03, 0.06, 6), 0.035, 0.09, 1, 1, bevel=0.006)   # plinth
    _slab(bm, _rrect(-W, W, -D, D, 0.08, 8), 0.09, H, 0, 0, bevel=0.018)                                    # body
    _slab(bm, _rrect(-W - 0.004, W + 0.004, -D - 0.004, D + 0.004, 0.084, 8), H - 0.11, H - 0.095, 3, 3, bevel=0)  # LED
    door = _rrect(-W + 0.07, W - 0.07, 0.17, H - 0.17, 0.05, 6)                                            # x, z
    _prism(bm, door, -D - 0.022, -D + 0.002, lambda u, y, v: Vector((u, y, v)), 1, 1)
    for z in (0.32, H - 0.36):                                                                             # hinges
        _cyl(bm, -W + 0.06, -D - 0.01, z, z + 0.13, 0.018, 2, seg=16)
    dz, dx, yf = 0.6, -0.04, -D - 0.022                                                                    # dial
    Rx = Matrix.Rotation(math.pi / 2, 4, 'X')
    # _cyl(x, y, z0, z1, ...) with rot=Rx: a disc whose axis is Y, centred at (x, y, (z0+z1)/2), (z1-z0) thick
    _cyl(bm, dx, yf - 0.006, dz - 0.006, dz + 0.006, 0.13, 2, seg=48, rot=Rx)
    circ = lambda r: [(dx + r * math.cos(2 * math.pi * i / 48), dz + r * math.sin(2 * math.pi * i / 48)) for i in range(48)]
    _rim(bm, circ(0.15), circ(0.135), yf - 0.016, yf - 0.002, 6)
    _cyl(bm, dx, yf - 0.03, dz - 0.03, dz + 0.03, 0.035, 1, seg=24, rot=Rx)
    for k in range(3):                                                                                     # spokes
        a = k * 2 * math.pi / 3 + math.pi / 2
        M = Matrix.Translation((dx, 0, dz)) @ Matrix.Rotation(-a, 4, 'Y')
        _box(bm, 0.03, 0.115, yf - 0.06, yf - 0.035, -0.011, 0.011, lambda v, M=M: M @ v, 1, bevel=0.004)
    kx0, kx1, kz0, kz1 = 0.16, W - 0.12, H - 0.42, H - 0.24                                               # keypad
    _box(bm, kx0, kx1, yf - 0.012, yf, kz0, kz1, I, 2, bevel=0.004)
    _box(bm, kx0 + 0.015, kx1 - 0.015, yf - 0.014, yf - 0.012, kz1 - 0.04, kz1 - 0.02, I, 6)
    for r_ in range(3):
        for c_ in range(3):
            x = kx0 + 0.02 + c_ * (kx1 - kx0 - 0.04) / 3
            z = kz0 + 0.015 + r_ * 0.035
            _box(bm, x + 0.004, x + (kx1 - kx0 - 0.04) / 3 - 0.004, yf - 0.017, yf - 0.012, z, z + 0.025, I, 1)
    _cyl(bm, W - 0.12, yf - 0.004, H - 0.204, H - 0.196, 0.012, 5, seg=16, rot=Rx)                        # status lamp


GATE = (4.6, -1.9)              # owner, 2026-10-17 ("gatenya taruh tanda kuning", then "kurang kesini"): the island's front-right
                                # corner; 2026-10-18 ("agak kekiri, itu terlalu disamping") 0.7 m left along the front edge


def _b_gate(bm):
    """Security gate (owner, 2026-10-17: every piece of furniture does a job - SAMS "Actions go through guardrails"): two
    white pedestals on dark feet with the desks' blue LED band, a cyan light line down each inner face, frosted grey
    flaps across the passage edged in light, and a dark screen with a light line on the right post's front. The
    dashboard turns the lights amber while a permission waits (boards.js). Materials: 0 white, 1 grey, 2 dark, 3 led,
    4 feet, 5 core, 6 glow. The passage runs along Y (front -Y)."""
    PX, PW, PD, PH = 0.36, 0.085, 0.32, 0.95                                     # post centre x, half width/depth, height
    for s in (-1, 1):
        cx = s * PX
        _slab(bm, _rrect(cx - PW - 0.012, cx + PW + 0.012, -PD - 0.012, PD + 0.012, 0.03, 6), 0.0, 0.03, 4, 4, bevel=0.004)
        _slab(bm, _rrect(cx - PW, cx + PW, -PD, PD, 0.05, 8), 0.03, PH, 0, 0, bevel=0.015)
        _slab(bm, _rrect(cx - PW - 0.003, cx + PW + 0.003, -PD - 0.003, PD + 0.003, 0.052, 8), 0.07, 0.082, 3, 3, bevel=0)
        _slab(bm, _rrect(cx - PW + 0.012, cx + PW - 0.012, -PD + 0.012, PD - 0.012, 0.04, 8), PH, PH + 0.022, 1, 1, bevel=0.006)
        xi = cx - s * PW                                                          # inner face
        x0, x1 = (xi - 0.004, xi + 0.001) if s > 0 else (xi - 0.001, xi + 0.004)
        for y in (-0.2, 0.2):                                                     # two light lines
            _box(bm, x0, x1, y - 0.012, y + 0.012, 0.2, PH - 0.12, I, 5)
        f0, f1 = (0.035, xi - 0.004) if s > 0 else (xi + 0.004, -0.035)           # flap
        _box(bm, f0, f1, -0.012, 0.012, 0.34, 0.78, I, 1, bevel=0.006)
        _box(bm, f0, f1, -0.013, 0.013, 0.78, 0.792, I, 5)
    sx = PX                                                                       # screen on the right post's front
    _box(bm, sx - 0.06, sx + 0.06, -PD - 0.008, -PD + 0.001, PH - 0.24, PH - 0.08, I, 2, bevel=0.004)
    _box(bm, sx - 0.04, sx + 0.04, -PD - 0.010, -PD - 0.008, PH - 0.17, PH - 0.155, I, 5)


# hologram boards (owner's reference images): a projector on the floor throws a light fan up to a floating glass board.
# The glass edge (hairline of light, soft bloom, corner brackets) is drawn by the dashboard's shader - SAMS_HoloFrame_* is
# only its Blender preview. Projector (owner, 2026-10-17: "futuristik modern"): white stepped shell on a recessed graphite
# foot, a belt of 12 grey panels with light seams, a dark-glass deck with broken light rings and ticks, a glowing emitter
# dome, and a floor halo drawn with the island strip shader - island colours (#3fe0f2 / #e9feff) throughout.
BOARD_W, BOARD_H, BOARD_Z = 2.4, 1.35, 1.0          # glass size, its bottom edge above the floor
BOARD_Y = 5.6                                       # the row, behind the back desks' hologram cards
BOARDS = (('plan', -2.6), ('kanban', 0.3), ('flow', 3.2))   # left to right as the dashboard camera sees them
PROJ_R = 0.55
EMIT_Z = 0.3                                        # top of the emitter dome: where the light fan starts


def _frustum(bm, z0, z1, r0, r1, mat, seg=64):
    """Capped cone section on the Z axis: radius r0 at z0 to r1 at z1."""
    import bmesh
    before = set(bm.faces)
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=z1 - z0,
                          matrix=Matrix.Translation((0, 0, (z0 + z1) / 2)))
    for f in set(bm.faces) - before:
        f.material_index = mat


def _arc(bm, r0, r1, a0, a1, z, mat, n=10):
    """Flat ring segment r0..r1 between angles a0..a1 (radians) at height z, facing up."""
    ts = [a0 + (a1 - a0) * i / n for i in range(n + 1)]
    a = [bm.verts.new((r0 * math.cos(t), r0 * math.sin(t), z)) for t in ts]
    b = [bm.verts.new((r1 * math.cos(t), r1 * math.sin(t), z)) for t in ts]
    for i in range(n):
        bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])).material_index = mat


def _b_projector(bm):
    """Materials: 0 white, 1 grey, 2 graphite, 3 dark glass, 4 core, 5 glow."""
    import bmesh
    R = PROJ_R
    rot = lambda a: (lambda v, M=Matrix.Rotation(a, 4, 'Z'): M @ v)
    _slab(bm, _circle(0, 0, R - 0.07, 64), 0, 0.03, 2, 2, bevel=0.006)              # recessed foot: the body floats
    _frustum(bm, 0.03, 0.1, R - 0.03, R, 0)                                        # white lower shell, flaring out
    _cyl(bm, 0, 0, 0.1, 0.165, R - 0.025, 2, seg=64)                                # graphite core behind the belt
    for i in range(12):                                                            # belt: 12 panels, light seams
        _box(bm, -0.122, 0.122, -R - 0.006, -R + 0.03, 0.106, 0.159, rot(i * math.pi / 6), 1, bevel=0.006)
        _box(bm, -0.007, 0.007, -R, -R + 0.02, 0.112, 0.153, rot(i * math.pi / 6 + math.pi / 12), 5)
    _frustum(bm, 0.165, 0.215, R - 0.005, R - 0.09, 0)                              # white upper shell, tapering in
    _slab(bm, _circle(0, 0, R - 0.09, 64), 0.215, 0.225, 1, 1, bevel=0.003)        # grey lip
    _slab(bm, _circle(0, 0, R - 0.115, 64), 0.225, 0.232, 3, 3, bevel=0.002)       # dark glass deck
    z = 0.2325
    _ring(bm, 0, 0, 0.395, 0.405, z, 5)                                             # outer light ring
    for k in range(8):                                                             # broken middle ring
        a0 = k * math.pi / 4 + 0.08
        _arc(bm, 0.3, 0.318, a0, a0 + math.pi / 4 - 0.16, z, 5)
    _ring(bm, 0, 0, 0.215, 0.222, z, 4)                                             # inner white ring
    for k in range(36):                                                            # ticks
        _box(bm, -0.003, 0.003, -0.375, -0.35, z - 0.0005, z + 0.001, rot(k * math.pi / 18), 1)
    _cyl(bm, 0, 0, 0.232, 0.262, 0.13, 1, seg=48)                                   # emitter collar
    _cyl(bm, 0, 0, 0.262, 0.268, 0.138, 0, seg=48)
    for k in range(4):                                                             # four clamps round it
        _box(bm, -0.018, 0.018, -0.19, -0.125, 0.232, 0.255, rot(k * math.pi / 2 + math.pi / 4), 0, bevel=0.005)
    _ring(bm, 0, 0, 0.098, 0.112, 0.2685, 5)                                        # glow round the dome
    before = set(bm.faces)
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=0.09,
                              matrix=Matrix.Translation((0, 0, EMIT_Z - 0.0378)) @ Matrix.Diagonal((1, 1, 0.42, 1)))
    for f in set(bm.faces) - before:
        f.material_index = 4                                                        # the emitter dome itself


def _b_proj_halo(bm):
    """Floor glow round the projector: the island strip band on a circle (core line just outside the shell)."""
    r = PROJ_R + 0.03
    _uv_band(bm, _circle(0, 0, r + LED_HALF, 64), _circle(0, 0, r - LED_HALF, 64), 0.003, 0)


def _b_beam(bm):
    """Light fan from the emitter to the glass: circle -> flat ellipse; UV v = 0 at the emitter, 1 at the glass."""
    uv = bm.loops.layers.uv.verify()
    n, z0, z1 = 48, EMIT_Z - 0.01, BOARD_Z - 0.02
    lo = [bm.verts.new((0.07 * math.cos(2 * math.pi * i / n), 0.07 * math.sin(2 * math.pi * i / n), z0)) for i in range(n)]
    hi = [bm.verts.new(((BOARD_W / 2 - 0.15) * math.cos(2 * math.pi * i / n), 0.05 * math.sin(2 * math.pi * i / n), z1))
          for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        for loop, c in zip(f.loops, ((i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1))):
            loop[uv].uv = c


def _b_screen(bm):
    """The glass itself (XZ plane, facing -Y, UV 0..1); the dashboard draws the board's live content on it."""
    uv = bm.loops.layers.uv.verify()
    w, z0, z1 = BOARD_W / 2, BOARD_Z, BOARD_Z + BOARD_H
    vs = [bm.verts.new(p) for p in ((-w, 0, z0), (w, 0, z0), (w, 0, z1), (-w, 0, z1))]
    f = bm.faces.new(vs)
    for loop, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = c


def _b_board_frame(bm):
    """Blender preview of the edge the dashboard's glass shader draws: a hairline of light and thin corner brackets
    2.8 cm outside the glass. Materials: 0 glow, 1 core."""
    w, h, z0 = BOARD_W / 2, BOARD_H, BOARD_Z
    out = [(u, v + z0 + h / 2) for u, v in _rrect(-w - 0.004, w + 0.004, -h / 2 - 0.004, h / 2 + 0.004, 0.064, 8)]
    inn = [(u, v + z0 + h / 2) for u, v in _rrect(-w, w, -h / 2, h / 2, 0.06, 8)]
    _rim(bm, out, inn, -0.002, 0.002, 1)
    L, t, o = 0.14, 0.006, 0.028
    for sx in (-1, 1):
        for sz, zc in ((-1, z0), (1, z0 + h)):
            x, zz = sx * (w + o), zc + sz * o
            _box(bm, min(x, x - sx * L), max(x, x - sx * L), -0.003, 0.003, zz - t / 2, zz + t / 2, I, 1)
            _box(bm, x - t / 2, x + t / 2, -0.003, 0.003, min(zz, zz - sz * L), max(zz, zz - sz * L), I, 1)


def _gradient_mat(name, rgb_glow, rgb_core, kind, emit=3.0):
    """Blender preview of the dashboard's strip / beam shaders (the dashboard replaces these materials by name).
    kind 'strip': SAMS falloff across UV u (core 3.4 cm, glow exp); kind 'beam': fades up UV v."""
    m = _mat(name, rgb_glow, rough=0.3, emit=emit, alpha=0.5)
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    for n in [n for n in nt.nodes if n.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL')]:
        nt.nodes.remove(n)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['UV'], sep.inputs[0])

    def op(o, a, b_=None, c=None):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = o
        for k, v in enumerate((a, b_, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[k].default_value = v
            else:
                nt.links.new(v, n.inputs[k])
        return n.outputs[0]
    if kind == 'strip':
        d = op('MULTIPLY', op('ABSOLUTE', op('MULTIPLY_ADD', sep.outputs['X'], 2.0, -1.0)), LED_HALF)
        glow = op('ADD', op('MULTIPLY', op('EXPONENT', op('MULTIPLY', op('MULTIPLY', d, d), -1 / 0.075 ** 2)), 0.62),
                  op('MULTIPLY', op('EXPONENT', op('MULTIPLY', d, -1 / (0.075 * 2.4))), 0.16))
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'
        nt.links.new(d, mr.inputs['Value'])
        mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = LED_CORE / 2, LED_CORE
        mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = 1.0, 0.0
        core = mr.outputs[0]
        alpha = op('MAXIMUM', core, glow)
    else:
        core = op('POWER', op('SUBTRACT', 1.0, sep.outputs['Y']), 3.0)
        alpha = op('MULTIPLY', op('POWER', op('SUBTRACT', 1.0, sep.outputs['Y']), 1.4), 0.35)
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    sock = lambda c, i: next(s for s in c if s.identifier == i)        # Mix has a Float/Vector/Color socket per name
    nt.links.new(core, sock(mix.inputs, 'Factor_Float'))
    sock(mix.inputs, 'A_Color').default_value = (*rgb_glow, 1)
    sock(mix.inputs, 'B_Color').default_value = (*rgb_core, 1)
    nt.links.new(sock(mix.outputs, 'Result_Color'), b.inputs['Base Color'])
    nt.links.new(sock(mix.outputs, 'Result_Color'), b.inputs['Emission Color'])
    nt.links.new(alpha, b.inputs['Alpha'])
    return m


def sams_gate():
    """Build only the security gate into SAMS_Office with the scene's materials (no full sams_scene rebuild)."""
    import bmesh
    old = bpy.data.objects.get('SAMS_Gate')
    if old:
        bpy.data.objects.remove(old, do_unlink=True)
    names = ('M_Desk_White', 'M_Desk_Grey', 'M_Desk_Dark', 'M_Desk_LED', 'M_Desk_Feet', 'M_LED_Core', 'M_LED_Glow')
    bm = bmesh.new()
    _b_gate(bm)
    ob = bpy.data.objects.new('SAMS_Gate', _bm_to_mesh('SAMS_Gate', bm, *(bpy.data.materials[n] for n in names)))
    bpy.data.collections['SAMS_Office'].objects.link(ob)
    ob.matrix_world = Matrix.Translation((*GATE, FLOOR_TOP))
    return ob


def _desk_mats():
    """SAMS desk (desk.glb texture, lit parts; material roughness 0.6)"""
    return dict(
        dwhite=_mat('M_Desk_White', _srgb('#e6e9ee'), rough=0.6),
        dgrey=_mat('M_Desk_Grey', _srgb('#c9ccd2'), rough=0.6),
        ddark=_mat('M_Desk_Dark', _srgb('#5f6064'), rough=0.5),
        dled=_mat('M_Desk_LED', _srgb('#8fc3f2'), rough=0.3, emit=3.0),
        kbframe=_mat('M_Desk_KbFrame', _srgb('#a3a6ac'), rough=0.5),
        keys=_mat('M_Desk_Keys', _srgb('#eef0f4'), rough=0.45),
        feet=_mat('M_Desk_Feet', _srgb('#2f2f30'), rough=0.6),
    )


def _piece(col, m, made, name, at, yaw, build, *mats, **props):
    """a SAMS piece: bmesh built by `build`, materials m[k] for k in mats, placed at `at` turned `yaw`, extras props"""
    import bmesh
    bm = bmesh.new()
    build(bm)
    ob = bpy.data.objects.new(name, _bm_to_mesh(name, bm, *(m[k] for k in mats)))
    col.objects.link(ob)
    ob.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, 'Z')
    for k, v in props.items():
        ob[k] = v
    made.append(name)
    return ob


def seat_robot(tag, piece=None):
    """tag at its SEATS desk: the desk fitted to its typing hands (stand_fit) as SAMS_Desk_<tag>, the agent stood back
    by its desk_back. piece = sams_scene's builder; without it (one robot rebuilt) only this desk is replaced."""
    if piece is None:
        old = bpy.data.objects.get(f'SAMS_Desk_{tag}')
        if old:
            bpy.data.objects.remove(old, do_unlink=True)
        m, col = _desk_mats(), bpy.data.collections['SAMS_Office']
        piece = lambda *a, **k: _piece(col, m, [], *a, **k)
    (x, y), f = SEATS[tag]
    ob = bpy.data.objects[f'TPL_Robot_{tag}']
    if 'loc0' not in ob:
        ob['loc0'] = [ob.location.x, ob.location.y, ob.location.z]
        ob['rotz0'] = ob.rotation_euler.z
    fit = stand_fit(tag)                              # pose-local: where its hands are
    ob.location = (x, y, ob['loc0'][2])
    ob.rotation_euler.z = _facing((0, f))
    H = ob.location.z + fit['top'] - FLOOR_TOP
    piece(f'SAMS_Desk_{tag}', (x, y + f * fit['dist'], FLOOR_TOP), _facing((0, -f)), _b_desk(H, fit['kb_c']),
          'dwhite', 'dgrey', 'ddark', 'dled', 'kbframe', 'keys', 'feet')
    # owner, 2026-10-17 ("tangannya tembus meja"): the chest touched the desk edge, so each agent stands back until its
    # skinned body clears the desk (desk_clear: 1-5 cm, +1 cm) and find_type_pose() fits the typing arms to the desk top
    ob.location.y -= f * ob.get('desk_back', 0.0)
    bpy.context.view_layer.update()


def desk_clear(tag, clear=0.015, margin=0.01, step=0.0025):
    """arm['desk_back']: how far tag stands back from its desk so its body without the arms is `clear` m off the desk
    at rest and in the typing lean (spine 0.06, head 0.18, as find_type_pose), plus `margin`; the agent is moved back
    by it. Run after seat_robot(tag) with no desk_back yet."""
    import numpy as np
    from mathutils.bvhtree import BVHTree
    arm, body, desk = (bpy.data.objects[n] for n in (f'TPL_Robot_{tag}', f'GEO_Body_{tag}', f'SAMS_Desk_{tag}'))
    armg = {i for i, g in enumerate(body.vertex_groups)
            if g.name.startswith(('Bone_UpperArm', 'Bone_Forearm', 'Bone_Hand', 'Bone_Finger', 'Bone_Thumb'))}
    trunk = np.array([not v.groups or max(v.groups, key=lambda g: g.weight).group not in armg
                      for v in body.data.vertices])
    bvh = BVHTree.FromObject(desk, bpy.context.evaluated_depsgraph_get())
    Mi = desk.matrix_world.inverted()
    back = np.array(arm.matrix_world.to_3x3() @ Vector((0, 1, 0)))
    ad = arm.animation_data
    keep = ad.action if ad else None
    if ad:
        ad.action = None
    P = arm.pose.bones
    saved = {pb.name: tuple(pb.rotation_euler) for pb in P}
    pts = []
    for spine, head in ((0.0, 0.0), (0.06, 0.18)):
        for pb in P:
            pb.rotation_euler = (0, 0, 0)
        P['Bone_Spine'].rotation_euler = (spine, 0, 0); P['Bone_Head'].rotation_euler = (head, 0, 0)
        bpy.context.view_layer.update()
        ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = ev.to_mesh()
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); ev.to_mesh_clear()
        M = np.array(body.matrix_world)
        pts.append((co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])[:len(trunk)][trunk][::2])
    for pb in P:
        pb.rotation_euler = saved[pb.name]
    if ad:
        ad.action = keep
    pts = np.vstack(pts)
    pts = pts[[bvh.find_nearest(Mi @ Vector(p))[3] < clear + 0.15 for p in pts]]       # only what is near the desk
    d = lambda b: min((bvh.find_nearest(Mi @ Vector(p + back * b))[3] for p in pts), default=1.0)
    b = 0.0
    while d(b) < clear and b < 0.15:
        b += step
    arm['desk_back'] = round(b + margin, 4) if b else 0.0
    arm.location += Vector(back * arm['desk_back'])             # behind the agent = its local +Y
    bpy.context.view_layer.update()
    return arm['desk_back'], round(d(arm['desk_back']), 4)


def sams_scene():
    import bmesh
    for n in SAMS_HIDE:
        ob = bpy.data.objects.get(n)
        if ob:
            for o in [ob, *ob.children_recursive]:
                o.hide_set(True); o.hide_render = True; o.hide_viewport = True
    for ob in [o for o in bpy.data.objects if o.name.startswith(('SAMS_', 'ISL_'))]:
        bpy.data.objects.remove(ob, do_unlink=True)
    m = dict(
        # samsai.co island: top #eceef1 rough 0.62, side #e3e6ea rough 0.38 (darkened downward in the dashboard); the
        # strip (core #e9feff, glow #3fe0f2) is a shader in the dashboard - M_LED_Strip is its Blender preview
        top=_mat('M_Island_Top', _srgb('#eceef1'), rough=0.62),
        side=_mat('M_Island_Side', _srgb('#e3e6ea'), rough=0.38),
        strip=_gradient_mat('M_LED_Strip', _srgb('#3fe0f2'), _srgb('#e9feff'), 'strip'),
        core=_mat('M_LED_Core', _srgb('#e9feff'), rough=0.3, emit=4.0),
        glow=_mat('M_LED_Glow', _srgb('#3fe0f2'), rough=0.3, emit=3.0),
        beam=_gradient_mat('M_Holo_Beam', _srgb('#3fe0f2'), _srgb('#e9feff'), 'beam', emit=2.0),
        screen=_mat('M_Holo_Screen', _srgb('#eef3f8'), rough=0.2, emit=0.3, alpha=0.85),
        pglass=_mat('M_Proj_Glass', _srgb('#141a22'), rough=0.12, metal=0.4),
        **_desk_mats(),
    )
    col = bpy.data.collections.get('SAMS_Office') or bpy.data.collections.new('SAMS_Office')
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    made = []
    piece = lambda *a, **k: _piece(col, m, made, *a, **k)

    # island exactly as samsai.co builds it (corner radius, thickness, bevel, strip); only the outline is the owner's.
    # extras `island` on ISL_Slab: the dashboard fits its mirror, strip shader and lights to it
    piece('ISL_Slab', (0, 0, 0), 0, lambda bm: _slab(bm, _rrect(*ISLAND, ISL_R, 16), FLOOR_TOP - ISL_H, FLOOR_TOP, 0, 1,
                                                     bevel=ISL_BEVEL, seg=5), 'top', 'side', island=[*ISLAND, ISL_R])
    piece('ISL_LED', (0, 0, 0), 0, _b_island_strip, 'strip')

    # agents stand at their own desks; each desk fitted to its agent's typing hands (stand_fit)
    for tag in SEATS:
        seat_robot(tag, piece)
    bpy.context.view_layer.update()

    # owner, 2026-10-17: the vault at the front-left edge; the three boards as hologram boards (projector + light fan +
    # floating glass, live content drawn by the dashboard on SAMS_HoloScreen_*) in a row behind the back desks; no plants
    piece('SAMS_Vault', (-4.9, 0.3, FLOOR_TOP), _facing((1, 0)), _b_vault,
          'dwhite', 'dgrey', 'ddark', 'dled', 'feet', 'core', 'glow')
    piece('SAMS_Gate', (*GATE, FLOOR_TOP), 0, _b_gate, 'dwhite', 'dgrey', 'ddark', 'dled', 'feet', 'core', 'glow')
    for key, x in BOARDS:
        at = (x, BOARD_Y, FLOOR_TOP)
        piece(f'SAMS_Projector_{key}', at, 0, _b_projector, 'dwhite', 'dgrey', 'feet', 'pglass', 'core', 'glow')
        piece(f'SAMS_ProjHalo_{key}', at, 0, _b_proj_halo, 'strip')
        piece(f'SAMS_HoloBeam_{key}', at, 0, _b_beam, 'beam')
        piece(f'SAMS_HoloFrame_{key}', at, 0, _b_board_frame, 'glow', 'core')
        piece(f'SAMS_HoloScreen_{key}', at, 0, _b_screen, 'screen', board=key, size=[BOARD_W, BOARD_H])
    return made


# ---------- SAMS "work on the glass" screens, static, so the office shows them in Blender too: over each desk agent a
# header pill, a dark terminal card and a light PLAN card (example content). The dashboard hides SAMS_Holo_* and draws
# the same cluster live from session data (dashboard/public/holo.js).
HOLO_CAMERA = Vector((8.2, -7.6, 9.2))   # the dashboard's home camera, Blender axes
HOLO_DEMO = {
    'Cyan_Code': ('Bengkelin / fix-signup', 'working', 'BASH', 'Run tests', '$ npm test -- signup', 'FAIL', 2, 4,
                  ('Find usages', 'Read validate.ts', 'Fix plus-address', 'Re-run tests')),
    'Green_Chart': ('Bengkelin / dashboard', 'working', 'EDIT', 'Edit file', 'src/ui/chart.ts', 'PASS', 3, 5,
                    ('Read chart data', 'Draw axes', 'Colour by series', 'Add legend')),
    'Purple_Card': ('Bengkelin / kanban', 'working', 'READ', 'Read file', 'docs/kanban.md', 'PASS', 1, 3,
                    ('Read board', 'Group by status', 'Write summary')),
    'Red_Shield': ('Bengkelin / security', 'needs you', 'BASH', 'Run audit', '$ npm audit --production', 'PASS', 4, 4,
                   ('Scan deps', 'Check secrets', 'Review gate', 'Ask approval')),
    'Orange_Database': ('Bengkelin / db', 'working', 'BASH', 'Migrate', '$ npm run migrate', 'PASS', 2, 3,
                        ('Read schema', 'Write migration', 'Run migrate')),
    'Gold_Team': ('Bengkelin / team', 'working', 'READ', 'Read file', 'docs/roadmap.md', 'PASS', 1, 4,
                  ('Read roadmap', 'Split tasks', 'Assign agents', 'Post plan')),
    'Green_Gear': ('Bengkelin / build', 'working', 'BASH', 'Build', '$ npm run build', 'PASS', 3, 3,
                   ('Install deps', 'Compile', 'Bundle')),
    'Pink_Headset': ('Bengkelin / support', 'needs you', 'EDIT', 'Edit file', 'docs/faq.md', 'PASS', 2, 4,
                     ('Read tickets', 'Draft answers', 'Update FAQ', 'Ask review')),
}


def _text_into(bm, body, size, M, mat):
    """Text as mesh faces in bm: laid in the card plane (local XZ, facing -Y) by M."""
    cu = bpy.data.curves.new('tmp_text', 'FONT')
    cu.body, cu.size = body, size
    ob = bpy.data.objects.new('tmp_text', cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob, do_unlink=True); bpy.data.curves.remove(cu)
    me.transform(M @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    before = set(bm.faces)
    bm.from_mesh(me)
    for f in set(bm.faces) - before:
        f.material_index = mat
    bpy.data.meshes.remove(me)


def _disc(bm, M, r, mat):
    import bmesh
    before = set(bm.verts)
    bmesh.ops.create_circle(bm, cap_ends=True, segments=20, radius=r,
                            matrix=M @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    new = set(bm.verts) - before
    for f in {f for v in new for f in v.link_faces}:
        f.material_index = mat


def _b_holo(area, state, tool, label, cmd, result, done, total, steps):
    # materials: 0 light glass, 1 dark glass, 2 ink, 3 terminal ink, 4 green, 5 red, 6 accent, 7 muted
    def b(bm):
        T = lambda x, y, z, rz=0: Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z')
        accent = 5 if state == 'needs you' else 6
        # header pill
        P = T(0.02, 0, 0.42)
        _box(bm, -0.51, 0.51, -0.004, 0.004, -0.05, 0.05, lambda v: P @ v, 0, bevel=0.03, seg=6)
        _text_into(bm, 'Claude', 0.042, P @ Matrix.Translation((-0.47, -0.006, -0.015)), 2)
        _text_into(bm, '·  ' + area, 0.038, P @ Matrix.Translation((-0.31, -0.006, -0.015)), 7)
        _disc(bm, P @ Matrix.Translation((0.25, -0.006, 0.0)), 0.012, accent)
        _text_into(bm, state, 0.038, P @ Matrix.Translation((0.28, -0.006, -0.014)), accent)
        # terminal card (dark)
        C = T(-0.35, -0.03, 0.02, 0.14)
        _box(bm, -0.32, 0.32, -0.005, 0.005, -0.21, 0.21, lambda v: C @ v, 1, bevel=0.012)
        _text_into(bm, tool, 0.036, C @ Matrix.Translation((-0.28, -0.007, 0.14)), 7)
        _text_into(bm, label, 0.04, C @ Matrix.Translation((-0.15, -0.007, 0.14)), 3)
        _box(bm, -0.28, 0.28, -0.007, -0.006, 0.115, 0.118, lambda v: C @ v, 7)
        _text_into(bm, cmd, 0.036, C @ Matrix.Translation((-0.28, -0.007, 0.04)), 3)
        _text_into(bm, result, 0.04, C @ Matrix.Translation((-0.28, -0.007, -0.16)), 4 if result == 'PASS' else 5)
        # PLAN card (light)
        L = T(0.35, 0, -0.02, -0.14)
        _box(bm, -0.32, 0.32, -0.005, 0.005, -0.25, 0.25, lambda v: L @ v, 0, bevel=0.012)
        _text_into(bm, 'PLAN', 0.036, L @ Matrix.Translation((-0.28, -0.007, 0.18)), 7)
        _text_into(bm, f'{done} of {total}', 0.05, L @ Matrix.Translation((0.12, -0.007, 0.175)), 2)
        _box(bm, -0.28, 0.28, -0.007, -0.006, 0.145, 0.153, lambda v: L @ v, 7)
        _box(bm, -0.28, -0.28 + 0.56 * done / total, -0.008, -0.0065, 0.145, 0.153, lambda v: L @ v, 4)
        for i, s in enumerate(steps[:4]):
            z = 0.08 - i * 0.085
            _disc(bm, L @ Matrix.Translation((-0.26, -0.008, z + 0.012)), 0.016, 4 if i < done else accent)
            _text_into(bm, s, 0.036, L @ Matrix.Translation((-0.22, -0.007, z)), 2 if i < done else 7)
    return b


def sams_holo(tags=None):
    """Static holo clusters over the desk agents (run after sams_scene); tags = only those robots'."""
    import bmesh
    for ob in [o for o in bpy.data.objects if o.name.startswith('SAMS_Holo_')
               and (tags is None or o.name[len('SAMS_Holo_'):] in tags)]:
        bpy.data.objects.remove(ob, do_unlink=True)
    mats = [
        _mat('M_Holo_Light', (0.93, 0.95, 0.97), rough=0.15, emit=0.25, alpha=0.88),
        _mat('M_Holo_Dark', (0.025, 0.032, 0.036), rough=0.2, alpha=0.92),
        _mat('M_Holo_Ink', (0.012, 0.016, 0.03), rough=0.5),
        _mat('M_Holo_TermInk', (0.8, 0.86, 0.88), rough=0.5, emit=1.0),
        _mat('M_Holo_Green', (0.05, 0.55, 0.2), rough=0.5, emit=1.0),
        _mat('M_Holo_Red', (0.85, 0.12, 0.12), rough=0.5, emit=1.0),
        _mat('M_Holo_Accent', (1.0, 0.42, 0.08), rough=0.5, emit=1.0),
        _mat('M_Holo_Muted', (0.25, 0.28, 0.33), rough=0.5),
    ]
    col = bpy.data.collections['SAMS_Office']
    made = []
    for tag, demo in HOLO_DEMO.items():
        if tags is not None and tag not in tags:
            continue
        ob = bpy.data.objects[f'TPL_Robot_{tag}']
        fwd = (ob.matrix_world.to_3x3() @ Vector((0, -1, 0)))
        fwd.z = 0; fwd.normalize()
        # backs to the camera: over the desk in front (SAMS); facing it: behind them (same rule as office3d.js)
        facing = fwd.dot(Vector((HOLO_CAMERA.x - ob.location.x, HOLO_CAMERA.y - ob.location.y, 0))) > 0
        at = ob.location + fwd * (-0.45 if facing else 0.6)
        at.z = ob.location.z + (1.5 if facing else 1.12)
        to_cam = Vector((HOLO_CAMERA.x - at.x, HOLO_CAMERA.y - at.y, 0)).normalized()
        bm = bmesh.new()
        _b_holo(*demo)(bm)
        name = f'SAMS_Holo_{tag}'
        o = bpy.data.objects.new(name, _bm_to_mesh(name, bm, *mats))
        col.objects.link(o)
        o.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(_facing(to_cam), 4, 'Z')
        made.append(name)
    return made


# ---------- SAMS-style motion (owner, 2026-10-16): the robots type, raise a hand when they need you, nod when a turn is
# done and breathe when idle — as Actions per robot (exported to the GLB; dashboard/public/office3d.js plays them by
# session status). Axes measured on the rig (armature space, front = -Y): upper arm +X = forward/up, right arm -Z / left
# arm +Z = out to the side, forearm +X = fold (guide limit 0..120°), head +X = nod down, head Y = turn, spine +X = lean,
# root Y = turn the whole body (SAMS: an agent that needs you turns round to face you and raises a hand).
# Legs are never keyed, so seated robots stay seated. The pose from the file is kept in the property `pose0`.
MOTION_BONES = ('Bone_Root', 'Bone_Hand_L', 'Bone_Hand_R', 'Bone_Spine', 'Bone_Chest', 'Bone_Neck', 'Bone_Head', 'Bone_UpperArm_L', 'Bone_UpperArm_R',
                'Bone_Forearm_L', 'Bone_Forearm_R', 'Bone_Thigh_L', 'Bone_Thigh_R', 'Bone_Calf_L', 'Bone_Calf_R',
                'Bone_Foot_L', 'Bone_Foot_R') + tuple(f'Bone_Finger{f}_{j}_{s}' for f in '1234' for j in (1, 2, 3) for s in 'LR') \
    + tuple(f'Bone_Thumb_{j}_{s}' for j in (1, 2, 3) for s in 'LR')
# finger bones come from sams_hands(): four fingers of three phalanges and a thumb per hand, each rigid on its bone
# legs are keyed only by 'walk' (played for standing robots); every other clip holds them at the file pose
FPS = 24
TAU = 2 * math.pi


def _clip_typing(t, b):
    # 6 s loop shaped on SAMS's motion-captured 'typing' (decoded, learning only; owner, 2026-10-17: "ketika agen ketik
    # keyboard kok ga mirip dengan sams", then "jarinya loh"): the body stays still, the head glances down at the keys
    # and back up to the screen (SAMS: head +-12 deg, neck +-6), the arms barely move (2-6 deg), the palms face down
    # (the hand's turn about its length, measured per robot in sams_actions) with the fingers curved over the keys, and
    # every finger taps from its knuckle on its own rhythm, 1-2 times a second, in bursts with short pauses. Shoulder
    # Euler uL / uR and elbows eL / eR per robot from find_type_pose(): at e - 0.08 the fingertips are 5 mm over the
    # desk, so a press never goes lower than that; a tap lifts a finger and drops it back, never lower.
    tp = b['type']
    uL, eL, hL, uR, eR, hR = tp[0:3], tp[3], tp[4:7], tp[7:10], tp[10], tp[11:14]
    burst = 0.55 + 0.45 * math.sin(2 * TAU * t + 0.6)               # two bursts per loop

    def press(k, ph):                                                # k sharp presses per loop
        return max(0.0, math.sin(k * TAU * t + ph)) ** 6
    pl = burst * (0.6 * press(9, 0.0) + 0.4 * press(13, 1.7))
    pr = burst * (0.6 * press(11, 2.1) + 0.4 * press(14, 0.4))
    u = (t % 0.5 - 0.3) / 0.14                                       # a glance down at the keys twice per loop
    glance = math.sin(math.pi * u) ** 2 if 0 < u < 1 else 0.0
    out = {'Bone_UpperArm_L': (uL[0] + 0.02 * math.sin(TAU * t), uL[1], uL[2] - 0.02 * math.sin(2 * TAU * t)),
           'Bone_UpperArm_R': (uR[0] + 0.02 * math.sin(TAU * t + 1.3), uR[1], uR[2] + 0.03 * math.sin(TAU * t + 0.4)),
           'Bone_Forearm_L': (eL - 0.03 - 0.05 * pl, 0, 0), 'Bone_Forearm_R': (eR - 0.03 - 0.05 * pr, 0, 0),
           # wrist: palm down, lifting a little as the fingers work (curl axis Z: +Z curls the right hand, -Z the left)
           'Bone_Hand_L': (hL[0], hL[1], hL[2] + TYPE_WRIST * pl), 'Bone_Hand_R': (hR[0], hR[1], hR[2] - TYPE_WRIST * pr),
           'Bone_Neck': (0.05 * glance, 0, 0),
           'Bone_Head': (0.08 + 0.16 * glance, 0.05 * math.sin(TAU * t + 0.9), b['Bone_Head'][2]),
           'Bone_Spine': (0.05 + 0.01 * math.sin(2 * TAU * t), 0, 0)}
    for i, s in enumerate('LR'):                                     # own rhythm per finger: 7-12 taps per loop
        out.update(_hand(s, 'type', [TYPE_TAP * burst * press((7, 11, 9, 12, 8, 10)[(k + 3 * i) % 6], 1.3 * k + 2.2 * i)
                                     for k in range(1, 5)]))
    return out


TYPE_WRIST = 0.06                       # wrist lift as the fingers work
TYPE_TAP = 0.3                          # finger lift from the knuckle before each strike (rad)
# the hands (sams_hands: rigid pieces on their own bones, so the wrist turns freely and every finger bends at each joint).
# Curl per phalanx (knuckle, middle, tip) of the four fingers, then of the thumb; +Z curls the right hand, -Z the left.
HAND_POSES = {'rest': ((0.25, 0.35, 0.3), (0.1, 0.2, 0.15)),      # relaxed, slightly curved
              'open': ((0.04, 0.06, 0.04), (-0.15, 0.05, 0.05)),  # flat, thumb out: the wave, presenting
              'type': ((0.45, 0.55, 0.35), (0.25, 0.3, 0.2)),     # curved over the keys
              'fist': ((1.45, 1.55, 1.2), (0.7, 0.9, 0.7))}       # approve's fist pump, and pointing (index straight)
# the hand's turn about its length per clip, measured per robot on its pose (sams_actions): which way the palm faces
PALM_FACES = {'raise': 'camera', 'present': 'up', 'point': 'down', 'tap': 'down'}   # typing: the hand from find_type_pose


def _hand(s, pose, taps=None, point=False):
    """finger bone rotations of hand s (L / R) in HAND_POSES[pose]; taps: per finger (1-4) knuckle lift; point: the
    index finger straight"""
    sg = 1 if s == 'R' else -1
    fc, tc = HAND_POSES[pose]
    out = {}
    for i, f in enumerate('1234'):
        c = HAND_POSES['open'][0] if point and f == '1' else fc
        for j in range(3):
            out[f'Bone_Finger{f}_{j + 1}_{s}'] = (0, 0, sg * (c[j] - (taps[i] if taps and j == 0 else 0.0)))
    for j in range(3):
        out[f'Bone_Thumb_{j + 1}_{s}'] = (0, 0, sg * tc[j])
    return out


def _palm_to(arm, s, want):
    """the turn of hand s about its length (its ZYX Euler y) that faces its palm most along world direction want(hand
    position), the arm as posed now. Palm normal, bone space: -X right hand, +X left (measured on sams_hands)."""
    hb = arm.pose.bones[f'Bone_Hand_{s}']
    hb.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()
    M = arm.matrix_world @ hb.matrix
    sg = -1 if s == 'R' else 1
    a, c = M.to_3x3() @ Vector((sg, 0, 0)), M.to_3x3() @ Vector((0, 0, -sg))
    w = want(M.translation)
    return math.atan2(w.dot(c), w.dot(a))


def _clip_raise(t, b):
    return {'Bone_Root': (0, b['turn'], 0),
            # per robot from find_raise_pose(): the highest raise whose hand stays clear of the head over the wave;
            # the wave is the elbow (guide limit 0..120 deg)
            'Bone_UpperArm_R': (b['raise'][0], 0, b['raise'][1]),
            'Bone_Forearm_R': (max(0.0, b['raise'][2] + 0.25 * math.sin(3 * TAU * t)), 0, 0),
            # the open hand, its palm turned to the dashboard camera
            'Bone_Hand_R': (0, b['twist']['raise'][1], 0), **_hand('R', 'open'),
            'Bone_UpperArm_L': (0.1, 0, 0), 'Bone_Forearm_L': (0.2, 0, 0),
            'Bone_Head': (-0.12, 0, 0.08), 'Bone_Spine': (-0.03, 0, 0)}


def _clip_nod(t, b):
    return {'Bone_Head': (0.14 * (1 - math.cos(2 * TAU * t)), b['Bone_Head'][1], b['Bone_Head'][2])}


def _clip_idle(t, b):
    s = math.sin(TAU * t)
    return {'Bone_Spine': (b['Bone_Spine'][0] + 0.02 * s, 0, 0),
            'Bone_Head': (b['Bone_Head'][0], 0.12 * s, b['Bone_Head'][2]),
            'Bone_UpperArm_L': (b['Bone_UpperArm_L'][0] + 0.03 * s, *b['Bone_UpperArm_L'][1:]),
            'Bone_UpperArm_R': (b['Bone_UpperArm_R'][0] + 0.03 * s, *b['Bone_UpperArm_R'][1:])}


def _clip_error(t, b):                  # slumped, head shaking "no"
    return {'Bone_Spine': (0.12, 0, 0), 'Bone_Head': (0.3, 0.35 * math.sin(2 * TAU * t), 0),
            'Bone_UpperArm_L': (0.05, 0, 0), 'Bone_UpperArm_R': (0.05, 0, 0),
            'Bone_Forearm_L': (0.15, 0, 0), 'Bone_Forearm_R': (0.15, 0, 0)}


def _clip_present(t, b):                # turned to the room, both hands open out ("here's what I did")
    s = math.sin(TAU * t)
    return {'Bone_Root': (0, b['turn'], 0),
            'Bone_UpperArm_L': (1.0, 0, 0.45 + 0.05 * s), 'Bone_UpperArm_R': (1.0, 0, -0.45 - 0.05 * s),
            'Bone_Forearm_L': (0.7 + 0.1 * s, 0, 0), 'Bone_Forearm_R': (0.7 + 0.1 * s, 0, 0),
            'Bone_Hand_L': (0, b['twist']['present'][0], 0), 'Bone_Hand_R': (0, b['twist']['present'][1], 0),
            **_hand('L', 'open'), **_hand('R', 'open'),                  # open hands, palms up
            'Bone_Head': (-0.05, 0.1 * s, 0)}


def _clip_bow(t, b):                    # turned to the room, a small bow with two nods
    return {'Bone_Root': (0, b['turn'], 0), 'Bone_Spine': (0.1 * (1 - math.cos(TAU * t)), 0, 0),
            'Bone_Head': (0.14 * (1 - math.cos(2 * TAU * t)), 0, 0)}


def _clip_approve(t, b):                # turned to the room, fist pumps twice + nod (SAMS "approve")
    return {'Bone_Root': (0, b['turn'], 0),
            'Bone_UpperArm_R': (b['raise'][0], 0, b['raise'][1]),
            'Bone_Forearm_R': (min(1.9, 0.2 + 1.0 * abs(math.sin(2 * TAU * t))), 0, 0), **_hand('R', 'fist'),
            'Bone_Head': (0.12 * (1 - math.cos(2 * TAU * t)), 0, 0)}


def _clip_point(t, b):                  # right arm straight ahead at the teammate who needs you (yaw set in the dashboard)
    s = math.sin(TAU * t)
    return {'Bone_UpperArm_R': (1.8 + 0.05 * s, 0, 0.15), 'Bone_Forearm_R': (0.05, 0, 0),
            'Bone_Hand_R': (0, b['twist']['point'][1], 0), **_hand('R', 'fist', point=True),   # the index finger points
            'Bone_UpperArm_L': (0.1, 0, 0), 'Bone_Head': (0.05, 0, 0), 'Bone_Spine': (-0.04, 0, 0)}


def _clip_talk(t, b):                   # chatting (owner, 2026-10-17: idle agents 'ngobrol'): explaining with both hands in
    # turn, small head bobs - no Bone_Root turn, the dashboard yaws the robot toward its partner
    s, c = math.sin(2 * TAU * t), math.sin(TAU * t + 0.8)
    return {'Bone_UpperArm_L': (0.6 + 0.1 * c, 0, 0.3), 'Bone_UpperArm_R': (0.65 + 0.14 * s, 0, -0.3),
            'Bone_Forearm_L': (0.85 + 0.2 * c, 0, 0), 'Bone_Forearm_R': (0.95 + 0.3 * s, 0, 0),
            'Bone_Head': (0.05 * math.sin(3 * TAU * t), 0.08 * c, b['Bone_Head'][2]), 'Bone_Spine': (0.02, 0, 0)}


# idle activities (owner, 2026-10-17: "jangan dibuat ngobrol terus ... jalan jalan, atau mengecek papan"): office3d.js
# walks the free agents to the boards / the vault / round the island and plays these where they stop
def _clip_look(t, b):                   # looking round: the head turns left, lingers, turns right; the chest follows a little
    h = math.sin(TAU * t)
    h *= 1.5 - 0.5 * h * h              # quicker through the middle, lingering at each side
    return {'Bone_Head': (-0.05, 0.55 * h, 0), 'Bone_Chest': (0, 0.14 * h, 0),
            'Bone_UpperArm_L': (0.06, 0, 0.04), 'Bone_UpperArm_R': (0.06, 0, -0.04)}


def _clip_read(t, b):                   # reading a board: arms loosely folded in front, head up at the board, a slow sway
    # and late in the loop a small nod, as if it agrees with the card
    s = math.sin(TAU * t)
    nod = 0.1 * math.sin(math.pi * (t - 0.7) / 0.3) ** 2 if t > 0.7 else 0.0
    return {'Bone_UpperArm_L': (READ[0], 0, -READ[1]), 'Bone_UpperArm_R': (READ[0], 0, READ[1]),
            'Bone_Forearm_L': (READ[2], 0, 0), 'Bone_Forearm_R': (READ[2] + 0.1, 0, 0),
            'Bone_Head': (-0.2 + nod, 0.07 * s, 0.04 * s), 'Bone_Spine': (-0.02, 0, 0)}


def _clip_stretch(t, b):                # stretching: both arms up and out (each robot's tested raise pose, mirrored for the
    # left), leaning back with the head up; then down again and two shoulder rolls
    up = math.sin(math.pi * min(1.0, t / 0.62)) ** 2
    roll = math.sin(2 * TAU * (t - 0.62) / 0.38) if t > 0.62 else 0.0
    x, z, _ = b['raise']
    return {'Bone_UpperArm_R': (x * up + 0.15 * roll, 0, z * up - 0.05), 'Bone_UpperArm_L': (x * up - 0.15 * roll, 0, -z * up + 0.05),
            'Bone_Forearm_R': (0.12 * up, 0, 0), 'Bone_Forearm_L': (0.12 * up, 0, 0),
            **(_hand('L', 'open') if up > 0.5 else {}), **(_hand('R', 'open') if up > 0.5 else {}),
            'Bone_Spine': (-0.07 * up, 0, 0), 'Bone_Head': (-0.18 * up, 0, 0)}


def _clip_tap(t, b):                    # pressing the vault's keypad (0.62 m up, the shoulder is at 0.5 m): right arm reaching
    # forward and a little up, three presses in the first half, then a look at the result
    p = 0.5 * (1 - math.cos(6 * TAU * t)) if t < 0.5 else 0.0
    look = 0.06 * math.sin(math.pi * (t - 0.5) / 0.5) if t > 0.5 else 0.0
    return {'Bone_UpperArm_R': (1.65 + 0.08 * p, 0, 0.12), 'Bone_Forearm_R': (0.35 - 0.3 * p, 0, 0),
            'Bone_Hand_R': (0, b['twist']['tap'][1], 0), **_hand('R', 'fist', point=True),     # pressing with the index
            'Bone_UpperArm_L': (0.1, 0, 0.05), 'Bone_Forearm_L': (0.25, 0, 0),
            'Bone_Head': (0.1 + look, 0, 0), 'Bone_Spine': (0.04 + 0.05 * p, 0, 0)}


def _clip_turn(t, b):                   # small steps on the spot while the dashboard turns the robot round
    ph = 3 * TAU * t
    l, r = max(0.0, math.sin(ph)), max(0.0, -math.sin(ph))
    return {'Bone_Thigh_L': (0.2 * l, 0, 0), 'Bone_Thigh_R': (0.2 * r, 0, 0),
            'Bone_Calf_L': (-0.35 * l, 0, 0), 'Bone_Calf_R': (-0.35 * r, 0, 0),
            'Bone_Foot_L': (-0.15 * l, 0, 0), 'Bone_Foot_R': (-0.15 * r, 0, 0),       # soles level: foot = thigh + calf
            'Bone_UpperArm_L': (-0.1 * math.sin(ph), 0, 0.08), 'Bone_UpperArm_R': (0.1 * math.sin(ph), 0, -0.08),
            'Bone_Forearm_L': (0.25, 0, 0), 'Bone_Forearm_R': (0.25, 0, 0), 'Bone_Head': (0.02, 0, 0)}


READ = (0.45, 0.35, 1.45)               # read: upper arm forward, inward, elbow fold (checked on the rig for no self-contact)


def _clip_walk(t, b):                   # in place: 3 strides per 3 s; the dashboard moves the robot along its path
    ph = 3 * TAU * t
    sw = math.sin(ph)
    # short legs, short steps (owner, 2026-10-17: "malah jalannya seperti melompat" - a 0.4 rad swing and 0.6 knee read
    # as a kick and a hop): thigh +-0.25, the knee bends only on the leg swinging forward
    tl, tr = 0.25 * sw, -0.25 * sw
    cl, cr = -0.45 * max(0.0, math.cos(ph)), -0.45 * max(0.0, -math.cos(ph))
    # soles level: the foot bone turns the other way round to the leg bones (measured), so foot = thigh + calf
    return {'Bone_Thigh_L': (tl, 0, 0), 'Bone_Thigh_R': (tr, 0, 0),
            'Bone_Calf_L': (cl, 0, 0), 'Bone_Calf_R': (cr, 0, 0),
            'Bone_Foot_L': (tl + cl, 0, 0), 'Bone_Foot_R': (tr + cr, 0, 0),
            'Bone_UpperArm_L': (-0.25 * sw, 0, 0), 'Bone_UpperArm_R': (0.25 * sw, 0, 0),
            'Bone_Forearm_L': (0.3, 0, 0), 'Bone_Forearm_R': (0.3, 0, 0),
            'Bone_Head': (0.02 * math.cos(2 * ph), 0, 0)}


CLIPS = {'typing': (_clip_typing, 6.0), 'raise': (_clip_raise, 3.0), 'nod': (_clip_nod, 3.0), 'idle': (_clip_idle, 3.0),
         'error': (_clip_error, 3.0), 'present': (_clip_present, 3.0), 'bow': (_clip_bow, 3.0),
         'approve': (_clip_approve, 3.0), 'point': (_clip_point, 3.0), 'walk': (_clip_walk, 3.0),
         'talk': (_clip_talk, 3.0), 'look': (_clip_look, 3.0), 'read': (_clip_read, 3.0), 'stretch': (_clip_stretch, 3.0),
         'tap': (_clip_tap, 3.0), 'turn': (_clip_turn, 3.0)}  # seamless loops (typing 6 s: its rhythm doesn't show)
SHOWCASE = {'Cyan_Code': 'typing', 'Green_Chart': 'point', 'Purple_Card': 'present', 'Red_Shield': 'raise',
            'Gold_Team': 'walk', 'Orange_Database': 'error', 'Green_Gear': 'bow', 'Pink_Headset': 'approve'}


GROUNDED = ('walk', 'turn')                # clips that move the legs: kept on the floor by ground_clip()


def _lowest(body):
    import numpy as np
    bpy.context.view_layer.update()
    ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m = ev.to_mesh()
    co = np.empty(len(m.vertices) * 3); m.vertices.foreach_get('co', co)
    ev.to_mesh_clear()
    M = np.array(body.matrix_world)
    return float((co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])[:, 2].min())


def ground_clip(arm, n, rest_low):
    """Owner, 2026-10-17 ("ini ketika jalan tembus ga sih"): a swinging leg dropped the soles 3-9 cm under the floor.
    Measured per key on the skinned body: Bone_Root moves up or down by exactly how far the lowest point is from the
    file pose's soles, so the planted foot stays on the floor - neither sunk nor floating ("seperti melompat")."""
    tag = arm.name[len('TPL_Robot_'):]
    body, pb = bpy.data.objects[f'GEO_Body_{tag}'], arm.pose.bones['Bone_Root']
    up = (arm.matrix_world.to_3x3() @ pb.bone.matrix_local.to_3x3()).inverted() @ Vector((0, 0, 1))
    lifts = []
    for f in range(0, n + 1, 2):
        bpy.context.scene.frame_set(1 + f)
        lifts.append((f, rest_low - _lowest(body)))   # signed: down too, so the planted foot never floats
    for f, lift in lifts:
        pb.location = up * lift
        pb.keyframe_insert('location', frame=1 + f, group='Bone_Root')
    pb.location = (0, 0, 0)


def sams_actions(play=True):
    for a in [a for a in bpy.data.actions if a.name.split('_')[-1] in CLIPS and a.name.startswith(('Cyan', 'Green', 'Purple', 'Red', 'Gold', 'Orange', 'Pink'))]:
        bpy.data.actions.remove(a)
    made = []
    for tag in SHOWCASE:
        arm = bpy.data.objects[f'TPL_Robot_{tag}']
        if arm.animation_data:                  # read the file pose, not whatever frame a clip is showing
            arm.animation_data.action = None
            for pb in arm.pose.bones:
                pb.rotation_euler = arm.get('pose0', {}).get(pb.name, (0, 0, 0))
                pb.location = (0, 0, 0)         # a walk's root lift must not count as the standing pose
        for s in 'LR':                          # hand: curl (Z) in the hand, then its turn about its length (Y)
            arm.pose.bones[f'Bone_Forearm_{s}'].rotation_mode = 'XYZ'
            arm.pose.bones[f'Bone_Hand_{s}'].rotation_mode = 'ZYX'
        bones = [n for n in MOTION_BONES if n in arm.pose.bones]
        pose0 = {n: v for n, v in dict(arm.get('pose0', {})).items() if n in arm.pose.bones}
        pose0.update({n: list(v) for s in 'LR' for n, v in _hand(s, 'rest').items()})   # fingers relaxed
        for n in bones:
            if n not in pose0:
                pose0[n] = list(arm.pose.bones[n].rotation_euler)
        arm['pose0'] = pose0
        base = {n: tuple(v) for n, v in arm['pose0'].items()}
        base['raise'] = tuple(arm.get('raise_pose', (-0.4, -2.0, 0.6)))
        base['type'] = tuple(arm['type_pose'])
        # clips that face the room turn the robot round only if it has its back to the dashboard camera
        fwd = arm.matrix_world.to_3x3() @ Vector((0, -1, 0))
        base['turn'] = 0.0 if fwd.dot(Vector((HOLO_CAMERA.x - arm.location.x, HOLO_CAMERA.y - arm.location.y, 0))) > 0 else math.pi
        base['twist'] = {c: (0.0, 0.0) for c in PALM_FACES}
        faces = {'down': lambda p: Vector((0, 0, -1)), 'camera': lambda p: (HOLO_CAMERA - p).normalized(),
                 'up': lambda p: (Vector((0, 0, 1)) + (HOLO_CAMERA - p).normalized()).normalized()}
        for clip, face in PALM_FACES.items():  # each clip's palm turn, on its own first frame
            for k, e in {**{k: base[k] for k in bones}, **CLIPS[clip][0](0.0, base)}.items():
                if k in arm.pose.bones:
                    arm.pose.bones[k].rotation_euler = e
            base['twist'][clip] = tuple(round(_palm_to(arm, s, faces[face]), 3) for s in 'LR')
        arm['palm_twist'] = {c: list(v) for c, v in base['twist'].items()}
        ad = arm.animation_data or arm.animation_data_create()
        rest_low = _lowest(bpy.data.objects[f'GEO_Body_{tag}'])  # file pose: where the soles stand
        for tr in list(ad.nla_tracks):
            ad.nla_tracks.remove(tr)
        for clip, (fn, secs) in CLIPS.items():
            act = bpy.data.actions.new(f'{tag}_{clip}')
            act.use_fake_user = True
            ad.action = act
            n = int(secs * FPS)
            for f in range(0, n + 1, 2):
                vals = {k: base[k] for k in bones}  # 'raise' / 'turn' are parameters, not bones
                vals.update({k: v for k, v in fn(f / n, base).items() if k in arm.pose.bones})
                for name, e in vals.items():
                    pb = arm.pose.bones[name]
                    pb.rotation_euler = e
                    pb.keyframe_insert('rotation_euler', frame=1 + f, group=name)
            if clip in GROUNDED:
                ground_clip(arm, n, rest_low)
            else:                               # root at rest: a walk's lift never carries over into this clip
                rb = arm.pose.bones['Bone_Root']; rb.location = (0, 0, 0)
                for f in (1, 1 + n):
                    rb.keyframe_insert('location', frame=f, group='Bone_Root')
            tr = ad.nla_tracks.new()
            tr.name = act.name
            tr.strips.new(act.name, 1, act)
            tr.mute = True
            made.append(act.name)
        ad.action = bpy.data.actions[f'{tag}_{SHOWCASE[tag]}']
    sc = bpy.context.scene
    sc.render.fps, sc.frame_start, sc.frame_end = FPS, 1, 72
    if play:
        for win in bpy.context.window_manager.windows:
            for area in win.screen.areas:
                if area.type == 'VIEW_3D':
                    with bpy.context.temp_override(window=win, area=area):
                        if not bpy.context.screen.is_animation_playing:
                            bpy.ops.screen.animation_play()
    return made


def fix_shoulder_pivots(tags=None):
    """Guide §3B (pivot on the joint): Bone_UpperArm_* started at the bottom of the shoulder cap, so any arm swing
    swung the cap off the torso ("pecah"). Move each upper-arm bone head to the centre of its shoulder cap (rest pose);
    the rigid Parent-to-Bone parts keep their world place. Only on rigid rigs: sams_shoulders() moves the pivot again
    (pad middle), so a rebuilt robot passes its own tag."""
    import numpy as np
    out = {}
    for arm in [o for o in bpy.data.objects if o.name.startswith('TPL_Robot_')]:
        tag = arm.name[len('TPL_Robot_'):]
        if tags is not None and tag not in tags:
            continue
        arm.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        inv = np.array(arm.matrix_world.inverted())
        heads = {}
        for side in ('L', 'R'):
            cap = bpy.data.objects[f'GEO_Shoulder_{side}_{tag}']
            co = np.empty(len(cap.data.vertices) * 3); cap.data.vertices.foreach_get('co', co)
            v = (np.c_[co.reshape(-1, 3), np.ones(len(co) // 3)] @ (inv @ np.array(cap.matrix_world)).T)[:, :3]
            heads[side] = Vector(((v.min(0) + v.max(0)) / 2).tolist())
        kids = [(o, o.parent_bone, o.matrix_world.copy()) for o in arm.children if o.parent_type == 'BONE']
        vl = bpy.context.view_layer
        for o in bpy.context.selected_objects:
            o.select_set(False)
        arm.hide_set(False); vl.objects.active = arm; arm.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        for side, h in heads.items():
            eb = arm.data.edit_bones[f'Bone_UpperArm_{side}']
            roll = eb.roll
            eb.head = h
            eb.roll = roll
        bpy.ops.object.mode_set(mode='OBJECT')
        vl.update()
        for o, bone, mw in kids:                       # keep every part where it was (rest pose)
            b = arm.data.bones[bone]
            bw = arm.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))
            o.matrix_parent_inverse = bw.inverted() @ mw @ o.matrix_basis.inverted()
        arm.data.pose_position = 'POSE'
        out[tag] = {s: tuple(round(c, 3) for c in h) for s, h in heads.items()}
    vl.update()
    return out


# ---------- Skinned robots, as SAMS does it (owner, 2026-10-16: "Skin seperti SAMS"). The 17 rigid parts were cut from
# one mesh, so a bent joint showed the ragged cut. Here they are joined back into one body (seams welded), each vertex
# weighted to its part's bone, and the weights blended across each joint along the child bone, so elbows and shoulders
# bend like skin. Deviates from the rigging guide (rigid Parent-to-Bone, no weights) by the owner's choice.
# The rigid parts stay in the file, hidden (not exported).


def skin_robot(tag, weld=0.0004, iters=120):
    import bmesh
    import numpy as np
    arm = bpy.data.objects[f'TPL_Robot_{tag}']
    old = bpy.data.objects.get(f'GEO_Body_{tag}')
    if old:
        bpy.data.objects.remove(old, do_unlink=True)
    parts = [o for o in arm.children if o.type == 'MESH' and o.parent_type == 'BONE']
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    to_arm = arm.matrix_world.inverted()
    bm = bmesh.new()
    mats, owner = [], []
    for p in parts:
        me = p.data.copy()
        me.transform(to_arm @ p.matrix_world)
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        n0 = len(bm.verts)
        tmp = bmesh.new(); tmp.from_mesh(me)
        for f in tmp.faces:
            f.material_index = remap[f.material_index] if remap else 0
        tmp.to_mesh(me); tmp.free()
        bm.from_mesh(me)
        owner += [p.parent_bone] * (len(bm.verts) - n0)
        bpy.data.meshes.remove(me)
    bm.verts.ensure_lookup_table()
    lay = bm.verts.layers.int.new('owner')
    names = sorted(set(owner))
    for v, b in zip(bm.verts, owner):
        v[lay] = names.index(b)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)          # weld the cuts back together
    me = bpy.data.meshes.new(f'GEO_Body_{tag}')
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(m)
    for poly in me.polygons:
        poly.use_smooth = True
    body = bpy.data.objects.new(f'GEO_Body_{tag}', me)
    for c in arm.users_collection:
        c.objects.link(body)
    body.parent = arm
    body.matrix_parent_inverse = Matrix()
    # weights: owner bone = 1, then diffused over the welded surface (like smoothing weight paint), so every seam -
    # a ring round the shoulder cap, the elbow, the wrist - turns into a soft band instead of a hard cut
    own = np.empty(len(me.vertices), dtype=np.int32); me.attributes['owner'].data.foreach_get('value', own)
    E = np.empty(len(me.edges) * 2, dtype=np.int32); me.edges.foreach_get('vertices', E); E = E.reshape(-1, 2)
    n = len(me.vertices)
    deg = np.bincount(E[:, 0], minlength=n) + np.bincount(E[:, 1], minlength=n)
    W = {}
    for i, nm in enumerate(names):
        w = (own == i).astype(np.float64)
        for _ in range(iters):
            w = (w + np.bincount(E[:, 0], w[E[:, 1]], n) + np.bincount(E[:, 1], w[E[:, 0]], n)) / (1 + deg)
        W[nm] = w
    tot = sum(W.values())
    W = {k: v / tot for k, v in W.items()}
    for n, wv in W.items():
        vg = body.vertex_groups.new(name=n)
        q = np.round(wv * 64) / 64
        for val in np.unique(q[q > 0]):
            vg.add(np.nonzero(q == val)[0].tolist(), float(val), 'REPLACE')
    me.attributes.remove(me.attributes['owner'])
    mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
    # no Solidify here: on the welded body its inner shell pokes through as white scratches (and the GLB export never
    # applied it anyway)
    for p in parts:                                                   # rigid parts kept, hidden, not exported
        p.hide_set(True); p.hide_render = True; p.hide_viewport = True
    arm.data.pose_position = 'POSE'
    bpy.context.view_layer.update()
    return len(me.vertices), names


def find_raise_pose(tag, gap=0.02):
    """Highest right-arm raise whose hand and forearm stay `gap` m clear of the head over the whole wave (elbow +-0.25),
    measured on the skinned body (heads differ per robot: headsets, visors). Stored as arm['raise_pose'] = (x, z, elbow).
    The SAMS hand (GEO_SamsHand_R) and the visor screen (GEO_Face) count too: sams_shoulders() moved the shoulder pivot
    in and Red's raised hand came to 0.5 mm off its ear pod."""
    import numpy as np
    from mathutils import kdtree
    arm = bpy.data.objects[f'TPL_Robot_{tag}']
    body = bpy.data.objects[f'GEO_Body_{tag}']
    extra_hand = bpy.data.objects.get(f'GEO_SamsHand_R_{tag}')
    extra_head = bpy.data.objects.get(f'GEO_Face_{tag}')
    me = body.data
    n = len(me.vertices)
    idx = {g.name: g.index for g in body.vertex_groups}
    w = {k: np.zeros(n) for k in ('Bone_Hand_R', 'Bone_Forearm_R', 'Bone_Head')}
    for v in me.vertices:
        for e in v.groups:
            for k in w:
                if e.group == idx.get(k):
                    w[k][v.index] = e.weight
    hand = np.nonzero(w['Bone_Hand_R'] + w['Bone_Forearm_R'] > 0.5)[0][::5]
    head = np.nonzero(w['Bone_Head'] > 0.5)[0][::3]

    def world(o):
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = e.to_mesh()
        c = np.empty(len(m.vertices) * 3); m.vertices.foreach_get('co', c); e.to_mesh_clear()
        M = np.array(o.matrix_world)
        return c.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
    ad = arm.animation_data
    keep = ad.action if ad else None
    if ad:
        ad.action = None
    P = arm.pose.bones
    saved = {pb.name: tuple(pb.rotation_euler) for pb in P}
    for pb in P:
        pb.rotation_euler = (0, 0, 0)

    def probe(x, z, f):
        P['Bone_UpperArm_R'].rotation_euler = (x, 0, z)
        P['Bone_Forearm_R'].rotation_euler = (max(0.0, f), 0, 0)
        bpy.context.view_layer.update()
        co = world(body)[:n]
        hd = np.vstack([co[head]] + ([world(extra_head)] if extra_head else []))
        hn = np.vstack([co[hand]] + ([world(extra_hand)[::2]] if extra_hand else []))
        kd = kdtree.KDTree(len(hd))
        for i, p in enumerate(hd):
            kd.insert(p, i)
        kd.balance()
        return min(kd.find(p)[2] for p in hn), float(hn[:, 2].max())

    best = None
    for x in (-0.6, -0.4, -0.2, 0.0, 0.2):
        for z in (-1.4, -1.6, -1.8, -2.0, -2.2, -2.4):
            for f in (0.3, 0.6, 0.9):
                ends = [probe(x, z, f - 0.25), probe(x, z, f + 0.25)]
                clear, top = min(e[0] for e in ends), min(e[1] for e in ends)
                if clear >= gap and (best is None or top > best[0]):
                    best = (top, clear, x, z, f)
    for pb in P:
        pb.rotation_euler = saved[pb.name]
    if ad:
        ad.action = keep
    if best:
        arm['raise_pose'] = [best[2], best[3], best[4]]
    return best


# ---------- finger bones in the fists (owner, 2026-10-17: "kok ngetiknya gini ... kamu ga cek reverse? jarinya loh";
# an open hand built over the fist left a jagged wrist - "kok ada sisa begini" - so back to the recommended option:
# keep each robot's own fist, rig it). SAMS types with its fingers (motion.bin: finger hinges tapping 1-2 times/s). Each
# robot's fist is its own sculpt (rows of curled fingers on Orange/Red, clusters of balls on Gold/Pink/Cyan...), but in
# all of them the fingers lie in rows along the hand bone's Z. fist_fingers() finds the gaps between the rows (on a
# sculpted fist the creases, where the knuckle face is concave; between balls, the dips in its height along Z), gives every row a bone Bone_Finger<n>_<S> under Bone_Hand_<S> (n = 1 at the
# thumb side) pivoting at the knuckles, and moves the row's weight from the hand onto it, blended across the gap.
# Geometry untouched. Hand bone space: Y = to the finger tips, Z = the thumb side, the palm faces -X on the right hand
# and +X on the left, so a curl is +Z rotation on the right, -Z on the left.
def _fist_creases(P, cav, step=0.003, dip=0.002):
    """Z of the gaps between finger rows. Sculpted fist: peaks of concave vertices (cav > 0.15) on the knuckle face,
    1.6 cm apart at least. Fewer than two found (a hand of balls): local minima (or empty bins) of the knuckle face's
    height (max Y) along Z that dip at least `dip` m under the rows on either side."""
    import numpy as np
    y0, y1 = P[:, 1].min(), P[:, 1].max()
    z0, z1 = P[:, 2].min(), P[:, 2].max()
    sel = (P[:, 1] > y1 - 0.3 * (y1 - y0)) & (cav > 0.15)
    hc, e = np.histogram(P[sel, 2], bins=64, range=(z0, z1))
    hc = np.convolve(hc, (1, 2, 1), 'same')
    c = (e[:-1] + e[1:]) / 2
    out = []
    for i in sorted([i for i in range(3, 61) if hc[i] > 0 and hc[i] >= hc[i - 1] and hc[i] >= hc[i + 1]], key=lambda i: -hc[i]):
        if all(abs(c[i] - z) > 0.016 for z in out) and len(out) < 5:
            out.append(float(c[i]))
    if len(out) >= 2:
        return sorted(out)
    P = P[P[:, 1] > y0 + 0.4 * (y1 - y0)]
    z0, z1 = P[:, 2].min(), P[:, 2].max()
    nb = int((z1 - z0) / step) + 1
    k = np.minimum(((P[:, 2] - z0) / step).astype(int), nb - 1)
    h = np.full(nb, y0)
    np.maximum.at(h, k, P[:, 1])
    out = []
    for i in range(1, nb - 1):
        if h[i] < h[i - 1] and h[i] <= h[i + 1] and min(h[:i].max(), h[i + 1:].max()) - h[i] >= dip:
            j = i
            while j + 1 < nb - 1 and h[j + 1] == h[i]:          # a run of empty bins: its middle
                j += 1
            z = z0 + step * ((i + j) / 2 + 0.5)
            if not out or z - out[-1] > 0.012:                  # rows are over 1.2 cm wide
                out.append(float(z))
    return out


def fix_hand_joint(tag, wrist_y):
    """Purple_Card's fist was cut into its forearm part (the hand part held 64 vertices), and its wrist bone sat at the
    bottom of the fist, so the hand never turned. Moves the hand bone's head (and the forearm's tail) up to the wrist,
    `wrist_y` m along the hand bone (negative = towards the elbow; the arm is narrowest there), and gives the fist's
    vertices past it from the forearm to the hand, blended over 1.2 cm. Run once, before fist_fingers()."""
    import numpy as np
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    me = body.data
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    for side in ('L', 'R'):
        hg, fg = body.vertex_groups[f'Bone_Hand_{side}'], body.vertex_groups[f'Bone_Forearm_{side}']
        M = np.array(arm.data.bones[f'Bone_Hand_{side}'].matrix_local.inverted() @ arm.matrix_world.inverted() @ body.matrix_world)
        y = co @ M[1, :3] + M[1, 3]                     # along the hand bone
        for v in me.vertices:
            wf = next((x.weight for x in v.groups if x.group == fg.index), 0)
            t = min(1.0, max(0.0, (y[v.index] - wrist_y) / 0.012 + 0.5))
            if wf and t:
                wh = next((x.weight for x in v.groups if x.group == hg.index), 0)
                hg.add([v.index], wh + wf * t, 'REPLACE')
                if t < 1:
                    fg.add([v.index], wf * (1 - t), 'REPLACE')
                else:
                    fg.remove([v.index])
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for side in ('L', 'R'):
        h, f = arm.data.edit_bones[f'Bone_Hand_{side}'], arm.data.edit_bones[f'Bone_Forearm_{side}']
        roll, fr = h.roll, f.roll
        new = h.head + (h.tail - h.head).normalized() * wrist_y
        if (f.tail - h.head).length < 1e-4:
            f.tail = new
            f.roll = fr
        h.head = new
        h.roll = roll
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()


# ---------- shoulders and arms (owner, 2026-10-17: "tubuhnya bolong", then the fragments left in raise / present /
# typing): skin_robot() welded every part to its neighbours and blended the weights across the welds (120 smoothing
# passes), so a raised arm stretched the shoulder cap (GEO_Shoulder) like rubber over the hollow torso, pulled the
# torso round the socket into flaps, and dragged along whatever the arm touched at rest (forearms lying on a round
# belly, hands on the hips). seal_arms() gives every face back to the part Meshy cut it from (by its centre; a part a
# moved bone no longer lines up with, by its weights), then: each arm - tube, forearm, hand - is cut free from all
# that isn't arm along the original cuts (nothing moves at rest) and keeps only its own bones (the elbow and wrist
# blends stay); the caps sit rigid on the chest over the sockets; nothing else keeps arm weight. Shapes, UVs and
# textures untouched; run once per robot on its skin_robot() weights (blender/backup/weights_<tag>.npz).
# Tried and dropped (2026-10-17): the cap on the arm with dark cone "sockets" closing the cut openings - the Meshy cuts
# are jagged, so the cones came out as spiky black stars, and moving the cap bared the torso's socket. And classing
# vertices by distance (0.5 mm) to each part: a forearm lying on the belly counted as belly and stayed behind in shards.
# And patching the cut openings with fans in the rim's texture: the jagged rims smeared into striped stars.
def seal_arms(tag, tol=5e-4):
    import bmesh
    from mathutils import kdtree
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    me = body.data

    def part_to_body(o):                    # hidden parts aren't evaluated: their place from the bone, at rest
        b = arm.data.bones[o.parent_bone]
        return (body.matrix_parent_inverse @ body.matrix_basis).inverted() @ \
            b.matrix_local @ Matrix.Translation((0, b.length, 0)) @ o.matrix_parent_inverse @ o.matrix_basis
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    dl = bm.verts.layers.deform.verify()
    kd = kdtree.KDTree(len(bm.faces))
    for f in bm.faces:
        kd.insert(f.calc_center_median(), f.index)
    kd.balance()
    part_of = {}                            # face index → part name (without the tag)
    for o in arm.children:
        if o.type != 'MESH' or o.parent_type != 'BONE' or not o.name.endswith(f'_{tag}'):
            continue
        M, nm = part_to_body(o), o.name[:-len(tag) - 1]
        for p in o.data.polygons:
            co, i, d = kd.find(M @ p.center)
            if i is not None and d < tol:
                part_of[i] = nm
    names = [g.name for g in body.vertex_groups]
    gi = {n: i for i, n in enumerate(names)}
    chest = gi['Bone_Chest']
    arm_bones = {s: {gi[n] for n in names if n.endswith(f'_{s}') and n.startswith(('Bone_UpperArm', 'Bone_Forearm', 'Bone_Hand', 'Bone_Finger'))}
                 for s in 'LR'}
    all_arm = arm_bones['L'] | arm_bones['R']

    def top_bone(f):
        w = {}
        for v in f.verts:
            for g, x in v[dl].items():
                w[g] = w.get(g, 0.0) + x
        return max(w.items(), key=lambda kv: kv[1])[0] if w else None
    limb = {'L': set(), 'R': set()}
    caps = set()
    for f in bm.faces:
        p = part_of.get(f.index)
        if p:
            for s in 'LR':
                if p in (f'GEO_UpperArm_{s}', f'GEO_Forearm_{s}', f'GEO_Hand_{s}'):
                    limb[s].add(f)
            if p.startswith('GEO_Shoulder_'):
                caps.add(f)
        else:                               # unmatched (a part whose bone fix_hand_joint moved): by its weights
            tb = top_bone(f)
            for s in 'LR':
                if tb in arm_bones[s]:
                    limb[s].add(f)
    seam = {e for s in 'LR' for f in limb[s] for e in f.edges if any(g not in limb[s] for g in e.link_faces)}
    bmesh.ops.split_edges(bm, edges=list(seam))      # each arm and the rest no longer share vertices
    limb_v = {s: {v for f in limb[s] for v in f.verts} for s in 'LR'}
    report = {'unmatched': len(bm.faces) - len(part_of), 'seam_edges': len(seam)}
    for s in 'LR':
        own = arm_bones[s]
        for v in limb_v[s]:                           # arm: weight from other bones goes to its own strongest arm bone
            d = v[dl]
            extra = sum(x for g, x in d.items() if g not in own)
            if extra:
                mine = {g: x for g, x in d.items() if g in own}
                to = max(mine.items(), key=lambda kv: kv[1])[0] if mine else gi[f'Bone_UpperArm_{s}']
                for g in [g for g in d.keys() if g not in own]:
                    del d[g]
                d[to] = d.get(to, 0.0) + extra
        report[s] = len(limb[s])
    rest = set(bm.verts) - limb_v['L'] - limb_v['R']
    cap_v = {v for f in caps for v in f.verts} & rest
    for v in cap_v:                                   # caps: rigid on the chest
        v[dl].clear(); v[dl][chest] = 1.0
    for v in rest - cap_v:                            # everything else: no arm weight at all
        d = v[dl]
        moved = sum(x for g, x in d.items() if g in all_arm)
        if not moved:
            continue
        for g in [g for g in d.keys() if g in all_arm]:
            del d[g]
        if d:
            top = max(d.items(), key=lambda kv: kv[1])[0]
            d[top] = d[top] + moved
        else:
            d[chest] = 1.0
    report['caps'] = len(cap_v)
    bm.to_mesh(me); bm.free(); me.update()
    bpy.context.view_layer.update()
    return report


KNUCKLE = 0.6       # where the fingers start, as a fraction of the fist's length (0.45 split the back of the hand)
KNUCKLE_AT = {'Gold_Team': 0.35, 'Pink_Headset': 0.35}   # hands of balls: the knuckle line above the balls, not through them


def fist_fingers(tag, blend=0.004):
    import numpy as np
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    me = body.data
    to_arm = arm.matrix_world.inverted() @ body.matrix_world
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    nv = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('normal', nv); nv = nv.reshape(-1, 3)
    E = np.empty(len(me.edges) * 2, dtype=np.int64); me.edges.foreach_get('vertices', E); E = E.reshape(-1, 2)
    d = co[E[:, 1]] - co[E[:, 0]]
    d /= np.maximum(np.linalg.norm(d, axis=1), 1e-9)[:, None]
    cav = np.bincount(E[:, 0], (nv[E[:, 0]] * d).sum(1), len(co)) - np.bincount(E[:, 1], (nv[E[:, 1]] * d).sum(1), len(co))
    cav /= np.maximum(np.bincount(E.ravel(), minlength=len(co)), 1)       # > 0: the neighbours rise over the tangent plane
    made = {}
    for side in ('L', 'R'):
        hg = body.vertex_groups.get(f'Bone_Hand_{side}')
        for g in [g for g in body.vertex_groups if g.name.startswith('Bone_Finger') and g.name.endswith(f'_{side}')]:
            for v in me.vertices:                     # hand the old finger weight back first (safe to run again)
                w = next((x.weight for x in v.groups if x.group == g.index), 0)
                if w:
                    hg.add([v.index], w + next((x.weight for x in v.groups if x.group == hg.index), 0), 'REPLACE')
            body.vertex_groups.remove(g)
        ids = np.array([v.index for v in me.vertices if any(x.group == hg.index and x.weight > 0 for x in v.groups)])
        wh = np.array([next(x.weight for x in me.vertices[i].groups if x.group == hg.index) for i in ids])
        bone = arm.data.bones[f'Bone_Hand_{side}']
        M = bone.matrix_local.inverted() @ to_arm
        P = np.array([tuple(M @ me.vertices[i].co) for i in ids])
        core = wh > 0.3                               # the hand itself, not the wrist blend
        creases = _fist_creases(P[core], cav[ids][core]) if core.sum() > 200 else []
        if not creases:
            made[side] = 0
            continue
        y0, y1 = P[core, 1].min(), P[core, 1].max()
        yk = y0 + KNUCKLE_AT.get(tag, KNUCKLE) * (y1 - y0)                 # the knuckle line: fingers past it, the back of the hand before
        r = np.clip((P[:, 1] - yk) / 0.015 + 0.5, 0, 1)
        # a hand made of balls: each loose ball moves whole (a ramp through it split it with a seam)
        lab = np.arange(len(ids))
        pos = np.full(len(co), -1); pos[ids] = lab
        e = pos[E]; e = e[(e >= 0).all(1)]
        while True:
            m = np.minimum(lab[e[:, 0]], lab[e[:, 1]])
            new = lab.copy(); np.minimum.at(new, e[:, 0], m); np.minimum.at(new, e[:, 1], m)
            new = new[new]
            if (new == lab).all():
                break
            lab = new
        size = np.bincount(lab, minlength=len(ids))
        ball = size[lab] < 0.3 * len(ids)
        edges = [-1.0] + creases + [1.0]
        n = len(edges) - 1
        back = 1 if side == 'L' else -1               # +X on the left / -X on the right is the palm; back = the other way
        bpy.context.view_layer.objects.active = arm
        arm.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        eb = arm.data.edit_bones
        for nm in [b.name for b in eb if b.name.startswith('Bone_Finger') and b.name.endswith(f'_{side}')]:
            eb.remove(eb[nm])
        he = eb[f'Bone_Hand_{side}']
        for k in range(n):                            # k = 0 at the thumb side (+Z)
            lo, hi = edges[n - 1 - k], edges[n - k]
            band = np.clip((P[:, 2] - lo) / (2 * blend) + 0.5, 0, 1) * np.clip((hi - P[:, 2]) / (2 * blend) + 0.5, 0, 1)
            if lo < -0.5:
                band = np.clip((hi - P[:, 2]) / (2 * blend) + 0.5, 0, 1)
            if hi > 0.5:
                band = np.clip((P[:, 2] - lo) / (2 * blend) + 0.5, 0, 1)
            w = r * band
            if ball.any():                            # balls: their mean weight, rigid
                w[ball] = (np.bincount(lab[ball], w[ball], len(ids)) / np.maximum(size, 1))[lab[ball]]
            w = wh * w
            zc = P[(band > 0.5) & core, 2].mean() if ((band > 0.5) & core).any() else (lo + hi) / 2
            xb = P[core, 0].max() if back > 0 else P[core, 0].min()
            # on the knuckle: at the back of the hand, so the back stays put while the finger row turns
            pivot = bone.matrix_local @ Vector((xb * 0.85, yk, zc))
            nm = f'Bone_Finger{k + 1}_{side}'
            fb = eb.new(nm)
            fb.head = pivot
            fb.tail = pivot + (he.tail - he.head).normalized() * 0.02
            fb.align_roll(he.z_axis)
            fb.parent = he
            vg = body.vertex_groups.new(name=nm)
            q = np.round(w * 64) / 64
            for val in np.unique(q[q > 0]):
                vg.add(ids[q == val].tolist(), float(val), 'REPLACE')
            wh = wh - q
        bpy.ops.object.mode_set(mode='OBJECT')
        for k in range(n):                            # new pose bones start as quaternions; the clips key Euler
            arm.pose.bones[f'Bone_Finger{k + 1}_{side}'].rotation_mode = 'XYZ'
        for val in np.unique(np.round(wh, 4)):
            sel = ids[np.round(wh, 4) == val]
            if val > 0:
                hg.add(sel.tolist(), float(val), 'REPLACE')
            else:
                hg.remove(sel.tolist())
        made[side] = n
    bpy.context.view_layer.update()
    return made


# ---------- SAMS-style hands (owner, 2026-10-17: "kok di sams gaada sobekan gitu" → "buat ulang ... ala SAMS dengan jari
# beruas", then "bukankah seharusnya cuma telapak tangan dan jari ya?"). The robots' hands were sculpted fists / balls
# / a mitten fused into the forearm of a Meshy statue: no fingers to type with, and any wrist turn tore the skin. SAMS's
# robot (sams-living-body.glb: 27 separate closed parts, Mixamo finger joints, "internal graphite bearing" spheres in
# the joints) never tears because every part is a rigid solid turning on a ball. sams_hands() keeps the robot's own arm
# (upper arm, forearm, the forearm's cuff) and replaces only the hand: the old hand faces are taken out of the body
# (those weighted to the hand / finger bones), and a new hand is built at the cuff's opening - a graphite bearing
# filling the cuff, a rounded palm, four fingers of three phalanges with a small bearing in every knuckle, a thumb of
# three - each piece rigid on its own bone (Bone_Hand_<S>, Bone_Finger<1-4>_<1-3>_<S>, Bone_Thumb_<1-3>_<S>), in the
# colour of the robot's old hand. The old body is kept as mesh GEO_Body_<tag>_beforeArms.
HAND_FINGERS = (                        # finger, across-palm offset (x half palm width, + = thumb side), length factor
    ('1', 0.72, 0.94), ('2', 0.24, 1.0), ('3', -0.24, 0.95), ('4', -0.72, 0.8))
PHALANX = (0.42, 0.32, 0.26)            # of a finger's length, base to tip
BEARING_RGB = (0.018, 0.019, 0.022)     # graphite, as SAMS's joint bearings
BEARING_DEPTH = 0.55                    # the wrist bearing: as wide as the cuff, this deep below it (x its width)


def _srgb_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _old_hand_colour(body, faces):
    import numpy as np
    me = body.data
    img = next(n.image for n in me.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    c = img.copy(); c.scale(256, 256)
    px = np.empty(256 * 256 * 4, dtype=np.float32); c.pixels.foreach_get(px); bpy.data.images.remove(c)
    px = px.reshape(256, 256, 4)
    uv, cols = me.uv_layers.active.data, []
    for i in list(faces)[::15]:
        p = me.polygons[i]
        u = sum((uv[k].uv for k in p.loop_indices), Vector((0, 0))) / p.loop_total
        cols.append(px[min(255, max(0, int(u.y * 256))), min(255, max(0, int(u.x * 256))), :3])
    m = np.median(np.array(cols), 0) if cols else (0.09, 0.09, 0.09)
    return tuple(_srgb_lin(float(x)) for x in m)


CUFF_TRIM = 0.003                       # the cuff is cut this far inside the highest point of its ragged rim (m)
PATCH_STEP = 0.004                      # the patches' inner grid (m)
HAND_REACH = 0.06                       # how far up the arm the old hand's dark lumps may reach (m)
CUFF_ZONE = 0.45                        # the cuff's clean-up reaches this fraction of the way from the cut to the elbow
CUFF_ZONE_MIN = 0.012                   # and at least this far up (m)
CUFF_RECUT = 0.004                      # where openings were patched, the cuff is cut again this far up (m)
CUFF_TILT = 0.8                         # the cut's slant across the arm at most (tan, ~39 deg)
HAND_DARK = 0.16                        # texel luminance (sRGB) under which a face counts as the old black hand


def _face_lum(body, with_px=False):
    import numpy as np
    me = body.data
    img = next(n.image for n in me.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    c = img.copy(); c.scale(512, 512)
    px = np.empty(512 * 512 * 4, dtype=np.float32); c.pixels.foreach_get(px); bpy.data.images.remove(c)
    px = px.reshape(512, 512, 4)
    uv = np.empty(len(me.loops) * 2, dtype=np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    start = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('loop_start', start)
    tot = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('loop_total', tot)
    sums = np.add.reduceat(uv, start) / tot[:, None]
    x = np.clip((sums[:, 0] * 512).astype(int), 0, 511); y = np.clip((sums[:, 1] * 512).astype(int), 0, 511)
    rgb = px[y, x, :3]
    lum = rgb @ np.array([0.3, 0.59, 0.11])
    return (lum, px) if with_px else lum


def _drop_inside(bm, dl, Mb, P0, n, own, axis, band=0.06):
    """everything inside the forearm's shell near the cut goes (the old hand's lumps, linings), so the cut crosses the
    shell alone: a face is inside when the way out from it, away from the arm's axis, meets the arm again"""
    import bmesh
    from mathutils.bvhtree import BVHTree
    ac, ay = axis
    R3 = Mb.inverted().to_3x3()
    mine = lambda v: sum(x for g, x in v[dl].items() if g in own) > 0.5
    limb = [f for f in bm.faces if all(mine(v) for v in f.verts) and ((Mb @ f.calc_center_median()) - P0).length < 0.2]
    if not limb:
        return 0
    vs = list({v for f in limb for v in f.verts}); vi = {v: i for i, v in enumerate(vs)}
    tree = BVHTree.FromPolygons([v.co.copy() for v in vs], [[vi[v] for v in f.verts] for f in limb])
    out = []
    for f in limb:
        cb = f.calc_center_median(); cw = Mb @ cb
        if not -band < (cw - P0).dot(n) < 0.0:
            continue
        d = cw - ac; rad = d - ay * d.dot(ay)
        if rad.length < 1e-6:
            continue
        db = (R3 @ rad).normalized()
        if tree.ray_cast(cb + db * 2e-4, db, 0.12)[0] is not None:
            out.append(f)
    bmesh.ops.delete(bm, geom=out, context='FACES')
    return len(out)


def _patch_openings(bm, dl, Mb, P0, n, own, axis, px, reach=0.25, guard=HAND_REACH):
    """close the forearm's openings near the cut - where the arm lay against the body Meshy never modelled it, and
    seal_arms() cut the arm free there: each opening is filled, relaxed and lifted onto the arm's round (axis: point,
    direction, armature space), in the white of the shell beside it. Returns how many were closed"""
    import bmesh
    import numpy as np
    from mathutils import kdtree
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import delaunay_2d_cdt
    Mi = Mb.inverted()
    uvl = bm.loops.layers.uv.active
    A = lambda v: Mb @ v.co
    on_cut = lambda v: abs((A(v) - P0).dot(n)) < 2e-4
    mine = lambda v: sum(x for g, x in v[dl].items() if g in own) > 0.5
    edges = [e for e in bm.edges if e.is_boundary and not all(on_cut(v) for v in e.verts)
             and all(mine(v) for v in e.verts) and min((A(v) - P0).length for v in e.verts) < reach]
    par = {}

    def root(v):
        while par.get(v, v) is not v:
            v = par[v]
        return v
    for e in edges:
        a, b = root(e.verts[0]), root(e.verts[1])
        if a is not b:
            par[a] = b
    chains = {}
    for e in edges:
        chains.setdefault(root(e.verts[0]), []).append(e)
    ac, ay = axis
    R3 = Mi.to_3x3()
    limb = [f for f in bm.faces if all(mine(v) for v in f.verts) and ((Mb @ f.calc_center_median()) - P0).length < reach]
    lv = list({v for f in limb for v in f.verts}); li = {v: i for i, v in enumerate(lv)}
    tree = BVHTree.FromPolygons([v.co.copy() for v in lv], [[li[v] for v in f.verts] for f in limb]) if limb else None

    def inside(f):                          # the way out from it, away from the arm's axis, meets the arm again
        cb = f.calc_center_median(); d = (Mb @ cb) - ac; rad = d - ay * d.dot(ay)
        if tree is None or rad.length < 1e-6:
            return False
        db = (R3 @ rad).normalized()
        return tree.ray_cast(cb + db * 2e-4, db, 0.12)[0] is not None

    def lum_uv(f):
        u = sum((l[uvl].uv for l in f.loops), Vector((0, 0))) / len(f.loops)
        t = px[min(511, max(0, int(u.y * 512))), min(511, max(0, int(u.x * 512))), :3]
        return float(t @ np.array([0.3, 0.59, 0.11])), u.copy()
    # the cut's own oval (the forearm's bone runs off its centre): the arcs closing the notches follow it, and the
    # patches roll round its centre
    e1 = n.orthogonal().normalized(); e2 = n.cross(e1)
    rp = [A(v) for e in bm.edges if e.is_boundary and all(on_cut(v) for v in e.verts)
          and (A(e.verts[0]) - P0).length < 0.12 for v in e.verts]
    xy = np.array([((q - P0).dot(e1), (q - P0).dot(e2)) for q in rp]).reshape(-1, 2)
    ell = None
    if len(xy) >= 12:
        X, Yc = xy[:, 0], xy[:, 1]
        cf = np.linalg.lstsq(np.stack([X * X, X * Yc, Yc * Yc, X, Yc], 1), np.ones(len(xy)), rcond=None)[0]
        if cf[0] > 0 and cf[1] ** 2 - 4 * cf[0] * cf[2] < 0:
            cx, cy = np.linalg.solve([[2 * cf[0], cf[1]], [cf[1], 2 * cf[2]]], [-cf[3], -cf[4]])
            ell = (*(float(x) for x in cf), float(cx), float(cy))
    O = P0 + e1 * ell[5] + e2 * ell[6] if ell else ac + ay * ((P0 - ac).dot(n) / ay.dot(n))

    def r_oval(phi):                        # the oval's radius from its centre, at angle phi in the cut
        a_, b_, c_, d_, e_, cx, cy = ell
        co, si = math.cos(phi), math.sin(phi)
        qa = a_ * co * co + b_ * co * si + c_ * si * si
        qb = 2 * a_ * cx * co + b_ * (cx * si + cy * co) + 2 * c_ * cy * si + d_ * co + e_ * si
        qc = a_ * cx * cx + b_ * cx * cy + c_ * cy * cy + d_ * cx + e_ * cy - 1
        return (-qb + math.sqrt(max(qb * qb - 4 * qa * qc, 0.0))) / (2 * qa)
    closed = 0
    for es in chains.values():
        deg, adj = {}, {}
        for e in es:
            for v in e.verts:
                deg[v] = deg.get(v, 0) + 1
                adj.setdefault(v, []).append(e.other_vert(v))
        if any(k > 2 for k in deg.values()):
            continue
        ends = [v for v, k in deg.items() if k == 1]
        if ends and not (len(ends) == 2 and all(on_cut(v) for v in ends)):
            continue
        if not ends and (any((A(v) - P0).dot(n) < -guard for v in deg)
                         or any(inside(f) for e in es[::max(1, len(es) // 6)] for f in e.link_faces)):
            continue                        # a hole on the outer shell by the cut only (not a lining's, cut by _drop_inside)
        order, prev = [ends[0] if ends else es[0].verts[0]], None
        while True:                         # the opening's rim in order (an open one closes along the cut)
            nx = [w for w in adj[order[-1]] if w is not prev]
            if not nx or nx[0] is order[0]:
                break
            prev = order[-1]; order.append(nx[0])
        if len(order) < 2:
            continue
        rim_w = [(A(v), dict(v[dl].items())) for v in order]

        def w_at(q, k=4):                   # weights of the rim nearby (inverse square distance), so the patch bends as
            near = sorted(rim_w, key=lambda r: (r[0] - q).length)[:k]          # the skin round it does
            ws = [1.0 / max(1e-10, (r[0] - q).length_squared) for r in near]
            out = {}
            for a, (_, d) in zip(ws, near):
                for g, x in d.items():
                    out[g] = out.get(g, 0.0) + a * x / sum(ws)
            return out
        # where the opening is, round the arm
        x0 = sum((((A(v) - O) - ay * (A(v) - O).dot(ay)).normalized() for v in order), Vector()).normalized()
        z0 = ay.cross(x0)
        if ends:                            # an open one closes along the cut, round the cut's oval, through the opening
            p2 = lambda q: ((q - O).dot(e1), (q - O).dot(e2))
            (pax, pay), (pbx, pby) = p2(A(order[-1])), p2(A(order[0]))
            fa, fb2 = math.atan2(pay, pax), math.atan2(pby, pbx)
            fm = math.atan2(x0.dot(e2), x0.dot(e1))
            dphi = math.atan2(math.sin(fb2 - fa), math.cos(fb2 - fa))
            alt = dphi - math.copysign(2 * math.pi, dphi)
            if math.cos(fa + alt / 2 - fm) > math.cos(fa + dphi / 2 - fm):
                dphi = alt
            ra, rb = math.hypot(pax, pay), math.hypot(pbx, pby)
            ka, kb = (ra / r_oval(fa), rb / r_oval(fb2)) if ell else (1.0, 1.0)
            k = max(1, int(abs(dphi) * (ra + rb) / 2 / 0.004))
            for i in range(1, k):
                t = i / k; ph = fa + dphi * t
                rr = r_oval(ph) * (ka * (1 - t) + kb * t) if ell else ra * (1 - t) + rb * t
                q = O + (e1 * math.cos(ph) + e2 * math.sin(ph)) * rr
                nv = bm.verts.new(Mi @ q)
                for g, x in w_at(q).items():
                    nv[dl][g] = x
                order.append(nv)
        if len(order) < 3:
            continue
        side = [f for e in es for f in e.link_faces]
        lum, uv = max((lum_uv(f) for f in side), key=lambda t: t[0])
        mat = side[0].material_index
        # the patch is made unrolled round the arm - (angle x radius, height): a flat outline that triangulates without
        # folds - in a bmesh of its own (subdividing in the body's would drop its Python references), then rolled back
        def unroll(q):
            d = q - O; h = d.dot(ay); rad = d - ay * h
            return math.atan2(rad.dot(z0), rad.dot(x0)), h, rad.length
        U = [unroll(A(v)) for v in order]
        Rm = sum(u[2] for u in U) / len(U)
        # constrained Delaunay of the outline (Meshy's seams are ragged and double back: crossings are resolved, never
        # folded), with a 4 mm grid inside so the patch can bend round the arm
        out2 = [Vector((t * Rm, h)) for t, h, _ in U]
        kd = kdtree.KDTree(len(out2))
        for k, q in enumerate(out2):
            kd.insert((q.x, q.y, 0.0), k)
        kd.balance()
        xs, ys = [q.x for q in out2], [q.y for q in out2]
        grid = [Vector((x, y)) for x in np.arange(min(xs) + PATCH_STEP / 2, max(xs), PATCH_STEP)
                for y in np.arange(min(ys) + PATCH_STEP / 2, max(ys), PATCH_STEP)
                if kd.find((x, y, 0.0))[2] > PATCH_STEP * 0.6]
        co2, _, faces2, orig_v, _, _ = delaunay_2d_cdt(out2 + grid, [], [list(range(len(out2)))], 1, 1e-7, True)
        vmap = []
        for q, ov in zip(co2, orig_v):
            k = next((o for o in ov if o < len(out2)), None)
            if k is not None:
                vmap.append(order[k]); continue
            ws = [1.0 / max(1e-9, (q.x - t * Rm) ** 2 + (q.y - h) ** 2) for t, h, _ in U]
            r = sum(a * u[2] for a, u in zip(ws, U)) / sum(ws)
            t = q.x / Rm
            qw = O + ay * q.y + (x0 * math.cos(t) + z0 * math.sin(t)) * r
            nv = bm.verts.new(Mi @ qw)
            for g, x in w_at(qw).items():
                nv[dl][g] = x
            vmap.append(nv)
        for f in faces2:
            vs = [vmap[k] for k in f]
            if len(set(vs)) < 3:
                continue
            try:
                nf = bm.faces.new(vs)
            except ValueError:
                continue
            nf.normal_update()
            d = (Mb @ nf.calc_center_median()) - O
            if nf.normal.dot(Mi.to_3x3() @ (d - ay * d.dot(ay))) < 0:
                nf.normal_flip()
            nf.material_index = mat
            nf.smooth = True
            for l in nf.loops:
                l[uvl].uv = uv
        closed += 1
    return closed


def _capsule(bm, dl, gi, p, q, r0, r1, side, seg=14):
    """a capsule from p to q (radius r0 at p, r1 at q), its rounded ends past both points, skinned to vertex group gi"""
    import bmesh
    y = (q - p); L = y.length; y.normalize()
    x = side.cross(y).normalized(); z = y.cross(x)
    res = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(8, seg // 2 + 2), radius=1.0)
    for v in res['verts']:
        ly = v.co.z                                              # the sphere's poles along the capsule
        r = r1 if ly > 0 else r0
        v.co = p + x * (v.co.x * r) + z * (v.co.y * r) + y * ((L if ly > 0 else 0.0) + ly * r)
        v[dl][gi] = 1.0
    return res['verts']


def _ball(bm, dl, gi, c, r, seg=14):
    import bmesh
    from mathutils import Matrix
    res = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(8, seg // 2 + 2), radius=r, matrix=Matrix.Translation(c))
    for v in res['verts']:
        v[dl][gi] = 1.0


def _rounded_box(bm, dl, gi, c, X, Y, Z, sx, sy, sz, e=0.42, seg=20):
    """a soft box (superellipsoid: a sphere pushed out towards its corners, exponent e) of half sizes sx, sy, sz"""
    import bmesh
    res = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2 + 2, radius=1.0)
    sgn = lambda t: 1.0 if t >= 0 else -1.0
    for v in res['verts']:
        x, y, z = (sgn(t) * abs(t) ** e for t in v.co)
        v.co = c + X * (x * sx) + Y * (z * sy) + Z * (y * sz)
        v[dl][gi] = 1.0


def _in_zone(q, P0, n, guard, zr):
    """q (armature space) in the forearm's end: from `guard` above the cut (P0, n) down, within `zr` of the arm"""
    d = q - P0
    h = d.dot(n)
    return h > -guard and (d - n * h).length < zr


def _cuff_plane(c, y, keep, lum, cen, nrm, rim, sectors=24):
    """the cut across the cuff, just inside its white edge: Meshy's cuffs end at a slant and raggedly, so a plane is
    fitted to how far towards the hand the arm's outer white surface goes round the arm, then moved up the arm to clear
    the edge's highest notch and every point of the old hand's rim (or holes stay above the cut). Returns (point,
    normal) in armature space, or None"""
    import numpy as np
    c, y = np.array(c), np.array(y)
    d = cen - c; h = d @ y; rad = d - np.outer(h, y); rl = np.linalg.norm(rad, axis=1)
    ok = keep & (lum >= HAND_DARK) & (np.abs(h) < 0.1) & (rl > 0.01) & (rl < 0.09)
    ok &= np.einsum('ij,ij->i', nrm, rad) > 0.2 * rl                 # facing out of the arm
    x = np.array(Vector(tuple(y)).orthogonal().normalized()); z = np.cross(y, x)
    k = ((np.arctan2(rad[ok] @ z, rad[ok] @ x) + np.pi) / (2 * np.pi) * sectors).astype(int) % sectors
    hk = h[ok]
    v = np.array([hk[k == i].max() if (k == i).any() else np.nan for i in range(sectors)])
    if np.isnan(v).sum() > sectors // 3:
        return None
    # a dip one sector wide is a seam (where the arm touched the body), not the edge
    v = np.array([np.nanmedian(v[[(i - 1) % sectors, i, (i + 1) % sectors]]) for i in range(sectors)])
    th = (np.arange(sectors) + 0.5) / sectors * 2 * np.pi - np.pi
    A = np.stack([np.ones(sectors), np.cos(th), np.sin(th)], 1)
    use = ~np.isnan(v)
    for _ in range(3):                      # white bits further down (the old hand's trim) don't pull the fit
        a = np.linalg.lstsq(A[use], v[use], rcond=None)[0]
        use = ~np.isnan(v) & (v - A @ a < 0.012)
    R = float(np.median(rl[ok]))
    tilt = np.hypot(a[1], a[2]) / R
    if tilt > CUFF_TILT:
        a[1:] *= CUFF_TILT / tilt
    q = np.array([tuple(p) for p in rim]).reshape(-1, 3) - c
    lift = q @ y - (a[0] + (q @ x) * a[1] / R + (q @ z) * a[2] / R)
    off = min(float(np.nanmin(v - A @ a)), float(lift.min()) if len(q) else np.inf) - CUFF_TRIM
    n = y - (a[1] / R) * x - (a[2] / R) * z
    return Vector(tuple(c + y * (a[0] + off))), Vector(tuple(n / np.linalg.norm(n)))


def sams_hands(tag):
    import bmesh
    import numpy as np
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    keep = f'GEO_Body_{tag}_beforeArms'
    if keep not in bpy.data.meshes:                              # the body with its own hands, once
        c = body.data.copy(); c.name = keep; c.use_fake_user = True
    else:                                                        # a re-run starts from it
        m0 = body.data; body.data = bpy.data.meshes[keep].copy(); body.data.name = f'GEO_Body_{tag}'
        if m0.users == 0:
            bpy.data.meshes.remove(m0)
    if arm.animation_data:
        arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
    bpy.context.view_layer.update()
    me = body.data
    names = [g.name for g in body.vertex_groups]
    gi = {n: i for i, n in enumerate(names)}
    Mb = body.matrix_parent_inverse @ body.matrix_basis           # body → armature space (rest)
    lum, px = _face_lum(body, with_px=True)
    cen = np.empty(len(me.polygons) * 3, dtype=np.float64); me.polygons.foreach_get('center', cen)
    cen = cen.reshape(-1, 3) @ np.array(Mb.to_3x3()).T + np.array(Mb.translation)
    nrm = np.empty(len(me.polygons) * 3, dtype=np.float64); me.polygons.foreach_get('normal', nrm)
    nrm = nrm.reshape(-1, 3) @ np.array(Mb.to_3x3()).T
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1), 1e-12)[:, None]
    sides = {}
    for s in 'LR':
        hg = {i for i, n in enumerate(names) if n.endswith(f'_{s}') and n.startswith(('Bone_Hand', 'Bone_Finger', 'Bone_Thumb'))}
        hw = np.array([sum(g.weight for g in v.groups if g.group in hg) for v in me.vertices])
        # the hand: what follows the hand bones, and the dark band of it the wrist blend left on the forearm's end (the
        # forearm's own white cuff stays)
        faces = {p.index for p in me.polygons if all(hw[i] > 0.5 for i in p.vertices)
                 or (lum[p.index] < HAND_DARK and max(hw[i] for i in p.vertices) > 0.03)}
        fv = {i for f in faces for i in me.polygons[f].vertices}
        kept = {i for p in me.polygons if p.index not in faces for i in p.vertices}
        rim = [Mb @ me.vertices[i].co for i in fv & kept]
        hand = np.array([tuple(Mb @ me.vertices[i].co) for i in fv])
        # ball / mitten hands (Gold, Pink, Purple): the top of the old hand followed the forearm - dark lumps inside the
        # cuff that poke through its white shell once the hand is gone. Every dark face joined to the hand, up to
        # HAND_REACH up the arm, goes too (the cut is still placed by the cuff's white edge and the hand's own rim)
        hb = arm.data.bones[f'Bone_Hand_{s}']; y = np.array((hb.tail_local - hb.head_local).normalized())
        top = min(float(cen[f] @ y) for f in faces) - HAND_REACH if faces else 0.0
        if faces:                           # and never past half way to the elbow (its black ring is dark too)
            ey = float(np.array(arm.data.bones[f'Bone_UpperArm_{s}'].tail_local) @ y)
            top = max(top, ey + 0.5 * (min(float(cen[f] @ y) for f in faces) - ey))
        cand = set(np.nonzero((lum < HAND_DARK) & (cen @ y > top))[0].tolist()) | faces
        by_edge = {}
        for f in cand:
            for k in me.polygons[f].edge_keys:
                by_edge.setdefault(k, []).append(f)
        lumps, front = set(faces), list(faces)
        while front:
            nxt = []
            for f in front:
                for k in me.polygons[f].edge_keys:
                    for g in by_edge[k]:
                        if g not in lumps:
                            lumps.add(g); nxt.append(g)
            front = nxt
        sides[s] = dict(faces=lumps, hg=hg, rim=rim, pts=hand, colour=_old_hand_colour(body, faces))
    keep = np.ones(len(me.polygons), dtype=bool)
    keep[[i for s in 'LR' for i in sides[s]['faces']]] = False
    # 1) the old hands out of the body; what's left keeps no hand weight (the cuff turns with the forearm)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    dl = bm.verts.layers.deform.verify()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for s in 'LR' for i in sides[s]['faces']], context='FACES')
    for s in 'LR':
        fa = gi[f'Bone_Forearm_{s}']
        for v in bm.verts:
            d = v[dl]
            moved = sum(x for g, x in d.items() if g in sides[s]['hg'])
            if moved:
                for g in [g for g in d.keys() if g in sides[s]['hg']]:
                    del d[g]
                d[fa] = d.get(fa, 0.0) + moved
    for s in 'LR':                          # the cuff's ragged rim (Meshy's cut): trimmed straight across the arm
        S = sides[s]
        if not S['rim']:
            continue
        hb = arm.data.bones[f'Bone_Hand_{s}']
        y = (hb.tail_local - hb.head_local).normalized()
        c = sum(S['rim'], Vector()) / len(S['rim'])
        lo = min((p - c).dot(y) for p in S['rim'])            # the rim's highest point up the arm
        # ball / mitten hands (Gold, Pink, Purple): the old hand's top followed the forearm and stayed as dark lumps under
        # the cuff's slanted, ragged white edge (owner, 2026-10-17: "ada yang presisi, ada yang ngga") - the cut follows
        # that edge, just inside it all the way round, as it came out on Orange
        fit = _cuff_plane(c, y, keep, lum, cen, nrm, S['rim'])
        P0, n = fit if fit else (c + y * (lo - CUFF_TRIM), y)
        # owner, 2026-10-17 ("padahal yang cuma di rubah bagian telapak tangan dan jari loh, sebelum ini juga udah bagus
        # tangannya gaada yang sobek"): the clean-up reached up to the elbow (6 cm, where the elbow is 1-8 cm above the
        # cut) and tore the elbow's skin. Everything below works only in the forearm's end: up the arm from the cut at most
        # CUFF_ZONE of the way to the elbow, and round it no further than the cuff
        E = arm.data.bones[f'Bone_UpperArm_{s}'].tail_local
        S['guard'] = max(CUFF_ZONE_MIN, CUFF_ZONE * (P0 - E).dot(n))
        S['zr'] = 1.4 * max(0.02, max((p - c).length for p in S['rim']))
        fa = gi[f'Bone_Forearm_{s}']
        fb = arm.data.bones[f'Bone_Forearm_{s}']
        S['inside'] = _drop_inside(bm, dl, Mb, P0, n, {fa, gi[f'Bone_UpperArm_{s}']},
                                   (fb.head_local.copy(), (fb.tail_local - fb.head_local).normalized()), band=S['guard'])
        Mi = Mb.inverted()
        ua = gi[f'Bone_UpperArm_{s}']
        near = [f for f in bm.faces if all(v[dl].get(fa, 0) + v[dl].get(ua, 0) > 0.5 for v in f.verts)
                and _in_zone(Mb @ f.calc_center_median(), P0, n, S['guard'], S['zr'])]
        if near:
            co = Mi @ P0; no = (Mi.to_3x3() @ n).normalized()
            geom = list({x for f in near for x in (*f.verts, *f.edges)}) + near
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_outer=True)
            S['cut'], S['n'] = P0, n
    zones = [(S['cut'], S['n'], S['guard'], S['zr']) for S in sides.values() if 'cut' in S]
    in_zones = lambda f: any(_in_zone(Mb @ f.calc_center_median(), *z) for z in zones)
    bm.faces.ensure_lookup_table()
    for _ in range(3):                      # the cut's ragged edge: drop slivers left hanging by one edge
        bm.faces.ensure_lookup_table()
        loose = [f for f in bm.faces if sum(1 for e in f.edges if e.is_boundary) >= 2 and in_zones(f)]
        if not loose:
            break
        bmesh.ops.delete(bm, geom=loose, context='FACES')
    # the forearm's openings where it lay against the body (they showed once the old hand no longer hid them)
    for s in 'LR':
        S = sides[s]
        if 'cut' not in S:
            continue
        fb = arm.data.bones[f'Bone_Forearm_{s}']
        S['patched'] = _patch_openings(bm, dl, Mb, S['cut'], S['n'], {gi[f'Bone_Forearm_{s}'], gi[f'Bone_UpperArm_{s}']},
                                       (fb.head_local.copy(), (fb.tail_local - fb.head_local).normalized()), px,
                                       guard=S['guard'])
        if S['patched']:                    # the patches' ragged foot (Meshy's seam at the cut) cut away straight
            own = {gi[f'Bone_Forearm_{s}'], gi[f'Bone_UpperArm_{s}']}
            P1 = S['cut'] - S['n'] * CUFF_RECUT
            near = [f for f in bm.faces if all(sum(x for g, x in v[dl].items() if g in own) > 0.5 for v in f.verts)
                    and _in_zone(Mb @ f.calc_center_median(), S['cut'], S['n'], S['guard'], S['zr'])]
            geom = list({x for f in near for x in (*f.verts, *f.edges)}) + near
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Mi @ P1, plane_no=(Mi.to_3x3() @ S['n']).normalized(),
                                   clear_outer=True)
            S['cut'] = P1
    zones = [(S['cut'], S['n'], S['guard'], S['zr']) for S in sides.values() if 'cut' in S]
    for _ in range(3):
        loose = [f for f in bm.faces if sum(1 for e in f.edges if e.is_boundary) >= 2 and in_zones(f)]
        if not loose:
            break
        bmesh.ops.delete(bm, geom=loose, context='FACES')
    # the cuff's opening closed (owner, 2026-10-17: "bagian ini masih terbuka" - the forearm is a shell, its open end
    # showed round the wrist bearing): a shallow graphite socket fanned from the straight cut to a point up the arm
    mat = _mat('M_Robot_Bearing', BEARING_RGB, rough=0.55, metal=0.2)
    if mat.name not in [m.name for m in me.materials if m]:
        me.materials.append(mat)
    mi = [m.name if m else '' for m in me.materials].index(mat.name)
    Mi = Mb.inverted()
    for s in 'LR':
        S = sides[s]
        if 'cut' not in S:
            continue
        y = S['n']
        ring = [e for e in bm.edges if e.is_boundary and all(
            abs((Mb @ v.co - S['cut']).dot(y)) < 2e-4 and (Mb @ v.co - S['cut']).length < 0.1 for v in e.verts)]
        if len(ring) < 3:
            continue
        par = {}                            # the cuff's own loop (the largest) gives the centre and size

        def root(v):
            while par.get(v, v) is not v:
                v = par[v]
            return v
        for e in ring:
            a, b = root(e.verts[0]), root(e.verts[1])
            if a is not b:
                par[a] = b
        loops = {}
        for v in {v for e in ring for v in e.verts}:
            loops.setdefault(root(v), []).append(v)
        vs = max(loops.values(), key=len)
        # the opening's ellipse (a slanted cut across an oval arm): its centre takes the hand, its axes the bearing
        P = np.array([tuple(Mb @ v.co) for v in vs]); q = P - P.mean(0); ny = np.array(y)
        q -= np.outer(q @ ny, ny)
        ev = np.linalg.eigh(q.T @ q)[1]; u1, u2 = ev[:, 2], ev[:, 1]
        a1, a2 = q @ u1, q @ u2
        c = Vector(tuple(P.mean(0) + u1 * (a1.max() + a1.min()) / 2 + u2 * (a2.max() + a2.min()) / 2))
        r = sum((Mb @ v.co - c).length for v in vs) / len(vs)
        S['cut'], S['ring'] = c, (r, min((Mb @ v.co - c).length for v in vs))
        S['ell'] = (Vector(tuple(u1)) * float(a1.max() - a1.min()) / 2, Vector(tuple(u2)) * float(a2.max() - a2.min()) / 2)
        w = {}
        for v in vs:
            for g, x in v[dl].items():
                w[g] = w.get(g, 0.0) + x / len(vs)
        cv = bm.verts.new(Mi @ (c - y * r * 0.25))
        for g, x in w.items():
            cv[dl][g] = x
        deg = {}
        for e in ring:
            for v in e.verts:
                deg[v] = deg.get(v, 0) + 1
        ends = [v for v, k in deg.items() if k == 1]
        tris = [tuple(e.verts) for e in ring]
        if len(ends) == 2 and (ends[0].co - ends[1].co).length < r * 0.6:    # a loop the cut left one edge short
            tris.append(tuple(ends))
        ny = (Mi.to_3x3() @ y).normalized()
        for a, b in tris:
            try:
                f = bm.faces.new((a, b, cv))
            except ValueError:
                continue
            f.normal_update()
            if f.normal.dot(ny) < 0:            # facing out of the opening, as the shell faces out of the arm
                f.normal_flip()
            f.material_index = mi
            f.smooth = True
        S['cap'] = len(tris)
    bm.to_mesh(me); bm.free(); me.update()
    for g in [g for g in body.vertex_groups if g.name.startswith(('Bone_Finger', 'Bone_Thumb'))]:
        body.vertex_groups.remove(g)
    # 2) bones: the hand from the cuff's centre, fingers and thumb chains under it
    bpy.context.view_layer.objects.active = arm
    for o in bpy.context.selected_objects:
        o.select_set(False)
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    for n in [b.name for b in eb if b.name.startswith(('Bone_Finger', 'Bone_Thumb'))]:
        eb.remove(eb[n])
    plan = {}
    for s in 'LR':
        S = sides[s]
        h = eb[f'Bone_Hand_{s}']
        Y = (h.tail - h.head).normalized(); Z = h.z_axis.normalized(); X = Y.cross(Z).normalized()
        pn = -X if s == 'R' else X                                  # the palm faces the body
        c = S.get('cut') or (sum(S['rim'], Vector()) / len(S['rim']) if S['rim'] else h.head.copy())
        rr = S['ring'][0] if 'ring' in S else (float(np.mean([(p - c).length for p in S['rim']])) if S['rim'] else 0.03)
        rb = S['ring'][1] * 0.9 if 'ring' in S else rr * 0.92     # the bearing fits inside the cuff, never through it
        ell = tuple(a * 0.9 for a in S['ell']) if 'ell' in S else None
        rel = S['pts'] - np.array(c)
        width = float(np.ptp(rel @ np.array(Z))) if len(rel) else 0.07
        Wp = min(max(min(width * 0.92, rr * 2.2), 0.05), 0.08)    # palm: as wide as the old hand, fits the cuff
        Lp, Tp, Lf = Wp * 0.8, Wp * 0.48, Wp * 1.0                 # SAMS: a chunky palm, fingers as long as it
        fw = Wp / 4 * 0.97
        roll = h.roll
        h.head = c; h.tail = c + Y * (Lp + Lf * 0.6); h.roll = roll
        Z = h.z_axis.normalized(); X = Y.cross(Z).normalized(); pn = -X if s == 'R' else X
        base = c + Y * (Lp - rr * 0.1)                               # knuckle line
        chains = {}
        for f, zo, lf in HAND_FINGERS:
            p0 = base + Z * (zo * Wp / 2) + Y * (-0.06 * abs(zo) * Wp)
            pts = [p0]
            for k in PHALANX:
                pts.append(pts[-1] + Y * (k * Lf * lf))
            for j in range(3):
                b = eb.new(f'Bone_Finger{f}_{j + 1}_{s}')
                b.head, b.tail = pts[j], pts[j + 1]
                b.parent = eb[f'Bone_Hand_{s}'] if j == 0 else eb[f'Bone_Finger{f}_{j}_{s}']
                b.use_connect = j > 0
                b.align_roll(Z)
            chains[f] = (pts, fw * (0.94 if f == '4' else 1.0))
        t0 = c + Y * (Lp * 0.3) + Z * (Wp * 0.5) + pn * (Tp * 0.15)
        td = (Y * 0.85 + Z * 0.3 + pn * 0.3).normalized()
        pts = [t0]
        for k in (0.3, 0.26, 0.22):
            pts.append(pts[-1] + td * (k * Lf))
        for j in range(3):
            b = eb.new(f'Bone_Thumb_{j + 1}_{s}')
            b.head, b.tail = pts[j], pts[j + 1]
            b.parent = eb[f'Bone_Hand_{s}'] if j == 0 else eb[f'Bone_Thumb_{j}_{s}']
            b.use_connect = j > 0
            b.align_roll(Z)
        chains['T'] = (pts, fw * 1.08)
        plan[s] = dict(c=c.copy(), rr=rr, rb=rb, ell=ell, n=S.get('n', Y).copy(), X=X.copy(), Y=Y.copy(), Z=Z.copy(), pn=pn.copy(), Wp=Wp, Lp=Lp, Tp=Tp,
                       base=base.copy(), chains={k: ([p.copy() for p in v[0]], v[1]) for k, v in chains.items()})
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in arm.pose.bones:
        if pb.name.startswith(('Bone_Finger', 'Bone_Thumb')):
            pb.rotation_mode = 'XYZ'
    # 3) the hand meshes (armature space), each piece rigid on its bone
    shell_m = {}
    made = []
    for s, P in plan.items():
        name = f'GEO_SamsHand_{s}_{tag}'
        old = bpy.data.objects.get(name)
        if old:
            m0 = old.data; bpy.data.objects.remove(old, do_unlink=True)
            if m0.users == 0:
                bpy.data.meshes.remove(m0)
        groups = ['Bone_Hand_' + s] + [f'Bone_Finger{f}_{j}_{s}' for f, _, _ in HAND_FINGERS for j in (1, 2, 3)] + [f'Bone_Thumb_{j}_{s}' for j in (1, 2, 3)] \
            + ['Bone_Forearm_' + s]
        G = {g: i for i, g in enumerate(groups)}
        bm = bmesh.new(); dl = bm.verts.layers.deform.verify()
        shell_faces, n0 = [], 0
        c, X, Y, Z, pn = P['c'], P['X'], P['Y'], P['Z'], P['pn']
        hb = G['Bone_Hand_' + s]
        if P['ell']:                                                            # wrist bearing, filling the cuff
            e1, e2 = P['ell']
            M = Matrix((e1, e2, P['n'] * min(e1.length, e2.length) * BEARING_DEPTH)).transposed().to_4x4(); M.translation = c
            res = bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0, matrix=M)
            for v in res['verts']:              # on the forearm: it seals the cuff however the hand turns under it
                v[dl][G['Bone_Forearm_' + s]] = 1.0
        else:
            _ball(bm, dl, G['Bone_Forearm_' + s], c, P['rb'], seg=20)
        bear = set(bm.faces)
        pc = c + Y * (P['Lp'] * 0.5 - P['rr'] * 0.1)
        _rounded_box(bm, dl, hb, pc, X, Y, Z, P['Tp'] / 2, P['Lp'] / 2, P['Wp'] / 2)  # palm
        for f, (pts, fw) in P['chains'].items():
            for j in range(3):
                g = G[f'Bone_Thumb_{j + 1}_{s}'] if f == 'T' else G[f'Bone_Finger{f}_{j + 1}_{s}']
                a, b = pts[j], pts[j + 1]
                d = (b - a).normalized()
                taper = (1.0, 0.94, 0.88)[j]
                n_before = set(bm.faces)
                _capsule(bm, dl, g, a + d * fw * 0.32, b - d * fw * (0.32 if j < 2 else 0.0), fw / 2 * taper,
                         fw / 2 * taper * (0.96 if j < 2 else 0.9), Z if f != 'T' else pn)
                nb = set(bm.faces)
                _ball(bm, dl, g, a, fw * 0.44 * taper, seg=10)                   # the knuckle's bearing
                bear |= set(bm.faces) - nb
        for f in bm.faces:
            f.smooth = True
            f.material_index = 1 if f in bear else 0
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh); bm.free()
        mesh.materials.append(_mat(f'M_Hand_{tag}', sides[s]['colour'], rough=0.3, metal=0.05))
        mesh.materials.append(_mat('M_Robot_Bearing', BEARING_RGB, rough=0.55, metal=0.2))
        ob = bpy.data.objects.new(name, mesh)
        body.users_collection[0].objects.link(ob)
        ob.parent = arm; ob.matrix_parent_inverse = Matrix.Identity(4); ob.matrix_basis = Matrix.Identity(4)
        for g in groups:
            ob.vertex_groups.new(name=g)
        mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
        made.append((name, len(mesh.vertices)))
    bpy.context.view_layer.update()
    return made


# ---------- elbows and arm flaps (owner, 2026-10-17: jagged white sheets hanging under the shoulders in 'present', black
# teeth in 'raise' - "padahal di reverse sams udah jelas loh"; then "rapikan siku ala SAMS ... lengan atas dan bawah
# jadi bagian kaku, ditambah bantalan grafit di sendi siku"). SAMS's robot is closed rigid parts turning on graphite
# bearings; the Meshy statue was cut into parts along ragged lines and blended across them. sams_joints() per arm:
# - flaps: the pieces of arm skin Meshy gave the torso where the arm lay against it (hidden inside the arm at rest,
#   left hanging when it rises) go with the arm, rigid;
# - elbow: upper arm and forearm (most arms one egg cut along a ragged ring) are cut along one straight plane fitted to
#   that ring - at rest the halves still meet exactly - each rigid on its own bone, both cut faces closed with a
#   shallow graphite cap, and a graphite bearing on the pivot.
# The shoulder cap stays on the chest (seal_arms). Shapes, UVs and textures of the shell untouched; called at the end
# of sams_hands().
JOINT_BEARING = 0.9                     # a joint bearing's radius, of the room inside the shell round the pivot
JOINT_CAP = 0.15                        # the caps' depth, of the cut's radius
FLAP_STEP = 0.005                       # the arm's shell profile: bands along the bone (m), 24 sectors round it
FLAP_DROP = False                       # drop the sheets between torso and arm (off: it took the torso's own side too)
FLAP_REACH = 0.1                        # hanging sheets: this close to the arm's bones (m)
FLAP_MARGIN = 0.002                     # a face this far outside the arm's radius still counts as inside (m)


def _rigid_joint(bm, dl, Mb, mi, faces, C, n, R, ga, gb, ax=0.8, free=False):
    """cut `faces` (face -> group, ga or gb) along the plane (C, n) near the joint (within 1.5 R of its axis and ax R
    of the plane): the side towards +n becomes gb, the other ga, each rigid on its group, both openings capped.
    Returns (face -> group after the cut, cut edges, caps)."""
    import bmesh
    Mi = Mb.inverted()
    jl = bm.faces.layers.int['joint']        # made by the caller before it gathered `faces` (a new layer drops them)
    for f in bm.faces:
        f[jl] = 0
    for f, g in faces.items():            # the faces split by the cut keep this (bisect copies face data)
        f[jl] = g + 1

    def near(q):
        d = q - C
        return (d - n * d.dot(n)).length < 1.5 * R and abs(d.dot(n)) < ax * R
    zone = [f for f in faces if near(Mb @ f.calc_center_median())]
    geom = list({x for f in zone for x in (*f.verts, *f.edges)}) + zone
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Mi @ C, plane_no=(Mi.to_3x3() @ n).normalized())
    side = {}
    for f in bm.faces:
        g = f[jl] - 1
        if g < 0:
            continue
        q = Mb @ f.calc_center_median()
        side[f] = (gb if (q - C).dot(n) > 0 else ga) if near(q) else g
    cut = [e for e in bm.edges if len(e.link_faces) == 2 and all(f in side for f in e.link_faces)
           and side[e.link_faces[0]] != side[e.link_faces[1]]]
    if free:                              # gb leaves what it was joined to outside the joint (the torso)
        cut += [e for e in bm.edges if len(e.link_faces) == 2 and any(side.get(f) == gb for f in e.link_faces)
                and any(f not in side for f in e.link_faces)]
    bmesh.ops.split_edges(bm, edges=cut)
    for g in (ga, gb):                      # rigid: nothing blended across the joint
        for v in {v for f, h in side.items() if h == g and f.is_valid for v in f.verts}:
            d = v[dl]
            moved = d.get(ga, 0.0) + d.get(gb, 0.0)
            for k in (ga, gb):
                if k in d:
                    del d[k]
            d[g] = moved
    caps = 0
    for g, inward in ((ga, -1.0), (gb, 1.0)):   # each side's opening on the plane, fanned to a point inside it
        ring = [e for e in bm.edges if e.is_boundary and side.get(e.link_faces[0]) == g
                and all(abs((Mb @ v.co - C).dot(n)) < 3e-4 for v in e.verts) and near(Mb @ e.verts[0].co)]
        par = {}

        def root(v):
            while par.get(v, v) is not v:
                v = par[v]
            return v
        for e in ring:
            a, b = root(e.verts[0]), root(e.verts[1])
            if a is not b:
                par[a] = b
        loops = {}
        for e in ring:
            loops.setdefault(root(e.verts[0]), []).append(e)
        uvl = bm.loops.layers.uv.active
        main = max(loops.values(), key=len) if loops else None
        for es in loops.values():
            if len(es) < 3:
                continue
            # the joint's opening gets the graphite cap; the little holes the ragged seam left on the plane are closed
            # flush in the shell's own colour (graphite there read as dark specks on the white shell)
            shell = es is not main
            nb = es[0].link_faces[0]
            fmat = nb.material_index
            fuv = sum((l[uvl].uv for l in nb.loops), Vector((0, 0))) / len(nb.loops) if uvl else None
            vs = list({v for e in es for v in e.verts})
            cc = sum((Mb @ v.co for v in vs), Vector()) / len(vs)
            rr = sum((Mb @ v.co - cc).length for v in vs) / len(vs)
            cv = bm.verts.new(Mi @ (cc + n * inward * rr * (0.0 if shell else JOINT_CAP)))
            cv[dl][g] = 1.0
            deg = {}
            for e in es:
                for v in e.verts:
                    deg[v] = deg.get(v, 0) + 1
            tris = [tuple(e.verts) for e in es]
            ends = [v for v, k in deg.items() if k == 1]
            if len(ends) == 2:
                tris.append(tuple(ends))
            for a, b in tris:
                try:
                    f = bm.faces.new((a, b, cv))
                except ValueError:
                    continue
                f.normal_update()
                if (Mi.to_3x3() @ (n * -inward)).dot(f.normal) < 0:     # facing out of its side
                    f.normal_flip()
                f.material_index = fmat if shell else mi
                f.smooth = True
                if shell and fuv is not None:
                    for l in f.loops:
                        l[uvl].uv = fuv
            caps += 0 if shell else 1
    return side, len(cut), caps


def sams_joints(tag, tol=5e-4):
    import bmesh
    import numpy as np
    from mathutils import kdtree
    from mathutils.bvhtree import BVHTree
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    me = body.data
    Mb = body.matrix_parent_inverse @ body.matrix_basis
    Mi = Mb.inverted()
    names = [g.name for g in body.vertex_groups]
    gi = {n: i for i, n in enumerate(names)}
    chest = gi['Bone_Chest']

    def part_to_body(o):                    # hidden parts aren't evaluated: their place from the bone, at rest
        b = arm.data.bones[o.parent_bone]
        return Mi @ b.matrix_local @ Matrix.Translation((0, b.length, 0)) @ o.matrix_parent_inverse @ o.matrix_basis
    mat = _mat('M_Robot_Bearing', BEARING_RGB, rough=0.55, metal=0.2)
    if mat.name not in [m.name for m in me.materials if m]:
        me.materials.append(mat)
    mi = [m.name if m else '' for m in me.materials].index(mat.name)
    bm = bmesh.new(); bm.from_mesh(me)
    dl = bm.verts.layers.deform.verify()
    bm.faces.layers.int.new('joint')

    def parts(s):                           # face -> the Meshy part's bone group (by its centre)
        bm.faces.index_update(); bm.faces.ensure_lookup_table()
        kd = kdtree.KDTree(len(bm.faces))
        for f in bm.faces:
            kd.insert(f.calc_center_median(), f.index)
        kd.balance()
        out = {}
        for nm, g in ((f'GEO_Shoulder_{s}', chest), (f'GEO_UpperArm_{s}', gi[f'Bone_UpperArm_{s}']),
                      (f'GEO_Forearm_{s}', gi[f'Bone_Forearm_{s}'])):
            o = bpy.data.objects.get(f'{nm}_{tag}')
            if o:
                M = part_to_body(o)
                for p in o.data.polygons:
                    co, i, d = kd.find(M @ p.center)
                    if i is not None and d < tol:
                        out[bm.faces[i]] = (nm.split('_')[1], g)
        return out

    def wsum(f):
        w = {}
        for v in f.verts:
            for g, x in v[dl].items():
                w[g] = w.get(g, 0.0) + x
        return w
    report, balls = {}, []
    for s in 'LR':
        ua, fa = gi[f'Bone_UpperArm_{s}'], gi[f'Bone_Forearm_{s}']
        U, F = arm.data.bones[f'Bone_UpperArm_{s}'], arm.data.bones[f'Bone_Forearm_{s}']
        # flaps: where the arm lay against the body, Meshy gave the torso part pieces of the arm's own skin (a tongue
        # out of the shoulder, a sheet down the inner arm); seal_arms kept them on the chest, so at rest they are hidden
        # inside the arm and a raised arm leaves them hanging in the air. Every face that isn't arm (nor the shoulder
        # cap) and lies inside the arm's shell at rest - per 5 mm along the bone and 15 deg round it, within the arm's
        # own radius there - goes with the arm, rigid on the nearer of its two bones
        part = parts(s)
        cap_f = {f for f, (k, g) in part.items() if k == 'Shoulder'}
        segs = [(ua, U.head_local, (U.tail_local - U.head_local).normalized()),
                (fa, F.head_local, (F.tail_local - F.head_local).normalized())]
        own_f, other = [], []
        for f in bm.faces:
            if f.material_index == mi or f in cap_f:
                continue
            w = wsum(f)
            (own_f if w.get(ua, 0.0) + w.get(fa, 0.0) > 0.5 * len(f.verts) else other).append(f)
        flap = {}
        for g, H, u in segs:
            H, u = np.array(H), np.array(u)
            x = np.array(Vector(tuple(u)).orthogonal().normalized()); z = np.cross(u, x)

            def bins(fs):
                C = np.array([tuple(Mb @ f.calc_center_median()) for f in fs]).reshape(-1, 3) - H
                h = C @ u; rad = C - np.outer(h, u); r = np.linalg.norm(rad, axis=1)
                k = (np.floor(h / FLAP_STEP).astype(int), ((np.arctan2(rad @ z, rad @ x) + np.pi) / (2 * np.pi) * 24).astype(int) % 24)
                return h, r, k
            h, r, (kh, ka) = bins(own_f)
            near = r < 0.12
            rmax = {}
            for a, b, rr in zip(kh[near], ka[near], r[near]):
                rmax[(a, b)] = max(rmax.get((a, b), 0.0), rr)
            if not rmax:
                continue
            lim = {}
            for (a, b) in rmax:                 # each cell: the largest radius among it and its neighbours
                lim[(a, b)] = max(rmax.get((a + i, (b + j) % 24), 0.0) for i in (-1, 0, 1) for j in (-1, 0, 1))
            if not other:
                continue
            h2, r2, (kh2, ka2) = bins(other)
            for f, a, b, rr, hh in zip(other, kh2, ka2, r2, h2):
                L = lim.get((a, b))
                if L and rr < L + FLAP_MARGIN and f not in flap:
                    flap[f] = g
        # ... and the sheets hanging between the torso and the arm (below the shoulder's pivot, near the arm, outside
        # the torso's own shell: the way from them to the torso's middle crosses the torso's wall) belong to neither -
        # carried by the arm they stuck out of it - so they go; at rest the arm hid them
        drop = set()
        tors = bpy.data.objects.get(f'GEO_Torso_Chest_{tag}')
        if tors and other:
            Mt = part_to_body(tors)
            mid = Mb @ (sum((Mt @ v.co for v in tors.data.vertices), Vector()) / len(tors.data.vertices))
            nonarm = [f for f in bm.faces if f.material_index != mi and not (wsum(f).get(ua, 0.0) + wsum(f).get(fa, 0.0)
                                                                            > 0.5 * len(f.verts))]
            vid = {v: i for i, v in enumerate({v for f in nonarm for v in f.verts})}
            tree = BVHTree.FromPolygons([v.co.copy() for v in vid], [[vid[v] for v in f.verts] for f in nonarm])
            Hs, Bt = U.head_local, F.tail_local
            for f in other:
                if f in flap:
                    continue
                q = Mb @ f.calc_center_median()
                ab = Bt - Hs; t = max(0.0, min(1.0, (q - Hs).dot(ab) / ab.length_squared))
                if (q - Hs).dot(Vector(segs[0][2])) <= 0 or (q - (Hs + ab * t)).length > FLAP_REACH:
                    continue
                d = (mid - q); L = d.length; d = (Mi.to_3x3() @ d.normalized()).normalized()
                o = Mi @ q
                hit = tree.ray_cast(o + d * 1e-6, d, L / Mb.to_scale()[0])
                if hit[0] is not None and (hit[0] - o).length > 1e-6:
                    drop.add(f)
        if drop and FLAP_DROP:
            bmesh.ops.delete(bm, geom=list(drop), context='FACES')
        report[f'dropped_{s}'] = len(drop)
        if flap:
            edge = [e for e in bm.edges if any(f in flap for f in e.link_faces) and any(f not in flap for f in e.link_faces)]
            bmesh.ops.split_edges(bm, edges=edge)
            for f, g in flap.items():
                for v in f.verts:
                    d = v[dl]
                    tot = sum(d.values())
                    d.clear(); d[g] = tot or 1.0
        report[f'flaps_{s}'] = len(flap)
        # elbow: the plane that fits the ragged ring between the upper arm's part and the forearm's
        part = parts(s)

        def el_far(f, part=part):
            if f.material_index == mi:
                return None
            w = wsum(f)
            if w.get(ua, 0.0) + w.get(fa, 0.0) < 0.5 * len(f.verts):
                return None
            p = part.get(f)
            if p and p[0] in ('UpperArm', 'Forearm'):
                return p[1]
            return ua if w.get(ua, 0.0) > w.get(fa, 0.0) else fa
        side = {f: g for f in bm.faces for g in (el_far(f),) if g is not None}
        seam = [e for e in bm.edges if len(e.link_faces) == 2 and all(f in side for f in e.link_faces)
                and side[e.link_faces[0]] != side[e.link_faces[1]]]
        pts = np.array([tuple(Mb @ v.co) for e in seam for v in e.verts])
        if len(pts) < 12:
            report[f'elbow_{s}'] = 'no seam'
            continue
        c = pts.mean(0)
        nn = np.linalg.svd(pts - c)[2][2]
        fd = np.array((F.tail_local - F.head_local).normalized())
        n = Vector(tuple(nn if nn @ fd > 0 else -nn))
        C = Vector(tuple(c))
        Re = float(np.median(np.linalg.norm((pts - c) - np.outer((pts - c) @ np.array(n), np.array(n)), axis=1)))
        el_side, n_cut, n_caps = _rigid_joint(bm, dl, Mb, mi, side, C, n, Re, ua, fa)
        P = F.head_local.copy()
        re = min(((Mb @ v.co) - P).length for f in el_side if f.is_valid for v in f.verts)
        balls.append((s, 'Elbow', P, re * JOINT_BEARING, fa))
        report[f'elbow_{s}'] = dict(seam=len(seam), cut=n_cut, caps=n_caps, R_mm=round(Re * 1000))
    bm.to_mesh(me); bm.free(); me.update()
    for s, kind, P, r, g in balls:          # GEO_Sams<Shoulder|Elbow>_<S>_<tag>: rigid on the outer bone of the joint
        name = f'GEO_Sams{kind}_{s}_{tag}'
        old = bpy.data.objects.get(name)
        if old:
            m0 = old.data; bpy.data.objects.remove(old, do_unlink=True)
            if m0.users == 0:
                bpy.data.meshes.remove(m0)
        b2 = bmesh.new(); d2 = b2.verts.layers.deform.verify()
        _ball(b2, d2, 0, P, r, seg=24)
        for f in b2.faces:
            f.smooth = True
        mesh = bpy.data.meshes.new(name); b2.to_mesh(mesh); b2.free()
        mesh.materials.append(mat)
        ob = bpy.data.objects.new(name, mesh)
        body.users_collection[0].objects.link(ob)
        ob.parent = arm; ob.matrix_parent_inverse = Matrix.Identity(4); ob.matrix_basis = Matrix.Identity(4)
        ob.vertex_groups.new(name=names[g])
        mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
        report[f'{kind.lower()}_{s}_ball_mm'] = round(r * 1000, 1)
    bpy.context.view_layer.update()
    return report


def find_type_pose(tag, gap=0.005, hand_x=0.10, pole=(0.3, 1.0, -0.5), bend=0.3, tap=0.08, hand_tilt=0.15, toe=0.1):
    """Owner, 2026-10-17 ("tangannya tembus meja"): the typing arms leave the skinned forearms and hands `gap` m over
    this robot's desk at the lowest tap (elbow - `tap`). Clearance = each arm vertex over the desk minus the desk surface
    right under it (ray cast down), so legs under the desk top don't count. Typing as SAMS does (owner, 2026-10-18:
    "posisi ngetiknya ... gamirip sama sams"; samsai.co hero): hands apart over the keyboard, elbows bent out by the
    sides. The old (shoulder X, elbow) search swung both hands into the middle: the arms hang splayed ~30 deg at rest,
    so every bone X axis is tilted and bending the elbow about it carries the hand inward. Now two-bone IK per arm:
    the wrist on a point `hand_x` m out from the middle over the keyboard's near edge (the desk is only ~12 cm under
    the shoulders and the arm ~24 cm to the wrist, so the hands reach no further), the elbow on the pole side (out,
    back, down) and bent at least `bend` rad; the elbow stays the guide's X hinge (0..120 deg), the shoulder is the
    ball. The elbow-to-wrist is only ~6 cm and the hand ~11 cm, so the wrist turns each hand itself: forward (`toe`
    rad in), `hand_tilt` rad under level, palm down - following the forearm it pointed into the middle. The wrists'
    height is found by bisection (the curled fingers hang ~5 cm under the palm). Stored as arm['type_pose'] = upper
    arm L Euler (3), elbow L, hand L Euler ZYX (3), then the same for R, the elbows at the tap's rest (lowest + `tap`);
    run with the robot already standing clear of its desk (desk_back)."""
    import numpy as np
    from mathutils.bvhtree import BVHTree
    arm, body, desk = (bpy.data.objects[n] for n in (f'TPL_Robot_{tag}', f'GEO_Body_{tag}', f'SAMS_Desk_{tag}'))
    gn = [g.name for g in body.vertex_groups]
    arms = np.zeros(len(body.data.vertices), bool)
    for v in body.data.vertices:
        g = max(v.groups, key=lambda g: g.weight, default=None)
        arms[v.index] = bool(g) and gn[g.group].startswith(('Bone_Forearm_', 'Bone_UpperArm_'))
    hand_obs = [bpy.data.objects[f'GEO_SamsHand_{s}_{tag}'] for s in 'LR']      # sams_hands()
    bvh = BVHTree.FromObject(desk, bpy.context.evaluated_depsgraph_get())
    Mw, Mi = desk.matrix_world, desk.matrix_world.inverted()
    box = np.array([tuple(Mw @ Vector(c)) for c in desk.bound_box]); mn, mx = box.min(0), box.max(0)
    down = (Mi.to_3x3() @ Vector((0, 0, -1))).normalized()
    ad = arm.animation_data
    keep = ad.action if ad else None
    if ad:
        ad.action = None
    P = arm.pose.bones
    saved = {pb.name: tuple(pb.rotation_euler) for pb in P}
    for pb in P:
        pb.rotation_euler = (0, 0, 0)
    P['Bone_Spine'].rotation_euler = (0.06, 0, 0)
    P['Bone_Head'].rotation_euler = (0.18, 0, 0)

    for s in 'LR':                                  # as sams_actions keys them: palms down, fingers over the keys
        P[f'Bone_Forearm_{s}'].rotation_mode = 'XYZ'
        P[f'Bone_Hand_{s}'].rotation_mode = 'ZYX'
        for k, e in _hand(s, 'type').items():
            P[k].rotation_euler = e

    bpy.context.view_layer.update()                 # the lean moves the shoulders
    A = arm.matrix_world.inverted() @ desk.matrix_world
    ki = desk.data.materials.find('M_Desk_Keys')
    kc = np.array([tuple(A @ desk.data.vertices[v].co) for p in desk.data.polygons if p.material_index == ki
                   for v in p.vertices])
    ky, kz = kc[:, 1].max(), kc[:, 2].max()        # keyboard's near edge and top, armature space

    def chain(s, u, e):                             # elbow and wrist pivots (armature space) for upper arm u, elbow e
        ua, fa, hd = (P[f'Bone_{n}_{s}'] for n in ('UpperArm', 'Forearm', 'Hand'))
        Mu = (ua.parent.matrix @ ua.parent.bone.matrix_local.inverted() @ ua.bone.matrix_local
              @ Euler([float(c) for c in u]).to_matrix().to_4x4())
        Mf = Mu @ ua.bone.matrix_local.inverted() @ fa.bone.matrix_local @ Euler((float(e), 0, 0)).to_matrix().to_4x4()
        return Mf.translation, (Mf @ fa.bone.matrix_local.inverted() @ hd.bone.matrix_local).translation

    def solve(s, H):                                # wrist on H (as near as it reaches), elbow towards the pole
        ua = P[f'Bone_UpperArm_{s}']
        S, K0 = ua.head.copy(), chain(s, (0, 0, 0), 0.0)[0]
        reach = lambda e: (chain(s, (0, 0, 0), e)[1] - S).length
        n = H - S                                   # the elbow whose shoulder-to-wrist reach fits, bent >= `bend`
        e = min((bend + i / 100 for i in range(int((2.09 - tap - bend) * 100) + 1)), key=lambda e: abs(reach(e) - n.length))
        H0 = chain(s, (0, 0, 0), e)[1]
        l1, l2, d = (K0 - S).length, (H0 - K0).length, reach(e)
        n.normalize()
        c = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
        pv = Vector((pole[0] * (1 if s == 'L' else -1), pole[1], pole[2]))
        K = S + n * c + (pv - n * pv.dot(n)).normalized() * math.sqrt(max(0.0, l1 * l1 - c * c))
        frame = lambda a, b: Matrix((a.normalized(), a.cross(b).normalized(), a.cross(a.cross(b)).normalized())).transposed()
        R = frame(n, K - S) @ frame(H0 - S, K0 - S).transposed()   # the rigid arm, bent e, onto the target triangle
        Mr = (ua.parent.matrix @ ua.parent.bone.matrix_local.inverted() @ ua.bone.matrix_local).to_3x3()
        return (Mr.inverted() @ R @ Mr).to_euler('XYZ', Euler((0, 0, 0))), e

    def hand(s, sg):                                # the wrist turns each hand forward (`toe` rad in) and `hand_tilt`
        fa, hd = P[f'Bone_Forearm_{s}'], P[f'Bone_Hand_{s}']   # under level, palm down: the hand is the long part
        y = Vector((-sg * math.sin(toe), -math.cos(toe), 0)) * math.cos(hand_tilt) + Vector((0, 0, -math.sin(hand_tilt)))
        x = (Vector((0, 0, -1)) - y * -y.z).normalized() * sg   # palm normal, bone space: +X left hand, -X right
        F = Matrix((x, y, x.cross(y))).transposed()
        Mr = (fa.matrix @ fa.bone.matrix_local.inverted() @ hd.bone.matrix_local).to_3x3()
        return (Mr.inverted() @ F).to_euler('ZYX', Euler((0, 0, 0), 'ZYX'))

    def pose(z):                                    # the lowest tap, wrists `z` high
        for s, sg in (('L', 1), ('R', -1)):
            u, e = solve(s, Vector((sg * hand_x, ky, z)))
            P[f'Bone_UpperArm_{s}'].rotation_euler = u
            P[f'Bone_Forearm_{s}'].rotation_euler = (e, 0, 0)
        bpy.context.view_layer.update()
        for s, sg in (('L', 1), ('R', -1)):
            P[f'Bone_Hand_{s}'].rotation_euler = hand(s, sg)
        bpy.context.view_layer.update()

    def clearance(z):
        pose(z)
        ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
        m = ev.to_mesh()
        co = np.empty(len(m.vertices) * 3); m.vertices.foreach_get('co', co)
        ev.to_mesh_clear()
        M = np.array(body.matrix_world)
        co = (co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])[arms]
        hc = []
        for o in hand_obs:
            eo = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = eo.to_mesh()
            h = np.empty(len(m.vertices) * 3); m.vertices.foreach_get('co', h); eo.to_mesh_clear()
            Mo = np.array(o.matrix_world); hc.append(h.reshape(-1, 3) @ Mo[:3, :3].T + Mo[:3, 3])
        hands = np.r_[np.zeros(len(co), bool), np.ones(sum(len(h) for h in hc), bool)]
        co = np.vstack([co, *hc])
        e = 0.05                                    # hands up to 5 cm in front of the desk: short arms stop at its edge
        near = hands & (co[:, 0] > mn[0] - e) & (co[:, 0] < mx[0] + e) & (co[:, 1] > mn[1] - e) & (co[:, 1] < mx[1] + e)
        co = co[near | ((co[:, 0] > mn[0]) & (co[:, 0] < mx[0]) & (co[:, 1] > mn[1]) & (co[:, 1] < mx[1]))]
        co = co[co[:, 2] < mx[2] + 0.02]
        c = 1.0
        for p in co[::2]:
            hit = bvh.ray_cast(Mi @ Vector((p[0], p[1], mx[2] + 0.5)), down)[0]
            if hit is not None and p[2] > (Mw @ hit).z - 0.12:   # deeper: under the desk top, not on it
                c = min(c, p[2] - (Mw @ hit).z)
            elif hit is None and p[2] > mx[2] - 0.12:            # just off the edge: keep over the top's height
                c = min(c, p[2] - mx[2])
        return c

    lo, hi = kz, kz + 0.2                           # higher wrists lift the hands and forearms with them
    for _ in range(11):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if clearance(mid) < gap else (lo, mid)
    pose(hi)
    tp = [v for s in 'LR' for v in (*P[f'Bone_UpperArm_{s}'].rotation_euler, P[f'Bone_Forearm_{s}'].rotation_euler.x + tap,
                                    *P[f'Bone_Hand_{s}'].rotation_euler)]
    for pb in P:
        pb.rotation_euler = saved[pb.name]
    if ad:
        ad.action = keep
    arm['type_pose'] = [round(v, 3) for v in tp]
    return arm['type_pose']


# ---------- Visor faces (owner, 2026-10-17: SAMS "Agent States" - idle / researching / active / error / offline /
# success). The eyes were painted into each robot's texture, so they could not change. sams_face() lifts the visor
# off the head as its own thin screen (GEO_Face_<tag>, skinned to Bone_Head, 1.5 mm in front of the visor) with flat
# front UVs; the dashboard draws the eyes on it per session status. Blender shows the idle eyes as an image.
def _face_mask(fc, fn, lum, hw, head_z, grid=96, inset=2):
    """Front visor faces: dark front-facing head faces above the neck, holes (the painted eyes) filled, then pulled
    `inset` cells (~4 mm each) inside the visor so the screen's ragged edge hides on the visor's own black."""
    import numpy as np
    front = (hw > 0.9) & (fn[:, 1] < -0.2) & (fc[:, 2] > head_z + 0.05)
    dark = front & (lum < 0.08)
    x0, x1 = fc[front, 0].min(), fc[front, 0].max()
    z0, z1 = fc[front, 2].min(), fc[front, 2].max()
    gx = np.clip(((fc[:, 0] - x0) / (x1 - x0) * (grid - 1)).astype(int), 0, grid - 1)
    gz = np.clip(((fc[:, 2] - z0) / (z1 - z0) * (grid - 1)).astype(int), 0, grid - 1)
    m = np.zeros((grid, grid), bool)
    m[gz[dark], gx[dark]] = True
    d = m.copy()                                                      # close small gaps between sparse face centres
    for sx, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        d |= np.roll(np.roll(m, sx, 1), sz, 0)
    outside = np.zeros_like(d)                                        # flood fill from the border = not enclosed
    stack = [(0, i) for i in range(grid)] + [(grid - 1, i) for i in range(grid)] + \
            [(i, 0) for i in range(grid)] + [(i, grid - 1) for i in range(grid)]
    while stack:
        z, x = stack.pop()
        if 0 <= z < grid and 0 <= x < grid and not outside[z, x] and not d[z, x]:
            outside[z, x] = True
            stack += [(z + 1, x), (z - 1, x), (z, x + 1), (z, x - 1)]
    filled = ~outside
    e = filled.copy()                                                 # undo the dilation, then the inset
    for _ in range(1 + inset):
        prev = e.copy()
        for sx, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            e &= np.roll(np.roll(prev, sx, 1), sz, 0)
    # biggest enclosed blob only (ignore stray dark bits, e.g. ear joints)
    lab = np.zeros(e.shape, int); best, size, k = 0, 0, 0
    for z in range(grid):
        for x in range(grid):
            if e[z, x] and not lab[z, x]:
                k += 1; st = [(z, x)]; n = 0
                while st:
                    a, b = st.pop()
                    if 0 <= a < grid and 0 <= b < grid and e[a, b] and not lab[a, b]:
                        lab[a, b] = k; n += 1; st += [(a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)]
                if n > size:
                    best, size = k, n
    return front & (lab[gz, gx] == best)


def _eye_image(name, w, h, rgb):
    """Idle eyes (two rounded pills) for the Blender viewport; the dashboard redraws them live."""
    import numpy as np
    img = bpy.data.images.get(name) or bpy.data.images.new(name, w, h)
    if tuple(img.size) != (w, h):
        img.scale(w, h)
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
    px = np.zeros((h, w, 4), np.float32); px[..., 3] = 1
    rw, rh = 0.065 * w, 0.21 * h
    for cx in (0.33 * w, 0.67 * w):
        qx = np.abs(X - cx) - (rw - rw); qy = np.abs(Y - 0.5 * h) - (rh - rw)
        d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - rw
        a = np.clip(0.5 - d, 0, 1)
        px[..., :3] = np.maximum(px[..., :3], a[..., None] * np.array(rgb, np.float32))
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


def sams_face(tag):
    import numpy as np
    import bmesh
    body = bpy.data.objects[f'GEO_Body_{tag}']
    arm = bpy.data.objects[f'TPL_Robot_{tag}']
    old = bpy.data.objects.get(f'GEO_Face_{tag}')
    if old:
        bpy.data.objects.remove(old, do_unlink=True)
    me = body.data
    n, P = len(me.vertices), len(me.polygons)
    gi = body.vertex_groups['Bone_Head'].index
    hw = np.zeros(n)
    for v in me.vertices:
        for g in v.groups:
            if g.group == gi:
                hw[v.index] = g.weight
    co = np.empty(n * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    vn = np.empty(n * 3); me.vertices.foreach_get('normal', vn); vn = vn.reshape(-1, 3)
    fc = np.empty(P * 3); me.polygons.foreach_get('center', fc); fc = fc.reshape(-1, 3)
    fn = np.empty(P * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    ls = np.empty(P, np.int32); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(P, np.int32); me.polygons.foreach_get('loop_total', lt)
    lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv)
    uv = np.empty(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    fhw = np.add.reduceat(hw[lv], ls) / lt
    fuv = np.add.reduceat(uv, ls, axis=0) / lt[:, None]
    tex = next(nd for nd in me.materials[0].node_tree.nodes if nd.type == 'TEX_IMAGE'
               and any(l.to_socket.name == 'Base Color' for o in nd.outputs for l in o.links))
    small = tex.image.copy(); small.scale(512, 512)
    px = np.empty(512 * 512 * 4, np.float32); small.pixels.foreach_get(px); px = px.reshape(512, 512, 4)
    bpy.data.images.remove(small)
    ix = np.clip((fuv[:, 0] % 1) * 511, 0, 511).astype(int); iy = np.clip((fuv[:, 1] % 1) * 511, 0, 511).astype(int)
    col = px[iy, ix, :3]
    lum = col @ np.array([0.2126, 0.7152, 0.0722])
    head_z_ = arm.data.bones['Bone_Head'].head_local.z
    sel = _face_mask(fc, fn, lum, fhw, head_z_)
    sat = col.max(1) - col.min(1)                                     # the painted eyes: the most coloured visor pixels
    bright = sel & (sat > 0.25) & (col.max(1) > 0.4)
    eye = np.median(col[bright], axis=0).tolist() if bright.sum() > 10 else [0.35, 0.85, 1.0]
    eye = (np.array(eye) / max(eye)).tolist()                          # full brightness, keep the hue
    faces = np.nonzero(sel)[0]
    # The screen is a grid laid over the visor from the front: each grid point is ray-cast onto the head, so it sits
    # on the visor's real smooth surface (copied Meshy triangles gave wavy reflections and ragged edges), and only
    # points that land on the visor itself are kept (no overhang onto the chin). Where something sticks out of the
    # visor (Orange Database's raised bead-eyes) the screen rises softly over it. 1.5 mm in front of the visor.
    from mathutils.bvhtree import BVHTree
    head_faces = np.nonzero((fhw > 0.5) & (fn[:, 1] < 0.3))[0]
    tris = [list(lv[ls[f]:ls[f] + lt[f]]) for f in head_faces]
    bvh = BVHTree.FromPolygons([Vector(c) for c in co], tris)
    on_visor = np.zeros(P, bool); on_visor[faces] = True
    Pv = co[np.unique(np.concatenate([lv[ls[f]:ls[f] + lt[f]] for f in faces]))]
    x0, x1, z0, z1 = Pv[:, 0].min(), Pv[:, 0].max(), Pv[:, 2].min(), Pv[:, 2].max()
    nx = 96
    nz = max(24, int(round(nx * (z1 - z0) / (x1 - x0))))
    y_far = float(co[:, 1].min()) - 0.1
    Y = np.full((nz, nx), np.nan); NR = np.zeros((nz, nx, 3)); hit_visor = np.zeros((nz, nx), bool)
    for a in range(nz):
        for b in range(nx):
            loc, nor, idx, _ = bvh.ray_cast(Vector((x0 + (x1 - x0) * b / (nx - 1), y_far, z0 + (z1 - z0) * a / (nz - 1))),
                                            Vector((0, 1, 0)))
            if loc is not None:
                Y[a, b] = loc.y; NR[a, b] = nor; hit_visor[a, b] = on_visor[head_faces[idx]]
    out = np.zeros((nz, nx), bool)                                   # fill every hole enclosed by the visor
    st = [(0, i) for i in range(nx)] + [(nz - 1, i) for i in range(nx)] + [(i, 0) for i in range(nz)] +          [(i, nx - 1) for i in range(nz)]
    while st:
        a, b = st.pop()
        if 0 <= a < nz and 0 <= b < nx and not out[a, b] and not hit_visor[a, b]:
            out[a, b] = True; st += [(a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)]
    mask = ~out
    for _ in range(50):                                               # rays that slipped between pieces: interpolate
        miss = mask & ~np.isfinite(Y)
        if not miss.any():
            break
        k = np.isfinite(Y)
        f = np.where(k, Y, 0.0); fw = k.astype(float)
        num = np.roll(f, 1, 0) + np.roll(f, -1, 0) + np.roll(f, 1, 1) + np.roll(f, -1, 1)
        den = np.roll(fw, 1, 0) + np.roll(fw, -1, 0) + np.roll(fw, 1, 1) + np.roll(fw, -1, 1)
        fill = miss & (den > 0)
        Y[fill] = num[fill] / den[fill]; NR[fill] = (0, -1, 0)
    mask &= np.isfinite(Y)                                            # ... then keep 1 cell inside the edge
    prev = mask.copy()
    for sx, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        mask &= np.roll(np.roll(prev, sx, 1), sz, 0)

    def avg4(a):
        return (np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 4
    mw = mask.astype(float)

    def mavg(a):                                                      # neighbour average over visor cells only
        return avg4(np.nan_to_num(a) * mw) / np.maximum(avg4(mw), 1e-9)
    Yf = np.where(mask, Y, 0.0)
    L = Yf.copy()
    for _ in range(2):
        L = np.where(mask, 0.5 * L + 0.5 * mavg(L), L)
    over = np.where(mask, np.clip(L - Yf, 0, None), 0)               # sticks out in front of its neighbourhood
    over[over < 0.0015] = 0
    region = over > 0
    for _ in range(3):
        region = region | np.roll(region, 1, 0) | np.roll(region, -1, 0) | np.roll(region, 1, 1) | np.roll(region, -1, 1)
    env = np.where(mask, Yf, np.inf)
    for _ in range(2):
        env = np.minimum.reduce([env, np.roll(env, 1, 0), np.roll(env, -1, 0), np.roll(env, 1, 1), np.roll(env, -1, 1)])
    env = np.where(np.isfinite(env), env, Yf)
    for _ in range(3):
        env = np.where(mask, 0.5 * env + 0.5 * mavg(env), env)
    w = (region & mask).astype(float)
    for _ in range(3):
        w = np.where(mask, 0.5 * w + 0.5 * mavg(w), 0)
    lift = float(np.where(mask, (Yf - np.minimum(env, Yf)) * w, 0).max())
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    vid = {}
    for a in range(nz):
        for b in range(nx):
            if mask[a, b]:
                n = Vector(NR[a, b]) if w[a, b] < 0.01 else Vector((0, -1, 0))
                y = (1 - w[a, b]) * Yf[a, b] + w[a, b] * min(env[a, b], Yf[a, b])
                p = Vector((x0 + (x1 - x0) * b / (nx - 1), y, z0 + (z1 - z0) * a / (nz - 1))) + n * (0.0015 + 0.002 * w[a, b])
                vid[a, b] = bm.verts.new(p)
    for a in range(nz - 1):
        for b in range(nx - 1):
            q = [(a, b), (a, b + 1), (a + 1, b + 1), (a + 1, b)]
            if all(k in vid for k in q):
                f = bm.faces.new([vid[k] for k in q])
                for lp, (qa, qb) in zip(f.loops, q):
                    lp[uvl].uv = (qb / (nx - 1), qa / (nz - 1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.faces and bm.faces[0].normal.y > 0:                        # screen faces the front (-Y)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    fm = bpy.data.meshes.new(f'GEO_Face_{tag}')
    bm.to_mesh(fm); bm.free()
    for p in fm.polygons:
        p.use_smooth = True
    aspect = float((x1 - x0) / (z1 - z0))
    W = 512; H = max(64, int(round(W / aspect)))
    img = _eye_image(f'T_Face_{tag}', W, H, eye)
    m = bpy.data.materials.get(f'M_Face_{tag}') or bpy.data.materials.new(f'M_Face_{tag}')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (0.004, 0.005, 0.006, 1)
    bsdf.inputs['Roughness'].default_value = 0.12
    bsdf.inputs['Emission Strength'].default_value = 4.0
    it = next((nd for nd in nt.nodes if nd.type == 'TEX_IMAGE'), None) or nt.nodes.new('ShaderNodeTexImage')
    it.image = img
    nt.links.new(it.outputs['Color'], bsdf.inputs['Emission Color'])
    fm.materials.append(m)
    face = bpy.data.objects.new(f'GEO_Face_{tag}', fm)
    for c in body.users_collection:
        c.objects.link(face)
    face.parent = arm
    face.matrix_parent_inverse = Matrix()
    # same skin weights as the visor right under each point, so the screen moves exactly with it when the head turns
    # (a plain Bone_Head = 1 let partly neck-weighted bead-eyes poke through)
    from mathutils import kdtree
    kd = kdtree.KDTree(len(co))
    for i, c in enumerate(co):
        kd.insert(c, i)
    kd.balance()
    groups = {g.index: g.name for g in body.vertex_groups}
    vgs = {}
    for v in fm.vertices:
        _, j, _ = kd.find(v.co)
        for g in me.vertices[j].groups:
            name = groups[g.group]
            vg = vgs.get(name) or face.vertex_groups.new(name=name)
            vgs[name] = vg
            vg.add([v.index], g.weight, 'REPLACE')
    face.modifiers.new('Armature', 'ARMATURE').object = arm
    face['face'] = {'aspect': aspect, 'eye': eye}                    # glTF extras for the dashboard
    return len(faces), round(aspect, 2), [round(c, 2) for c in eye], round(lift * 1000, 1), round(float(z0 - head_z_), 3)


# ---------- Chest screen (owner, 2026-10-19: "logo di dada disemua agen itu sistemnya seperti visor, jadi logonya itu
# berupa layar"). The dark logo panel on each robot's chest becomes a screen like the visor (sams_face): a grid laid
# over the panel from the front and ray-cast onto the chest, one smooth sheet 1.5 mm in front of the panel and of every
# bump on it, its picture the logo copied from the robot's own texture (so the logo stays the original), skinned like
# the chest under it. The dashboard lights it by the agent's state (chest.js).
def _chest_scan(tag, x0, x1, z0, z1, step):
    """Rays from the front over the chest (Bone_Chest-weighted faces, body-local): luminance, depth, normal, UV per cell."""
    import numpy as np
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import barycentric_transform
    body = bpy.data.objects[f'GEO_Body_{tag}']; me = body.data
    n, P = len(me.vertices), len(me.polygons)
    gi = body.vertex_groups['Bone_Chest'].index
    w = np.zeros(n)
    for v in me.vertices:
        for g in v.groups:
            if g.group == gi:
                w[v.index] = g.weight
    co = np.empty(n * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    fn = np.empty(P * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    ls = np.empty(P, np.int32); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(P, np.int32); me.polygons.foreach_get('loop_total', lt)
    lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv)
    uv = np.empty(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    fw = np.add.reduceat(w[lv], ls) / lt
    sel = np.nonzero((fw > 0.5) & (fn[:, 1] < 0.3))[0]
    bvh = BVHTree.FromPolygons([Vector(c) for c in co], [list(lv[ls[f]:ls[f] + lt[f]]) for f in sel])
    tex = next(nd for nd in me.materials[0].node_tree.nodes if nd.type == 'TEX_IMAGE'
               and any(l.to_socket.name == 'Base Color' for o in nd.outputs for l in o.links))
    W, H = tex.image.size
    px = np.empty(W * H * 4, np.float32); tex.image.pixels.foreach_get(px); px = px.reshape(H, W, 4)
    nx, nz = int(round((x1 - x0) / step)) + 1, int(round((z1 - z0) / step)) + 1
    yfar = float(co[:, 1].min()) - 0.1
    L = np.full((nz, nx), np.nan); Y = np.full((nz, nx), np.nan); UV = np.full((nz, nx, 2), np.nan)
    for a in range(nz):
        for b in range(nx):
            loc, nor, idx, _ = bvh.ray_cast(Vector((x0 + b * step, yfar, z0 + a * step)), Vector((0, 1, 0)))
            if loc is None:
                continue
            f = sel[idx]; vs = lv[ls[f]:ls[f] + 3]; ul = uv[ls[f]:ls[f] + 3]
            t = barycentric_transform(loc, *(Vector(co[i]) for i in vs), *(Vector((u[0], u[1], 0)) for u in ul))
            u_, v_ = t.x % 1, t.y % 1
            c = px[min(H - 1, int(v_ * H)), min(W - 1, int(u_ * W)), :3]
            L[a, b] = float(c @ np.array([0.2126, 0.7152, 0.0722])); Y[a, b] = loc.y; UV[a, b] = (u_, v_)
    return L, Y, UV, px, co, me, body


def _components(mask):
    import numpy as np
    nz, nx = mask.shape; lab = np.zeros(mask.shape, int); out = []
    for a in range(nz):
        for b in range(nx):
            if mask[a, b] and not lab[a, b]:
                k = len(out) + 1; st = [(a, b)]; lab[a, b] = k; cells = []
                while st:
                    i, j = st.pop(); cells.append((i, j))
                    for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        p, q = i + di, j + dj
                        if 0 <= p < nz and 0 <= q < nx and mask[p, q] and not lab[p, q]:
                            lab[p, q] = k; st.append((p, q))
                out.append(np.array(cells))
    return out


def _fill_holes(mask):
    """mask + everything it encloses (flood from the border over cells outside it)."""
    import numpy as np
    nz, nx = mask.shape; out = np.zeros(mask.shape, bool)
    st = [(0, i) for i in range(nx)] + [(nz - 1, i) for i in range(nx)] + [(i, 0) for i in range(nz)] + [(i, nx - 1) for i in range(nz)]
    while st:
        a, b = st.pop()
        if 0 <= a < nz and 0 <= b < nx and not out[a, b] and not mask[a, b]:
            out[a, b] = True; st += [(a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)]
    return ~out


CHEST_DARK = 0.18          # panel luminance (linear) - the logo's dark screen; its frame lines and icon are enclosed


def sams_chest(tag, step=0.00125, px_per_m=3200):
    import numpy as np
    import bmesh
    arm = bpy.data.objects[f'TPL_Robot_{tag}']
    old = bpy.data.objects.get(f'GEO_Chest_{tag}')
    if old:
        bpy.data.objects.remove(old, do_unlink=True)
    # 1) find the panel: the biggest dark patch near the chest's middle line, not touching the scan's edge, about as
    #    wide as tall (the collar band above it is far wider; the side stripes are thin and at the edge)
    cs = 0.0025; X0, X1, Z0, Z1 = -0.14, 0.14, 0.40, 0.64
    L, _, _, _, _, _, _ = _chest_scan(tag, X0, X1, Z0, Z1, cs)
    best = None
    for c in _components(np.nan_to_num(L, nan=1) < CHEST_DARK):
        if len(c) < 40:
            continue
        ai, bi = c[:, 0], c[:, 1]
        if ai.min() == 0 or ai.max() == L.shape[0] - 1 or bi.min() == 0 or bi.max() == L.shape[1] - 1:
            continue
        w_, h_ = (bi.max() - bi.min()) * cs, (ai.max() - ai.min()) * cs
        if abs(X0 + bi.mean() * cs) > 0.02 or w_ < 0.06 or not 0.8 <= w_ / max(h_, 1e-6) <= 2.0:
            continue
        if best is None or len(c) > len(best):
            best = c
    if best is None:
        raise RuntimeError(f'{tag}: no chest logo panel found')
    m = 0.004
    x0, x1 = X0 + best[:, 1].min() * cs - m, X0 + best[:, 1].max() * cs + m
    z0, z1 = Z0 + best[:, 0].min() * cs - m, Z0 + best[:, 0].max() * cs + m
    # 2) the same patch at the screen's resolution, its icon and frame lines filled in, one cell inside its edge
    L, Y, UV, px, co, me, body = _chest_scan(tag, x0, x1, z0, z1, step)
    nz, nx = L.shape
    dark = np.nan_to_num(L, nan=1) < CHEST_DARK
    comp = max(_components(dark), key=len)
    pm = np.zeros(dark.shape, bool); pm[comp[:, 0], comp[:, 1]] = True
    mask = _fill_holes(pm) & np.isfinite(Y)
    prev = mask.copy()
    for sx, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        mask &= np.roll(np.roll(prev, sx, 1), sz, 0)
    # 3) one smooth sheet: a quadratic fit of the panel's depth, moved in front of whatever sticks out of it, + 1.5 mm
    A_, B_ = np.nonzero(mask)
    X = x0 + B_ * step; Z = z0 + A_ * step
    M = np.stack([np.ones_like(X), X, Z, X * X, X * Z, Z * Z], 1)
    coef, *_ = np.linalg.lstsq(M, Y[A_, B_], rcond=None)
    fit = M @ coef
    lift = float(max(0.0, (fit - Y[A_, B_]).max()))                     # front is -Y: the most a bump stands out
    off = lift + 0.0015
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); vid = {}
    for a in range(nz):
        for b in range(nx):
            if mask[a, b]:
                x, z = x0 + b * step, z0 + a * step
                y = float(np.array([1, x, z, x * x, x * z, z * z]) @ coef) - off
                vid[a, b] = bm.verts.new(Vector((x, y, z)))
    for a in range(nz - 1):
        for b in range(nx - 1):
            q = [(a, b), (a, b + 1), (a + 1, b + 1), (a + 1, b)]
            if all(k in vid for k in q):
                f = bm.faces.new([vid[k] for k in q])
                for lp, (qa, qb) in zip(f.loops, q):
                    lp[uvl].uv = (qb / (nx - 1), qa / (nz - 1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.faces and bm.faces[0].normal.y > 0:                        # the screen faces the front (-Y)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    fm = bpy.data.meshes.new(f'GEO_Chest_{tag}'); bm.to_mesh(fm); bm.free()
    for p in fm.polygons:
        p.use_smooth = True
    # 4) the picture: the original logo, sampled bilinearly from the robot's texture where each pixel's ray lands
    iw = max(64, int(round((x1 - x0) * px_per_m))); ih = max(32, int(round((z1 - z0) * px_per_m)))
    Ls, _, UVs, _, _, _, _ = _chest_scan(tag, x0, x1, z0, z1, (x1 - x0) / (iw - 1))
    ih = Ls.shape[0]
    H_, W_ = px.shape[:2]
    u = np.nan_to_num(UVs[..., 0]) * W_ - 0.5; v = np.nan_to_num(UVs[..., 1]) * H_ - 0.5
    u0 = np.clip(np.floor(u).astype(int), 0, W_ - 2); v0 = np.clip(np.floor(v).astype(int), 0, H_ - 2)
    fu = np.clip(u - u0, 0, 1)[..., None]; fv = np.clip(v - v0, 0, 1)[..., None]
    rgb = (px[v0, u0, :3] * (1 - fu) * (1 - fv) + px[v0, u0 + 1, :3] * fu * (1 - fv)
           + px[v0 + 1, u0, :3] * (1 - fu) * fv + px[v0 + 1, u0 + 1, :3] * fu * fv)
    rgb[~np.isfinite(UVs[..., 0])] = 0
    pic = np.ones((ih, iw, 4), np.float32); pic[..., :3] = rgb[:ih, :iw]
    img = bpy.data.images.get(f'T_Chest_{tag}')
    if img and tuple(img.size) != (iw, ih):
        bpy.data.images.remove(img); img = None
    img = img or bpy.data.images.new(f'T_Chest_{tag}', iw, ih)
    img.pixels.foreach_set(pic.ravel()); img.update(); img.pack()
    mat = bpy.data.materials.get(f'M_Chest_{tag}') or bpy.data.materials.new(f'M_Chest_{tag}')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (0.004, 0.005, 0.006, 1)
    bsdf.inputs['Roughness'].default_value = 0.12
    bsdf.inputs['Emission Strength'].default_value = 2.5
    it = next((nd for nd in nt.nodes if nd.type == 'TEX_IMAGE'), None) or nt.nodes.new('ShaderNodeTexImage')
    it.image = img
    nt.links.new(it.outputs['Color'], bsdf.inputs['Emission Color'])
    fm.materials.append(mat)
    ob = bpy.data.objects.new(f'GEO_Chest_{tag}', fm)
    for c in body.users_collection:
        c.objects.link(ob)
    ob.parent = arm
    ob.matrix_parent_inverse = Matrix()
    # the skin weights of the chest right under each point, so the screen moves exactly with it
    from mathutils import kdtree
    kd = kdtree.KDTree(len(co))
    for i, c in enumerate(co):
        kd.insert(c, i)
    kd.balance()
    groups = {g.index: g.name for g in body.vertex_groups}
    vgs = {}
    for v in fm.vertices:
        _, j, _ = kd.find(v.co)
        for g in me.vertices[j].groups:
            name = groups[g.group]
            vg = vgs.get(name) or ob.vertex_groups.new(name=name)
            vgs[name] = vg
            vg.add([v.index], g.weight, 'REPLACE')
    ob.modifiers.new('Armature', 'ARMATURE').object = arm
    ob['chest'] = {'aspect': float((x1 - x0) / (z1 - z0))}               # glTF extras for the dashboard (chest.js)
    return {'cells': int(mask.sum()), 'size_cm': [round((x1 - x0) * 100, 1), round((z1 - z0) * 100, 1)],
            'z': [round(z0, 3), round(z1, 3)], 'lift_mm': round(lift * 1000, 1), 'picture': [iw, ih]}


# ---------- Purple's back logo (owner, 2026-10-18: "nghilangkan bagian belakang robot purple ini ... logo di badan").
# The Meshy model prints its chest logo on the back too: the card panel and the bar under it, a 4-14 mm dip in the
# back with the logo in the texture (3D Office Vault dev/bugs/logo-purple-di-punggung). These are the steps that
# cleaned it on 2026-10-18, in the body's own coordinates (back = +y, z up from the feet), so a rebuilt Purple comes
# out the same wherever it stands. Mind the pose: the "present" clip turns Bone_Root 180 deg, so judge the result from
# the visor's side in the posed render, never from the rest coordinates.
def purple_back_logo(me=None):
    import numpy as np
    import bmesh
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import barycentric_transform
    me = me or bpy.data.objects['GEO_Body_Purple_Card'].data
    n0 = len(me.vertices)
    cx, z0, SHIFT = -0.001, 0.53894, 0.140

    def in_region(x, z, pad=0.0):                # the panel, and the bar under it
        dx = x - cx
        return ((abs(dx) <= 0.058 + pad and 0.51194 - pad <= z <= 0.59894 + pad)
                or (abs(dx) <= 0.0395 + pad and 0.47694 - pad <= z < 0.51194))

    bm = bmesh.new(); bm.from_mesh(me); bm.normal_update(); bm.verts.ensure_lookup_table()
    back = lambda f, c: c.y > 0.035 and f.normal.y > -0.2
    regf = lambda: [f for f in bm.faces if (lambda c: back(f, c) and in_region(c.x, c.z))(f.calc_center_median())]
    reg_f = regf(); Rs = {v.index for f in reg_f for v in f.verts}; R = sorted(Rs)
    B = {e.other_vert(bm.verts[i]).index for i in R for e in bm.verts[i].link_edges} - Rs
    nb = {i: [e.other_vert(bm.verts[i]).index for e in bm.verts[i].link_edges] for i in R}
    # 1) the back's curve over the logo: a cubic fit to a ring of the clean back around it
    ring = {}
    for f in bm.faces:
        c = f.calc_center_median()
        if c.y < 0.035 or f.normal.y < 0.25:
            continue
        for v in f.verts:
            dx = v.co.x - cx; z = v.co.z
            if (((abs(dx) <= 0.072 and 0.51194 <= z <= 0.60494) or (abs(dx) <= 0.055 and 0.45894 <= z < 0.51194))
                    and v.index not in Rs and not in_region(v.co.x, z, 0.003)):
                ring[v.index] = v
    T = lambda dx, z: [1, dx, z, dx * dx, dx * z, z * z, dx ** 3, dx * dx * z, dx * z * z, z ** 3]
    coef, *_ = np.linalg.lstsq(np.array([T(v.co.x - cx, v.co.z - z0) for v in ring.values()]),
                               np.array([v.co.y for v in ring.values()]), rcond=None)
    res = np.array([v.co.y - float(np.array(T(v.co.x - cx, v.co.z - z0)) @ coef) for v in ring.values()])
    fy = lambda x, z: float(np.array(T(x - cx, z - z0)) @ coef)
    # 2) relax the region's x/z (edge fixed) - the logo's crowded rim and frame loops spread evenly
    X = {i: bm.verts[i].co.x for i in Rs | B}; Z = {i: bm.verts[i].co.z for i in Rs | B}
    for _ in range(800):
        d = 0.0
        for i in R:
            n = nb[i]; nx = sum(X[j] for j in n) / len(n); nz = sum(Z[j] for j in n) / len(n)
            d = max(d, abs(nx - X[i]) + abs(nz - Z[i])); X[i] = nx; Z[i] = nz
        if d < 2e-7:
            break
    # 3) depth: the curve plus the edge's residual carried in harmonically, so the patch meets the old surface exactly
    r = {i: bm.verts[i].co.y - fy(bm.verts[i].co.x, bm.verts[i].co.z) for i in B}
    for i in R:
        r[i] = 0.0
    for _ in range(800):
        d = 0.0
        for i in R:
            new = sum(r[j] for j in nb[i]) / len(nb[i]); d = max(d, abs(new - r[i])); r[i] = new
        if d < 1e-6:
            break
    for i in R:
        v = bm.verts[i]; v.co.x = X[i]; v.co.z = Z[i]; v.co.y = fy(X[i], Z[i]) + r[i]
    bm.normal_update()      # always after moving verts: stale normals pick the wrong side
    inner = [bm.verts[i] for i in R if all(j in Rs for j in nb[i])]
    bmesh.ops.remove_doubles(bm, verts=inner, dist=0.0002); bm.normal_update()
    reg_f = regf(); bmesh.ops.dissolve_degenerate(bm, dist=0.00005, edges=list({e for f in reg_f for e in f.edges}))
    bm.normal_update()
    # 4) texture: every face over the logo takes its UVs from the clean back 14 cm below it, one source triangle per
    #    face (two UV islands in one face crack); gradient, gloss and normal map match the real back, nothing repainted
    reg_f = regf(); Rv = {v for f in reg_f for v in f.verts}; touch = {f for v in Rv for f in v.link_faces}
    src_me = bpy.data.meshes.new('tmp_back_logo_src'); bm.to_mesh(src_me)
    src = bmesh.new(); src.from_mesh(src_me); src.normal_update(); src.faces.ensure_lookup_table()
    suv = src.loops.layers.uv.active; sbvh = BVHTree.FromBMesh(src)
    uvlay = bm.loops.layers.uv.active; miss = []
    for f in touch:
        c = f.calc_center_median()
        for sh in (SHIFT, 0.145, 0.15, 0.135, 0.13):
            loc, nor, fi, _ = sbvh.ray_cast(Vector((c.x, 1.5, c.z - sh)), Vector((0, -1, 0)))
            if loc is not None and nor.y > 0.25:
                break
        else:
            miss.append([round(c.x - cx, 4), round(c.y, 4), round(c.z, 4)]); continue
        sf = src.faces[fi]; ls = sf.loops[:3]; a, b, cc = (l.vert.co for l in ls); ua, ub, uc = (l[suv].uv.to_3d() for l in ls)
        for l in f.loops:
            p = l.vert.co; q = Vector((p.x, loc.y + (p.y - c.y), p.z - sh)); q = q - (q - a).dot(sf.normal) * sf.normal
            l[uvlay].uv = barycentric_transform(q, a, b, cc, ua, ub, uc).to_2d()
    src.free(); bpy.data.meshes.remove(src_me)
    flipped = [f for f in reg_f if f.normal.y < 0]   # a sliver turned inside out: face it out like its neighbours
    bmesh.ops.reverse_faces(bm, faces=flipped)
    bm.normal_update(); bm.to_mesh(me); me.update(); bm.free()
    return {'ring_rms_mm': round(float(np.sqrt((res ** 2).mean())) * 1000, 2), 'region_verts': len(Rv), 'faces_touched': len(touch),
            'uv_misses': miss, 'flipped_fixed': len(flipped), 'verts': [n0, len(me.vertices)]}


# ---------- Desk robots stand, keyboards under the hands (owner, 2026-10-17: "gausah kursi deh, perbaiki keyboardnya
# dulu"). Cyan Code no longer sits (no stool); every desk is fitted to its robot's typing hands.
KB_H = 0.011                                   # SAMS keyboard: thin grey frame 4 mm + white key caps 7 mm


def _keyboard(bm, x0, x1, y0, y1, z, frame, keys):
    """SAMS keyboard (desk.glb): grey frame, white keys - 5 rows of 14 and a spacebar row nearest the agent (-Y)."""
    _slab(bm, _rrect(x0, x1, y0, y1, 0.008, 4), z, z + 0.004, frame, frame, bevel=0.0015)
    w, d = x1 - x0, y1 - y0
    px, py = (w - 0.01) / 14, (d - 0.01) / 6
    kx, ky = px * 0.84, py * 0.82
    for r in range(6):
        cy = y0 + 0.005 + py * (r + 0.5)
        cols = [(0, 1), (1, 1), (2, 1), (3, 7), (10, 1), (11, 1), (12, 1), (13, 1)] if r == 0 else \
            [(c, 1) for c in range(14)]
        for c, span in cols:
            ax = x0 + 0.005 + px * c + (px - kx) / 2
            _box(bm, ax, ax + px * (span - 1) + kx, cy - ky / 2, cy + ky / 2, z + 0.004, z + KB_H, I, keys, bevel=0.0012)


def stand_up(tag):
    """Standing robot: legs, feet and arms back to the rest pose, origin so the feet stand on the floor."""
    arm = bpy.data.objects[f'TPL_Robot_{tag}']
    arm['sit'] = False
    pose0 = dict(arm.get('pose0', {}))
    for s in ('L', 'R'):
        for b in ('Thigh', 'Calf', 'Foot', 'UpperArm', 'Forearm'):
            pose0[f'Bone_{b}_{s}'] = [0.0, 0.0, 0.0]
    arm['pose0'] = pose0
    if 'sit_fit' in arm:
        del arm['sit_fit']
    loc0 = list(arm['loc0'])
    loc0[2] = 0.121                                                    # same as the other standing robots (feet at 0)
    arm['loc0'] = loc0


def stand_fit(tag):
    """Standing typing pose (the 'typing' clip at rest of its tap) measured on the skinned body (armature space):
    keyboard centred under the fingers, desk top under hands and forearms, its front edge clear of the belly."""
    import numpy as np
    arm = bpy.data.objects[f'TPL_Robot_{tag}']
    body = bpy.data.objects[f'GEO_Body_{tag}']
    ad = arm.animation_data
    keep = ad.action if ad else None
    if ad:
        ad.action = None
    P = arm.pose.bones
    for pb in P:
        pb.rotation_euler = (0, 0, 0)
    for s, z in (('L', -0.1), ('R', 0.1)):
        P[f'Bone_UpperArm_{s}'].rotation_euler = (1.6, 0, z); P[f'Bone_Forearm_{s}'].rotation_euler = (0.1, 0, 0)
    bpy.context.view_layer.update()
    me = body.data
    n = len(me.vertices)
    ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m = ev.to_mesh()
    co = np.empty(len(m.vertices) * 3); m.vertices.foreach_get('co', co); ev.to_mesh_clear(); co = co.reshape(-1, 3)[:n]
    idx = {g.name: g.index for g in body.vertex_groups}
    grp = {'hand': {idx['Bone_Hand_L'], idx['Bone_Hand_R']}, 'fore': {idx['Bone_Forearm_L'], idx['Bone_Forearm_R']},
           'body': {idx[b] for b in ('Bone_Hips', 'Bone_Chest') if b in idx}}
    w = {k: np.zeros(n) for k in grp}
    for v in me.vertices:
        for g in v.groups:
            for k, s in grp.items():
                if g.group in s:
                    w[k][v.index] += g.weight
    hand, fore, trunk = co[w['hand'] > 0.5], co[w['fore'] > 0.5], co[w['body'] > 0.5]
    ahead = float(-np.median(hand[:, 1]))                              # robot faces -Y
    top = float(hand[:, 2].min()) - KB_H - 0.003
    belly = float((-trunk[(trunk[:, 2] > top - 0.08) & (trunk[:, 2] < top + 0.02), 1]).max())
    kb_want = ahead - 0.025                                            # keyboard centre just inside the fingertips
    kb_c = (KB_SRC[2] + KB_SRC[3]) / -2 * DESK_D / SRC_D               # where SAMS has it: 0.079 m toward the agent
    dist = max(kb_want + kb_c, belly + 0.012 + DESK_D / 2)             # desk centre; never into the belly
    kb_c = min(dist - kb_want, DESK_D / 2 - (KB_SRC[3] - KB_SRC[2]) / 2 * DESK_D / SRC_D - 0.006)
    near = dist - DESK_D / 2
    over = fore[-fore[:, 1] > near]
    if len(over):
        top = min(top, float(over[:, 2].min()) - 0.003)
    if ad:
        ad.action = keep
    fit = {'top': top, 'dist': dist, 'kb_c': kb_c}
    arm['stand_fit'] = fit
    return fit


# ---------- Shoulders from the original statue (owner, 2026-10-17: shoulders and armpits "pecah" in present / raise -
# jagged shards and holes - then "pakai file asli robot yang belum di-rig"; approved on Green_Gear, then "lanjutkan cara
# yang sama ke 7 robot lain"). The Meshy statue (agen/*.glb) is one closed mesh with the arms sculpted against the
# body: the white shoulder pad is a thin hood over a black ring on the chest, joined to it by a fused "neck" inside the
# ring; seal_arms() had cut it along Meshy's ragged part lines. sams_shoulders(tag) rebuilds torso and arms from the
# statue as SAMS builds its robot - closed parts, no open edges:
# 1. the statue is aligned onto GEO_Body_<tag>_beforeArms (similarity, trimmed ICP; median error ~0);
# 2. gap map: rays along +-X find the air gap between torso / hips and arm; the separating surface x = f(y, z) runs
#    through the middle of every gap and, harmonic, across the fused neck;
# 3. MANIFOLD booleans: torso = statue - {x > f + a graphite dome over the neck}, arm = statue & {x > f}, cut at the
#    SAMS hand's cuff plane and capped in graphite; slivers left between gap walls go with the arm;
# 4. the hood's open side is closed in graphite (its convex hull shrunk 1.2 mm, so it never meets the white skin) and a
#    graphite ball on the pivot fills its middle: a raised arm shows a closed cap, not a shell (owner, "ketika tangan
#    di rentangkan");
# 5. weights from the old body (torso without arm weights; arm UpperArm / Forearm only, the elbow blend kept); a head
#    the owner had changed (Gold's helmet, Orange's visor) is taken over from the old body, its neck put back on the
#    statue first where the change had moved it too (SH_NECK_FIX);
# 6. Bone_UpperArm head moved to the middle of the pad (fix_shoulder_pivots had put it on the cap's outer face);
# 7. Head <- Chest weights round the neck reset per robot (SH_NECK_W, neck_weights);
# 8. Gold's ears back on the statue, its back of head and back rounder (SH_SHAPE, back_shape).
# Old body kept as GEO_Body_<tag>_preSAMS (fake user; old bone heads in me['ua_heads']), restore_shoulders(tag) puts it
# back. Run find_type_pose(tag) and sams_actions() after. Do not run sams_hands(tag) again: it starts from _beforeArms.
SH_STEP = 0.0025                        # gap map grid (m)
SH_DOME = 0.008                         # torso's graphite dome over the fused neck, at its middle (m)
SH_HOOD_INSET = 0.0012                  # the hood fill's hull, shrunk this far inside the pad's skin (m)
SH_BALL = 0.63                          # the pivot ball's radius, of the pad's smaller extent (y or z)
SH_DEBUG = {}                           # last run per robot: gap maps, separating surfaces, necks (for inspection)
# boxes (|x|, y, z in armature space, mirrored to both sides) kept whole on the torso: Orange's black U bracket stands
# on the shoulder ring with its outer leg fused onto the pad top; an x = f(y, z) cut split it into a hook on the chest
# and a stub swinging with the pad. Bottom = where the leg's outer face meets the pad (z 0.5945)
SH_KEEP_TORSO = {'Orange_Database': ((0.09, 0.212), (-0.0045, 0.0357), (0.5945, 0.645))}
# a changed head that moved the neck too: the owner's rounded Gold helmet (2026-10-16) also pushed the back of its neck
# 3-12 mm off the statue, so the head | torso cut could not weld (254 open edges) and Meshy's ragged part seam under it
# lost faces (a sawtooth round the neck). Before the cut the neck column goes back to the statue (backup head, matched
# per loop: the rounding only moved points; off = head mesh -> armature space): weight 1 for R < r[0] round (0, cy),
# 0 past r[1] (the helmet shell) and past z[1], 1 everywhere under zfull. After the weld the faces in `band` (z, inside
# band_r round (0, band_cy)) are the statue's own again, cut at the same plane
# (Gold's entry went with its old statue, 2026-10-18: gold fix.glb has the round head modelled. It was
# dict(head='GEO_Head_Assembly_Gold_Team', backup='BACKUP_GEO_Head_Assembly_Gold_Team', off=(0, 0, 0.615), cy=0.04,
# r=(0.085, 0.097), z=(0.65, 0.675), zfull=0.627, band=(0.604, 0.623), band_r=0.135, band_cy=0.03))
SH_NECK_FIX = {}
# Head <- Chest weights round the neck after the copy from the old body. 'ramp': Head = smoothstep(z0 -> z1) over the
# neck column (R < r round (0, cy), z inside z), z1 = zs at the front and sides (Gold's helmet comes down to ~0.62) up to
# zb at the back (sin^2); Gold's copy was a 7 mm step that tore the neck once the clips turn the head 26-32 deg.
# 'ring': the ring of partial weights rigid on Chest, its turn moved into the top h under the helmet (top = 98th
# percentile per 30 deg); Green_Gear's short ring sat inside a 2.5 cm ramp and twisted with the head
# (old Gold: dict(kind='ramp', cy=0.04, r=0.10, z=(0.585, 0.68), z0=0.596, zs=0.618, zb=0.645), dropped with its statue)
SH_NECK_W = {'Green_Gear': dict(kind='ring', cy=0.023, h=0.015)}
# back_shape (owner 2026-10-18: "kuping kembali bulat seperti patung asli, kepala belakang dibuat lebih bulat, dan
# punggung dibuat lebih bulat"). Meshy's image-to-3D clipped Gold flat behind (head and torso end in the plane y ~0.177)
# and the 2026-10-16 rounding squashed the back half of each ear module 1-4 cm (oval rings). Head (Head > 0.9): the ear
# discs (y-z distance < core from `ear`, |x| > 0.185) go back on the backup head (SH_NECK_FIX names); the back shell is
# scaled toward y0 onto a superellipse dome (exponent p, half sizes a, c round z = cz, depth = the shell's own middle);
# the ring round each ear (< zone, |x| > 0.11) and the band over the helmet rim (rim) are solved harmonically, the neck
# under rim[0] stays. Torso (Chest + Hips, no arm weight): the flat back pushed out by `bulge` at (0, bz), 0 at |x| = bx
# and bz +- bh, only behind y 0.10 -> 0.17
# (Gold's entry - y0=0.02, p=2.6, a=0.215, cz=0.80, c=0.20, ear=(0.015, 0.79), core=0.112, zone=0.175, rim=(0.675, 0.75),
# bulge=0.03, bx=0.15, bz=0.44, bh=0.165 - was never applied: the owner swapped the statue for gold fix.glb instead)
SH_SHAPE = {}


def _sh_mesh(bm, name, mats):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(m)
    return me


def _sh_bool(a, b, op):
    """mesh a <op> mesh b (MANIFOLD solver, same space) -> new mesh; a and b untouched"""
    oa, ob = bpy.data.objects.new('TMP_sh_a', a), bpy.data.objects.new('TMP_sh_b', b)
    for o in (oa, ob):
        bpy.context.scene.collection.objects.link(o)
    ob.hide_set(True)
    mod = oa.modifiers.new('sh', 'BOOLEAN')
    mod.operation, mod.solver, mod.object, mod.material_mode = op, 'MANIFOLD', ob, 'TRANSFER'
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(oa.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    bpy.data.objects.remove(oa, do_unlink=True); bpy.data.objects.remove(ob, do_unlink=True)
    return me


def _sh_components(me):
    """connected component id per face (shared edges)"""
    import numpy as np
    nf = len(me.polygons)
    le = np.empty(len(me.loops), dtype=np.int64); me.loops.foreach_get('edge_index', le)
    lt = np.empty(nf, dtype=np.int64); me.polygons.foreach_get('loop_total', lt)
    fl = np.repeat(np.arange(nf), lt)
    o = np.argsort(le, kind='stable'); les, fls = le[o], fl[o]; same = les[1:] == les[:-1]
    a, b = fls[:-1][same], fls[1:][same]
    par = np.arange(nf)
    while True:
        ra, rb = par[a], par[b]
        if np.array_equal(ra, rb):
            break
        lo = np.minimum(ra, rb); np.minimum.at(par, ra, lo); np.minimum.at(par, rb, lo)
        while True:
            q = par[par]
            if np.array_equal(q, par):
                break
            par = q
    return np.unique(par, return_inverse=True)[1]


def _sh_keep(me, mask, name):
    """copy of mesh me with only the faces in mask"""
    import bmesh
    import numpy as np
    m = me.copy(); m.name = name
    bm = bmesh.new(); bm.from_mesh(m); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(~mask)[0]], context='FACES')
    bm.to_mesh(m); bm.free()
    return m


def _sh_slab(sg, ys, zs, lo, hi, name, mat):
    """closed mesh between the height fields x = sg*lo(y, z) and x = sg*hi(y, z) over the grid"""
    import bmesh
    bm = bmesh.new(); H, W = lo.shape
    a = [[bm.verts.new((sg * lo[i, j], ys[j], zs[i])) for j in range(W)] for i in range(H)]
    b = [[bm.verts.new((sg * hi[i, j], ys[j], zs[i])) for j in range(W)] for i in range(H)]
    for i in range(H - 1):
        for j in range(W - 1):
            bm.faces.new((a[i][j], a[i + 1][j], a[i + 1][j + 1], a[i][j + 1]))
            bm.faces.new((b[i][j], b[i][j + 1], b[i + 1][j + 1], b[i + 1][j]))
    ring = [(0, j) for j in range(W)] + [(i, W - 1) for i in range(1, H)] + \
        [(H - 1, j) for j in range(W - 2, -1, -1)] + [(i, 0) for i in range(H - 2, 0, -1)]
    for k in range(len(ring)):
        p, q = ring[k], ring[(k + 1) % len(ring)]
        bm.faces.new((a[p[0]][p[1]], a[q[0]][q[1]], b[q[0]][q[1]], b[p[0]][p[1]]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=bm.faces)
    return _sh_mesh(bm, name, [mat])


def _sh_hull(pts, inset, name, mat):
    """convex hull of pts, every face plane moved inset inward"""
    import bmesh
    import numpy as np
    bm = bmesh.new(); vs = [bm.verts.new(tuple(p)) for p in pts]
    bmesh.ops.convex_hull(bm, input=vs)
    used = {v for f in bm.faces for v in f.verts}
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in used], context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.normal_update()
    moved = {}
    for v in bm.verts:
        N = np.array([tuple(f.normal) for f in v.link_faces])
        d = np.array([f.normal.dot(f.calc_center_median()) - inset for f in v.link_faces])
        x0 = np.array(tuple(v.co)); dx = np.linalg.lstsq(N, d - N @ x0, rcond=None)[0]
        if np.linalg.norm(dx) > 4 * inset:
            dx = -np.array(tuple(v.normal)) * inset
        moved[v] = x0 + dx
    for v, c in moved.items():
        v.co = Vector(c)
    return _sh_mesh(bm, name, [mat])


def _sh_align(src, dst, iters=5):
    """similarity (k, R, t) taking points src onto the surface sampled by dst (trimmed ICP from the bounding boxes)"""
    import numpy as np
    from mathutils import kdtree
    kd = kdtree.KDTree(len(dst))
    for i, p in enumerate(dst):
        kd.insert(p, i)
    kd.balance()
    k = np.ptp(dst[:, 2]) / np.ptp(src[:, 2])
    R = np.eye(3); t = (dst.min(0) + dst.max(0)) / 2 - k * (src.min(0) + src.max(0)) / 2
    t[2] = dst[:, 2].min() - k * src[:, 2].min()
    rng = np.random.default_rng(0)
    smp = src[rng.choice(len(src), min(20000, len(src)), replace=False)]
    for it in range(iters):
        P = (smp @ R.T) * k + t
        nn = [kd.find(p) for p in P]
        Q = np.array([tuple(c) for c, _, _ in nn]); d = np.array([x for _, _, x in nn])
        keep = d < (0.01 if it == 0 else max(3 * np.median(d), 2e-4))
        A, B = smp[keep], Q[keep]                       # Umeyama: B ~ k R A + t
        ma, mb = A.mean(0), B.mean(0); A0, B0 = A - ma, B - mb
        U, S, Vt = np.linalg.svd(B0.T @ A0 / len(A))
        D = np.eye(3); D[2, 2] = np.sign(np.linalg.det(U @ Vt))
        R = U @ D @ Vt; k = np.trace(np.diag(S) @ D) / (A0 ** 2).sum(1).mean(); t = mb - k * R @ ma
    P = (smp @ R.T) * k + t
    d = np.array([kd.find(p)[2] for p in P])
    return k, R, t, float(np.median(d)), float(np.percentile(d, 90))


def _sh_gaps(bvh, sg, ys, zs, xt, xa, w0, w1):
    """per grid cell (z, y), a ray along sg*X from x = 0: K 1 = an air gap between torso and arm (G its middle, LO / HI
    its walls), 2 = solid from torso into arm (fused), 3 = torso only (TX its last exit), 4 = arm only"""
    import numpy as np
    G = np.full((len(zs), len(ys)), np.nan); LO, HI, TX = G.copy(), G.copy(), G.copy()
    K = np.zeros(G.shape, np.int8)
    d = Vector((sg, 0, 0))
    for i, z in enumerate(zs):
        for j, y in enumerate(ys):
            o, hits = Vector((0.0, y, z)), []
            while len(hits) < 40:
                loc, n, _, _ = bvh.ray_cast(o, d, 0.6)
                if loc is None:
                    break
                hits.append((abs(loc.x), n.dot(d) > 0)); o = loc + d * 1e-5
            ivs, start = [], None
            for x, leaving in hits:
                if not leaving:
                    start = x
                else:
                    ivs.append((start if start is not None else 0.0, x)); start = None
            if not ivs:
                continue
            lat = [v for v in ivs if v[1] > xa]
            med = [v for v in ivs if v[0] < xt]
            cand = [(ivs[q][1], ivs[q + 1][0]) for q in range(len(ivs) - 1)
                    if w0 < (ivs[q][1] + ivs[q + 1][0]) / 2 < w1 and ivs[q + 1][1] > xa]
            if cand:
                a, b = cand[0]; G[i, j], LO[i, j], HI[i, j], K[i, j] = (a + b) / 2, a, b, 1
            elif any(v[0] < xt and v[1] > xa for v in ivs):
                K[i, j] = 2
            elif med and not lat:
                K[i, j] = 3; TX[i, j] = max(v[1] for v in med)
            elif lat and not med:
                first = min(v[0] for v in lat)
                K[i, j] = 4; LO[i, j] = max([v[1] for v in ivs if v[1] < first] + [0.0]); HI[i, j] = first
    return dict(ys=ys, zs=zs, G=G, LO=LO, HI=HI, TX=TX, K=K)


def _sh_field(g, iters=3000, margin=0.0012, clear=0.002, pin=None):
    """the separating surface x = f(y, z): in the middle of each gap (at least `margin` off its walls), `clear` beyond
    a lone torso or before a lone arm, and harmonic (Laplace) across what is fused - or, where pin = (mask, x, tol),
    within tol of x (the shoulder ring's plane)"""
    import numpy as np
    G, LO, HI, TX, K = g['G'], g['LO'], g['HI'], g['TX'], g['K']
    lo = np.full(G.shape, -np.inf); hi = np.full(G.shape, np.inf)
    gap = K == 1
    m = np.minimum(margin, 0.4 * (HI - LO))
    lo[gap], hi[gap] = (LO + m)[gap], (HI - m)[gap]
    lo[K == 3] = TX[K == 3] + clear
    hi[K == 4] = HI[K == 4] - clear; lo[K == 4] = LO[K == 4] + clear
    if pin is not None:
        pm, px_, tol = pin
        lo[pm], hi[pm] = (px_ - tol)[pm], (px_ + tol)[pm]
    if not gap.any():
        raise RuntimeError('no gap between torso and arm found')
    f = np.where(gap, G, np.nan)
    if pin is not None:
        f = np.where(pin[0], pin[1], f)
    while np.isnan(f).any():                           # start: the nearest gap's middle
        p = np.pad(f, 1, mode='edge')
        nb = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
        cnt = (~np.isnan(nb)).sum(0)
        avg = np.where(cnt > 0, np.nansum(nb, 0) / np.maximum(cnt, 1), np.nan)
        f = np.where(np.isnan(f), avg, f)
    f = np.clip(f, lo, hi)
    for _ in range(iters):
        p = np.pad(f, 1, mode='edge')
        f = np.clip((p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4, lo, hi)
    return f


def _sh_blob(mask, near):
    """the 4-connected part of mask holding cell `near` (or the largest one)"""
    import numpy as np
    lab = np.zeros(mask.shape, np.int32); n = 0
    for s in zip(*np.nonzero(mask)):
        if lab[s]:
            continue
        n += 1; lab[s] = n; st = [s]
        while st:
            i, j = st.pop()
            for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if 0 <= a < mask.shape[0] and 0 <= b < mask.shape[1] and mask[a, b] and not lab[a, b]:
                    lab[a, b] = n; st.append((a, b))
    if not n:
        return lab > 0
    if lab[near]:
        return lab == lab[near]
    return lab == np.bincount(lab[lab > 0]).argmax()


def _sh_weights(me):
    """mesh vertex weights (via a temporary object) -> (n x groups array, group names)"""
    import numpy as np
    tmp = bpy.data.objects.new('TMP_sh_w', me); bpy.context.scene.collection.objects.link(tmp)
    names = [g.name for g in tmp.vertex_groups]
    W = np.zeros((len(me.vertices), len(names)), np.float32)
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    bpy.data.objects.remove(tmp, do_unlink=True)
    return W, names


def _sh_head_split(me, zc, is_head):
    """me bisected at z = zc -> (that mesh, mask of its faces above zc in pieces holding a head face)"""
    import bmesh
    import numpy as np
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, zc), plane_no=(0, 0, 1))
    m = _sh_mesh(bm, 'TMP_sh_bis', list(me.materials))
    C = np.empty(len(m.polygons) * 3); m.polygons.foreach_get('center', C); C = C.reshape(-1, 3)
    up = np.nonzero(C[:, 2] > zc)[0]
    comp = _sh_components(_sh_keep(m, C[:, 2] > zc, 'TMP_sh_up'))      # face order survives the delete
    top = np.zeros(len(C), bool); top[up[np.isin(comp, np.unique(comp[is_head(C[up])]))]] = True
    return m, top


def _sh_ss(x, a, b):
    """smoothstep 0 -> 1 from a to b (arrays)"""
    import numpy as np
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _sh_neck_restore(old, fx):
    """copy of the old body with its neck column back on the statue (SH_NECK_FIX entry fx) -> (mesh, points moved)"""
    import numpy as np
    from mathutils import kdtree
    H, B = bpy.data.objects[fx['head']].data, bpy.data.meshes[fx['backup']]
    hl = np.empty(len(H.loops), np.int64); H.loops.foreach_get('vertex_index', hl)
    bl = np.empty(len(B.loops), np.int64); B.loops.foreach_get('vertex_index', bl)
    if len(hl) != len(bl):
        raise RuntimeError(f"{fx['head']}: loops differ from {fx['backup']}")
    Hc = np.empty(len(H.vertices) * 3); H.vertices.foreach_get('co', Hc); Hc = Hc.reshape(-1, 3) + fx['off']
    Bc = np.empty(len(B.vertices) * 3); B.vertices.foreach_get('co', Bc); Bc = Bc.reshape(-1, 3) + fx['off']
    O = Hc.copy(); O[hl] = Bc[bl]
    w = (1 - _sh_ss(O[:, 2], *fx['z'])) * (1 - _sh_ss(np.hypot(O[:, 0], O[:, 1] - fx['cy']), *fx['r']))
    w[O[:, 2] < fx['zfull']] = 1
    T = Hc + (O - Hc) * w[:, None]
    kd = kdtree.KDTree(len(Hc))
    for i, p in enumerate(Hc):
        kd.insert(p, i)
    kd.balance()
    me = old.copy(); me.name = 'TMP_sh_neck'
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    n = 0
    for i in np.nonzero(V[:, 2] > fx['band'][0])[0]:
        _, j, d = kd.find(V[i])
        if d < 1e-5:
            V[i] = T[j]; n += 1
    me.vertices.foreach_set('co', V.ravel()); me.update()
    return me, n


def _sh_neck_band(me, sm, zc, fx, weld=1e-5):
    """mesh me with its faces in the SH_NECK_FIX band swapped for the statue sm's own (cut at zc, UVs kept)
    -> (new mesh, open edges left in the band)"""
    import bmesh
    import numpy as np
    lo, hi = fx['band']
    inside = lambda c: lo < c.z < hi and np.hypot(c.x, c.y - fx['band_cy']) < fx['band_r']
    near = lambda z: lo - 0.01 < z < hi + 0.01
    bs = bmesh.new(); bs.from_mesh(sm)
    fs = [f for f in bs.faces if near(f.calc_center_median().z)]
    bmesh.ops.bisect_plane(bs, geom=list({v for f in fs for v in f.verts}) + list({e for f in fs for e in f.edges}) + fs,
                           plane_co=(0, 0, zc), plane_no=(0, 0, 1))
    us = bs.loops.layers.uv['UVMap']
    faces = [([l.vert.co.copy() for l in f.loops], [l[us].uv.copy() for l in f.loops])
             for f in bs.faces if inside(f.calc_center_median())]
    bs.free()
    mi = [m.name if m else '' for m in me.materials].index(sm.materials[0].name)
    bm = bmesh.new(); bm.from_mesh(me); uv = bm.loops.layers.uv['UVMap']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if inside(f.calc_center_median())], context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces and near(v.co.z)], context='VERTS')
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces and near(e.verts[0].co.z)], context='EDGES')
    edge = [v for v in bm.verts if near(v.co.z) and any(e.is_boundary for e in v.link_edges)]
    new = []
    for vs, uvs in faces:
        vv = [bm.verts.new(p) for p in vs]; new += vv
        f = bm.faces.new(vv); f.material_index = mi; f.smooth = True
        for l, u in zip(f.loops, uvs):
            l[uv].uv = u
    bmesh.ops.remove_doubles(bm, verts=edge + new, dist=weld)
    n_open = sum(1 for e in bm.edges if e.is_boundary and near((e.verts[0].co.z + e.verts[1].co.z) / 2))
    return _sh_mesh(bm, 'TMP_sh_torso4', list(me.materials)), n_open


def _sh_arm_ramp(tag):
    """arm weights -> one smooth UpperArm->Forearm ramp along the arm (shoulder->hand), same at every point of a
    cross-section. The nearest-vertex copy from the old body varies around the shell (0..0.95 in one 1 cm band),
    which cracks the forearm shell once the clips bend it past ~0.5 rad. Start = where the old band mean reaches
    0.02, end value = the old mean at the cuff, smoothstep in between."""
    import numpy as np
    body = bpy.data.objects[f'GEO_Body_{tag}']; arm = bpy.data.objects[f'TPL_Robot_{tag}']; me = body.data
    W, names = _sh_weights(me)
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    B = arm.data.bones; out = {}
    for s in 'LR':
        ua, fa = names.index(f'Bone_UpperArm_{s}'), names.index(f'Bone_Forearm_{s}')
        A = np.nonzero(W[:, ua] + W[:, fa] > 0.5)[0]
        p0 = np.array(B[f'Bone_UpperArm_{s}'].head_local); d = np.array(B[f'Bone_Hand_{s}'].head_local) - p0
        t = (V[A] - p0) @ (d / np.linalg.norm(d)); wf = W[A, fa]
        t1 = t.max(); w1 = float(wf[t > t1 - 0.01].mean())
        bins = np.floor((t - t.min()) / 0.005).astype(int)
        mean = np.bincount(bins, wf) / np.maximum(np.bincount(bins), 1)
        hit = np.nonzero(mean >= 0.02)[0]
        t0 = t.min() + 0.005 * hit[0] if len(hit) else t1 - 0.1
        x = np.clip((t - t0) / max(t1 - t0, 1e-3), 0, 1)
        r = np.round(w1 * x * x * (3 - 2 * x) * 256) / 256
        for j, w in ((fa, r), (ua, 1 - r)):
            g = body.vertex_groups[names[j]]; g.remove(A.tolist())
            for val in np.unique(w[w > 0]):
                g.add(A[w == val].tolist(), float(val), 'REPLACE')
        out[s] = (round(float(t0), 3), round(float(t1), 3), round(w1, 2))
    return out


def _sh_cuff(body, arm, bear_name='M_Robot_Bearing'):
    """the cuff plane per side (point, normal toward the hand) from the graphite cap sams_hands() put on the cut"""
    import numpy as np
    me = body.data
    bi = [m.name if m else '' for m in me.materials].index(bear_name)
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    out = {}
    for s, sg in (('L', 1), ('R', -1)):
        fs = [p for p in me.polygons if p.material_index == bi and p.center.x * sg > 0]
        vs = np.array([v for p in fs for v in p.vertices])
        u, c = np.unique(vs, return_counts=True)
        ring = u[u != u[c.argmax()]]                    # the fan's apex out
        X = V[ring]; p0 = X.mean(0); n = np.linalg.svd(X - p0)[2][2]
        hb = arm.data.bones[f'Bone_Hand_{s}']
        if n @ np.array(hb.tail_local - hb.head_local) < 0:
            n = -n
        out[s] = (Vector(p0), Vector(n).normalized())
    return out


def neck_weights(tag):
    """Head <- Chest weights round tag's neck by its SH_NECK_W rule (see there) -> vertices set (0: no rule).
    Only vertices weighted to Head and Chest alone are touched."""
    import numpy as np
    nw = SH_NECK_W.get(tag)
    if not nw:
        return 0
    body = bpy.data.objects[f'GEO_Body_{tag}']; me = body.data
    W, names = _sh_weights(me)
    hd, ch = names.index('Bone_Head'), names.index('Bone_Chest')
    only = W.sum(1) - W[:, hd] - W[:, ch] < 1e-6
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    th = np.arctan2(V[:, 1] - nw['cy'], V[:, 0])
    if nw['kind'] == 'ramp':
        R = np.hypot(V[:, 0], V[:, 1] - nw['cy'])
        idx = np.nonzero(only & (R < nw['r']) & (V[:, 2] > nw['z'][0]) & (V[:, 2] < nw['z'][1]))[0]
        z1 = nw['zs'] + (nw['zb'] - nw['zs']) * np.maximum(0, np.sin(th[idx])) ** 2
        w = _sh_ss(V[idx, 2], nw['z0'], z1)
    else:
        idx = np.nonzero(only & (W[:, hd] > 0.02) & (W[:, hd] < 0.98))[0]
        sec = np.floor((th[idx] + np.pi) / (np.pi / 6)).astype(int) % 12
        top = np.array([np.quantile(V[idx[sec == k], 2], 0.98) for k in range(12)])
        c = -np.pi + (np.arange(12) + 0.5) * np.pi / 6
        zh = np.interp(th[idx], np.r_[c - 2 * np.pi, c, c + 2 * np.pi], np.r_[top, top, top])
        w = _sh_ss(V[idx, 2], zh - nw['h'], zh)
    gh, gc = body.vertex_groups['Bone_Head'], body.vertex_groups['Bone_Chest']
    for i, wi in zip(idx.tolist(), w.tolist()):
        if wi > 0: gh.add([i], wi, 'REPLACE')
        else: gh.remove([i])
        if wi < 1: gc.add([i], 1 - wi, 'REPLACE')
        else: gc.remove([i])
    return len(idx)


# A clean neck gaiter over the Head <- Chest band (owner, 2026-10-18: the "rumbai" under Green_Gear's helmet was still
# there after the pivot moves). Meshy's helmet | ring seam is ragged and its texels mix light and dark; the 15 mm band
# stretches 2-3 cm when the back of the helmet lifts in error / nod, and the light streaks show. A smooth tube r just
# outside the ring (its circle, fitted: centre c), from z0 on the ring up `up` into the helmet over the ring rule's tops,
# skinned with that rule's weights so it stretches exactly like the band and hides it. Its uvs sit on one plain black
# texel of the ring, so it shares the body's material (colour, roughness, metal, normal). The band's light vertices
# outside it (the helmet's underside) go wholly with the head. Run after neck_weights (sams_shoulders step 9).
NECK_GAITER = {'Green_Gear': dict(c=(0.0, 0.045), r=0.0524, z0=0.596, up=0.004, seg=64, rings=12, light=0.35)}


def neck_gaiter(tag):
    """(re)build GEO_Neck_<tag> by its NECK_GAITER entry (the body needs SH_NECK_W 'ring' weights) -> report"""
    import numpy as np
    g, nw = NECK_GAITER.get(tag), SH_NECK_W.get(tag)
    if not g or not nw or nw['kind'] != 'ring':
        return None
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    me = body.data
    W, names = _sh_weights(me)
    hd, chi = names.index('Bone_Head'), names.index('Bone_Chest')
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    # the ring rule's tops (neck_weights): 98th percentile z of the band per 30 deg round (0, cy)
    idx = np.nonzero((W[:, hd] > 0.02) & (W[:, hd] < 0.98))[0]
    th = np.arctan2(V[idx, 1] - nw['cy'], V[idx, 0]); sec = np.floor((th + np.pi) / (np.pi / 6)).astype(int) % 12
    top = np.array([np.quantile(V[idx[sec == k], 2], 0.98) for k in range(12)])
    cs = -np.pi + (np.arange(12) + 0.5) * np.pi / 6
    zh = lambda x, y: np.interp(np.arctan2(y - nw['cy'], x), np.r_[cs - 2 * np.pi, cs, cs + 2 * np.pi], np.r_[top, top, top])
    # one plain black texel of the ring: the ring loop whose 9 x 9 px patch is darkest at its brightest
    img = next(n.image for n in body.active_material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    iw, ih = img.size; px = np.empty(iw * ih * 4, np.float32); img.pixels.foreach_get(px); lumi = px.reshape(ih, iw, 4)[..., :3].mean(2)
    uv = np.empty(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    lv = np.empty(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', lv)
    Rc = np.hypot(V[:, 0] - g['c'][0], V[:, 1] - g['c'][1])
    ring = np.nonzero((V[lv, 2] > 0.594) & (V[lv, 2] < 0.606) & (Rc[lv] > g['r'] - 0.008) & (Rc[lv] < g['r']))[0]
    tx = np.clip((uv[ring, 0] % 1) * iw, 4, iw - 5).astype(int); ty = np.clip((uv[ring, 1] % 1) * ih, 4, ih - 5).astype(int)
    patch = np.max([lumi[ty + dy, tx + dx] for dy in range(-4, 5) for dx in range(-4, 5)], axis=0)
    u0 = uv[ring[np.argmin(patch)]].copy()
    # the tube: seg x (rings + 1) vertices, its top `up` over the rule's top at each angle
    a = np.linspace(0, 2 * np.pi, g['seg'], endpoint=False)
    x, y = g['c'][0] + g['r'] * np.cos(a), g['c'][1] + g['r'] * np.sin(a)
    zt = zh(x, y) + g['up']
    t = np.linspace(0, 1, g['rings'] + 1)[:, None]
    P = np.stack([np.broadcast_to(x, (len(t), len(a))), np.broadcast_to(y, (len(t), len(a))), g['z0'] + (zt - g['z0']) * t], -1).reshape(-1, 3)
    n = g['seg']
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(g['rings']) for j in range(n)]
    name = f'GEO_Neck_{tag}'
    old = bpy.data.objects.get(name)
    if old:
        om = old.data; bpy.data.objects.remove(old, do_unlink=True)
        if om.users == 0: bpy.data.meshes.remove(om)
    m = bpy.data.meshes.new(name); m.from_pydata(P.tolist(), [], faces); m.update()
    m.materials.append(body.active_material)
    m.uv_layers.new(name=me.uv_layers.active.name).data.foreach_set('uv', np.tile(u0, len(m.loops)))
    for p in m.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, m)
    for c in body.users_collection:
        c.objects.link(o)
    o.parent = arm; o.matrix_parent_inverse = body.matrix_parent_inverse.copy(); o.matrix_basis = body.matrix_basis.copy()
    o.modifiers.new('Armature', 'ARMATURE').object = arm
    wt = _sh_ss(P[:, 2], zh(P[:, 0], P[:, 1]) - nw['h'], zh(P[:, 0], P[:, 1]))
    gh, gc = o.vertex_groups.new(name='Bone_Head'), o.vertex_groups.new(name='Bone_Chest')
    for i, wi in enumerate(wt.tolist()):
        if wi > 0: gh.add([i], wi, 'REPLACE')
        if wi < 1: gc.add([i], 1 - wi, 'REPLACE')
    # the band's light vertices outside the tube: the helmet's underside, wholly with the head
    lum = np.zeros(len(V)); cnt = np.zeros(len(V))
    np.add.at(lum, lv, lumi[np.clip((uv[:, 1] % 1) * ih, 0, ih - 1).astype(int), np.clip((uv[:, 0] % 1) * iw, 0, iw - 1).astype(int)]); np.add.at(cnt, lv, 1)
    lum /= np.maximum(cnt, 1)
    out = idx[(lum[idx] > g['light']) & (Rc[idx] > g['r'] - 0.002)]
    bh, bc = body.vertex_groups['Bone_Head'], body.vertex_groups['Bone_Chest']
    for i in out.tolist():
        bh.add([i], 1.0, 'REPLACE'); bc.remove([i])
    me.update()
    o['ring_tops'] = top.tolist()
    return {'verts': len(P), 'faces': len(faces), 'uv': [round(float(v), 4) for v in u0], 'texel_lum': round(float(patch.min()), 3),
            'top': [round(float(v), 4) for v in (zt.min(), zt.max())], 'light_to_head': len(out)}


def back_shape(tag):
    """ears back to the statue, rounder back of head, rounder back by tag's SH_SHAPE entry (see there) -> report"""
    import numpy as np
    from mathutils import kdtree
    sh, fx = SH_SHAPE.get(tag), SH_NECK_FIX.get(tag)
    if not sh:
        return None
    body = bpy.data.objects[f'GEO_Body_{tag}']; me = body.data
    W, names = _sh_weights(me); gi = {n: i for i, n in enumerate(names)}
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    armw = W[:, [i for n, i in gi.items() if n.startswith(('Bone_UpperArm', 'Bone_Forearm', 'Bone_Hand'))]].sum(1)
    hi = np.nonzero((W[:, gi['Bone_Head']] > 0.9) & (V[:, 2] > 0.62))[0]
    to = np.nonzero((W[:, gi['Bone_Chest']] + W[:, gi['Bone_Hips']] > 0.5) & (armw < 0.01))[0]
    P = V[hi].copy(); y0 = sh['y0']
    # original (backup head) position of each head point still on the rounded head
    H, B = bpy.data.objects[fx['head']].data, bpy.data.meshes[fx['backup']]
    hl = np.empty(len(H.loops), np.int64); H.loops.foreach_get('vertex_index', hl)
    bl = np.empty(len(B.loops), np.int64); B.loops.foreach_get('vertex_index', bl)
    Hc = np.empty(len(H.vertices) * 3); H.vertices.foreach_get('co', Hc); Hc = Hc.reshape(-1, 3) + fx['off']
    Bc = np.empty(len(B.vertices) * 3); B.vertices.foreach_get('co', Bc); Bc = Bc.reshape(-1, 3) + fx['off']
    O = Hc.copy(); O[hl] = Bc[bl]
    kd = kdtree.KDTree(len(Hc))
    for i, p in enumerate(Hc):
        kd.insert(p, i)
    kd.balance()
    Ob = P.copy(); mp = np.zeros(len(P), bool)
    for k, p in enumerate(P):
        _, j, d = kd.find(p)
        if d < 1e-5:
            Ob[k] = O[j]; mp[k] = True
    # dome ratio on a 1 cm (x, z) grid of the back shell's depth, Gaussian-smoothed
    gx, gz = np.arange(-0.24, 0.2401, 0.01), np.arange(0.60, 1.0101, 0.01)
    S = np.full((len(gz), len(gx)), np.nan); bk = P[:, 1] > y0
    for a_, z in enumerate(gz):
        rz = bk & (np.abs(P[:, 2] - z) < 0.006)
        for b_, x in enumerate(gx):
            m = rz & (np.abs(P[:, 0] - x) < 0.006)
            if m.any():
                S[a_, b_] = P[m, 1].max()
    X, Z = np.meshgrid(gx, gz)
    q = 1 - np.abs(X / sh['a']) ** sh['p'] - np.abs((Z - sh['cz']) / sh['c']) ** sh['p']
    depth = float(S[np.argmin(np.abs(gz - 0.79)), np.argmin(np.abs(gx))])
    T = np.where(q > 0, depth * np.maximum(q, 0) ** (1 / sh['p']), y0)
    R = np.where(np.isnan(S), 1.0, np.clip((T - y0) / np.maximum(S - y0, 1e-3), 0.55, 1.0))
    k1 = np.exp(-0.5 * (np.arange(-3, 4) / 1.5) ** 2); k1 /= k1.sum()
    F, Wt = R.copy(), np.ones_like(R)
    for ax in (0, 1):
        F = np.apply_along_axis(lambda r: np.convolve(r, k1, 'same'), ax, F)
        Wt = np.apply_along_axis(lambda r: np.convolve(r, k1, 'same'), ax, Wt)
    R = F / Wt
    fx_ = np.clip((P[:, 0] - gx[0]) / 0.01, 0, len(gx) - 1.001); fz = np.clip((P[:, 2] - gz[0]) / 0.01, 0, len(gz) - 1.001)
    i0, j0 = fz.astype(int), fx_.astype(int); tz, tx = fz - i0, fx_ - j0
    r = R[i0, j0] * (1 - tz) * (1 - tx) + R[i0 + 1, j0] * tz * (1 - tx) + R[i0, j0 + 1] * (1 - tz) * tx + R[i0 + 1, j0 + 1] * tz * tx
    D = np.zeros_like(P); D[:, 1] = np.where(bk, (P[:, 1] - y0) * (r - 1), 0)
    # constraints: neck under the rim still, ear discs on the statue; the ear ring and the rim band harmonic
    ryz = np.hypot(Ob[:, 1] - sh['ear'][0], Ob[:, 2] - sh['ear'][1]); ax = np.abs(Ob[:, 0])
    ear = mp & (ryz < sh['core']) & (ax > 0.185)
    free = (mp & (ryz < sh['zone']) & (ax > 0.11) & ~ear) | ((P[:, 2] > sh['rim'][0]) & (P[:, 2] < sh['rim'][1]))
    D[P[:, 2] <= sh['rim'][0]] = 0; D[ear] = (Ob - P)[ear]; D[free] = 0
    loc = -np.ones(len(V), np.int64); loc[hi] = np.arange(len(hi))
    ev = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get('vertices', ev); e = loc[ev.reshape(-1, 2)]
    e = e[(e[:, 0] >= 0) & (e[:, 1] >= 0)]
    deg = np.maximum(np.bincount(e[:, 0], minlength=len(P)) + np.bincount(e[:, 1], minlength=len(P)), 1)
    for _ in range(3000):
        acc = np.stack([np.bincount(e[:, 0], D[e[:, 1], c], len(P)) + np.bincount(e[:, 1], D[e[:, 0], c], len(P))
                        for c in range(3)], 1)
        D[free] = acc[free] / deg[free, None]
    V[hi] = P + D
    Q = V[to]
    bump = np.maximum(0, 1 - (Q[:, 0] / sh['bx']) ** 2) * np.maximum(0, 1 - ((Q[:, 2] - sh['bz']) / sh['bh']) ** 2)
    V[to, 1] += sh['bulge'] * bump * _sh_ss(Q[:, 1], 0.10, 0.17)
    me.vertices.foreach_set('co', V.ravel()); me.update()
    return dict(head=len(hi), ear=int(ear.sum()), free=int(free.sum()), torso=len(to), depth=round(depth, 4))


def restore_shoulders(tag):
    """undo sams_shoulders(tag): the old body back, the old upper-arm heads back"""
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    old = bpy.data.meshes[f'GEO_Body_{tag}_preSAMS']
    cur = body.data
    body.data = old
    _sh_heads(arm, {s: Vector(v) for s, v in old['ua_heads'].items()})
    cur.name = f'GEO_Body_{tag}_undone'
    old.name = f'GEO_Body_{tag}'; old.use_fake_user = False
    if cur.users == 0:
        bpy.data.meshes.remove(cur)


def _sh_heads(arm, heads):
    """move Bone_UpperArm_<S> heads (armature space), roll kept (Z as before); bone-parented parts stay in place"""
    vl = bpy.context.view_layer
    pp = arm.data.pose_position; arm.data.pose_position = 'REST'; vl.update()
    kids = [(o, o.parent_bone, o.matrix_world.copy()) for o in arm.children
            if o.parent_type == 'BONE' and o.parent_bone.startswith('Bone_UpperArm')]
    for o in bpy.context.selected_objects:
        o.select_set(False)
    hid = arm.hide_get(); arm.hide_set(False)
    vl.objects.active = arm; arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for s, c in heads.items():
        eb = arm.data.edit_bones[f'Bone_UpperArm_{s}']
        z = eb.z_axis.copy(); eb.head = Vector(c); eb.align_roll(z)
    bpy.ops.object.mode_set(mode='OBJECT')
    vl.update()
    for o, bone, mw in kids:
        b = arm.data.bones[bone]
        bw = arm.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))
        o.matrix_parent_inverse = bw.inverted() @ mw @ o.matrix_basis.inverted()
    arm.data.pose_position = pp; arm.hide_set(hid); vl.update()


def sams_shoulders(tag):
    import bmesh, glob
    import numpy as np
    from mathutils import kdtree
    from mathutils.bvhtree import BVHTree
    arm, body = bpy.data.objects[f'TPL_Robot_{tag}'], bpy.data.objects[f'GEO_Body_{tag}']
    if f'GEO_Body_{tag}_preSAMS' in bpy.data.meshes:
        raise RuntimeError(f'{tag}: already rebuilt (restore_shoulders first)')
    rep = {}
    ad = arm.animation_data
    keep_act = ad.action if ad else None
    if ad:
        ad.action = None
    for pb in arm.pose.bones:
        pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
    bpy.context.view_layer.update()
    bear = _mat('M_Robot_Bearing', BEARING_RGB, rough=0.55, metal=0.2)
    skin = body.data.materials[0]
    # 1) the statue, closed, in armature space
    path = robot_glb(tag)
    imgs, mats = set(bpy.data.images), set(bpy.data.materials)
    st = import_glb(path, f'TMP_Statue_{tag}', 'TMP_Shoulders')
    sm = st.data
    sm.materials.clear()
    for m in [m for m in bpy.data.materials if m not in mats and m.users == 0]:
        bpy.data.materials.remove(m)
    for i in [i for i in bpy.data.images if i not in imgs and i.users == 0]:
        bpy.data.images.remove(i)
    bm = bmesh.new(); bm.from_mesh(sm)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    rep['statue_open'] = sum(1 for e in bm.edges if not e.is_manifold)
    bm.to_mesh(sm); bm.free()
    ref = bpy.data.meshes[f'GEO_Body_{tag}_beforeArms']
    S = np.empty(len(sm.vertices) * 3); sm.vertices.foreach_get('co', S); S = S.reshape(-1, 3)
    B = np.empty(len(ref.vertices) * 3); ref.vertices.foreach_get('co', B); B = B.reshape(-1, 3)
    k, Rm, t, med, p90 = _sh_align(S, B)
    rep['align'] = (round(k, 6), round(med * 1000, 4), round(p90 * 1000, 3))      # scale, median / p90 error (mm)
    M = Matrix((np.array(Rm) * k).tolist()).to_4x4(); M.translation = Vector(t.tolist())
    sm.transform(M)
    bpy.data.objects.remove(st, do_unlink=True)
    sm.materials.append(skin)
    S = np.empty(len(sm.vertices) * 3); sm.vertices.foreach_get('co', S); S = S.reshape(-1, 3)
    FV = np.empty(len(sm.polygons) * 3, dtype=np.int64); sm.polygons.foreach_get('vertices', FV)
    bvh = BVHTree.FromPolygons([tuple(v) for v in S], [tuple(f) for f in FV.reshape(-1, 3)])
    # 2) gap maps and the separating surfaces
    Wb, gnames = _sh_weights(ref)
    gi = {n: i for i, n in enumerate(gnames)}
    head_bottom = float(B[Wb[:, gi['Bone_Head']] > 0.5, 2].min())
    hand = Wb[:, [gi[f'Bone_Hand_{s}'] for s in 'LR']].sum(1) > 0.5
    P0 = {s: arm.data.bones[f'Bone_UpperArm_{s}'].head_local.copy() for s in 'LR'}
    px = (abs(P0['L'].x) + abs(P0['R'].x)) / 2; pz = (P0['L'].z + P0['R'].z) / 2
    # the grid's top: over the shoulder pad (Green_Chart's pad top is 10 cm over the pivot: cut flat at pivot + 9 cm it
    # left a white tab on the chest), under the head and its rim
    heads_ = Wb[:, gi['Bone_Head']] > 0.5
    rim = float(B[heads_ & (np.abs(B[:, 0]) > px - 0.12), 2].min())
    sh_top = float(B[~heads_ & (np.abs(B[:, 0]) > px - 0.12) & (np.abs(B[:, 0]) < px + 0.02) & (B[:, 2] < head_bottom + 0.1), 2].max())
    z0, z1 = float(B[hand, 2].min()) - 0.03, min(head_bottom - 0.004, rim - 0.006, max(pz + 0.09, sh_top + 0.012))
    band = (np.abs(B[:, 0]) > px - 0.1) & (B[:, 2] > z0) & (B[:, 2] < z1)
    y0, y1 = float(B[band, 1].min()) - 0.02, float(B[band, 1].max()) + 0.02
    ys, zs = np.arange(y0, y1 + 1e-9, SH_STEP), np.arange(z0, z1 + 1e-9, SH_STEP)
    rep['grid'] = (round(y0, 3), round(y1, 3), round(z0, 3), round(z1, 3))
    gaps, F, Fbump, neck = {}, {}, {}, {}
    Yg, Zg = np.meshgrid(ys, zs)
    ringx = {}

    def grow(mask, n):
        for _ in range(n):
            p = np.pad(mask, 1)
            mask = mask | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
        return mask
    for s, sg in (('L', 1), ('R', -1)):
        near = (int(np.argmin(np.abs(zs - P0[s].z))), int(np.argmin(np.abs(ys - P0[s].y))))
        band_z = Zg > pz - 0.08                         # up to the grid's top (Purple's pad top is 13 cm over its pivot)
        g = _sh_gaps(bvh, sg, ys, zs, px - 0.12, px - 0.046, px - 0.13, px - 0.03)
        # the shoulder ring (Green_Gear: black, slits round the pad; Green_Chart: green, the pad flush against it): its
        # plane from the gaps round the fused neck (the slits, the top of the armpit); the neck is cut along it, not
        # harmonic (that ran diagonally through a flush pad). Once the ring is found the map is read again round it
        # (Purple's ring is 12 cm in from its old pivot: the pad's top fell outside the neck and was cut flat)
        for it in range(2):
            nk = _sh_blob((g['K'] == 2) & band_z, near)
            ring = (g['K'] == 1) & grow(nk, 6) & ~nk
            if ring.sum() < 4:
                break
            xr = float(np.median(g['G'][ring]))
            if it == 0:
                g = _sh_gaps(bvh, sg, ys, zs, xr - 0.03, xr + 0.025, xr - 0.045, xr + 0.06)
        nk = (g['K'] == 2) & band_z & grow(nk, 10)          # bits of the pad fused apart from the neck too
        if nk.sum() < 8:
            # no neck: the arm's plug sits in the chest's socket with air all round (Gold: plug end 1.2 cm, socket
            # rim 1.5 cm from the body). The gap steps round the plug's wall, which a 2.5 mm grid cut as stairs on
            # both. The plug - gap cells round the pivot a centimetre deeper than the rest - is cut on the rim's plane
            disc = (g['K'] == 1) & (np.hypot(Yg - P0[s].y, Zg - P0[s].z) < 0.06)
            if disc.any():
                nk = _sh_blob(disc & (g['G'] < np.median(g['G'][disc]) - 0.01), near)
        ring = (g['K'] == 1) & grow(nk, 6) & ~nk
        if ring.sum() >= 4:
            A = np.c_[np.ones(ring.sum()), Yg[ring], Zg[ring]]
            if np.ptp(Zg[ring]) > 0.03 and np.ptp(Yg[ring]) > 0.03:
                cf = np.linalg.lstsq(A, g['G'][ring], rcond=None)[0]
                plane = cf[0] + cf[1] * Yg + cf[2] * Zg
            else:
                plane = np.full(Yg.shape, float(np.median(g['G'][ring])))
            # the hood's rim, fused to the ring at its edge (Green_Chart): the first gap lies past it, so the rim
            # stayed on the chest and stood up as black needles round the socket. Round the neck (no lower than it,
            # within the pad's reach), wherever the chest side of a gap reaches 3 mm past the ring's plane, the cut
            # goes on the plane
            cy, cz = Yg[nk].mean(), Zg[nk].mean()
            reach = np.sqrt((Yg[nk] - cy) ** 2 + (Zg[nk] - cz) ** 2).max() + 0.006
            near_pad = (Zg >= Zg[nk].min()) & (np.sqrt((Yg - cy) ** 2 + (Zg - cz) ** 2) < reach) & grow(nk, 8)
            lip = (g['K'] == 1) & (np.nan_to_num(g['LO'], nan=-1.0) > plane + 0.003) & near_pad
            # and the pad's thin top / edge, read as "torso only" (its solid ends short of the arm zone: Purple's pad
            # top was cut flat and left on the chest)
            top = (g['K'] == 3) & (np.nan_to_num(g['TX'], nan=-1.0) > plane + 0.003) & near_pad
            # and the other way: the arm side of a gap short of the plane (the rim of Gold's plug, deeper than the cut;
            # its lower edge lies under the neck, out of near_pad), grown from the neck 1.5 cm at most
            deep = (g['K'] == 1) & (np.nan_to_num(g['HI'], nan=1.0) < plane - 0.001)
            for _ in range(6):
                nk = nk | (deep & grow(nk, 1))
            rep[f'lip_cells_{s}'] = (int(lip.sum()), int(top.sum()))
            f = _sh_field(g, pin=(nk | lip | top, plane, 0.004))
            rep[f'ring_{s}'] = round(float(np.median(plane[nk])), 4)
            # the ring's opening (neck and the gaps round it): the pivot ball's circle on the ring stays inside it
            # (Purple's ball, sized from the pad, came out past the hood's rim)
            ringx[s] = (float(np.median(plane[nk])), 0.9 * float(np.sqrt((nk | (grow(nk, 1) & (g['K'] == 1))).sum() / np.pi)) * SH_STEP)
        else:
            f = _sh_field(g)
        d = np.where(nk, 1e9, 0.0)                     # cells to the neck's edge (the grid's border counts as one)
        for _ in range(80):
            p = np.pad(d, 1)
            d = np.where(nk, np.minimum(d, np.minimum.reduce([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]]) + 1), 0.0)
        b = SH_DOME * np.sin(np.pi / 2 * np.minimum(d / 8, 1.0))
        for _ in range(20):
            p = np.pad(b, 1, mode='edge'); b = np.where(nk, (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] + 4 * b) / 8, 0.0)
        gaps[s], F[s], Fbump[s], neck[s] = g, f, f + b, nk
        rep[f'cells_{s}'] = {c: int((g['K'] == c).sum()) for c in range(5)}
        rep[f'neck_{s}'] = int(nk.sum())
    SH_DEBUG[tag] = dict(gaps=gaps, F=F, neck=neck)
    # 3) booleans
    bm = bmesh.new()
    for s, sg in (('L', 1), ('R', -1)):
        bm.from_mesh(_sh_slab(sg, ys, zs, Fbump[s], np.full_like(F[s], 0.45), 'TMP_sh_c', bear))
    cut_t = _sh_mesh(bm, 'TMP_sh_cut_t', [bear])
    bm = bmesh.new()
    for s, sg in (('L', 1), ('R', -1)):
        bm.from_mesh(_sh_slab(sg, ys, zs, F[s], np.full_like(F[s], 0.45), 'TMP_sh_c', bear))
    cut_a = _sh_mesh(bm, 'TMP_sh_cut_a', [bear])
    if tag in SH_KEEP_TORSO:                            # a part fused over the gap stays whole on the torso
        (kx0, kx1), (ky0, ky1), (kz0, kz1) = SH_KEEP_TORSO[tag]
        bm = bmesh.new()
        for sg in (1, -1):
            Mk = Matrix.Diagonal((kx1 - kx0, ky1 - ky0, kz1 - kz0, 1.0))
            Mk.translation = (sg * (kx0 + kx1) / 2, (ky0 + ky1) / 2, (kz0 + kz1) / 2)
            bmesh.ops.create_cube(bm, size=1.0, matrix=Mk)
        kb = _sh_mesh(bm, 'TMP_sh_keep', [bear])
        cut_t = _sh_bool(cut_t, kb, 'DIFFERENCE'); cut_a = _sh_bool(cut_a, kb, 'DIFFERENCE')
    D = _sh_bool(sm, cut_t, 'DIFFERENCE')
    I = _sh_bool(sm, cut_a, 'INTERSECT')
    cD = _sh_components(D); sizes = np.bincount(cD); main = sizes.argmax()
    CD = np.empty(len(D.polygons) * 3); D.polygons.foreach_get('center', CD); CD = CD.reshape(-1, 3)
    cx = np.bincount(cD, weights=CD[:, 0]) / sizes
    miD = np.empty(len(D.polygons), dtype=np.int32); D.polygons.foreach_get('material_index', miD)
    bD = [m.name if m else '' for m in D.materials].index(bear.name) if bear.name in [m.name if m else '' for m in D.materials] else -1
    cutD = np.bincount(cD, weights=(miD == bD).astype(float), minlength=len(sizes)) > 0
    chipc = (np.arange(len(sizes)) != main) & cutD          # slivers the cut made; the statue's own islands (Red's ear
    rep['chips'] = sorted(int(n) for n in sizes[chipc])[::-1][:8]   # pods) have no cut face and stay on the body
    torso = _sh_keep(D, ~chipc[cD], 'TMP_sh_torso')
    CI = np.empty(len(I.polygons) * 3); I.polygons.foreach_get('center', CI); CI = CI.reshape(-1, 3)
    cI = _sh_components(I); sI = np.bincount(cI); xI = np.bincount(cI, weights=CI[:, 0]) / sI
    cuffs = _sh_cuff(body, arm)
    arms = {}
    for s, sg in (('L', 1), ('R', -1)):
        a = _sh_keep(I, xI[cI] * sg > 0, 'TMP_sh_arm')
        chip = _sh_keep(D, chipc[cD] & (cx[cD] * sg > 0), 'TMP_sh_chip')
        bm = bmesh.new(); bm.from_mesh(a); bm.from_mesh(chip); a2 = _sh_mesh(bm, 'TMP_sh_arm2', [])
        for m in a.materials:
            a2.materials.append(m)
        c, n = cuffs[s]                                 # 4) the cuff: the hand side of its plane off, capped flat
        u = n.cross(Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 1, 0))).normalized(); v = n.cross(u)
        bm = bmesh.new()
        Mb = Matrix((u * 0.6, v * 0.6, -n * 0.6)).transposed().to_4x4(); Mb.translation = c - n * 0.3
        bmesh.ops.create_cube(bm, size=1.0, matrix=Mb); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        a3 = _sh_bool(a2, _sh_mesh(bm, 'TMP_sh_box', [bear]), 'INTERSECT')
        # the cuff's cap whole: the old fist reached up inside the forearm, so the plane crossed a hollow and the cap
        # showed white crescents (Purple). A plug - the forearm end's hull shrunk 3.5 mm (deeper than the decals'
        # grooves, which a 1.2 mm one filled), from just under the cap to 3 cm up - fills it
        A = np.empty(len(a3.vertices) * 3); a3.vertices.foreach_get('co', A); A = A.reshape(-1, 3)
        up = (A - np.array(c)) @ -np.array(n)
        end = A[(up > -1e-4) & (up < 0.035)]
        if len(end) > 20:
            q = end - np.array(c); t_ = q @ np.array(n); rv = q - np.outer(t_, np.array(n))
            rl = np.linalg.norm(rv, axis=1)            # in 3.5 mm toward the cuff's axis (a hull's planes moved that far
            end = np.array(c) + np.outer(t_, np.array(n)) + rv * (np.maximum(rl - 0.0035, 0) / np.maximum(rl, 1e-9))[:, None]
            plug = _sh_hull(end, 0.0, 'TMP_sh_plug', bear)          # turned faces inside out)
            bm = bmesh.new()
            Mp = Matrix((u * 0.4, v * 0.4, -n * 0.03)).transposed().to_4x4(); Mp.translation = c - n * 0.0145
            bmesh.ops.create_cube(bm, size=1.0, matrix=Mp); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            plug = _sh_bool(plug, _sh_mesh(bm, 'TMP_sh_plugbox', [bear]), 'INTERSECT')
            a3 = _sh_bool(a3, plug, 'UNION')
        # 5) the hood closed: shrunken hull of the pad, on its open (inner) side only, and the pivot ball
        A = np.empty(len(a3.vertices) * 3); a3.vertices.foreach_get('co', A); A = A.reshape(-1, 3)
        zp = float(zs[np.nonzero(neck[s].any(1))[0].min()]) + 0.0125 if neck[s].any() else P0[s].z - 0.035
        pad = A[A[:, 2] > zp]
        piv = Vector((float((pad[:, 0].min() + pad[:, 0].max()) / 2),
                      float(np.mean(np.nonzero(neck[s])[1]) * SH_STEP + y0) if neck[s].any() else P0[s].y,
                      ((float(np.mean(np.nonzero(neck[s])[0]) * SH_STEP + z0) if neck[s].any() else P0[s].z)
                       + float(pad[:, 2].min() + pad[:, 2].max()) / 2) / 2))
        xclip = float(F[s][neck[s]].max()) + 0.008 if neck[s].any() else abs(piv.x) - 0.012
        hull = _sh_hull(pad, SH_HOOD_INSET, 'TMP_sh_hull', bear)
        bm = bmesh.new(); Mc = Matrix.Translation((sg * (xclip - 0.25), piv.y, piv.z)) @ Matrix.Diagonal((0.5, 0.5, 0.5, 1))
        bmesh.ops.create_cube(bm, size=1.0, matrix=Mc)
        fill = _sh_bool(hull, _sh_mesh(bm, 'TMP_sh_clip', [bear]), 'INTERSECT')
        a4 = _sh_bool(a3, fill, 'UNION')
        g = gaps[s]
        fd = F[s] + 0.0005
        fd = np.where(g['K'] == 3, np.minimum(fd, np.nan_to_num(g['TX'], nan=1.0) - 0.001), fd)
        fd = np.where((g['K'] == 0) | (g['K'] == 4), 0.051, fd)
        r = SH_BALL * min(np.ptp(pad[:, 1]), np.ptp(pad[:, 2]))
        if s in ringx:
            dx, rho = abs(piv.x) - ringx[s][0], ringx[s][1]
            r = min(r, float(np.sqrt(max(dx, 0.0) ** 2 + rho ** 2)))
        # the sphere off any skin lying on it (Pink: the pad's lower rim, 6.2 cm out, flush with a 6.25 cm ball, came
        # through it as white teeth): of r .. r - 6 mm, the one with the fewest skin vertices within 1.5 mm
        A = np.empty(len(a4.vertices) * 3); a4.vertices.foreach_get('co', A); A = A.reshape(-1, 3)
        bi = [m.name if m else '' for m in a4.materials].index(bear.name) if bear in a4.materials[:] else -1
        mi = np.empty(len(a4.polygons), dtype=np.int32); a4.polygons.foreach_get('material_index', mi)
        lv = np.empty(len(a4.loops), dtype=np.int64); a4.loops.foreach_get('vertex_index', lv)
        lt = np.empty(len(a4.polygons), dtype=np.int64); a4.polygons.foreach_get('loop_total', lt)
        sk = np.zeros(len(A), bool); sk[lv[np.repeat(mi, lt) != bi]] = True
        dv = np.linalg.norm(A - np.array(piv), axis=1)[sk & (A[:, 0] * sg < abs(piv.x))]
        r = min((r - k * 0.001 for k in range(7)), key=lambda q: (int(np.sum(np.abs(dv - q) < 0.0015)), -q))
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=128, v_segments=64, radius=r, matrix=Matrix.Translation(piv))
        ball = _sh_bool(_sh_mesh(bm, 'TMP_sh_ball', [bear]), _sh_slab(sg, ys, zs, np.full_like(fd, 0.05), fd, 'TMP_sh_m', bear),
                        'INTERSECT')
        arms[s] = _sh_bool(a4, ball, 'UNION')
        rep[f'pivot_{s}'] = tuple(round(x, 4) for x in piv)
        rep[f'ball_{s}'] = round(r, 4)
    # 6) a head the owner changed comes from the old body
    old = body.data
    Wo, onames = _sh_weights(old)
    oi = {n: i for i, n in enumerate(onames)}
    Vo = np.empty(len(old.vertices) * 3); old.vertices.foreach_get('co', Vo); Vo = Vo.reshape(-1, 3)
    OF = np.empty(len(old.polygons) * 3); old.polygons.foreach_get('center', OF); OF = OF.reshape(-1, 3)
    ol = np.empty(len(old.loops), dtype=np.int64); old.loops.foreach_get('vertex_index', ol)
    ols = np.empty(len(old.polygons), dtype=np.int64); old.polygons.foreach_get('loop_start', ols)
    olt = np.empty(len(old.polygons), dtype=np.int64); old.polygons.foreach_get('loop_total', olt)
    hw = Wo[:, oi['Bone_Head']]
    head_f = np.minimum.reduceat(hw[ol], ols) >= 0.5
    kdS = kdtree.KDTree(len(sm.polygons))
    SC = np.empty(len(sm.polygons) * 3); sm.polygons.foreach_get('center', SC)
    for i, p in enumerate(SC.reshape(-1, 3)):
        kdS.insert(p, i)
    kdS.balance()
    matched = np.array([kdS.find(p)[2] < 6e-4 for p in OF[head_f]])
    rep['head_same'] = round(float(matched.mean()), 4)
    if matched.mean() < 0.995:
        # over a level cut through the neck just under the head, where the old body is still the statue (Gold: all
        # faces under 0.61 match): both bisected on one plane, so the seam's points are the same and weld shut.
        # (Swapping the Bone_Head faces left a ragged seam round Gold's neck: 245 open edges)
        kdO = kdtree.KDTree(len(OF))
        for i, p in enumerate(OF):
            kdO.insert(p, i)
        kdO.balance()
        zc = float(OF[head_f, 2].min()) - 0.003
        is_head = lambda P: head_f[[kdO.find(p)[1] for p in P]]
        fx = SH_NECK_FIX.get(tag)
        src = old
        if fx:
            src, rep['neck_restored'] = _sh_neck_restore(old, fx)
        tb, ttop = _sh_head_split(torso, zc, is_head); t2 = _sh_keep(tb, ~ttop, 'TMP_sh_torso2')
        ob, otop = _sh_head_split(src, zc, is_head); oh = _sh_keep(ob, otop, 'TMP_sh_head')
        rep['head_cut'] = round(zc, 4)
        oidx = np.empty(len(oh.polygons), dtype=np.int32); oh.polygons.foreach_get('material_index', oidx)
        names_t = [m.name for m in t2.materials]
        remap = np.array([names_t.index(m.name) if m and m.name in names_t else 0 for m in oh.materials] or [0])
        oh.polygons.foreach_set('material_index', remap[oidx])
        oh.materials.clear()
        for nm in [a.name for a in oh.attributes if a.name not in ('position', 'UVMap', 'material_index') and not a.name.startswith('.')]:
            oh.attributes.remove(oh.attributes[nm])
        bm = bmesh.new(); bm.from_mesh(t2); bm.from_mesh(oh)
        edge = [v for v in bm.verts if any(e.is_boundary for e in v.link_edges)]
        bmesh.ops.remove_doubles(bm, verts=edge, dist=6e-4)
        rep['head_seam_open'] = sum(1 for e in bm.edges if e.is_boundary)
        torso = _sh_mesh(bm, 'TMP_sh_torso3', list(t2.materials))
        if fx:
            torso, rep['neck_band_open'] = _sh_neck_band(torso, sm, zc, fx)
    # 7) one body: torso + arms; smooth, graphite edges sharp; weights from the old body
    parts = [('T', torso), ('L', arms['L']), ('R', arms['R'])]
    mats = [skin, bear]
    bm = bmesh.new(); owner = []
    for o, m in parts:
        names_m = [x.name if x else '' for x in m.materials]
        idx = np.array([mats.index(bear) if nm == bear.name else 0 for nm in names_m] or [0])
        mi = np.empty(len(m.polygons), dtype=np.int32); m.polygons.foreach_get('material_index', mi)
        m.polygons.foreach_set('material_index', idx[mi])
        n0 = len(bm.verts); bm.from_mesh(m); owner += [o] * (len(bm.verts) - n0)
    new = _sh_mesh(bm, f'GEO_Body_{tag}_new', mats)
    for nm in [a.name for a in new.attributes if a.name in ('custom_normal', 'sharp_face', 'sharp_edge', 'part')]:
        new.attributes.remove(new.attributes[nm])
    new.shade_smooth()
    mi = np.empty(len(new.polygons), dtype=np.int32); new.polygons.foreach_get('material_index', mi)
    le = np.empty(len(new.loops), dtype=np.int64); new.loops.foreach_get('edge_index', le)
    lt = np.empty(len(new.polygons), dtype=np.int64); new.polygons.foreach_get('loop_total', lt)
    fl = np.repeat(np.arange(len(new.polygons)), lt); o = np.argsort(le, kind='stable'); les, fls = le[o], fl[o]
    same = les[1:] == les[:-1]
    sharp = np.zeros(len(new.edges), bool)
    sharp[les[:-1][same][mi[fls[:-1][same]] != mi[fls[1:][same]]]] = True
    new.attributes.new('sharp_edge', 'BOOLEAN', 'EDGE').data.foreach_set('value', sharp)
    owner = np.array(owner)
    kd = kdtree.KDTree(len(Vo))
    for i, p in enumerate(Vo):
        kd.insert(p, i)
    kd.balance()
    Vn = np.empty(len(new.vertices) * 3); new.vertices.foreach_get('co', Vn); Vn = Vn.reshape(-1, 3)
    Wn = Wo[[kd.find(p)[1] for p in Vn]].copy()
    armg = [i for n, i in oi.items() if n.startswith(('Bone_UpperArm', 'Bone_Forearm', 'Bone_Hand', 'Bone_Finger', 'Bone_Thumb'))]
    T = owner == 'T'
    Wt = Wn[T]; Wt[:, armg] = 0; Wt[Wt.sum(1) < 1e-6, oi['Bone_Chest']] = 1; Wn[T] = Wt / Wt.sum(1)[:, None]
    for s in 'LR':
        A = owner == s; ua, fa = oi[f'Bone_UpperArm_{s}'], oi[f'Bone_Forearm_{s}']
        oth = [i for i in range(len(onames)) if i not in (ua, fa)]
        Wa = Wn[A]; Wa[:, ua] += Wa[:, oth].sum(1); Wa[:, oth] = 0; Wa[Wa.sum(1) < 1e-6, ua] = 1
        Wn[A] = Wa / Wa.sum(1)[:, None]
    old.name = f'GEO_Body_{tag}_preSAMS'; old.use_fake_user = True
    old['ua_heads'] = {s: list(P0[s]) for s in 'LR'}
    body.data = new; new.name = f'GEO_Body_{tag}'
    for n in onames:
        body.vertex_groups.new(name=n)
    Q = np.round(Wn * 256) / 256
    for j, n in enumerate(onames):
        col = Q[:, j]
        for val in np.unique(col[col > 0]):
            body.vertex_groups[n].add(np.nonzero(col == val)[0].tolist(), float(val), 'REPLACE')
    rep['verts'] = {o: int((owner == o).sum()) for o in 'TLR'}
    # 8) the shoulder pivot in the middle of the pad
    _sh_heads(arm, {s: Vector(rep[f'pivot_{s}']) for s in 'LR'})
    _sh_arm_ramp(tag)
    # 9) the neck's Head <- Chest weights; 10) ears, back of head and back reshaped (SH_SHAPE)
    rep['neck_w'] = neck_weights(tag)
    rep['gaiter'] = neck_gaiter(tag)
    rep['back_shape'] = back_shape(tag)
    for m in [m for m in bpy.data.meshes if m.name.startswith(('TMP_sh_', 'TMP_Statue_')) and m.users == 0]:
        bpy.data.meshes.remove(m)
    c = bpy.data.collections.get('TMP_Shoulders')
    if c and not c.objects:
        bpy.data.collections.remove(c)
    if ad:
        ad.action = keep_act
    bpy.context.view_layer.update()
    return rep
