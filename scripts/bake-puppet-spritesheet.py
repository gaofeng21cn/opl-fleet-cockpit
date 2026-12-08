#!/usr/bin/env python3
"""
Bake any OPL Fleet Cockpit 2D Layered Cutout Puppet (`puppet-rig.json` +
`puppet-atlas.webp`) into a strictly volume-locked, floor-grounded 1536x2288
(8 columns x 11 rows, 192x208 per cell) RGBA WebP spritesheet compatible with
Codex Desktop (`~/.codex/pets/<id>/spritesheet.webp`), OpenAI Cloud Pets, and
native iOS SpriteKit.
"""

import argparse
import json
import math
from pathlib import Path
import sys

try:
    import bpy  # type: ignore
except ImportError:
    bpy = None

try:
    from PIL import Image  # type: ignore
except ImportError:
    Image = None


COLS = 8
ROWS = 11
FRAMES_PER_ROW = (6, 8, 8, 4, 5, 8, 6, 6, 6, 8, 8)
CELL_W = 192
CELL_H = 208
SHEET_W = COLS * CELL_W
SHEET_H = ROWS * CELL_H


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = argv[1:]
    parser = argparse.ArgumentParser()
    parser.add_argument("--rig", required=True, help="Path to puppet-rig.json")
    parser.add_argument("--atlas", required=True, help="Path to puppet-atlas.webp")
    parser.add_argument("--out", required=True, help="Output 1536x2288 WebP spritesheet path")
    parser.add_argument("--quality", type=int, default=90, help="WebP quality (default 90)")
    return parser.parse_args(argv)


def clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def load_atlas_top_down(path: Path) -> tuple[int, int, bytearray]:
    if bpy is not None:
        img = bpy.data.images.load(str(path.resolve()))
        w, h = img.size
        raw = list(img.pixels[:])
        out = bytearray(w * h * 4)
        stride = w * 4
        for y in range(h):
            sy = h - 1 - y
            src_row = sy * stride
            dst_row = y * stride
            for i in range(stride):
                out[dst_row + i] = int(clamp01(raw[src_row + i]) * 255.0 + 0.5)
        bpy.data.images.remove(img)
        return w, h, out
    if Image is not None:
        pil_img = Image.open(path).convert("RGBA")
        w, h = pil_img.size
        return w, h, bytearray(pil_img.tobytes())
    raise RuntimeError("Either Blender `bpy` or `Pillow` is required to bake puppet spritesheets.")


def save_rgba_webp(path: Path, w: int, h: int, rgba_u8: bytearray, quality: int = 90) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if bpy is not None:
        img = bpy.data.images.new(name="baked_spritesheet_tmp", width=w, height=h, alpha=True, float_buffer=False)
        pixels = [0.0] * (w * h * 4)
        inv255 = 1.0 / 255.0
        stride = w * 4
        for y in range(h):
            sy = h - 1 - y
            src_off = sy * stride
            dst_off = y * stride
            for i in range(stride):
                pixels[dst_off + i] = rgba_u8[src_off + i] * inv255
        img.pixels.foreach_set(pixels)
        img.update()

        scene = bpy.context.scene
        scene.render.image_settings.file_format = "WEBP"
        scene.render.image_settings.color_mode = "RGBA"
        scene.render.image_settings.quality = quality
        img.save_render(str(path.resolve()), scene=scene)
        bpy.data.images.remove(img)
        return
    if Image is not None:
        pil_img = Image.frombytes("RGBA", (w, h), bytes(rgba_u8))
        pil_img.save(path, format="WEBP", quality=quality, method=6)
        return
    raise RuntimeError("Either Blender `bpy` or `Pillow` is required to save WebP.")


