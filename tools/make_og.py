#!/usr/bin/env python3
"""Draw the 1200x630 Open Graph preview card for BoatLive (public/icons/og-card.png). Needs Pillow."""
import math
import pathlib
from PIL import Image, ImageDraw, ImageFont

OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "icons" / "og-card.png"

S = 2  # 2x supersampling for crisp text and anti-aliased ship shapes
W, H = 1200 * S, 630 * S

FONT_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
FONT_MONO = "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf"


def draw_hull(draw, cx, cy, length, beam, heading_deg, fill, outline="#141A22"):
    """Draw a pointed ship hull at (cx, cy) rotated to heading_deg (0 = North)."""
    hl = length / 2
    hb = beam / 2
    bow = min(length * 0.34, beam * 1.5)
    pts_local = [
        (0, -hl),
        (hb, -hl + bow),
        (hb, hl - beam * 0.15),
        (hb * 0.72, hl),
        (-hb * 0.72, hl),
        (-hb, hl - beam * 0.15),
        (-hb, -hl + bow),
    ]
    rad = math.radians(heading_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    pts = [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts_local]
    draw.polygon(pts, fill=fill, outline=outline, width=int(2.2 * S))


def draw_dashed_path(draw, pts, color, width, dash=14, gap=10):
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        dx, dy = x2 - x1, y2 - y1
        dist = math.hypot(dx, dy)
        if dist == 0:
            continue
        ux, uy = dx / dist, dy / dist
        pos = 0.0
        while pos < dist:
            end = min(dist, pos + dash * S)
            draw.line(
                [(x1 + ux * pos, y1 + uy * pos), (x1 + ux * end, y1 + uy * end)],
                fill=color,
                width=int(width * S),
            )
            pos += (dash + gap) * S


def main():
    im = Image.new("RGBA", (W, H), "#151C25")
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)

    # Soft radial ocean depth glow on the right side (properly alpha-composited)
    cx, cy = int(930 * S), int(300 * S)
    for r, col in [
        (540, (15, 110, 140, 22)),
        (400, (15, 110, 140, 28)),
        (260, (31, 111, 235, 32)),
        (140, (76, 141, 255, 24)),
    ]:
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(layer).ellipse([cx - r * S, cy - r * S, cx + r * S, cy + r * S], fill=col)
        im = Image.alpha_composite(im, layer)

    # Subtle nautical chart lat/lon grid lines
    grid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    grid_col = (148, 163, 184, 24)
    for x in range(100 * S, W, 120 * S):
        gd.line([(x, 0), (x, H)], fill=grid_col, width=S)
    for y in range(70 * S, H, 100 * S):
        gd.line([(0, y), (W, y)], fill=grid_col, width=S)
    im = Image.alpha_composite(im, grid)

    d = ImageDraw.Draw(im)

    # Stylized English Channel coastlines on the right side
    land_fill = "#28303C"
    land_edge = "#465265"
    england = [
        (680 * S, 0), (1120 * S, 0), (1090 * S, 55 * S), (995 * S, 115 * S),
        (920 * S, 148 * S), (845 * S, 158 * S), (780 * S, 138 * S), (710 * S, 168 * S),
        (655 * S, 120 * S), (635 * S, 45 * S),
    ]
    france = [
        (1200 * S, 245 * S), (1200 * S, 630 * S), (705 * S, 630 * S), (775 * S, 545 * S),
        (845 * S, 475 * S), (900 * S, 415 * S), (968 * S, 392 * S), (1040 * S, 315 * S),
        (1125 * S, 265 * S),
    ]
    d.polygon(england, fill=land_fill, outline=land_edge, width=2 * S)
    d.polygon(france, fill=land_fill, outline=land_edge, width=2 * S)

    # Dashed shipping lanes & Dover-Calais ferry route
    lane_main = [(670 * S, 468 * S), (815 * S, 355 * S), (955 * S, 255 * S), (1145 * S, 155 * S)]
    lane_ferry = [(925 * S, 146 * S), (990 * S, 240 * S), (1042 * S, 316 * S)]
    draw_dashed_path(od, lane_main, (138, 180, 255, 95), 2.5, dash=12, gap=9)
    draw_dashed_path(od, lane_ferry, (76, 141, 255, 180), 3.0, dash=9, gap=7)

    # Highlight ring around featured ferry (alpha-composited)
    fx, fy = int(980 * S), int(228 * S)
    od.ellipse([fx - 34 * S, fy - 34 * S, fx + 34 * S, fy + 34 * S], fill=(76, 141, 255, 48), outline=(76, 141, 255, 150), width=2 * S)
    im = Image.alpha_composite(im, overlay)
    d = ImageDraw.Draw(im)

    # Port markers (Dover & Calais)
    for px, py in [(925 * S, 146 * S), (1042 * S, 316 * S)]:
        d.ellipse([px - 8 * S, py - 8 * S, px + 8 * S, py + 8 * S], fill="#151C25", outline="#E6EAF0", width=3 * S)

    # Live ships in authentic BoatLive category colours (kept cleanly in the right map area)
    ships = [
        (980, 228, 42, 16, 142, "#4C8DFF"),  # Passenger ferry (Dover-Calais)
        (954, 192, 34, 13, 322, "#4C8DFF"),  # Returning ferry
        (845, 330, 46, 17, 56, "#4CC266"),   # Cargo vessel
        (900, 290, 38, 14, 236, "#4CC266"),  # Westbound cargo
        (770, 392, 44, 16, 53, "#F0635A"),   # Tanker
        (1082, 188, 38, 14, 62, "#F0635A"),  # Tanker
        (820, 232, 28, 11, 95, "#F0A33A"),   # Fishing
        (922, 336, 26, 11, 18, "#2EC4CF"),   # Tug & service
        (1030, 146, 26, 10, 225, "#D27BE3"), # Leisure
        (1118, 116, 34, 13, 240, "#4CC266"), # North Sea cargo
    ]
    for sx, sy, sl, sb, hdg, col in ships:
        draw_hull(d, sx * S, sy * S, sl * S, sb * S, hdg, col)

    # Smooth left dark gradient scrim so text has crisp readability
    scrim = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scrim)
    for x in range(0, int(800 * S), 4):
        t = x / (800 * S)
        alpha = int(245 * max(0.0, 1 - t ** 1.6))
        sd.line([(x, 0), (x, H)], fill=(18, 24, 32, alpha), width=4)
    im = Image.alpha_composite(im, scrim)
    d = ImageDraw.Draw(im)

    # BoatLive app icon (matching public/icons/icon.svg)
    ix, iy, isz = 72 * S, 84 * S, 96 * S
    icon_im = Image.new("RGBA", (isz, isz), (0, 0, 0, 0))
    idraw = ImageDraw.Draw(icon_im)
    f = isz / 512
    idraw.rounded_rectangle([0, 0, isz - 1, isz - 1], radius=int(112 * f), fill="#0f6e8c")
    wave = [(x * f, (352 + 10 * math.sin(x / 512 * 4 * math.pi + math.pi)) * f) for x in range(0, 513, 8)]
    idraw.polygon(wave + [(512 * f, 512 * f), (0, 512 * f)], fill="#0b4d63")
    mask = Image.new("L", (isz, isz), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, isz - 1, isz - 1], radius=int(112 * f), fill=255)
    icon_im.putalpha(mask)
    idraw = ImageDraw.Draw(icon_im)
    idraw.polygon([(256 * f, 70 * f), (352 * f, 330 * f), (256 * f, 286 * f), (160 * f, 330 * f)], fill="#ffffff")
    idraw.ellipse([238 * f, 208 * f, 274 * f, 244 * f], fill="#0f6e8c")
    im.alpha_composite(icon_im, (ix, iy))

    # Brand & headline typography
    f_brand = ImageFont.truetype(FONT_BOLD, 74 * S)
    f_sub = ImageFont.truetype(FONT_BOLD, 34 * S)
    f_body = ImageFont.truetype(FONT_REG, 24 * S)
    f_pill = ImageFont.truetype(FONT_BOLD, 19 * S)
    f_url = ImageFont.truetype(FONT_MONO, 24 * S)

    d.text((192 * S, 92 * S), "BoatLive", font=f_brand, fill="#FFFFFF")
    d.text((72 * S, 218 * S), "Live Ship Tracker & AIS Map", font=f_sub, fill="#8AB4FF")
    d.text((72 * S, 276 * S), "Real-time ship positions worldwide, UK & Channel", font=f_body, fill="#CBD5E1")
    d.text((72 * S, 310 * S), "ferry departures, coastal webcams and sea depth.", font=f_body, fill="#CBD5E1")

    # Two balanced rows of feature pills
    pills = [
        ("Live AIS Worldwide", "#4CC266"),
        ("UK & Channel Ferries", "#4C8DFF"),
        ("Coastal Webcams", "#E5484D"),
        ("Sea Depth & Weather", "#2EC4CF"),
    ]
    px, py = 72 * S, 382 * S
    for i, (label, dot_col) in enumerate(pills):
        bbox = d.textbbox((0, 0), label, font=f_pill)
        tw = bbox[2] - bbox[0]
        pw = tw + 52 * S
        ph = 44 * S
        if i == 2:
            px = 72 * S
            py += 58 * S
        d.rounded_rectangle([px, py, px + pw, py + ph], radius=22 * S, fill="#222A35", outline="#384354", width=2 * S)
        d.ellipse([px + 16 * S, py + 15 * S, px + 30 * S, py + 29 * S], fill=dot_col)
        d.text((px + 38 * S, py + 10 * S), label, font=f_pill, fill="#E6EAF0")
        px += pw + 14 * S

    # Domain badge at bottom-left
    d.ellipse([72 * S, 540 * S, 86 * S, 554 * S], fill="#4CC266")
    d.text((98 * S, 533 * S), "boatlive.uk", font=f_url, fill="#FFFFFF")
    d.text((284 * S, 536 * S), "·  Free · No ads · No tracking", font=f_body, fill="#9AA4B1")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    im.convert("RGB").resize((1200, 630), Image.LANCZOS).save(OUT, optimize=True)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
