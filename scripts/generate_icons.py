#!/usr/bin/env python3
"""Deterministic 4x-supersampled Figma-style flat geometric icon generator.

Generates:
  - app/assets/icon-512.png (512x512 RGBA, rounded squircle background + mark)
  - Android adaptive ic_launcher_foreground.png (transparent, mark inside 66/108 safe zone):
      mipmap-mdpi    108x108
      mipmap-hdpi    162x162
      mipmap-xhdpi   216x216
      mipmap-xxhdpi  324x324
      mipmap-xxxhdpi 432x432
  - Android legacy ic_launcher.png (rounded-square) & ic_launcher_round.png (circle):
      mipmap-mdpi     48x48
      mipmap-hdpi     72x72
      mipmap-xhdpi    96x96
      mipmap-xxhdpi  144x144
      mipmap-xxxhdpi 192x192
"""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "app" / "assets"
RES_DIR = ROOT / "app" / "android" / "app" / "src" / "main" / "res"

# Exact palette (matches app cozy flat matte theme 1:1)
COLOR_BG = "#16181f"
COLOR_SPOKE = "#272e3c"
COLOR_RIM = "#343c4d"
COLOR_GRIP = "#454f64"
COLOR_CORAL = "#ff758f"
COLOR_CREAM = "#f8f6f2"
COLOR_MINT = "#52e3a8"

# Canonical 512x512 artboard geometry (matches app/assets/icon.svg 1:1)
ARTBOARD = 512.0
CX = 256.0
CY = 256.0
SQUIRCLE_RADIUS = 112.0  # ~21.9% corner radius

RIM_RADIUS = 148.0
RIM_WIDTH = 48.0

GRIP_WIDTH = 54.0
GRIP_HALF_ANGLE_DEG = 17.0

SPOKE_WIDTH = 40.0
SPOKE_DROP_DEG = 11.0  # subtle GT-wheel downward sweep from true center

CORAL_W = 24.0
CORAL_H = 54.0
CORAL_RX = 12.0

HUB_RADIUS = 54.0
MINT_W = 38.0
MINT_H = 16.0
MINT_RX = 8.0

# Adaptive safe zone: Android guarantees 66dp circle inside 108dp canvas (61.11% = 264px on 432px),
# inside a 72dp visible viewport (288px on 432px). Scale the mark's max bounding diameter (350px
# on 512 artboard) to 228px on 432px (52.8% of canvas, 79.2% of the 72dp viewport) for balanced
# breathing room across circle, squircle, rounded-square, and teardrop masks (even under parallax).
ADAPTIVE_MARK_DIAMETER_RATIO = 228.0 / 432.0
MARK_RAW_DIAMETER = 2.0 * (RIM_RADIUS + GRIP_WIDTH / 2.0)  # 350.0px (also matches coral top: 2*(256-81)=350)

ADAPTIVE_DENSITIES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}

LEGACY_DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def hex_to_rgba(hex_color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


def draw_circle(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, fill: tuple[int, int, int, int]) -> None:
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=fill)


def draw_capsule(
    draw: ImageDraw.ImageDraw,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    width: float,
    fill: tuple[int, int, int, int],
) -> None:
    """Draw a mathematically exact thick line segment with circular rounded caps."""
    r = width / 2.0
    dx = x2 - x1
    dy = y2 - y1
    length = math.hypot(dx, dy)
    if length > 0.0:
        nx = -dy / length * r
        ny = dx / length * r
        poly = [
            (x1 + nx, y1 + ny),
            (x2 + nx, y2 + ny),
            (x2 - nx, y2 - ny),
            (x1 - nx, y1 - ny),
        ]
        draw.polygon(poly, fill=fill)
    draw_circle(draw, x1, y1, r, fill)
    draw_circle(draw, x2, y2, r, fill)


def draw_ring(
    canvas: Image.Image,
    cx: float,
    cy: float,
    center_r: float,
    width: float,
    fill: tuple[int, int, int, int],
) -> None:
    """Draw a crisp annulus using an exact outer-minus-inner alpha mask."""
    outer_r = center_r + width / 2.0
    inner_r = center_r - width / 2.0
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    draw_circle(d, cx, cy, outer_r, fill)
    draw_circle(d, cx, cy, inner_r, (0, 0, 0, 0))
    canvas.alpha_composite(layer)


def draw_arc_capsule(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    center_r: float,
    width: float,
    start_deg: float,
    end_deg: float,
    fill: tuple[int, int, int, int],
    steps: int = 180,
) -> None:
    """Draw a thick circular arc with exact circular end caps (0 deg = +X / 3 o'clock)."""
    half_w = width / 2.0
    outer_r = center_r + half_w
    inner_r = center_r - half_w

    outer_pts = []
    inner_pts = []
    for i in range(steps + 1):
        t = i / steps
        ang = math.radians(start_deg + (end_deg - start_deg) * t)
        ca = math.cos(ang)
        sa = math.sin(ang)
        outer_pts.append((cx + outer_r * ca, cy + outer_r * sa))
        inner_pts.append((cx + inner_r * ca, cy + inner_r * sa))

    draw.polygon(outer_pts + list(reversed(inner_pts)), fill=fill)

    for deg in (start_deg, end_deg):
        ang = math.radians(deg)
        ex = cx + center_r * math.cos(ang)
        ey = cy + center_r * math.sin(ang)
        draw_circle(draw, ex, ey, half_w, fill)