def sample_atlas_bilinear(
    aw: int,
    ah: int,
    atlas: bytearray,
    rx: int,
    ry: int,
    rw: int,
    rh: int,
    lx: float,
    ly: float,
) -> tuple[float, float, float, float]:
    if lx < -0.5 or lx >= rw - 0.5 or ly < -0.5 or ly >= rh - 0.5:
        return 0.0, 0.0, 0.0, 0.0
    x0 = max(0, min(rw - 1, int(math.floor(lx))))
    y0 = max(0, min(rh - 1, int(math.floor(ly))))
    x1 = min(rw - 1, x0 + 1)
    y1 = min(rh - 1, y0 + 1)
    wx = clamp01(lx - x0)
    wy = clamp01(ly - y0)

    def fetch(px: int, py: int) -> tuple[float, float, float, float]:
        o = ((ry + py) * aw + (rx + px)) * 4
        a = atlas[o + 3] / 255.0
        return atlas[o] * a, atlas[o + 1] * a, atlas[o + 2] * a, a

    c00 = fetch(x0, y0)
    c10 = fetch(x1, y0)
    c01 = fetch(x0, y1)
    c11 = fetch(x1, y1)
    w00 = (1.0 - wx) * (1.0 - wy)
    w10 = wx * (1.0 - wy)
    w01 = (1.0 - wx) * wy
    w11 = wx * wy

    sa = c00[3] * w00 + c10[3] * w10 + c01[3] * w01 + c11[3] * w11
    if sa <= 1e-4:
        return 0.0, 0.0, 0.0, 0.0
    sr = c00[0] * w00 + c10[0] * w10 + c01[0] * w01 + c11[0] * w11
    sg = c00[1] * w00 + c10[1] * w10 + c01[1] * w01 + c11[1] * w11
    sb = c00[2] * w00 + c10[2] * w10 + c01[2] * w01 + c11[2] * w11
    return sr / sa, sg / sa, sb / sa, sa


def mat_mul(a: tuple[float, ...], b: tuple[float, ...]) -> tuple[float, float, float, float, float, float]:
    return (
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
    )


def mat_translate(tx: float, ty: float) -> tuple[float, float, float, float, float, float]:
    return (1.0, 0.0, 0.0, 1.0, tx, ty)


def mat_rotate(rad: float) -> tuple[float, float, float, float, float, float]:
    c, s = math.cos(rad), math.sin(rad)
    return (c, s, -s, c, 0.0, 0.0)


def mat_scale(sx: float, sy: float) -> tuple[float, float, float, float, float, float]:
    return (sx, 0.0, 0.0, sy, 0.0, 0.0)


