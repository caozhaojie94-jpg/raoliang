"""Brand assets: three icon variants, a comparison sheet, and the .ico used by the desktop build.

Usage: python scripts/gen-brand.py [a|b|c]
"""
from PIL import Image, ImageDraw, ImageFont
import math
import os
import sys

ROOT = os.path.join(os.path.dirname(__file__), "..")
PUBLIC = os.path.join(ROOT, "public")
BRAND = os.path.join(ROOT, "brand")
os.makedirs(BRAND, exist_ok=True)

S = 1024  # supersampled master
C1 = (10, 132, 255)
C2 = (94, 92, 230)
C3 = (191, 90, 242)
WHITE = (255, 255, 255)

FONT_DIR = r"C:\Windows\Fonts"
FONT_REG = os.path.join(FONT_DIR, "msyh.ttc")
FONT_BOLD = os.path.join(FONT_DIR, "msyhbd.ttc")


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient_at(t):
    if t < 0.62:
        return lerp(C1, C2, t / 0.62)
    return lerp(C2, C3, (t - 0.62) / 0.38)


def squircle_master(corner_ratio=0.235):
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * corner_ratio), fill=255)
    grad = Image.new("RGBA", (S, S))
    draw = ImageDraw.Draw(grad)
    for y in range(S):
        draw.line([(0, y), (S, y)], fill=gradient_at(y / (S - 1)))
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    img.paste(grad, (0, 0), mask)

    sheen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.ellipse([-S * 0.4, -S * 0.9, S * 1.25, S * 0.42], fill=(255, 255, 255, 24))
    img.alpha_composite(sheen)
    return img


def draw_bars(draw, heights, bar_ratio=0.064, gap_ratio=0.038, color=WHITE, alpha=245):
    bar_w = S * bar_ratio
    gap = S * gap_ratio
    total = len(heights) * bar_w + (len(heights) - 1) * gap
    x = (S - total) / 2
    cy = S / 2
    for h in heights:
        top = cy - S * h / 2
        bottom = cy + S * h / 2
        draw.rounded_rectangle([x, top, x + bar_w, bottom], radius=bar_w / 2, fill=color + (alpha,))
        x += bar_w + gap


def variant_a(simplified=False):
    img = squircle_master()
    draw = ImageDraw.Draw(img)
    if simplified:
        # Fewer, fatter bars survive a 16 px taskbar slot.
        draw_bars(draw, [0.42, 0.86, 0.52], bar_ratio=0.150, gap_ratio=0.115)
    else:
        draw_bars(draw, [0.20, 0.40, 0.62, 0.38, 0.22])
    return img


def variant_b(simplified=False):
    """Waveform inside a loop arrow."""
    img = squircle_master()
    draw = ImageDraw.Draw(img)
    r = S * 0.315
    cx = cy = S / 2
    width = int(S * (0.085 if simplified else 0.062))
    draw.arc([cx - r, cy - r, cx + r, cy + r], start=118, end=-52, fill=WHITE + (240,), width=width)
    if not simplified:
        ang = math.radians(-52)
        tip_x = cx + r * math.cos(ang)
        tip_y = cy + r * math.sin(ang)
        size = S * 0.105
        a1 = ang + math.radians(90)
        a2 = ang - math.radians(90)
        p1 = (tip_x + size * math.cos(a1), tip_y + size * math.sin(a1))
        p2 = (tip_x + size * math.cos(a2), tip_y + size * math.sin(a2))
        draw.polygon(
            [
                (tip_x + size * 0.55 * math.cos(ang + math.pi), tip_y + size * 0.55 * math.sin(ang + math.pi)),
                p1,
                p2,
            ],
            fill=WHITE + (240,),
        )
    if simplified:
        draw_bars(draw, [0.34, 0.54, 0.38], bar_ratio=0.11, gap_ratio=0.09)
    else:
        draw_bars(draw, [0.26, 0.44, 0.30], bar_ratio=0.062, gap_ratio=0.058)
    return img


