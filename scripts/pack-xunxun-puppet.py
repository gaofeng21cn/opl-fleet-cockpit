#!/usr/bin/env python3
"""
Pack 2.5D sculpted painterly agile 2D layered cutout puppet assets for Xunxun (循循 v2)
into a compact RGBA WebP sprite atlas + JSON rig manifest for OPL Fleet Cockpit.

Features 13 modular cutouts including 4 pixel-locked painterly expressions,
head-coupled scalloped ears, independent fluttering coral silk swallowtail ribbon,
independent wagging cotton-puff bunny tail, and symmetrical nimble bunny feet.

Runs under Blender 5.3+ headless Python (zero extra pip dependencies):
  blender -b --factory-startup -P scripts/pack-xunxun-puppet.py -- \
    --parts-sheet <parts.jpg> \
    --expr-sheet <expr2x2.jpg> \
    --out-dir public/pets/xunxun \
    --check-png <assembly_check.png>
"""

import argparse
from collections import deque
import json
import math
from pathlib import Path
import struct
import sys
import zlib
import bpy


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--parts-sheet", required=True)
    parser.add_argument("--expr-sheet", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--check-png", default="")
    return parser.parse_args(argv)


def clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def smoothstep(e0: float, e1: float, x: float) -> float:
    if e1 == e0:
        return 0.0
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def load_image_top_down(path: str) -> tuple[int, int, list[float]]:
    img = bpy.data.images.load(str(Path(path).resolve()))
    w, h = img.size
    raw = list(img.pixels[:])
    out = [0.0] * (w * h * 4)
    row_stride = w * 4
    for y in range(h):
        src_y = h - 1 - y
        out[y * row_stride : (y + 1) * row_stride] = raw[src_y * row_stride : (src_y + 1) * row_stride]
    return w, h, out


def save_rgba_webp(path: Path, w: int, h: int, rgba_u8: bytearray, quality: int = 91) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = bpy.data.images.new(name="xunxun_atlas_tmp", width=w, height=h, alpha=True, float_buffer=False)
    pixels = [0.0] * (w * h * 4)
    inv255 = 1.0 / 255.0
    for y in range(h):
        src_y = h - 1 - y
        src_off = src_y * w * 4
        dst_off = y * w * 4
        for i in range(w * 4):
            pixels[dst_off + i] = rgba_u8[src_off + i] * inv255
    img.pixels.foreach_set(pixels)
    img.update()

    scene = bpy.context.scene
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = quality
    img.save_render(str(path), scene=scene)
    bpy.data.images.remove(img)


def write_rgba_png(path: Path, w: int, h: int, rgba: bytearray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def flip_rgba_horizontal(w: int, h: int, src: bytearray) -> bytearray:
    out = bytearray(w * h * 4)
    for y in range(h):
        row_off = y * w * 4
        for x in range(w):
            si = row_off + (w - 1 - x) * 4
            di = row_off + x * 4
            out[di : di + 4] = src[si : si + 4]
    return out


def sculpt_ankle_top(w: int, h: int, rgba: bytearray) -> bytearray:
    """
    Softly taper & lighten the top under-thigh cut margin on foot_l so the ankle
    emerges smoothly as light warm ivory fur behind torso thighs without a dark horizontal step.
    """
    out = bytearray(rgba)
    band_h = max(4.0, h * 0.24)
    for y in range(min(h, int(math.ceil(band_h)) + 1)):
        t = clamp01(1.0 - y / band_h)
        top_fade = smoothstep(0.0, 3.0, float(y))
        for x in range(w):
            o = (y * w + x) * 4
            a = out[o + 3]
            if a <= 2:
                continue
            # Narrow & softly round the inner-left ankle corner so ankles stay clearly separated
            inner_fade = smoothstep(w * 0.14 * t, w * 0.28 * t + 2.0, float(x))
            new_a = int(round(a * top_fade * inner_fade))
            out[o + 3] = new_a
            if new_a > 0:
                r, g, b = out[o], out[o + 1], out[o + 2]
                lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
                if lum < 0.62:
                    blend = 0.72 * t
                    out[o] = int(round(r * (1.0 - blend) + 232 * blend))
                    out[o + 1] = int(round(g * (1.0 - blend) + 218 * blend))
                    out[o + 2] = int(round(b * (1.0 - blend) + 202 * blend))
    return out


def chroma_key_crop(
    w: int,
    h: int,
    pixels: list[float],
    crop_box: tuple[int, int, int, int],
) -> tuple[int, int, bytearray]:
    """
    Exterior flood-fill chroma-key + tiny interior magenta-hole removal +
    largest-connected-component filter + magenta spill unmixing (zero purple fringe).
    """
    x0, y0, x1, y1 = crop_box
    x0 = max(0, x0)
    y0 = max(0, y0)
    x1 = min(w, x1)
    y1 = min(h, y1)
    cw, ch = x1 - x0, y1 - y0

    mag = [0.0] * (cw * ch)
    rgb = [0.0] * (cw * ch * 3)
    for cy in range(ch):
        sy = y0 + cy
        for cx in range(cw):
            sx = x0 + cx
            si = (sy * w + sx) * 4
            r, g, b = pixels[si], pixels[si + 1], pixels[si + 2]
            idx = cy * cw + cx
            rgb[idx * 3] = r
            rgb[idx * 3 + 1] = g
            rgb[idx * 3 + 2] = b
            mag[idx] = min(r, b) - g

    bg = bytearray(cw * ch)
    q: deque[tuple[int, int]] = deque()
    for cx in range(cw):
        for cy in (0, ch - 1):
            idx = cy * cw + cx
            if mag[idx] > 0.24 and not bg[idx]:
                bg[idx] = 1
                q.append((cx, cy))
    for cy in range(ch):
        for cx in (0, cw - 1):
            idx = cy * cw + cx
            if mag[idx] > 0.24 and not bg[idx]:
                bg[idx] = 1
                q.append((cx, cy))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < cw and 0 <= ny < ch:
                ni = ny * cw + nx
                if not bg[ni] and mag[ni] > 0.24:
                    bg[ni] = 1
                    q.append((nx, ny))

    # Remove tiny interior pure-magenta holes (e.g. between ribbon tails)
    for i in range(cw * ch):
        if not bg[i] and mag[i] > 0.52 and rgb[i * 3 + 1] < 0.22:
            bg[i] = 1

    # Keep only the largest foreground connected component
    comp_id = [-1] * (cw * ch)
    comp_sizes: list[int] = []
    for cy in range(ch):
        for cx in range(cw):
            idx = cy * cw + cx
            if bg[idx] or comp_id[idx] != -1:
                continue
            cid = len(comp_sizes)
            cq: deque[tuple[int, int]] = deque([(cx, cy)])
            comp_id[idx] = cid
            cnt = 0
            while cq:
                px, py = cq.popleft()
                cnt += 1
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if 0 <= nx < cw and 0 <= ny < ch:
                        ni = ny * cw + nx
                        if not bg[ni] and comp_id[ni] == -1:
                            comp_id[ni] = cid
                            cq.append((nx, ny))
            comp_sizes.append(cnt)

    if comp_sizes:
        main_cid = max(range(len(comp_sizes)), key=lambda c: comp_sizes[c])
        for i in range(cw * ch):
            if not bg[i] and comp_id[i] != main_cid:
                bg[i] = 1

    dist = [99] * (cw * ch)
    dq: deque[tuple[int, int]] = deque()
    for cy in range(ch):
        for cx in range(cw):
            idx = cy * cw + cx
            if bg[idx]:
                dist[idx] = 0
                dq.append((cx, cy))

    while dq:
        cx, cy = dq.popleft()
        cd = dist[cy * cw + cx]
        if cd >= 4:
            continue
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < cw and 0 <= ny < ch:
                ni = ny * cw + nx
                if dist[ni] > cd + 1:
                    dist[ni] = cd + 1
                    dq.append((nx, ny))

    rgba = bytearray(cw * ch * 4)
    for i in range(cw * ch):
        r, g, b = rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]
        d = dist[i]
        m = mag[i]
        if d == 0:
            a = 0.0
        elif d <= 3:
            a = 1.0 - smoothstep(0.04, 0.24, m)
            if d == 1:
                a *= 0.86
            if a > 0.02:
                bg_w = 1.0 - a
                r = clamp01((r - bg_w * 0.94) / max(a, 0.24))
                b = clamp01((b - bg_w * 0.94) / max(a, 0.24))
                spill = max(0.0, min(r, b) - g)
                if spill > 0.008:
                    r = max(0.0, r - spill * 1.15)
                    b = max(0.0, b - spill * 1.05)
        else:
            a = 1.0
            if m > 0.12 and d == 4:
                r = max(0.0, r - m * 0.85)
                b = max(0.0, b - m * 0.85)

        rgba[i * 4] = int(clamp01(r) * 255)
        rgba[i * 4 + 1] = int(clamp01(g) * 255)
        rgba[i * 4 + 2] = int(clamp01(b) * 255)
        rgba[i * 4 + 3] = int(clamp01(a) * 255)

    tx0, ty0, tx1, ty1 = cw, ch, -1, -1
    for y in range(ch):
        for x in range(cw):
            if rgba[(y * cw + x) * 4 + 3] > 10:
                if x < tx0: tx0 = x
                if x > tx1: tx1 = x
                if y < ty0: ty0 = y
                if y > ty1: ty1 = y
    if tx1 < tx0:
        raise RuntimeError(f"Empty chroma-keyed region for {crop_box}")
    tx0 = max(0, tx0 - 2)
    ty0 = max(0, ty0 - 2)
    tx1 = min(cw - 1, tx1 + 2)
    ty1 = min(ch - 1, ty1 + 2)
    tw, th = tx1 - tx0 + 1, ty1 - ty0 + 1
    out = bytearray(tw * th * 4)
    for y in range(th):
        src_o = ((ty0 + y) * cw + tx0) * 4
        dst_o = (y * tw) * 4
        out[dst_o : dst_o + tw * 4] = rgba[src_o : src_o + tw * 4]
    return tw, th, out


def resize_rgba_bilinear(sw: int, sh: int, src: bytearray, dw: int, dh: int) -> bytearray:
    """2x2 supersampled premultiplied bilinear downscaler for silky painterly anti-aliasing."""
    out = bytearray(dw * dh * 4)
    sx_step = sw / float(dw)
    sy_step = sh / float(dh)
    for dy in range(dh):
        for dx in range(dw):
            sr = sg = sb = sa = 0.0
            for oy in (0.25, 0.75):
                fy = (dy + oy) * sy_step - 0.5
                y0 = max(0, min(sh - 1, int(math.floor(fy))))
                y1 = min(sh - 1, y0 + 1)
                wy = max(0.0, fy - y0)
                for ox in (0.25, 0.75):
                    fx = (dx + ox) * sx_step - 0.5
                    x0 = max(0, min(sw - 1, int(math.floor(fx))))
                    x1 = min(sw - 1, x0 + 1)
                    wx = max(0.0, fx - x0)

                    def samp(xx: int, yy: int) -> tuple[float, float, float, float]:
                        o = (yy * sw + xx) * 4
                        a = src[o + 3] / 255.0
                        return src[o] * a, src[o + 1] * a, src[o + 2] * a, a

                    c00 = samp(x0, y0)
                    c10 = samp(x1, y0)
                    c01 = samp(x0, y1)
                    c11 = samp(x1, y1)
                    w00 = (1 - wx) * (1 - wy)
                    w10 = wx * (1 - wy)
                    w01 = (1 - wx) * wy
                    w11 = wx * wy
                    sr += c00[0] * w00 + c10[0] * w10 + c01[0] * w01 + c11[0] * w11
                    sg += c00[1] * w00 + c10[1] * w10 + c01[1] * w01 + c11[1] * w11
                    sb += c00[2] * w00 + c10[2] * w10 + c01[2] * w01 + c11[2] * w11
                    sa += c00[3] * w00 + c10[3] * w10 + c01[3] * w01 + c11[3] * w11

            sa *= 0.25
            o = (dy * dw + dx) * 4
            if sa > 1e-4:
                inv = 0.25 / sa
                out[o] = int(clamp01((sr * inv) / 255.0) * 255)
                out[o + 1] = int(clamp01((sg * inv) / 255.0) * 255)
                out[o + 2] = int(clamp01((sb * inv) / 255.0) * 255)
                out[o + 3] = int(clamp01(sa) * 255)
    return out


def lock_expression_to_neutral(w: int, h: int, neutral: bytearray, expr: bytearray) -> bytearray:
    """Lock outer fluffy cheek/crown contour bit-identically while replacing full 3/4 face region."""
    out = bytearray(neutral)
    cx, cy = w * 0.44, h * 0.56
    rx, ry = w * 0.44, h * 0.37
    for y in range(h):
        for x in range(w):
            d = math.hypot((x - cx) / rx, (y - cy) / ry)
            mask = 1.0 - smoothstep(0.82, 0.99, d)
            if mask > 0.005:
                o = (y * w + x) * 4
                if neutral[o + 3] > 200 and expr[o + 3] > 200:
                    out[o] = int(neutral[o] * (1.0 - mask) + expr[o] * mask)
                    out[o + 1] = int(neutral[o + 1] * (1.0 - mask) + expr[o + 1] * mask)
                    out[o + 2] = int(neutral[o + 2] * (1.0 - mask) + expr[o + 2] * mask)
    return out


def blit_rgba(
    dst_w: int,
    dst_h: int,
    dst: bytearray,
    src_w: int,
    src_h: int,
    src: bytearray,
    ox: int,
    oy: int,
    scale: float = 1.0,
    rot_rad: float = 0.0,
    pivot_nx: float = 0.5,
    pivot_ny: float = 0.5,
    flip_x: bool = False,
) -> None:
    """Exact match for Canvas2D: translate(ox, oy) -> rotate(rot_rad) -> scale(scale * (-1 if flip_x), scale)."""
    px = src_w * pivot_nx
    py = src_h * pivot_ny
    ca, sa = math.cos(-rot_rad), math.sin(-rot_rad)
    inv_sx = (-1.0 if flip_x else 1.0) / scale
    inv_sy = 1.0 / scale
    half = int(math.ceil(math.hypot(src_w, src_h) * scale)) + 2
    for dy in range(max(0, oy - half), min(dst_h, oy + half)):
        for dx in range(max(0, ox - half), min(dst_w, ox + half)):
            ux = dx - ox
            uy = dy - oy
            rx = ux * ca - uy * sa
            ry = ux * sa + uy * ca
            sx = rx * inv_sx + px
            sy = ry * inv_sy + py
            ix, iy = int(round(sx)), int(round(sy))
            if 0 <= ix < src_w and 0 <= iy < src_h:
                so = (iy * src_w + ix) * 4
                a = src[so + 3] / 255.0
                if a > 0.01:
                    do = (dy * dst_w + dx) * 4
                    inv_a = 1.0 - a
                    dst[do] = int(src[so] * a + dst[do] * inv_a)
                    dst[do + 1] = int(src[so + 1] * a + dst[do + 1] * inv_a)
                    dst[do + 2] = int(src[so + 2] * a + dst[do + 2] * inv_a)
                    dst[do + 3] = 255


def main() -> None:
    args = parse_args()
    pw, ph, p_px = load_image_top_down(args.parts_sheet)
    ew, eh, e_px = load_image_top_down(args.expr_sheet)

    # Keep torso bottom rounded thighs completely intact (y1=418; largest-CC discards any tiny corner of ear_l)
    # and crop foot_l cleanly at the slenderest ankle waist (y0=894) with broad paw!
    raw_torso = chroma_key_crop(pw, ph, p_px, (416, 34, 738, 418))
    raw_ribbon = chroma_key_crop(pw, ph, p_px, (738, 14, 1008, 236))
    raw_tail = chroma_key_crop(pw, ph, p_px, (778, 232, 952, 412))
    raw_ear_r = chroma_key_crop(pw, ph, p_px, (52, 364, 234, 754))
    raw_ear_l = chroma_key_crop(pw, ph, p_px, (264, 376, 444, 744))
    raw_arm_r = chroma_key_crop(pw, ph, p_px, (588, 418, 764, 710))
    raw_arm_l = chroma_key_crop(pw, ph, p_px, (782, 418, 958, 710))
    raw_foot_l = chroma_key_crop(pw, ph, p_px, (868, 894, 990, 1010))

    # Exact 4 expression heads from EXPRS_V2
    raw_h_neutral = chroma_key_crop(ew, eh, e_px, (8, 30, 506, 486))
    raw_h_blink = chroma_key_crop(ew, eh, e_px, (518, 30, 1018, 488))
    raw_h_happy = chroma_key_crop(ew, eh, e_px, (8, 524, 506, 978))
    raw_h_focus = chroma_key_crop(ew, eh, e_px, (522, 524, 1018, 978))

    HW, HH = 166, 152
    h_neutral = resize_rgba_bilinear(*raw_h_neutral, HW, HH)
    h_blink = lock_expression_to_neutral(HW, HH, h_neutral, resize_rgba_bilinear(*raw_h_blink, HW, HH))
    h_happy = lock_expression_to_neutral(HW, HH, h_neutral, resize_rgba_bilinear(*raw_h_happy, HW, HH))
    h_focus = lock_expression_to_neutral(HW, HH, h_neutral, resize_rgba_bilinear(*raw_h_focus, HW, HH))

    ERW, ERH = 74, 178
    ear_r = resize_rgba_bilinear(*raw_ear_r, ERW, ERH)
    ELW, ELH = 74, 168
    ear_l = resize_rgba_bilinear(*raw_ear_l, ELW, ELH)

    TW, TH = 136, 190
    torso = resize_rgba_bilinear(*raw_torso, TW, TH)

    RBW, RBH = 116, 96
    ribbon = resize_rgba_bilinear(*raw_ribbon, RBW, RBH)

    TLW, TLH = 76, 82
    tail = resize_rgba_bilinear(*raw_tail, TLW, TLH)

    ARW, ARH = 68, 122
    arm_r = resize_rgba_bilinear(*raw_arm_r, ARW, ARH)
    arm_l = resize_rgba_bilinear(*raw_arm_l, ARW, ARH)

    FW, FH = 62, 74
    foot_l = sculpt_ankle_top(FW, FH, resize_rgba_bilinear(*raw_foot_l, FW, FH))
    foot_r = flip_rgba_horizontal(FW, FH, foot_l)

    AW, AH = 1024, 512
    atlas = bytearray(AW * AH * 4)

    placements = {
        "head_neutral": (h_neutral, HW, HH,   8,   8,   0.50, 0.84),
        "head_blink":   (h_blink,   HW, HH,   186, 8,   0.50, 0.84),
        "head_happy":   (h_happy,   HW, HH,   364, 8,   0.50, 0.84),
        "head_focus":   (h_focus,   HW, HH,   542, 8,   0.50, 0.84),
        "ear_r":        (ear_r,     ERW, ERH, 724, 8,   0.56, 0.88),
        "ear_l":        (ear_l,     ELW, ELH, 814, 8,   0.44, 0.88),
        "tail":         (tail,      TLW, TLH, 908, 8,   0.24, 0.56),
        "torso":        (torso,     TW, TH,   8,   204, 0.50, 0.84),
        "ribbon":       (ribbon,    RBW, RBH, 194, 204, 0.14, 0.30),
        "arm_r":        (arm_r,     ARW, ARH, 330, 204, 0.55, 0.14),
        "arm_l":        (arm_l,     ARW, ARH, 416, 204, 0.45, 0.14),
        "foot_r":       (foot_r,    FW, FH,   504, 204, 0.46, 0.14),
        "foot_l":       (foot_l,    FW, FH,   594, 204, 0.54, 0.14),
    }

    rig_parts = {}
    for name, (buf, w, h, ax, ay, px, py) in placements.items():
        for y in range(h):
            src_o = y * w * 4
            dst_o = ((ay + y) * AW + ax) * 4
            atlas[dst_o : dst_o + w * 4] = buf[src_o : src_o + w * 4]
        rig_parts[name] = {"x": ax, "y": ay, "w": w, "h": h, "pivotX": px, "pivotY": py}

    out_dir = Path(args.out_dir).resolve()
    atlas_path = out_dir / "puppet-atlas.webp"
    save_rgba_webp(atlas_path, AW, AH, atlas, quality=91)

    # Slim, graceful 2.4-head-tall bunny rig (360 x 496), floor at y = 471, slender ankles & generous headroom!
    rig = {
        "version": 3,
        "species": "xunxun",
        "atlasWidth": AW,
        "atlasHeight": AH,
        "logicalWidth": 360,
        "logicalHeight": 496,
        "groundY": 471,
        "centerX": 180,
        "parts": rig_parts,
        "joints": {
            "tail":   {"x": 216, "y": 369, "scale": 0.84, "restRot": 0.14},
            "foot_r": {"x": 153, "y": 410, "scale": 0.96, "restRot": 0.035},
            "foot_l": {"x": 205, "y": 411, "scale": 0.95, "restRot": -0.035},
            "torso":  {"x": 180, "y": 393, "scale": 0.80},
            "arm_r":  {"x": 152, "y": 302, "scale": 0.74, "restRot": -0.05},
            "arm_l":  {"x": 208, "y": 302, "scale": 0.74, "restRot": 0.05},
            "ribbon": {"x": 209, "y": 284, "scale": 0.72, "restRot": -0.06},
            "head":   {"x": 180, "y": 276, "scale": 0.87},
            "ear_r":  {"dx": -21, "dy": -89, "scale": 0.85, "restRot": -0.04},
            "ear_l":  {"dx": 22,  "dy": -88, "scale": 0.85, "restRot": 0.23},
        },
        "glowAnchors": {
            "collar":  {"bone": "torso", "dx": 4,   "dy": -96, "r": 34},
            "cheek_r": {"bone": "head",  "dx": -34, "dy": -42, "r": 20},
            "cheek_l": {"bone": "head",  "dx": 28,  "dy": -42, "r": 20},
        },
    }
    rig_path = out_dir / "puppet-rig.json"
    rig_path.write_text(json.dumps(rig, indent=2) + "\n")
    print(f"PACKED_ATLAS={atlas_path} ({atlas_path.stat().st_size:,} bytes)")
    print(f"PACKED_RIG={rig_path}")

    if args.check_png:
        cw, ch = 360 * 4, 496
        chk = bytearray(cw * ch * 4)
        for i in range(cw * ch):
            chk[i * 4 : i * 4 + 4] = bytes((14, 21, 29, 255))

        poses = [
            # (head_key, h_rot, er_rot, el_rot, ar_rot, al_rot, rib_rot, tail_rot, arm_cheer)
            ("head_neutral",  0.00, -0.05,  0.17, -0.06,  0.06,  0.04,  0.08, False),
            ("head_blink",   -0.05, -0.17,  0.29, -0.02,  0.02,  0.10,  0.02, False),
            ("head_happy",    0.04, -0.14,  0.28,  2.05, -2.05,  0.18,  0.26, True),
            ("head_focus",   -0.04,  0.02,  0.08, -0.12,  0.12, -0.04,  0.14, False),
        ]
        j = rig["joints"]
        for idx, (h_key, h_rot, er_rot, el_rot, ar_rot, al_rot, rib_rot, t_rot, cheer_flip) in enumerate(poses):
            ox_tile = idx * 360
            hx = ox_tile + int(j["head"]["x"])
            hy = int(j["head"]["y"])
            ca, sa = math.cos(h_rot), math.sin(h_rot)
            er_x = int(round(hx + j["ear_r"]["dx"] * ca - j["ear_r"]["dy"] * sa))
            er_y = int(round(hy + j["ear_r"]["dx"] * sa + j["ear_r"]["dy"] * ca))
            el_x = int(round(hx + j["ear_l"]["dx"] * ca - j["ear_l"]["dy"] * sa))
            el_y = int(round(hy + j["ear_l"]["dx"] * sa + j["ear_l"]["dy"] * ca))

            arm_dy = -10 if cheer_flip else 0
            # Draw order: tail -> feet -> slim torso -> silk ribbon -> chest/cheer arms -> ears behind head -> head!
            draw_list = [
                ("tail",   ox_tile + int(j["tail"]["x"]),   int(j["tail"]["y"]),   j["tail"]["scale"],   t_rot,  False),
                ("foot_r", ox_tile + int(j["foot_r"]["x"]), int(j["foot_r"]["y"]), j["foot_r"]["scale"], 0.0,    False),
                ("foot_l", ox_tile + int(j["foot_l"]["x"]), int(j["foot_l"]["y"]), j["foot_l"]["scale"], 0.0,    False),
                ("torso",  ox_tile + int(j["torso"]["x"]),  int(j["torso"]["y"]),  j["torso"]["scale"],  0.0,    False),
                ("ribbon", ox_tile + int(j["ribbon"]["x"]), int(j["ribbon"]["y"]), j["ribbon"]["scale"], rib_rot, False),
                ("arm_r",  ox_tile + int(j["arm_r"]["x"]),  int(j["arm_r"]["y"]) + arm_dy, j["arm_r"]["scale"], ar_rot, cheer_flip),
                ("arm_l",  ox_tile + int(j["arm_l"]["x"]),  int(j["arm_l"]["y"]) + arm_dy, j["arm_l"]["scale"], al_rot, cheer_flip),
                ("ear_r",  er_x, er_y, j["ear_r"]["scale"], h_rot + er_rot, False),
                ("ear_l",  el_x, el_y, j["ear_l"]["scale"], h_rot + el_rot, False),
                (h_key,    hx,   hy,   j["head"]["scale"],  h_rot,          False),
            ]
            for key, dx_p, dy_p, sc, rot, fx in draw_list:
                buf, sw, sh, _, _, px, py = placements[key]
                blit_rgba(cw, ch, chk, sw, sh, buf, dx_p, dy_p, scale=sc, rot_rad=rot, pivot_nx=px, pivot_ny=py, flip_x=fx)

        write_rgba_png(Path(args.check_png), cw, ch, chk)
        print(f"RENDERED_CHECK={args.check_png}")


if __name__ == "__main__":
    main()
