#!/usr/bin/env python3
"""
Deterministically pack Dual-Stance Animal-Instinct locomotion cutouts into
`public/pets/ledger-owl/{puppet-atlas.webp,puppet-rig.json}` (v3: symmetrical
flight wings `wing_r_flight`, `wing_l_flight`) and
`public/pets/xunxun/{puppet-atlas.webp,puppet-rig.json}` (v4: 4-legged bounding
gallop cutouts `run_torso`, `run_fore`, `run_hind`), reusing the native painterly
head, ear, collar, and feather textures for 100% visual consistency.

Supports both `Pillow` (`python3`) and `Blender` (`blender -b --factory-startup -P ...`).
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


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = argv[1:]
    parser = argparse.ArgumentParser()
    parser.add_argument("--owl-src-atlas", required=True)
    parser.add_argument("--owl-src-rig", required=True)
    parser.add_argument("--owl-out-atlas", required=True)
    parser.add_argument("--owl-out-rig", required=True)
    parser.add_argument("--xun-src-atlas", required=True)
    parser.add_argument("--xun-src-rig", required=True)
    parser.add_argument("--xun-out-atlas", required=True)
    parser.add_argument("--xun-out-rig", required=True)
    parser.add_argument("--quality", type=int, default=94)
    return parser.parse_args(argv)


def clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def load_rgba(path: Path) -> tuple[int, int, bytearray]:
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
    raise RuntimeError("Either Blender `bpy` or `Pillow` is required.")


def save_rgba_webp(path: Path, w: int, h: int, rgba: bytearray, quality: int = 94) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if bpy is not None:
        img = bpy.data.images.new(name="packed_atlas_tmp", width=w, height=h, alpha=True, float_buffer=False)
        pixels = [0.0] * (w * h * 4)
        inv255 = 1.0 / 255.0
        stride = w * 4
        for y in range(h):
            sy = h - 1 - y
            src_off = sy * stride
            dst_off = y * stride
            for i in range(stride):
                pixels[dst_off + i] = rgba[src_off + i] * inv255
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
        pil_img = Image.frombytes("RGBA", (w, h), bytes(rgba))
        pil_img.save(path, format="WEBP", quality=quality, method=6)
        return
    raise RuntimeError("Either Blender `bpy` or `Pillow` is required.")


def sample_bilinear(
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


def clear_rect(aw: int, ah: int, buf: bytearray, x0: int, y0: int, w: int, h: int) -> None:
    x_end = min(aw, max(0, x0 + w))
    y_end = min(ah, max(0, y0 + h))
    for y in range(max(0, y0), y_end):
        row = y * aw
        for x in range(max(0, x0), x_end):
            o = (row + x) * 4
            buf[o : o + 4] = b"\x00\x00\x00\x00"


def blit_affine_subpatch(
    dst_w: int,
    dst_h: int,
    dst_rgba: bytearray,
    src_aw: int,
    src_ah: int,
    src_rgba: bytearray,
    src_rect: tuple[int, int, int, int],
    src_pivot: tuple[float, float],
    dst_center: tuple[float, float],
    rot_rad: float,
    sx: float,
    sy: float,
    mask_fn=None,
) -> None:
    rx, ry, rw, rh = src_rect
    spx, spy = src_pivot
    dcx, dcy = dst_center
    cos_r = math.cos(-rot_rad)
    sin_r = math.sin(-rot_rad)
    inv_sx = 1.0 / sx
    inv_sy = 1.0 / sy

    for py in range(dst_h):
        dy = py - dcy
        for px in range(dst_w):
            dx = px - dcx
            ux = (dx * cos_r - dy * sin_r) * inv_sx
            uy = (dx * sin_r + dy * cos_r) * inv_sy
            lx = ux + spx
            ly = uy + spy
            if lx < -0.5 or lx >= rw - 0.5 or ly < -0.5 or ly >= rh - 0.5:
                continue
            weight = 1.0 if mask_fn is None else clamp01(float(mask_fn(lx, ly)))
            if weight <= 0.004:
                continue
            sr, sg, sb, sa = sample_bilinear(src_aw, src_ah, src_rgba, rx, ry, rw, rh, lx, ly)
            sa *= weight
            if sa <= 0.006:
                continue
            do = (py * dst_w + px) * 4
            da = dst_rgba[do + 3] / 255.0
            out_a = sa + da * (1.0 - sa)
            if out_a > 1e-4:
                inv_out = 1.0 / out_a
                dst_rgba[do] = int(clamp01(((sr * sa + dst_rgba[do] * da * (1.0 - sa)) * inv_out) / 255.0) * 255.0)
                dst_rgba[do + 1] = int(clamp01(((sg * sa + dst_rgba[do + 1] * da * (1.0 - sa)) * inv_out) / 255.0) * 255.0)
                dst_rgba[do + 2] = int(clamp01(((sb * sa + dst_rgba[do + 2] * da * (1.0 - sa)) * inv_out) / 255.0) * 255.0)
                dst_rgba[do + 3] = int(clamp01(out_a) * 255.0)


def copy_patch_into_atlas(
    aw: int,
    ah: int,
    atlas: bytearray,
    dx0: int,
    dy0: int,
    pw: int,
    ph: int,
    patch: bytearray,
) -> None:
    clear_rect(aw, ah, atlas, dx0 - 2, dy0 - 2, pw + 4, ph + 4)
    for y in range(ph):
        if dy0 + y < 0 or dy0 + y >= ah:
            continue
        src_o = y * pw * 4
        dst_o = ((dy0 + y) * aw + dx0) * 4
        atlas[dst_o : dst_o + pw * 4] = patch[src_o : src_o + pw * 4]


def pack_ledger_owl(src_atlas: Path, src_rig: Path, out_atlas: Path, out_rig: Path, quality: int) -> None:
    aw, ah, src = load_rgba(src_atlas)
    out = bytearray(src)
    rig = json.loads(src_rig.read_text("utf-8"))

    # Crop wing_r (252, 248, 156, 180), flip horizontally, bilinear-resample to 125x144 at (712, 360)
    rx, ry, rw, rh = 252, 248, 156, 180
    dw, dh = 125, 144
    wing_l_patch = bytearray(dw * dh * 4)
    for py in range(dh):
        ly = (py + 0.5) * (rh / float(dh)) - 0.5
        for px in range(dw):
            mirrored_px = dw - 1 - px
            lx = (mirrored_px + 0.5) * (rw / float(dw)) - 0.5
            sr, sg, sb, sa = sample_bilinear(aw, ah, src, rx, ry, rw, rh, lx, ly)
            if sa <= 0.005:
                continue
            o = (py * dw + px) * 4
            wing_l_patch[o] = int(clamp01(sr / 255.0) * 255.0 + 0.5)
            wing_l_patch[o + 1] = int(clamp01(sg / 255.0) * 255.0 + 0.5)
            wing_l_patch[o + 2] = int(clamp01(sb / 255.0) * 255.0 + 0.5)
            wing_l_patch[o + 3] = int(clamp01(sa) * 255.0 + 0.5)

    copy_patch_into_atlas(aw, ah, out, 712, 360, dw, dh, wing_l_patch)
    save_rgba_webp(out_atlas, aw, ah, out, quality=quality)

    rig["version"] = 3
    rig["parts"]["wing_r_flight"] = {
        "x": 252,
        "y": 248,
        "w": 156,
        "h": 180,
        "pivotX": 0.22,
        "pivotY": 0.18,
    }
    rig["parts"]["wing_l_flight"] = {
        "x": 712,
        "y": 360,
        "w": 125,
        "h": 144,
        "pivotX": 0.78,
        "pivotY": 0.18,
    }
    rig["joints"]["wing_r_flight"] = {
        "x": 114,
        "y": 218,
        "scale": 0.88,
        "restRot": 2.26,
    }
    rig["joints"]["wing_l_flight"] = {
        "x": 246,
        "y": 218,
        "scale": 1.1,
        "restRot": -2.26,
    }
    out_rig.write_text(json.dumps(rig, indent=2) + "\n", "utf-8")


def pack_xunxun(src_atlas: Path, src_rig: Path, out_atlas: Path, out_rig: Path, quality: int) -> None:
    aw, ah, src = load_rgba(src_atlas)
    out = bytearray(src)
    rig = json.loads(src_rig.read_text("utf-8"))

    clear_rect(aw, ah, out, 672, 198, aw - 672, ah - 198)

    torso_rect = (8, 204, 136, 190)
    arm_l_rect = (416, 204, 68, 122)
    foot_l_rect = (594, 204, 62, 74)

    # 1. run_torso (680, 204, 204, 117): horizontal bounding body + sage-olive bandana collar
    rt_w, rt_h = 204, 117
    run_torso = bytearray(rt_w * rt_h * 4)
    blit_affine_subpatch(
        rt_w, rt_h, run_torso, aw, ah, src,
        src_rect=torso_rect,
        src_pivot=(68.0, 126.0),
        dst_center=(110.0, 61.0),
        rot_rad=-1.42,
        sx=0.86,
        sy=1.18,
        mask_fn=lambda _lx, ly: clamp01((ly - 42.0) / 18.0),
    )
    blit_affine_subpatch(
        rt_w, rt_h, run_torso, aw, ah, src,
        src_rect=torso_rect,
        src_pivot=(66.0, 46.0),
        dst_center=(56.0, 48.0),
        rot_rad=-0.34,
        sx=0.84,
        sy=0.84,
        mask_fn=lambda _lx, ly: clamp01((96.0 - ly) / 20.0),
    )
    copy_patch_into_atlas(aw, ah, out, 680, 204, rt_w, rt_h, run_torso)

    # 2. run_fore (680, 348, 104, 102): forward-reaching foreleg from native arm_l
    rf_w, rf_h = 104, 102
    run_fore = bytearray(rf_w * rf_h * 4)
    blit_affine_subpatch(
        rf_w, rf_h, run_fore, aw, ah, src,
        src_rect=arm_l_rect,
        src_pivot=(34.0, 61.0),
        dst_center=(60.0, 54.0),
        rot_rad=0.42,
        sx=0.88,
        sy=0.84,
    )
    copy_patch_into_atlas(aw, ah, out, 680, 348, rf_w, rf_h, run_fore)

    # 3. run_hind (804, 348, 128, 111): muscular haunch + kicking hind paw
    rh_w, rh_h = 128, 111
    run_hind = bytearray(rh_w * rh_h * 4)
    blit_affine_subpatch(
        rh_w, rh_h, run_hind, aw, ah, src,
        src_rect=foot_l_rect,
        src_pivot=(32.0, 38.0),
        dst_center=(56.0, 82.0),
        rot_rad=0.78,
        sx=0.90,
        sy=1.16,
    )
    blit_affine_subpatch(
        rh_w, rh_h, run_hind, aw, ah, src,
        src_rect=torso_rect,
        src_pivot=(98.0, 142.0),
        dst_center=(56.0, 48.0),
        rot_rad=-0.26,
        sx=0.92,
        sy=0.88,
        mask_fn=lambda lx, ly: clamp01((lx - 34.0) / 18.0) * clamp01((ly - 70.0) / 18.0),
    )
    copy_patch_into_atlas(aw, ah, out, 804, 348, rh_w, rh_h, run_hind)
    save_rgba_webp(out_atlas, aw, ah, out, quality=quality)

    rig["version"] = 4
    rig["parts"]["run_torso"] = {
        "x": 680,
        "y": 204,
        "w": 204,
        "h": 117,
        "pivotX": 0.48,
        "pivotY": 0.56,
    }
    rig["parts"]["run_fore"] = {
        "x": 680,
        "y": 348,
        "w": 104,
        "h": 102,
        "pivotX": 0.76,
        "pivotY": 0.24,
    }
    rig["parts"]["run_hind"] = {
        "x": 804,
        "y": 348,
        "w": 128,
        "h": 111,
        "pivotX": 0.28,
        "pivotY": 0.30,
    }
    rig["joints"]["run_torso"] = {
        "x": 192,
        "y": 378,
        "scale": 0.85,
        "restRot": 0.0,
    }
    rig["joints"]["run_fore_l"] = {
        "dx": -52,
        "dy": 22,
        "scale": 0.79,
        "restRot": 0.0,
    }
    rig["joints"]["run_fore_r"] = {
        "dx": -62,
        "dy": 18,
        "scale": 0.73,
        "restRot": 0.0,
    }
    rig["joints"]["run_hind_l"] = {
        "dx": 48,
        "dy": 10,
        "scale": 0.81,
        "restRot": 0.0,
    }
    rig["joints"]["run_hind_r"] = {
        "dx": 36,
        "dy": 8,
        "scale": 0.75,
        "restRot": 0.0,
    }
    out_rig.write_text(json.dumps(rig, indent=2) + "\n", "utf-8")


def main() -> None:
    args = parse_args()
    pack_ledger_owl(
        Path(args.owl_src_atlas),
        Path(args.owl_src_rig),
        Path(args.owl_out_atlas),
        Path(args.owl_out_rig),
        args.quality,
    )
    pack_xunxun(
        Path(args.xun_src_atlas),
        Path(args.xun_src_rig),
        Path(args.xun_out_atlas),
        Path(args.xun_out_rig),
        args.quality,
    )
    print("PACKED_DUAL_STANCE_PUPPETS_OK")


if __name__ == "__main__":
    main()