def variant_c(simplified=False):
    """Speech bubble holding the waveform."""
    img = squircle_master()
    draw = ImageDraw.Draw(img)
    inset = S * 0.20
    radius = S * 0.20
    draw.rounded_rectangle(
        [inset, inset * 0.92, S - inset, S - inset * 1.28],
        radius=radius,
        fill=WHITE + (248,),
    )
    # tail
    tail = [(S * 0.34, S * 0.70), (S * 0.30, S * 0.85), (S * 0.46, S * 0.74)]
    draw.polygon(tail, fill=WHITE + (248,))
    # bars in gradient colours
    if simplified:
        bar_w, gap, heights, cy = S * 0.10, S * 0.07, [0.20, 0.34, 0.22], S * 0.46
    else:
        bar_w, gap, heights, cy = S * 0.058, S * 0.040, [0.16, 0.28, 0.36, 0.24], S * 0.46
    total = len(heights) * bar_w + (len(heights) - 1) * gap
    x = (S - total) / 2
    for i, h in enumerate(heights):
        top = cy - S * h / 2
        bottom = cy + S * h / 2
        color = gradient_at(0.15 + i * 0.18)
        draw.rounded_rectangle([x, top, x + bar_w, bottom], radius=bar_w / 2, fill=color + (255,))
        x += bar_w + gap
    return img


VARIANTS = {
    "a": ("A · 波形", "纯波形，最耐看，16px 也能认出来", variant_a),
    "b": ("B · 循环箭头", "波形外面加一圈循环箭头，直接表达「循环播放」", variant_b),
    "c": ("C · 气泡", "白色气泡包住声波，强调「文字变成声音」", variant_c),
}


def resized(img, size):
    return img.resize((size, size), Image.LANCZOS)


def maskable(img, padding=0.12):
    inner = int(S * (1 - 2 * padding))
    small = img.resize((inner, inner), Image.LANCZOS)
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    off = (S - inner) // 2
    canvas.paste(small, (off, off), small)
    return canvas


def tray_icon(dark=False):
    """Small monochrome glyph for the notification area."""
    size = 256
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    color = (28, 28, 30, 255) if dark else (255, 255, 255, 255)
    heights = [0.34, 0.62, 0.92, 0.58, 0.36]
    bar_w = size * 0.11
    gap = size * 0.065
    total = len(heights) * bar_w + (len(heights) - 1) * gap
    x = (size - total) / 2
    for h in heights:
        top = (size - size * h) / 2
        draw.rounded_rectangle([x, top, x + bar_w, top + size * h], radius=bar_w / 2, fill=color)
        x += bar_w + gap
    return img