def mat_inv(m: tuple[float, float, float, float, float, float]) -> tuple[float, float, float, float, float, float]:
    a, b, c, d, tx, ty = m
    det = a * d - b * c
    if abs(det) < 1e-8:
        return (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
    inv_det = 1.0 / det
    ia = d * inv_det
    ib = -b * inv_det
    ic = -c * inv_det
    id_ = a * inv_det
    itx = -(ia * tx + ic * ty)
    ity = -(ib * tx + id_ * ty)
    return (ia, ib, ic, id_, itx, ity)


def draw_part_into_cell(
    cell_rgba: bytearray,
    aw: int,
    ah: int,
    atlas: bytearray,
    part: dict,
    parent_mat: tuple[float, float, float, float, float, float],
    x: float,
    y: float,
    scale: float,
    rot_rad: float,
    scale_x: float = 1.0,
    shade: float = 1.0,
) -> None:
    m = mat_mul(parent_mat, mat_translate(x, y))
    if abs(rot_rad) > 1e-6:
        m = mat_mul(m, mat_rotate(rot_rad))
    m = mat_mul(m, mat_scale(scale * scale_x, scale))
    dx_p = -part["w"] * part["pivotX"]
    dy_p = -part["h"] * part["pivotY"]
    m = mat_mul(m, mat_translate(dx_p, dy_p))
    inv_m = mat_inv(m)

    rx, ry, rw, rh = int(part["x"]), int(part["y"]), int(part["w"]), int(part["h"])
    corners = [(0.0, 0.0), (rw, 0.0), (0.0, rh), (rw, rh)]
    xs = [m[0] * cx + m[2] * cy + m[4] for cx, cy in corners]
    ys = [m[1] * cx + m[3] * cy + m[5] for cx, cy in corners]
    bx0 = max(0, int(math.floor(min(xs))) - 1)
    by0 = max(0, int(math.floor(min(ys))) - 1)
    bx1 = min(CELL_W - 1, int(math.ceil(max(xs))) + 1)
    by1 = min(CELL_H - 1, int(math.ceil(max(ys))) + 1)

    for py in range(by0, by1 + 1):
        row_off = py * CELL_W
        for px in range(bx0, bx1 + 1):
            lx = inv_m[0] * px + inv_m[2] * py + inv_m[4]
            ly = inv_m[1] * px + inv_m[3] * py + inv_m[5]
            if lx < -0.5 or lx >= rw - 0.5 or ly < -0.5 or ly >= rh - 0.5:
                continue
            sr, sg, sb, sa = sample_atlas_bilinear(aw, ah, atlas, rx, ry, rw, rh, lx, ly)
            if sa <= 0.008:
                continue
            sr *= shade
            sg *= shade
            sb *= shade
            do = (row_off + px) * 4
            da = cell_rgba[do + 3] / 255.0
            out_a = sa + da * (1.0 - sa)
            if out_a > 1e-4:
                inv_out = 1.0 / out_a
                cell_rgba[do] = int(clamp01(((sr * sa + cell_rgba[do] * da * (1.0 - sa)) * inv_out) / 255.0) * 255.0)
                cell_rgba[do + 1] = int(clamp01(((sg * sa + cell_rgba[do + 1] * da * (1.0 - sa)) * inv_out) / 255.0) * 255.0)
                cell_rgba[do + 2] = int(clamp01(((sb * sa + cell_rgba[do + 2] * da * (1.0 - sa)) * inv_out) / 255.0) * 255.0)
                cell_rgba[do + 3] = int(clamp01(out_a) * 255.0)


def sample_pose_for_cell(species: str, row: int, col: int) -> dict:
    row_frames = FRAMES_PER_ROW[row]
    u = col / float(row_frames)
    tau = math.pi * 2.0
    wave = math.sin(u * tau)
    arc = math.sin((col / float(max(1, row_frames - 1))) * math.pi)
    breath = math.sin(u * tau)

    pose = {
        "stance": "upright",
        "expression": "head_neutral",
        "rootY": 0.0,
        "torsoX": 0.0,
        "torsoY": -breath * 1.4,
        "torsoRot": 0.0,
        "torsoScaleX": 1.0 - breath * 0.012,
        "torsoScaleY": 1.0 + breath * 0.012,
        "headX": 0.0,
        "headY": -breath * 1.1,
        "headRot": 0.0,
        "footRX": 0.0,
        "footRY": 0.0,
        "footRRot": 0.0,
        "footLX": 0.0,
        "footLY": 0.0,
        "footLRot": 0.0,
        "wingRX": 0.0,
        "wingRRot": 0.0,
        "wingRY": 0.0,
        "wingLRot": 0.0,
        "ledgerX": 0.0,
        "ledgerY": -breath * 1.1,
        "ledgerRot": 0.0,
        "ledgerScale": 1.0,
        "earRRot": -0.025 * breath,
        "earLRot": 0.028 * breath,
        "armRRot": 0.035 * breath,
        "armRY": 0.0,
        "armLRot": -0.035 * breath,
        "armLY": 0.0,
        "tailRot": 0.09 * wave,
        "ribbonRot": 0.10 * wave,
        "flightWingRRot": 0.0,
        "flightWingLRot": 0.0,
        "flightWingFold": 1.0,
        "runLiftY": 0.0,
        "runSpineRot": 0.0,
        "runForeNearRot": 0.0,
        "runForeFarRot": 0.0,
        "runHindNearRot": 0.0,
        "runHindFarRot": 0.0,
    }

    if row == 0:
        if col in (2, 3):
            pose["expression"] = "head_blink"
        pose["headRot"] = math.sin(u * tau) * 0.032
    elif row == 1 or row == 7:
        is_fast = row == 7
        pose["stance"] = "locomotion"
        pose["expression"] = "head_focus"
        phi = u * tau
        if species == "xunxun":
            gather = math.cos(phi)
            launch = math.sin(phi)
            pose["runLiftY"] = (-18.0 if is_fast else -11.0) * max(0.0, math.sin(phi - 0.35)) - (4.5 if is_fast else 2.0)
            pose["runSpineRot"] = (-0.11 if is_fast else -0.05) + (0.14 if is_fast else 0.10) * launch
            stretch = 0.058 if is_fast else 0.035
            pose["torsoScaleX"] = 1.0 + (-gather) * stretch
            pose["torsoScaleY"] = 1.0 - (-gather) * (stretch * 0.74)
            fore_amp = 0.46 if is_fast else 0.34
            hind_amp = 0.52 if is_fast else 0.40
            pose["runForeNearRot"] = fore_amp * gather + (0.11 if is_fast else 0.05)
            pose["runForeFarRot"] = fore_amp * math.cos(phi + 0.55) + (0.11 if is_fast else 0.05)
            pose["runHindNearRot"] = hind_amp * gather - 0.14
            pose["runHindFarRot"] = hind_amp * math.cos(phi + 0.50) - 0.14
            pose["headY"] = -1.2 * launch
            pose["headRot"] = -pose["runSpineRot"] * 0.65 - (0.07 if is_fast else 0.02)
            ear_sweep = (0.84 if is_fast else 0.36) + 0.09 * math.sin(phi - 0.6)
            pose["earRRot"] = ear_sweep
            pose["earLRot"] = ear_sweep * 0.88
            pose["ribbonRot"] = (-0.36 if is_fast else -0.18) + 0.11 * launch
            pose["tailRot"] = 0.24 - 0.16 * launch
        else:
            flap = math.sin(phi) - 0.16 * math.sin(phi * 2.0)
            lift = math.sin(phi - 1.1)
            pose["rootY"] = (-26.0 if is_fast else -18.0) - lift * (8.0 if is_fast else 5.5)
            pose["torsoX"] = -2.0 if is_fast else -1.0
            pose["torsoY"] = 0.0
            pose["torsoRot"] = (-0.10 if is_fast else -0.05) + 0.03 * lift
            pose["torsoScaleX"] = 1.0 - 0.015 * lift
            pose["torsoScaleY"] = 1.0 + 0.016 * lift
            amp = 0.50 if is_fast else 0.40
            pose["flightWingRRot"] = flap * amp
            pose["flightWingLRot"] = -flap * amp
            pose["flightWingFold"] = 0.92 if math.cos(phi) > 0.25 else 1.0
            pose["footRX"] = 7.0
            pose["footRY"] = 17.0
            pose["footRRot"] = 0.30
            pose["footLX"] = -7.0
            pose["footLY"] = 16.0
            pose["footLRot"] = -0.28
            pose["ledgerX"] = -40.0
            pose["ledgerY"] = 36.0
            pose["ledgerRot"] = 0.24
            pose["ledgerScale"] = 0.66
            pose["headX"] = -3.5 if is_fast else -1.8
            pose["headY"] = 2.4 if is_fast else 1.2
            pose["headRot"] = -pose["torsoRot"] * 0.68 - 0.025
    elif row == 2:
        pose["expression"] = "head_focus"
        pose["headRot"] = 0.145 * wave
        pose["headX"] = 7.5 * wave
        pose["torsoX"] = 2.2 * wave
        pose["earRRot"] = 0.08 * wave
        pose["earLRot"] = -0.18 + 0.10 * max(0.0, wave)
    elif row == 3:
        wave_env = math.sin(((col + 0.5) / float(row_frames)) * math.pi)
        wiggle = math.sin((col / float(row_frames)) * tau * 1.5)
        pose["expression"] = "head_happy" if wave_env > 0.35 else "head_neutral"
        pose["headRot"] = -0.11 * wave_env
        pose["wingRRot"] = 1.04 * wave_env + 0.16 * wiggle * wave_env
        pose["wingRY"] = -3.0 * wave_env
        pose["armRRot"] = 1.66 * wave_env + 0.16 * wiggle * wave_env
        pose["armLRot"] = -0.24 * wave_env
        pose["ribbonRot"] = -0.12 * wave_env
        pose["tailRot"] = 0.22 * wave_env
    elif row == 4:
        pose["expression"] = "head_happy"
        if col == 0 or col == row_frames - 1:
            pose["rootY"] = 4.2
            pose["torsoScaleX"] = 1.055
            pose["torsoScaleY"] = 0.942
            pose["headY"] = 1.4
        else:
            ju = (col - 0.5) / float(max(1, row_frames - 2))
            leap = math.sin(max(0.0, min(1.0, ju)) * math.pi)
            pose["rootY"] = (-35.0 if species == "xunxun" else -32.0) * leap
            pose["headY"] = 2.2 * leap
            pose["footRY"] = 6.0
            pose["footLY"] = 6.0
            pose["footRRot"] = 0.14
            pose["footLRot"] = -0.14
            pose["wingRRot"] = 1.04 * leap
            pose["wingLRot"] = -0.36 * leap
            pose["armRRot"] = 1.72 * leap
            pose["armLRot"] = -1.72 * leap
            pose["earRRot"] = -0.18 * leap
            pose["earLRot"] = 0.18 * leap
            pose["ribbonRot"] = -0.20 * leap
    elif row == 5:
        pose["expression"] = "head_blink" if col in (2, 3, 4, 5) else "head_neutral"
        pose["torsoX"] = -2.2
        pose["torsoY"] = 6.2 + (1.0 - breath) * 1.2
        pose["torsoRot"] = -0.044
        pose["torsoScaleX"] = 1.022
        pose["torsoScaleY"] = 0.962
        pose["headX"] = -3.0 + 1.8 * wave
        pose["headY"] = 5.2
        pose["headRot"] = -0.085 + 0.08 * wave
        pose["earRRot"] = -0.26
        pose["earLRot"] = 0.24
        pose["wingRRot"] = -0.10
        pose["wingLRot"] = 0.12
        pose["ledgerX"] = 3.5
        pose["ledgerY"] = 8.5
        pose["ledgerRot"] = 0.18
    elif row == 6:
        tiptoe = max(0.0, math.sin(u * tau))
        pose["expression"] = "head_happy" if col in (2, 3, 4) else "head_neutral"
        pose["rootY"] = -5.8 * tiptoe
        pose["wingRRot"] = 1.02 * arc
        pose["armRRot"] = 1.64 * arc
        pose["armLRot"] = -0.24 * arc
        pose["headRot"] = -0.12 * arc
    elif row == 8:
        pose["expression"] = "head_blink"
        pose["torsoY"] = 8.5 + (1.0 - breath) * 1.5
        pose["torsoRot"] = 0.022
        pose["headX"] = 1.8
        pose["headY"] = 5.8 + (1.0 - breath) * 1.2
        pose["headRot"] = 0.075 + 0.018 * breath
        pose["earRRot"] = -0.22
        pose["earLRot"] = 0.20
        pose["wingRRot"] = -0.06
        pose["wingLRot"] = 0.06
        pose["ledgerY"] = 5.0
        pose["ledgerRot"] = 0.07
    elif row == 9:
        pose["expression"] = "head_blink" if col == 4 else "head_neutral"
        pose["headRot"] = -0.115 * math.sin(u * tau)
        pose["headX"] = -2.8 * math.sin(u * tau)
        pose["earRRot"] = -0.12 * max(0.0, math.sin(u * tau))
        pose["earLRot"] = -0.10 * max(0.0, math.sin(u * tau))
    elif row == 10:
        pose["expression"] = "head_focus"
        nod = math.sin(u * tau)
        pose["torsoY"] = 3.2 - 0.8 * breath
        pose["torsoRot"] = -0.032
        pose["headRot"] = -0.135 + 0.035 * nod
        pose["headX"] = -2.8 + 1.6 * wave
        pose["headY"] = 1.6 + 1.0 * abs(nod)
        pose["wingRRot"] = 0.06
        pose["ledgerX"] = -6.0
        pose["ledgerY"] = -5.0
        pose["ledgerRot"] = -0.06
        pose["earRRot"] = 0.11 + 0.12 * wave
        pose["earLRot"] = -0.28 - 0.11 * math.cos(u * tau)
        pose["armRRot"] = -0.22
        pose["armRY"] = -4.5
        pose["armLRot"] = 0.22
        pose["armLY"] = -4.5
        pose["ribbonRot"] = -0.05

    return pose


def render_cell(rig: dict, aw: int, ah: int, atlas: bytearray, row: int, col: int) -> bytearray:
    cell = bytearray(CELL_W * CELL_H * 4)
    species = rig.get("species", "ledger-owl")
    parts = rig["parts"]
    joints = rig["joints"]
    lw = float(rig["logicalWidth"])
    lh = float(rig["logicalHeight"])
    ground_y = float(rig["groundY"])

    pose = sample_pose_for_cell(species, row, col)
    is_loco = pose.get("stance") == "locomotion"
    fit_margin_w = 56.0 if (is_loco and species != "xunxun") else 14.0
    fit_margin_h = 26.0 if (is_loco and species != "xunxun") else 12.0
    fit_scale = min((CELL_W - fit_margin_w) / lw, (CELL_H - fit_margin_h) / lh)
    origin_x = CELL_W * 0.5 - float(rig["centerX"]) * fit_scale
    origin_y = (203.0 if (is_loco and species != "xunxun") else 199.0) - ground_y * fit_scale

    root_mat = mat_mul(mat_translate(origin_x, origin_y), mat_scale(fit_scale, fit_scale))
    root_mat = mat_mul(root_mat, mat_translate(0.0, pose["rootY"]))

    if is_loco and species == "xunxun" and "run_torso" in parts and "run_torso" in joints:
        jrt = joints["run_torso"]
        rt_mat = mat_mul(root_mat, mat_translate(jrt["x"] + pose["torsoX"], jrt["y"] + pose["runLiftY"]))
        rt_mat = mat_mul(rt_mat, mat_rotate(pose["runSpineRot"]))
        rt_mat = mat_mul(rt_mat, mat_scale(pose["torsoScaleX"], pose["torsoScaleY"]))

        jfr = joints["run_fore_r"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["run_fore"], rt_mat,
            jfr["dx"], jfr["dy"], jfr["scale"], jfr.get("restRot", 0.0) + pose["runForeFarRot"], 1.0, 0.78,
        )
        jhr = joints["run_hind_r"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["run_hind"], rt_mat,
            jhr["dx"], jhr["dy"], jhr["scale"], jhr.get("restRot", 0.0) + pose["runHindFarRot"], 1.0, 0.78,
        )
        if "tail" in parts:
            draw_part_into_cell(cell, aw, ah, atlas, parts["tail"], rt_mat, 78.0, -24.0, 0.82, pose["tailRot"])
        draw_part_into_cell(cell, aw, ah, atlas, parts["run_torso"], rt_mat, 0.0, 0.0, jrt["scale"], 0.0)
        if "ribbon" in parts:
            draw_part_into_cell(cell, aw, ah, atlas, parts["ribbon"], rt_mat, -42.0, -34.0, 0.74, pose["ribbonRot"])

        jhl = joints["run_hind_l"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["run_hind"], rt_mat,
            jhl["dx"], jhl["dy"], jhl["scale"], jhl.get("restRot", 0.0) + pose["runHindNearRot"],
        )
        jfl = joints["run_fore_l"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["run_fore"], rt_mat,
            jfl["dx"], jfl["dy"], jfl["scale"], jfl.get("restRot", 0.0) + pose["runForeNearRot"],
        )

        head_mat = mat_mul(rt_mat, mat_translate(-68.0 + pose["headX"], -32.0 + pose["headY"]))
        head_mat = mat_mul(head_mat, mat_rotate(pose["headRot"]))
        for ekey, rot_k in (("ear_r", "earRRot"), ("ear_l", "earLRot")):
            je = joints[ekey]
            draw_part_into_cell(
                cell, aw, ah, atlas, parts[ekey], head_mat,
                je["dx"], je["dy"], je["scale"], je.get("restRot", 0.0) + pose[rot_k],
            )
        h_part = parts.get(pose["expression"], parts["head_neutral"])
        draw_part_into_cell(cell, aw, ah, atlas, h_part, head_mat, 0.0, 0.0, 0.84, 0.0)
        return cell

    if is_loco and species != "xunxun" and "wing_r_flight" in parts and "wing_l_flight" in parts:
        jt = joints["torso"]
        torso_mat = mat_mul(root_mat, mat_translate(jt["x"] + pose["torsoX"], jt["y"] + pose["torsoY"]))
        torso_mat = mat_mul(torso_mat, mat_rotate(pose["torsoRot"]))
        torso_mat = mat_mul(torso_mat, mat_scale(pose["torsoScaleX"], pose["torsoScaleY"]))
        torso_mat = mat_mul(torso_mat, mat_translate(-jt["x"], -jt["y"]))

        fold = pose.get("flightWingFold", 1.0)
        jwrf = joints["wing_r_flight"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["wing_r_flight"], torso_mat,
            jwrf["x"], jwrf["y"], jwrf["scale"], jwrf.get("restRot", 0.0) + pose["flightWingRRot"], fold,
        )
        jwlf = joints["wing_l_flight"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["wing_l_flight"], torso_mat,
            jwlf["x"], jwlf["y"], jwlf["scale"], jwlf.get("restRot", 0.0) + pose["flightWingLRot"], fold,
        )
        jl = joints["ledger"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["ledger"], torso_mat,
            jl["x"] + pose["ledgerX"], jl["y"] + pose["ledgerY"], jl["scale"] * pose["ledgerScale"], jl.get("restRot", 0.0) + pose["ledgerRot"],
        )
        for fkey, dx_k, dy_k, rot_k in (
            ("foot_r", "footRX", "footRY", "footRRot"),
            ("foot_l", "footLX", "footLY", "footLRot"),
        ):
            jf = joints[fkey]
            draw_part_into_cell(
                cell, aw, ah, atlas, parts[fkey], torso_mat,
                jf["x"] + pose[dx_k], jf["y"] + pose[dy_k], jf["scale"] * 0.85, jf.get("restRot", 0.0) + pose[rot_k],
            )
        draw_part_into_cell(cell, aw, ah, atlas, parts["torso"], torso_mat, jt["x"], jt["y"], jt["scale"], 0.0)
        jh = joints["head"]
        head_mat = mat_mul(torso_mat, mat_translate(jh["x"] + pose["headX"], jh["y"] + pose["headY"]))
        head_mat = mat_mul(head_mat, mat_rotate(pose["headRot"]))
        h_part = parts.get(pose["expression"], parts["head_neutral"])
        draw_part_into_cell(cell, aw, ah, atlas, h_part, head_mat, 0.0, 0.0, jh["scale"], 0.0)
        return cell

    if species == "xunxun" and "tail" in joints and "tail" in parts:
        jt = joints["tail"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["tail"], root_mat,
            jt["x"] + pose["torsoX"] * 0.65, jt["y"] + pose["torsoY"] * 0.65, jt["scale"], jt.get("restRot", 0.0) + pose["tailRot"],
        )

    for fkey, dx_k, dy_k, rot_k in (
        ("foot_r", "footRX", "footRY", "footRRot"),
        ("foot_l", "footLX", "footLY", "footLRot"),
    ):
        jf = joints[fkey]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts[fkey], root_mat,
            jf["x"] + pose[dx_k], jf["y"] + pose[dy_k], jf["scale"], jf.get("restRot", 0.0) + pose[rot_k],
        )

    jt = joints["torso"]
    torso_mat = mat_mul(root_mat, mat_translate(jt["x"] + pose["torsoX"], jt["y"] + pose["torsoY"]))
    torso_mat = mat_mul(torso_mat, mat_rotate(pose["torsoRot"]))
    torso_mat = mat_mul(torso_mat, mat_scale(pose["torsoScaleX"], pose["torsoScaleY"]))
    torso_mat = mat_mul(torso_mat, mat_translate(-jt["x"], -jt["y"]))

    if species == "xunxun":
        draw_part_into_cell(cell, aw, ah, atlas, parts["torso"], torso_mat, jt["x"], jt["y"], jt["scale"], 0.0)
        if "ribbon" in joints and "ribbon" in parts:
            jr = joints["ribbon"]
            draw_part_into_cell(
                cell, aw, ah, atlas, parts["ribbon"], torso_mat,
                jr["x"], jr["y"], jr["scale"], jr.get("restRot", 0.0) + pose["ribbonRot"],
            )
        for akey, dy_k, rot_k in (("arm_r", "armRY", "armRRot"), ("arm_l", "armLY", "armLRot")):
            ja = joints[akey]
            abs_rot = ja.get("restRot", 0.0) + pose[rot_k]
            draw_part_into_cell(
                cell, aw, ah, atlas, parts[akey], torso_mat,
                ja["x"], ja["y"] + pose[dy_k], ja["scale"], abs_rot, 1.0,
            )

        jh = joints["head"]
        head_mat = mat_mul(torso_mat, mat_translate(jh["x"] + pose["headX"], jh["y"] + pose["headY"]))
        head_mat = mat_mul(head_mat, mat_rotate(pose["headRot"]))
        for ekey, rot_k in (("ear_r", "earRRot"), ("ear_l", "earLRot")):
            je = joints[ekey]
            draw_part_into_cell(
                cell, aw, ah, atlas, parts[ekey], head_mat,
                je["dx"], je["dy"], je["scale"], je.get("restRot", 0.0) + pose[rot_k],
            )
        h_part = parts.get(pose["expression"], parts["head_neutral"])
        draw_part_into_cell(cell, aw, ah, atlas, h_part, head_mat, 0.0, 0.0, jh["scale"], 0.0)
    else:
        jwr = joints["wing_r"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["wing_r"], torso_mat,
            jwr["x"] + pose["wingRX"], jwr["y"] + pose["wingRY"], jwr["scale"], jwr.get("restRot", 0.0) + pose["wingRRot"],
        )
        draw_part_into_cell(cell, aw, ah, atlas, parts["torso"], torso_mat, jt["x"], jt["y"], jt["scale"], 0.0)
        jl = joints["ledger"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["ledger"], torso_mat,
            jl["x"] + pose["ledgerX"], jl["y"] + pose["ledgerY"], jl["scale"] * pose["ledgerScale"], jl.get("restRot", 0.0) + pose["ledgerRot"],
        )
        jwl = joints["wing_l"]
        draw_part_into_cell(
            cell, aw, ah, atlas, parts["wing_l"], torso_mat,
            jwl["x"] + pose["ledgerX"] * 0.68, jwl["y"] + pose["ledgerY"] * 0.72, jwl["scale"], jwl.get("restRot", 0.0) + pose["wingLRot"],
        )
        jh = joints["head"]
        head_mat = mat_mul(torso_mat, mat_translate(jh["x"] + pose["headX"], jh["y"] + pose["headY"]))
        head_mat = mat_mul(head_mat, mat_rotate(pose["headRot"]))
        h_part = parts.get(pose["expression"], parts["head_neutral"])
        draw_part_into_cell(cell, aw, ah, atlas, h_part, head_mat, 0.0, 0.0, jh["scale"], 0.0)

    return cell


def main() -> None:
    args = parse_args()
    rig = json.loads(Path(args.rig).read_text())
    aw, ah, atlas = load_atlas_top_down(Path(args.atlas))

    sheet = bytearray(SHEET_W * SHEET_H * 4)
    sheet_stride = SHEET_W * 4
    cell_stride = CELL_W * 4

    for row in range(ROWS):
        for col in range(FRAMES_PER_ROW[row]):
            cell = render_cell(rig, aw, ah, atlas, row, col)
            dx0 = col * CELL_W
            dy0 = row * CELL_H
            for y in range(CELL_H):
                src_o = y * cell_stride
                dst_o = (dy0 + y) * sheet_stride + dx0 * 4
                sheet[dst_o : dst_o + cell_stride] = cell[src_o : src_o + cell_stride]

    out_path = Path(args.out).resolve()
    save_rgba_webp(out_path, SHEET_W, SHEET_H, sheet, quality=args.quality)
    print(f"BAKED_SPRITESHEET={out_path} ({SHEET_W}x{SHEET_H}, {out_path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
