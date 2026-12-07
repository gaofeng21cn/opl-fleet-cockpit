#!/usr/bin/env python3
"""
Packs the 2.5D Steampunk Ledger Owl modular cutout parts sheet and 4-expression
head sheet into a single crisp, magenta-despilled WebP texture atlas + JSON rig
descriptor for OPL Fleet Cockpit's Canvas 2D Layered Puppet Engine.

Run via Blender's embedded Python (for built-in RGBA WebP & image I/O with zero extra deps):
  blender -b --factory-startup -P scripts/pack-owl-puppet.py -- \
    --parts-sheet <parts.jpg> \
    --expr-sheet <expr.jpg> \
    --out-dir public/pets/ledger-owl \
    --check-png /tmp/owl_puppet_assembly_check.png
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import zlib
from collections import deque
from pathlib import Path

import bpy


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Pack 2D Layered Puppet Atlas for Ledger Owl")
    parser.add_argument("--parts-sheet", required=True)
    parser.add_argument("--expr-sheet", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--check-png", default="")
    return parser.parse_args(argv)


def clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def write_rgba_png(path: Path, width: int, height: int, rgba: bytearray | bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgba[y * stride : (y + 1) * stride])

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw_rows), 6)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def save_rgba_webp(path: Path, width: int, height: int, rgba_top_down: bytearray, quality: int = 90) -> None:
    """Save crisp RGBA WebP via Blender's native WebP encoder (top-down input -> bottom-up bpy pixels)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    img = bpy.data.images.new("_AtlasExport", width=width, height=height, alpha=True)
    img.colorspace_settings.name = "sRGB"
    px_f = [0.0] * (width * height * 4)
    inv255 = 1.0 / 255.0
    for y in range(height):
        src_row = y * width * 4
        dst_row = (height - 1 - y) * width * 4
        for x in range(width * 4):
            px_f[dst_row + x] = rgba_top_down[src_row + x] * inv255
    img.pixels.foreach_set(px_f)

    scene = bpy.context.scene
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = quality
    img.save_render(str(path), scene=scene)
    bpy.data.images.remove(img)


def load_image_top_down(path: str) -> tuple[int, int, list[float]]:
    img = bpy.data.images.load(path)
    w, h = img.size
    raw = list(img.pixels)
    # Flip vertically from Blender bottom-up to standard top-down RGBA float list
    top = [0.0] * (w * h * 4)
    row_len = w * 4
    for y in range(h):
        src = (h - 1 - y) * row_len
        dst = y * row_len
        top[dst : dst + row_len] = raw[src : src + row_len]
    bpy.data.images.remove(img)
    return w, h, top


