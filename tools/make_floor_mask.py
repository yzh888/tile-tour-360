"""Floor mask for the living-room panorama, from a hand-traced floor edge.

R = floor coverage (feathered), G = smoothed floor brightness (the lighting to
keep when the floor material is replaced), B unused.
Usage: python make_mask.py in.jpg out.png preview.jpg
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

src, out, prev = sys.argv[1:4]
W, H = 2048, 1024

# Bottom of the skirting board, traced on a 1600x800 copy, left to right.
EDGE = [
    (0, 512), (50, 515), (100, 520), (150, 518), (200, 514), (210, 512),
    (242, 540), (265, 539), (266, 498), (300, 499), (350, 511), (400, 522),
    (450, 530), (500, 537), (503, 522), (505, 480), (580, 479), (584, 500),
    (601, 529), (616, 529), (617, 500), (660, 491), (699, 511), (757, 530),
    (800, 541), (850, 550), (900, 551), (950, 551), (1000, 548), (1050, 541),
    (1100, 526), (1125, 515), (1149, 500), (1175, 504), (1200, 511),
    (1300, 520), (1350, 520), (1400, 513), (1450, 504), (1500, 494),
    (1512, 491), (1550, 498), (1600, 507),
]
k = W / 1600
poly = [(x * k, (y + 2) * k) for x, y in EDGE] + [(W, H), (0, H)]
m = Image.new("L", (W, H), 0)
ImageDraw.Draw(m).polygon(poly, fill=255)
m = m.filter(ImageFilter.GaussianBlur(1.5))
mask = np.asarray(m).astype(np.float32) / 255.0

img = Image.open(src).convert("RGB").resize((W, H), Image.LANCZOS)
rgb = np.asarray(img).astype(np.float32) / 255.0
lum = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
floor_mean = float(lum[mask > 0.9].mean())
# blur away the wood grain but keep the sun patch and soft shadows;
# 0.5 in the channel means "average floor brightness"
lum_img = Image.fromarray(np.clip(lum / floor_mean * 0.5 * 255, 0, 255).astype(np.uint8))
shade = np.asarray(lum_img.filter(ImageFilter.GaussianBlur(6)))

o = np.zeros((H, W, 3), np.uint8)
o[..., 0] = (mask * 255).astype(np.uint8)
o[..., 1] = shade
Image.fromarray(o).save(out, optimize=True)

p = rgb.copy()
p[..., 1] *= 1 - mask * 0.6
p[..., 2] *= 1 - mask * 0.6
p[..., 0] = p[..., 0] * (1 - mask) + mask
Image.fromarray((p * 255).astype(np.uint8)).resize((1600, 800)).save(prev, quality=85)
print("floor share", round(float((mask > 0.5).mean()), 3), "mean lum", round(floor_mean, 3))
