"""python stone_materials.py <ambientcg-dir>

Turns CC0 ambientCG stone colour maps into catalogue materials: materials/<name>.4k.jpg (4096 px),
materials/<name>.jpg (2048 px) and materials/thumbs/<name>.jpg. The albedo maps are a little dark
and flat next to a photographed room, so each is gamma-matched to the brightness the real stone has.
"""
import sys, os
import numpy as np, cv2

src = sys.argv[1]
root = os.path.join(os.path.dirname(__file__), "..", "materials")
os.makedirs(os.path.join(root, "thumbs"), exist_ok=True)

# name: (ambientCG id, target mean luminance 0..255, saturation boost)
STONES = {
    "calacatta": ("Marble012", 214, 1.0),
    "portoro": ("Marble016", 40, 1.0),  # veins turned gold below
    "nero": ("Marble016", 40, 1.0),
    "jazzwhite": ("Onyx015", 212, 1.0),
    "verde": ("Marble009", 46, 1.1),
    "emperador": ("Marble022", 70, 0.75),
    "beige": ("Marble014", 190, 1.05),
    "travertine": ("Travertine009", 202, 1.0),
    "cream": ("Marble004", 216, 1.0),
    "greystone": ("Marble024", 150, 0.9),
}

for name, (aid, target, sat) in STONES.items():
    img = cv2.imread(os.path.join(src, f"{aid}_Color.jpg"))
    if img is None:
        print("missing", aid); continue
    x = img.astype(np.float32) / 255
    lum = lambda a: float((0.0722 * a[..., 0] + 0.7152 * a[..., 1] + 0.2126 * a[..., 2]).mean())
    lo, hi = 0.25, 4.0  # gamma search so the mean lands on the target
    for _ in range(30):
        g = (lo * hi) ** 0.5
        if lum(x ** g) * 255 > target: lo = g
        else: hi = g
    x = x ** g
    if name == "portoro":
        # 黑金花: same kind of black stone, its light veins become gold, turned so it is not a twin of 黑白根
        x = np.ascontiguousarray(np.rot90(x))
        l = (0.0722 * x[..., 0] + 0.7152 * x[..., 1] + 0.2126 * x[..., 2])[..., None]
        v = np.clip((l - 0.12) / 0.5, 0, 1) ** 0.8
        gold = np.array([0.36, 0.62, 0.80], np.float32)  # BGR
        x = x * (1 - v) * np.array([0.92, 0.95, 1.0], np.float32) + v * gold * np.clip(l * 1.6, 0.5, 1.15)
    if sat != 1.0:
        hsv = cv2.cvtColor(x, cv2.COLOR_BGR2HSV)
        hsv[..., 1] = np.clip(hsv[..., 1] * sat, 0, 1)
        x = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
    out = np.clip(x * 255 + 0.5, 0, 255).astype(np.uint8)
    out = cv2.resize(out, (4096, 4096), interpolation=cv2.INTER_AREA) if out.shape[0] != 4096 else out
    cv2.imwrite(os.path.join(root, f"{name}.4k.jpg"), out, [cv2.IMWRITE_JPEG_QUALITY, 88])
    cv2.imwrite(os.path.join(root, f"{name}.jpg"), cv2.resize(out, (2048, 2048), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 88])
    cv2.imwrite(os.path.join(root, "thumbs", f"{name}.jpg"), cv2.resize(out, (384, 384), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(name, aid, f"gamma {g:.2f}")