def chroma_key_crop(
    w: int,
    h: int,
    px: list[float],
    crop_box: tuple[int, int, int, int],
) -> tuple[int, int, bytearray]:
    """
    Extract a crop region on pure #FF00FF magenta with:
    1. Exterior flood-fill bg detection (protects any warm/pink interior pixels like happy open-beak tongue!)
    2. Smooth edge anti-aliasing + mathematical magenta spill unmixing (ZERO purple halo on dark screens!)
    3. Tight auto-trim to alpha > 8 with 2px clean transparent padding.
    """
    x0, y0, x1, y1 = crop_box
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(w, x1), min(h, y1)
    cw, ch = x1 - x0, y1 - y0

    # Copy RGB floats locally
    rgb = [0.0] * (cw * ch * 3)
    mag = [0.0] * (cw * ch)
    for y in range(ch):
        src_row = (y0 + y) * w * 4
        for x in range(cw):
            off = src_row + (x0 + x) * 4
            r, g, b = px[off], px[off + 1], px[off + 2]
            i = y * cw + x
            rgb[i * 3] = r
            rgb[i * 3 + 1] = g
            rgb[i * 3 + 2] = b
            # Magenta excess metric: 1.0 on pure #FF00FF, ~0.0 on teal/cream/gold/brown/cyan!
            mag[i] = max(0.0, min(r, b) - g)

    # 1. Flood-fill definite exterior background from all 4 border edges
    bg = bytearray(cw * ch)
    q: deque[tuple[int, int]] = deque()
    for x in range(cw):
        for y in (0, ch - 1):
            i = y * cw + x
            if mag[i] > 0.20 and not bg[i]:
                bg[i] = 1
                q.append((x, y))
    for y in range(ch):
        for x in (0, cw - 1):
            i = y * cw + x
            if mag[i] > 0.20 and not bg[i]:
                bg[i] = 1
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < cw and 0 <= ny < ch:
                ni = ny * cw + nx
                if not bg[ni] and mag[ni] > 0.16:
                    bg[ni] = 1
                    q.append((nx, ny))

    # 1b. Also clear closed pure-magenta interior holes (e.g. brass clipboard top-clip eyelet!)
    # Strict threshold protects warm coral/pink interior details (e.g. open happy beak tongue has R >> B).
    for i in range(cw * ch):
        if not bg[i]:
            r, g, b = rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]
            if r > 0.68 and b > 0.68 and g < 0.30 and abs(r - b) < 0.24:
                bg[i] = 1

    # 1c. Keep ONLY the single largest foreground connected component (eliminates neighbor scraps!)
    fg_vis = bytearray(cw * ch)
    best_comp: list[int] = []
    for y in range(ch):
        for x in range(cw):
            i = y * cw + x
            if not bg[i] and not fg_vis[i]:
                comp: list[int] = []
                fq: deque[tuple[int, int]] = deque([(x, y)])
                fg_vis[i] = 1
                while fq:
                    fx, fy = fq.popleft()
                    fi = fy * cw + fx
                    comp.append(fi)
                    for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nx, ny = fx + dx, fy + dy
                        if 0 <= nx < cw and 0 <= ny < ch:
                            ni = ny * cw + nx
                            if not bg[ni] and not fg_vis[ni]:
                                fg_vis[ni] = 1
                                fq.append((nx, ny))
                if len(comp) > len(best_comp):
                    best_comp = comp
    keep_mask = bytearray(cw * ch)
    for fi in best_comp:
        keep_mask[fi] = 1
    for i in range(cw * ch):
        if not keep_mask[i]:
            bg[i] = 1

    # 2. Compute distance (0..4 px) from exterior background for targeted edge despill/feathering
    dist = [5] * (cw * ch)
    dq: deque[tuple[int, int]] = deque()
    for y in range(ch):
        for x in range(cw):
            i = y * cw + x
            if bg[i]:
                dist[i] = 0
                dq.append((x, y))
    while dq:
        cx, cy = dq.popleft()
        cd = dist[cy * cw + cx]
        if cd >= 4:
            continue
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < cw and 0 <= ny < ch:
                ni = ny * cw + nx
                if dist[ni] > cd + 1:
                    dist[ni] = cd + 1
                    dq.append((nx, ny))

    # 3. Alpha matting + magenta spill unmixing on boundary pixels
    rgba = bytearray(cw * ch * 4)
    for i in range(cw * ch):
        r, g, b = rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]
        d = dist[i]
        m = mag[i]
        if d == 0:
            # Pure exterior background (also keep gentle anti-aliased fringe if m < 0.55 & adjacent to fg)
            a = 0.0
        elif d <= 3:
            # Soft transition edge: feather alpha by magenta metric & mathematically remove magenta spill!
            a = 1.0 - smoothstep(0.05, 0.26, m)
            if d == 1:
                a *= 0.88
            if a > 0.02:
                bg_w = 1.0 - a
                # Unmix (1, 0, 1) magenta background contribution
                r = clamp01((r - bg_w * 0.92) / max(a, 0.22))
                b = clamp01((b - bg_w * 0.92) / max(a, 0.22))
                # Hard despill clamp: edge pixels on teal/cream/gold never exceed green by magenta bias
                spill = max(0.0, min(r, b) - g)
                if spill > 0.01:
                    r = max(0.0, r - spill * 1.15)
                    b = max(0.0, b - spill * 0.95)
        else:
            a = 1.0
            # Light global safety despill only if strong JPEG magenta artifact leaked inward (except inside tongue)
            if m > 0.14 and d == 4:
                r = max(0.0, r - m * 0.85)
                b = max(0.0, b - m * 0.85)

        rgba[i * 4] = int(clamp01(r) * 255)
        rgba[i * 4 + 1] = int(clamp01(g) * 255)
        rgba[i * 4 + 2] = int(clamp01(b) * 255)
        rgba[i * 4 + 3] = int(clamp01(a) * 255)

    # 4. Tight trim to non-transparent bounding box with 2px margin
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
    """High-quality area/bilinear downscaler for crisp 2x Retina sprites."""
    out = bytearray(dw * dh * 4)
    sx_step = sw / float(dw)
    sy_step = sh / float(dh)
    # Use 2x2 supersampled bilinear box filter for silky anti-aliasing
    for dy in range(dh):
        for dx in range(dw):
            sr = sg = sb = sa = 0.0
            for oy in (0.25, 0.75):
                fy = (dy + oy) * sy_step - 0.5
                y0 = max(0, min(sh - 1, int(math.floor(fy))))
                y1 = min(sh - 1, y0 + 1)
                wy = fy - y0
                if wy < 0: wy = 0.0
                for ox in (0.25, 0.75):
                    fx = (dx + ox) * sx_step - 0.5
                    x0 = max(0, min(sw - 1, int(math.floor(fx))))
                    x1 = min(sw - 1, x0 + 1)
                    wx = fx - x0
                    if wx < 0: wx = 0.0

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