def render_steering_wheel(canvas: Image.Image, center_x: float, center_y: float, scale: float) -> None:
    """Composite the flat geometric steering wheel mark onto an RGBA canvas."""
    draw = ImageDraw.Draw(canvas)

    s = scale
    rim_r = RIM_RADIUS * s
    rim_w = RIM_WIDTH * s
    grip_w = GRIP_WIDTH * s
    spoke_w = SPOKE_WIDTH * s

    # 1. 3-spoke core (#272e3c) — behind outer rim & hub
    spoke_color = hex_to_rgba(COLOR_SPOKE)
    for angle_deg in (SPOKE_DROP_DEG, 180.0 - SPOKE_DROP_DEG, 90.0):
        ang = math.radians(angle_deg)
        tx = center_x + rim_r * math.cos(ang)
        ty = center_y + rim_r * math.sin(ang)
        draw_capsule(draw, center_x, center_y, tx, ty, spoke_w, spoke_color)

    # 2. Outer chunky matte slate rim (#343c4d)
    draw_ring(canvas, center_x, center_y, rim_r, rim_w, hex_to_rgba(COLOR_RIM))

    # 3. Side thumb grip caps (#454f64) around 9 and 3 o'clock
    draw = ImageDraw.Draw(canvas)
    grip_color = hex_to_rgba(COLOR_GRIP)
    draw_arc_capsule(
        draw,
        center_x,
        center_y,
        rim_r,
        grip_w,
        180.0 - GRIP_HALF_ANGLE_DEG,
        180.0 + GRIP_HALF_ANGLE_DEG,
        grip_color,
    )
    draw_arc_capsule(
        draw,
        center_x,
        center_y,
        rim_r,
        grip_w,
        -GRIP_HALF_ANGLE_DEG,
        GRIP_HALF_ANGLE_DEG,
        grip_color,
    )

    # 4. Signature coral 12-o'clock centering pill (#ff758f)
    cw = CORAL_W * s
    ch = CORAL_H * s
    crx = CORAL_RX * s
    coral_cy = center_y - rim_r
    draw.rounded_rectangle(
        (center_x - cw / 2.0, coral_cy - ch / 2.0, center_x + cw / 2.0, coral_cy + ch / 2.0),
        radius=crx,
        fill=hex_to_rgba(COLOR_CORAL),
    )

    # 5. Plump cream center hub (#f8f6f2)
    draw_circle(draw, center_x, center_y, HUB_RADIUS * s, hex_to_rgba(COLOR_CREAM))

    # 6. Crisp mint dash accent pill (#52e3a8)
    mw = MINT_W * s
    mh = MINT_H * s
    mrx = MINT_RX * s
    draw.rounded_rectangle(
        (center_x - mw / 2.0, center_y - mh / 2.0, center_x + mw / 2.0, center_y + mh / 2.0),
        radius=mrx,
        fill=hex_to_rgba(COLOR_MINT),
    )


def render_master(size: int, shape: str = "squircle", supersample: int = 4) -> Image.Image:
    """Render full icon (solid #16181f background + crisp flat wheel mark)."""
    hi = size * supersample
    scale = hi / ARTBOARD
    canvas = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    bg_color = hex_to_rgba(COLOR_BG)
    if shape == "squircle":
        draw.rounded_rectangle((0, 0, hi, hi), radius=SQUIRCLE_RADIUS * scale, fill=bg_color)
    elif shape == "circle":
        draw.ellipse((0, 0, hi, hi), fill=bg_color)
    else:
        raise ValueError(f"Unsupported shape: {shape}")

    render_steering_wheel(canvas, CX * scale, CY * scale, scale)
    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def render_adaptive_foreground(size: int, supersample: int = 4) -> Image.Image:
    """Render transparent adaptive foreground with wheel safely inside Android 66/108 zone."""
    hi = size * supersample
    target_diameter = hi * ADAPTIVE_MARK_DIAMETER_RATIO
    scale = target_diameter / MARK_RAW_DIAMETER
    canvas = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    render_steering_wheel(canvas, hi / 2.0, hi / 2.0, scale)
    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    generated: list[tuple[Path, tuple[int, int], str]] = []

    # 1. Master 512x512 icon
    master_path = ASSETS_DIR / "icon-512.png"
    master_img = render_master(512, shape="squircle", supersample=4)
    master_img.save(master_path, "PNG", optimize=True)
    generated.append((master_path, master_img.size, master_img.mode))

    # 2. Android adaptive foreground icons (transparent, safe-zone scaled)
    for folder, px in ADAPTIVE_DENSITIES.items():
        out_dir = RES_DIR / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        out_path = out_dir / "ic_launcher_foreground.png"
        img = render_adaptive_foreground(px, supersample=4)
        img.save(out_path, "PNG", optimize=True)
        generated.append((out_path, img.size, img.mode))

    # 3. Android legacy rounded-square & round icons
    for folder, px in LEGACY_DENSITIES.items():
        out_dir = RES_DIR / folder
        out_dir.mkdir(parents=True, exist_ok=True)

        sq_path = out_dir / "ic_launcher.png"
        sq_img = render_master(px, shape="squircle", supersample=4)
        sq_img.save(sq_path, "PNG", optimize=True)
        generated.append((sq_path, sq_img.size, sq_img.mode))

        rd_path = out_dir / "ic_launcher_round.png"
        rd_img = render_master(px, shape="circle", supersample=4)
        rd_img.save(rd_path, "PNG", optimize=True)
        generated.append((rd_path, rd_img.size, rd_img.mode))

    print(f"Generated {len(generated)} icon PNGs:")
    for path, size, mode in generated:
        rel = path.relative_to(ROOT)
        print(f"  {rel}: {size[0]}x{size[1]} {mode}")


if __name__ == "__main__":
    main()
