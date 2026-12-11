"""Procedural stone and glaze materials for the tile catalogue.

Each output is the surface of the stone only (no grout); js/tilesheet.js cuts tiles out of
it at their real size and lays them with grout lines.  python gen_materials.py <out-dir>
"""
import sys, os
import numpy as np
import cv2

N = 1536  # pixels; the catalogue says how many metres one image spans
out_dir = sys.argv[1] if len(sys.argv) > 1 else "materials"
os.makedirs(out_dir, exist_ok=True)


def fbm(beta=2.2, seed=0, aniso=1.0, n=N):
    """1/f^beta noise in [0, 1]. aniso > 1 stretches features along x."""
    rng = np.random.default_rng(seed)
    fx = np.fft.fftfreq(n)[None, :] * aniso
    fy = np.fft.fftfreq(n)[:, None]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1
    spec = (rng.normal(size=(n, n)) + 1j * rng.normal(size=(n, n))) / f ** (beta / 2)
    spec[0, 0] = 0
    v = np.real(np.fft.ifft2(spec))
    v -= v.min()
    return (v / v.max()).astype(np.float32)


def warp(field, amount, seed, beta=3.0):
    dx = (fbm(beta, seed) - 0.5) * amount
    dy = (fbm(beta, seed + 1) - 0.5) * amount
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    return cv2.remap(field, xx + dx, yy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


def veins(seed, beta=3.6, warp_amt=260, width=2.0, aniso=1.0, levels=(0.5,), wbeta=3.3):
    """Meandering lines where a smooth warped field crosses each level, `width` px wide."""
    n = warp(fbm(beta, seed, aniso), warp_amt, seed + 10, wbeta)
    gx = cv2.Sobel(n, cv2.CV_32F, 1, 0, ksize=3) / 8
    gy = cv2.Sobel(n, cv2.CV_32F, 0, 1, ksize=3) / 8
    g = np.sqrt(gx * gx + gy * gy) + 1e-7
    wv = width * (0.35 + 1.3 * fbm(3.4, seed + 20))  # veins swell and thin along their length
    out = np.zeros_like(n)
    for lv in levels:
        out = np.maximum(out, np.exp(-((np.abs(n - lv) / g) / wv) ** 2))
    return out


def mix(base, layer, color, alpha):
    a = (layer * alpha)[..., None]
    return base * (1 - a) + np.array(color, np.float32)[None, None, :] * a


def cloud(base_rgb, amp, seed, beta=2.8):
    c = (fbm(beta, seed) - 0.5) * 2 * amp
    return np.array(base_rgb, np.float32)[None, None, :] + c[..., None]


def grain(img, amt, seed):
    rng = np.random.default_rng(seed)
    return img + rng.normal(0, amt, img.shape[:2])[..., None]


def save(name, img):
    # stored as BGR for OpenCV
    cv2.imwrite(os.path.join(out_dir, name + ".jpg"), np.clip(img, 0, 255)[..., ::-1].astype(np.uint8),
                [cv2.IMWRITE_JPEG_QUALITY, 88])
    print("wrote", name)


# 雅士白 Calacatta: white with bold grey veins, gold accents, soft halos
img = cloud((242, 240, 235), 4, 1, beta=3.2)
img = mix(img, veins(2, width=16), (214, 210, 203), 0.55)
img = mix(img, veins(2, width=2.4), (104, 100, 95), 0.9)
img = mix(img, veins(3, width=1.3, levels=(0.38, 0.62), warp_amt=200), (176, 146, 98), 0.7)
img = mix(img, veins(4, beta=3.2, width=0.8, levels=(0.3, 0.5, 0.7), warp_amt=140), (160, 158, 154), 0.45)
save("calacatta", grain(img, 1.0, 5))

# 黑金花 Portoro: deep black with gold and white veins
img = cloud((19, 19, 21), 5, 11, beta=3.2)
img = mix(img, veins(12, width=18, aniso=1.8), (64, 52, 34), 0.55)
img = mix(img, veins(12, width=2.6, aniso=1.8), (206, 168, 100), 0.95)
img = mix(img, veins(13, width=1.2, levels=(0.4, 0.6), warp_amt=180, aniso=1.8), (228, 222, 208), 0.8)
img = mix(img, veins(14, beta=3.2, width=0.8, levels=(0.3, 0.7), warp_amt=120), (150, 124, 80), 0.55)
save("portoro", grain(img, 0.9, 15))

# 黑白根 Nero Marquina: black with crisp white network
img = cloud((26, 26, 28), 4, 21, beta=3.2)
img = mix(img, veins(22, width=2.0, levels=(0.35, 0.55, 0.75)), (236, 233, 226), 0.9)
img = mix(img, veins(23, beta=3.2, width=0.8, levels=(0.25, 0.45, 0.65), warp_amt=150), (196, 194, 190), 0.6)
save("nero", grain(img, 0.9, 25))

# 爵士白 Jazz white: white with dense fine parallel grey veins
img = cloud((235, 234, 230), 3, 31, beta=3.2)
img = mix(img, veins(32, beta=3.4, width=0.9, aniso=5.0, warp_amt=80, levels=tuple(np.linspace(0.12, 0.88, 9))), (150, 150, 152), 0.55)
img = mix(img, veins(33, beta=3.4, width=1.6, aniso=5.0, warp_amt=80, levels=(0.3, 0.7)), (128, 128, 130), 0.5)
save("jazzwhite", grain(img, 0.9, 35))

# 奶油白 Cream: warm, almost plain, faint cloud
img = cloud((237, 226, 207), 5, 41, beta=3.3)
img = mix(img, veins(42, width=1.4, levels=(0.4, 0.6)), (212, 196, 170), 0.35)
save("cream", grain(img, 1.0, 45))

# 莎安娜米黄 Sahara beige: beige with fine brown veins
img = cloud((214, 192, 156), 7, 51, beta=3.0)
img = mix(img, veins(52, width=1.2, levels=(0.3, 0.5, 0.7)), (164, 134, 96), 0.7)
img = mix(img, veins(53, beta=3.2, width=0.8, levels=(0.4, 0.6), warp_amt=140), (238, 224, 198), 0.55)
save("beige", grain(img, 1.1, 55))

# 岩板灰 Grey sintered stone: cloudy grey, faint light veins
img = cloud((160, 159, 155), 10, 61, beta=2.9)
img = mix(img, veins(62, width=1.4, levels=(0.45, 0.6)), (206, 205, 200), 0.5)
save("greystone", grain(img, 1.8, 65))

# 大花绿 Verde: dark emerald with white veins
img = cloud((24, 60, 46), 8, 71, beta=3.1)
img = mix(img, veins(72, width=20, levels=(0.35, 0.65)), (42, 98, 76), 0.55)
img = mix(img, veins(72, width=2.2, levels=(0.35, 0.65)), (226, 232, 224), 0.9)
img = mix(img, veins(73, beta=3.2, width=0.9, levels=(0.3, 0.5, 0.7), warp_amt=160), (150, 190, 168), 0.55)
save("verde", grain(img, 1.1, 75))

# 水磨石 Terrazzo: off-white with stone chips
rng = np.random.default_rng(81)
img = cloud((232, 228, 220), 4, 81)
canvas = np.zeros((N, N, 3), np.float32)
alpha = np.zeros((N, N), np.float32)
pal = [(120, 120, 122), (46, 46, 48), (176, 98, 72), (250, 250, 248), (200, 180, 150), (150, 160, 150)]
for _ in range(2600):
    cx, cy = rng.integers(0, N, 2)
    r = rng.choice([3, 4, 5, 7, 10, 14], p=[.25, .25, .2, .15, .1, .05])
    k = rng.integers(4, 8)
    angs = np.sort(rng.uniform(0, 2 * np.pi, k))
    pts = np.stack([cx + np.cos(angs) * r * rng.uniform(0.6, 1.2, k), cy + np.sin(angs) * r * rng.uniform(0.6, 1.2, k)], 1)
    col = np.array(pal[rng.integers(len(pal))], np.float32) + rng.normal(0, 8, 3)
    cv2.fillPoly(canvas, [pts.astype(np.int32)], col.tolist(), lineType=cv2.LINE_AA)
    cv2.fillPoly(alpha, [pts.astype(np.int32)], 1.0, lineType=cv2.LINE_AA)
img = img * (1 - alpha[..., None]) + canvas * alpha[..., None]
save("terrazzo", grain(img, 1.5, 85))

# 木纹 Oak plank: grain runs along x
g1 = fbm(2.0, 91, aniso=14)
g2 = fbm(1.6, 92, aniso=30)
rings = 0.5 + 0.5 * np.sin(warp(g1, 60, 93) * 60)
img = np.array((178, 132, 88), np.float32)[None, None, :] * (0.82 + 0.25 * g1[..., None])
img = mix(img, rings ** 3, (128, 86, 52), 0.35)
img = mix(img, g2 ** 4, (96, 64, 38), 0.5)
save("oak", grain(img, 1.5, 95))

# glazes for wall tiles
save("glaze_white", grain(cloud((245, 244, 241), 2.5, 101, beta=3.2), 0.6, 102))
save("glaze_green", grain(mix(cloud((30, 96, 82), 14, 111, beta=2.4), fbm(1.8, 112) ** 3, (60, 140, 120), 0.35), 2.0, 113))
save("glaze_blue", grain(mix(cloud((38, 64, 104), 12, 121, beta=2.4), fbm(1.8, 122) ** 3, (80, 112, 160), 0.3), 2.0, 123))
save("matte_grey", grain(cloud((132, 131, 128), 7, 131, beta=2.8), 2.2, 132))