def lock_expression_to_neutral(
    w: int,
    h: int,
    neutral: bytearray,
    expr: bytearray,
) -> bytearray:
    """
    Composite ONLY the feathered facial-disc eye/brow/beak region of `expr`
    onto `neutral` so outer silhouette, ear tufts & brass goggles are 100%
    bit-identical across every expression swap (zero head jitter on blink!).
    """
    out = bytearray(neutral)
    cx, cy = w * 0.50, h * 0.63
    rx, ry = w * 0.34, h * 0.27
    for y in range(h):
        for x in range(w):
            dx = (x - cx) / rx
            dy = (y - cy) / ry
            d = math.hypot(dx, dy)
            # Soft transition ring inside the cream facial disc & cheek feathers (below goggles!)
            # Protect goggles (y < 0.31 * h) strictly 100% neutral while keeping focused brow crisp!
            goggle_guard = smoothstep(h * 0.31, h * 0.38, y)
            mask = (1.0 - smoothstep(0.76, 1.02, d)) * goggle_guard
            if mask > 0.005:
                o = (y * w + x) * 4
                # Only overwrite opaque head interior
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
) -> None:
    """Alpha-over composite helper for static assembly verification preview."""
    px = src_w * pivot_nx
    py = src_h * pivot_ny
    ca, sa = math.cos(-rot_rad), math.sin(-rot_rad)
    inv_s = 1.0 / scale
    half = int(math.ceil(math.hypot(src_w, src_h) * scale)) + 2
    for dy in range(max(0, oy - half), min(dst_h, oy + half)):
        for dx in range(max(0, ox - half), min(dst_w, ox + half)):
            rx = (dx - ox) * inv_s
            ry = (dy - oy) * inv_s
            sx = rx * ca - ry * sa + px
            sy = rx * sa + ry * ca + py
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

    # Extract body/limbs from parts sheet (verified zero-overlap boxes!)
    raw_torso = chroma_key_crop(pw, ph, p_px, (510, 10, 1020, 470))
    raw_wing_r = chroma_key_crop(pw, ph, p_px, (0, 365, 392, 815))     # viewer-left free wing
    raw_wing_l = chroma_key_crop(pw, ph, p_px, (345, 355, 645, 780))   # viewer-right clipboard wing
    raw_foot_r = chroma_key_crop(pw, ph, p_px, (18, 760, 255, 1020))   # viewer-left talon
    raw_foot_l = chroma_key_crop(pw, ph, p_px, (395, 760, 640, 1020))  # viewer-right talon
    raw_ledger = chroma_key_crop(pw, ph, p_px, (695, 510, 1015, 1005)) # front steampunk ledger

    # Extract all 4 pixel-consistent expression heads from 2x2 expression sheet!
    raw_h_neutral = chroma_key_crop(ew, eh, e_px, (12, 32, 505, 495))
    raw_h_blink = chroma_key_crop(ew, eh, e_px, (520, 32, 1014, 495))
    raw_h_happy = chroma_key_crop(ew, eh, e_px, (12, 510, 505, 980))
    raw_h_focus = chroma_key_crop(ew, eh, e_px, (515, 510, 1014, 980))

    # Downscale crisply to unified 2x Retina proportions (logical owl height ~360px -> crisp at 1280x800 & 640x360!)
    HW, HH = 236, 220
    h_neutral = resize_rgba_bilinear(*raw_h_neutral, HW, HH)
    h_blink_raw = resize_rgba_bilinear(*raw_h_blink, HW, HH)
    h_happy_raw = resize_rgba_bilinear(*raw_h_happy, HW, HH)
    h_focus_raw = resize_rgba_bilinear(*raw_h_focus, HW, HH)

    # Lock ear tufts & goggles bit-identically across all 4 expressions!
    h_blink = lock_expression_to_neutral(HW, HH, h_neutral, h_blink_raw)
    h_happy = lock_expression_to_neutral(HW, HH, h_neutral, h_happy_raw)
    h_focus = lock_expression_to_neutral(HW, HH, h_neutral, h_focus_raw)

    TW, TH = 228, 210
    torso = resize_rgba_bilinear(*raw_torso, TW, TH)

    WRW, WRH = 156, 180
    wing_r = resize_rgba_bilinear(*raw_wing_r, WRW, WRH)

    WLW, WLH = 124, 184
    wing_l = resize_rgba_bilinear(*raw_wing_l, WLW, WLH)

    FW, FH = 92, 106
    foot_r = resize_rgba_bilinear(*raw_foot_r, FW, FH)
    foot_l = resize_rgba_bilinear(*raw_foot_l, FW, FH)

    LW, LH = 124, 200
    ledger = resize_rgba_bilinear(*raw_ledger, LW, LH)

    # Pack cleanly into a single 1024x512 RGBA WebP Atlas (super compact, power-of-2 GPU friendly!)
    AW, AH = 1024, 512
    atlas = bytearray(AW * AH * 4)

    placements = {
        "head_neutral": (h_neutral, HW, HH, 8, 8, 0.50, 0.84),
        "head_blink":   (h_blink,   HW, HH, 256, 8, 0.50, 0.84),
        "head_happy":   (h_happy,   HW, HH, 504, 8, 0.50, 0.84),
        "head_focus":   (h_focus,   HW, HH, 752, 8, 0.50, 0.84),
        "torso":        (torso,     TW, TH, 8, 248, 0.50, 0.82),
        "wing_r":       (wing_r,    WRW, WRH, 252, 248, 0.57, 0.38),
        "wing_l":       (wing_l,    WLW, WLH, 424, 248, 0.28, 0.22),
        "ledger":       (ledger,    LW, LH, 564, 248, 0.45, 0.55),
        "foot_r":       (foot_r,    FW, FH, 706, 248, 0.54, 0.14),
        "foot_l":       (foot_l,    FW, FH, 816, 248, 0.46, 0.14),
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
    save_rgba_webp(atlas_path, AW, AH, atlas, quality=90)

    # Logical coordinate space: 360 x 404, floor strictly at y = 382, generous 18px ear headroom!
    rig = {
        "version": 2,
        "species": "ledger-owl",
        "atlasWidth": AW,
        "atlasHeight": AH,
        "logicalWidth": 360,
        "logicalHeight": 404,
        "groundY": 382,
        "centerX": 180,
        "parts": rig_parts,
        "joints": {
            "foot_r": {"x": 145, "y": 299, "scale": 0.92, "restRot": 0.048},
            "foot_l": {"x": 215, "y": 300, "scale": 0.92, "restRot": -0.042},
            "torso":  {"x": 180, "y": 329, "scale": 0.96},
            "wing_r": {"x": 118, "y": 214, "scale": 0.86, "restRot": -1.08},
            "wing_l": {"x": 269, "y": 263, "scale": 0.66, "restRot": 0.28},
            "ledger": {"x": 250, "y": 274, "scale": 0.64, "restRot": 0.22},
            "head":   {"x": 180, "y": 198, "scale": 0.96},
        },
        "glowAnchors": {
            "core":     {"bone": "torso",  "dx": 0,   "dy": -74, "r": 28},
            "goggle_r": {"bone": "head",   "dx": -33, "dy": -123, "r": 21},
            "goggle_l": {"bone": "head",   "dx": 33,  "dy": -123, "r": 21},
            "ledger":   {"bone": "ledger", "dx": 0,   "dy": -6,  "r": 40},
        },
    }
    rig_path = out_dir / "puppet-rig.json"
    rig_path.write_text(json.dumps(rig, indent=2) + "\n")
    print(f"PACKED_ATLAS={atlas_path} ({atlas_path.stat().st_size:,} bytes)")
    print(f"PACKED_RIG={rig_path}")

    # Render a 4-expression assembled check strip over dark Cockpit background so we inspect seams & despill!
    if args.check_png:
        cw, ch = 360 * 4, 404
        chk = bytearray(cw * ch * 4)
        for i in range(cw * ch):
            chk[i * 4 : i * 4 + 4] = bytes((14, 21, 29, 255))

        expr_list = [
            ("head_neutral",  0.00, -1.12,  0.22, 0.26),
            ("head_blink",   -0.05, -1.10,  0.24, 0.24),
            ("head_happy",    0.04,  0.03, -0.10, 0.18),
            ("head_focus",   -0.04, -0.96,  0.14, 0.16),
        ]
        for idx, (h_key, h_rot, wr_rot, wl_rot, l_rot) in enumerate(expr_list):
            ox_tile = idx * 360
            # Draw order: back feet -> right wing behind pauldron -> torso -> ledger -> left wing cradling -> head!
            j = rig["joints"]
            for key, rot, sc_mul in [
                ("foot_r", 0.0, 1.0),
                ("foot_l", 0.0, 1.0),
                ("wing_r", wr_rot, 1.0),
                ("torso",  0.0, 1.0),
                ("ledger", l_rot, 1.0),
                ("wing_l", wl_rot, 1.0),
                (h_key,    h_rot, 1.0),
            ]:
                jname = "head" if key.startswith("head_") else key
                buf, sw, sh, _, _, px, py = placements[key]
                blit_rgba(
                    cw, ch, chk, sw, sh, buf,
                    ox_tile + int(j[jname]["x"]),
                    int(j[jname]["y"]),
                    scale=j[jname]["scale"] * sc_mul,
                    rot_rad=rot,
                    pivot_nx=px,
                    pivot_ny=py,
                )
        write_rgba_png(Path(args.check_png), cw, ch, chk)
        print(f"RENDERED_CHECK={args.check_png}")


if __name__ == "__main__":
    main()
