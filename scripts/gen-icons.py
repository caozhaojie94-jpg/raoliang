"""Generate the app icons (iOS-style rounded square + waveform) with Pillow."""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
os.makedirs(OUT, exist_ok=True)

S = 1024  # supersampled canvas


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(size, top, bottom, corner):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=corner, fill=255)
    grad = Image.new("RGBA", (size, size))
    draw = ImageDraw.Draw(grad)
    for y in range(size):
        draw.line([(0, y), (size, y)], fill=gradient.palette_color(y / (size - 1)))
    img.paste(grad, (0, 0), mask)
    return img


def palette_color(t):
    # blue -> indigo -> violet
    c1 = (10, 132, 255)
    c2 = (94, 92, 230)
    c3 = (191, 90, 242)
    if t < 0.62:
        return lerp(c1, c2, t / 0.62)
    return lerp(c2, c3, (t - 0.62) / 0.38)


gradient.palette_color = palette_color


def make_icon(size, padding_ratio, corner_ratio, path):
    img = gradient(S, None, None, int(S * corner_ratio))
    draw = ImageDraw.Draw(img)

    heights = [0.22, 0.42, 0.62, 0.40, 0.24]
    bar_w = S * 0.062
    gap = S * 0.036
    total = len(heights) * bar_w + (len(heights) - 1) * gap
    x = (S - total) / 2
    cy = S / 2
    for h in heights:
        top = cy - S * h / 2
        bottom = cy + S * h / 2
        draw.rounded_rectangle([x, top, x + bar_w, bottom], radius=bar_w / 2, fill=(255, 255, 255, 245))
        x += bar_w + gap

    # subtle top highlight
    sheen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.ellipse([-S * 0.35, -S * 0.85, S * 1.2, S * 0.45], fill=(255, 255, 255, 26))
    img.alpha_composite(sheen)

    if padding_ratio > 0:
        inner = int(S * (1 - 2 * padding_ratio))
        small = img.resize((inner, inner), Image.LANCZOS)
        canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        off = (S - inner) // 2
        canvas.paste(small, (off, off), small)
        img = canvas

    img.resize((size, size), Image.LANCZOS).save(path)
    print("wrote", path)


make_icon(512, 0.0, 0.235, os.path.join(OUT, "icon-512.png"))
make_icon(192, 0.0, 0.235, os.path.join(OUT, "icon-192.png"))
make_icon(512, 0.12, 0.26, os.path.join(OUT, "icon-maskable-512.png"))