def export_set(img, folder, small_img=None):
    os.makedirs(folder, exist_ok=True)
    frames = []
    for size in (16, 24, 32, 48, 64, 128, 256, 512, 1024):
        source = small_img if (small_img is not None and size <= 32) else img
        frame = resized(source, size)
        frame.save(os.path.join(folder, f"icon-{size}.png"))
        if size <= 256:
            frames.append(frame)
    resized(maskable(img), 512).save(os.path.join(folder, "icon-maskable-512.png"))
    ico = os.path.join(folder, "app.ico")
    try:
        frames[-1].save(ico, format="ICO", sizes=[f.size for f in frames], append_images=frames[:-1])
    except Exception as error:  # noqa: BLE001 - fall back to a single-source ico
        print("ico append failed, fallback:", error)
        img.save(ico, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


def font(path, size):
    return ImageFont.truetype(path, size)


def draw_sheet(chosen="a"):
    W, H = 1640, 1280
    sheet = Image.new("RGB", (W, H), (242, 242, 247))
    d = ImageDraw.Draw(sheet)

    d.text((80, 62), "图标与名称方案", font=font(FONT_BOLD, 46), fill=(28, 28, 30))
    d.text((80, 128), "三种图标定调 · 四个名字候选 · 选定后我一次性替换全部尺寸（含 .ico / 托盘 / 安装包）",
           font=font(FONT_REG, 20), fill=(110, 110, 115))

    # --- variant cards ---
    card_w, card_h = 460, 400
    gap = 40
    x0 = 80
    y0 = 190
    for idx, (key, (title, desc, fn)) in enumerate(VARIANTS.items()):
        x = x0 + idx * (card_w + gap)
        d.rounded_rectangle([x, y0, x + card_w, y0 + card_h], radius=28, fill=(255, 255, 255))
        img = fn()
        big = resized(img, 200)
        sheet.paste(big, (x + 130, y0 + 34), big)

        d.text((x + 32, y0 + 250), title, font=font(FONT_BOLD, 26), fill=(28, 28, 30))
        d.text((x + 32, y0 + 286), desc, font=font(FONT_REG, 17), fill=(110, 110, 115))

        # small sizes row
        sx = x + 32
        for size in (64, 32, 16):
            small = resized(fn(True) if size <= 32 else img, size)
            sheet.paste(small, (sx, y0 + 326), small)
            sx += size + 26

        # dark strip
        strip_x = x + 210
        d.rounded_rectangle([strip_x, y0 + 318, strip_x + 218, y0 + 386], radius=14, fill=(28, 28, 30))
        for i, size in enumerate((48, 24)):
            small = resized(fn(True) if size <= 32 else img, size)
            sheet.paste(small, (strip_x + 18 + i * 70, y0 + 318 + (68 - size) // 2), small)

        if key == chosen:
            d.rounded_rectangle([x + card_w - 92, y0 + 22, x + card_w - 24, y0 + 58], radius=18, fill=(10, 132, 255))
            d.text((x + card_w - 78, y0 + 28), "当前", font=font(FONT_BOLD, 18), fill=(255, 255, 255))

    # --- name lockups ---
    d.text((80, 640), "名称方案", font=font(FONT_BOLD, 34), fill=(28, 28, 30))
    d.text((300, 650), "（图标不含文字，名字可以随时换）", font=font(FONT_REG, 18), fill=(142, 142, 147))

    names = [
        ("绕梁", "Rào Liáng", "「余音绕梁」——声音循环、绕耳不散，最贴合循环播放的气质", (10, 132, 255)),
        ("声页", "Voice Page", "文字的一页变成声音，偏产品化、直白好懂", (94, 92, 230)),
        ("晓听", "Xiǎo Tīng", "「晓」取自默认音色晓晓，像清晨听书，偏温和", (191, 90, 242)),
        ("听文", "Ting Wen", "完全功能向，一眼知道是干什么的", (52, 199, 89)),
    ]
    y = 700
    for name, roman, desc, accent in names:
        d.rounded_rectangle([80, y, W - 80, y + 118], radius=24, fill=(255, 255, 255))
        icon = resized(VARIANTS[chosen][2](), 76)
        sheet.paste(icon, (108, y + 21), icon)
        d.text((208, y + 20), name, font=font(FONT_BOLD, 44), fill=(28, 28, 30))
        d.text((208 + 150, y + 42), roman, font=font(FONT_REG, 20), fill=(142, 142, 147))
        d.text((208, y + 78), desc, font=font(FONT_REG, 18), fill=(110, 110, 115))
        d.rounded_rectangle([W - 250, y + 40, W - 110, y + 78], radius=19, fill=accent + (255,))
        d.text((W - 236, y + 47), "推荐" if name == "绕梁" else "备选", font=font(FONT_BOLD, 18), fill=(255, 255, 255))
        y += 132

    # --- window mock ---
    y = 1240
    d.text((80, y - 30), "", font=font(FONT_REG, 10), fill=(0, 0, 0))

    path = os.path.join(BRAND, "icon-name-options.png")
    sheet.save(path)
    print("sheet ->", path)


if __name__ == "__main__":
    chosen = sys.argv[1] if len(sys.argv) > 1 else "a"
    if chosen not in VARIANTS:
        raise SystemExit("variant must be a, b or c")

    for key, (_, _, fn) in VARIANTS.items():
        export_set(fn(), os.path.join(BRAND, "variants", key), fn(True))

    # default set consumed by the web app / desktop build
    export_set(VARIANTS[chosen][2](), os.path.join(PUBLIC, "icons"), VARIANTS[chosen][2](True))
    export_set(VARIANTS[chosen][2](), os.path.join(BRAND, "app"), VARIANTS[chosen][2](True))
    export_set(VARIANTS[chosen][2](), os.path.join(ROOT, "build"), VARIANTS[chosen][2](True))

    os.makedirs(os.path.join(PUBLIC, "icons"), exist_ok=True)
    tray_icon(dark=False).save(os.path.join(BRAND, "tray-light.png"))
    tray_icon(dark=True).save(os.path.join(BRAND, "tray-dark.png"))

    draw_sheet(chosen)
    print("master set ->", os.path.join(BRAND, "app"))
