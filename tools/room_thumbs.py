"""python room_thumbs.py: a 16:9 perspective thumbnail of every room in js/catalog.js, looking where the room opens."""
import os, re
import numpy as np, cv2

root = os.path.join(os.path.dirname(__file__), "..")
src = open(os.path.join(root, "js", "catalog.js"), encoding="utf-8").read()
rooms = re.findall(r'room\("([^"]+)".*?\{ u: ([\d.]+), v: ([\d.]+) \}\)', src)
os.makedirs(os.path.join(root, "panos", "thumbs"), exist_ok=True)

def persp(pano, yaw, pitch, hfov, w, h):
    H, W = pano.shape[:2]
    f = (w / 2) / np.tan(np.radians(hfov) / 2)
    x, y = np.meshgrid(np.arange(w) - w / 2 + 0.5, np.arange(h) - h / 2 + 0.5)
    d = np.stack([x, -y, -np.full_like(x, f)], -1)
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    p, yw = np.radians(pitch), np.radians(yaw)
    Rx = np.array([[1, 0, 0], [0, np.cos(p), -np.sin(p)], [0, np.sin(p), np.cos(p)]])
    Ry = np.array([[np.cos(yw), 0, -np.sin(yw)], [0, 1, 0], [np.sin(yw), 0, np.cos(yw)]])
    d = d @ (Ry @ Rx).T
    lon = np.arctan2(d[..., 0], -d[..., 2])
    lat = np.arcsin(np.clip(d[..., 1], -1, 1))
    u = ((lon / (2 * np.pi) + 0.5) * W).astype(np.float32) % W
    v = ((0.5 - lat / np.pi) * H).astype(np.float32)
    return cv2.remap(pano, u, v, cv2.INTER_AREA, borderMode=cv2.BORDER_WRAP)

for rid, u, v in rooms:
    pano = cv2.imread(os.path.join(root, "panos", f"{rid}.jpg"))
    if pano is None:
        print("missing", rid); continue
    pano = cv2.resize(pano, (2048, 1024), interpolation=cv2.INTER_AREA)
    yaw = (float(u) - 0.5) * 360
    pitch = (0.5 - float(v)) * 180 + 6
    im = persp(pano, yaw, pitch, 100, 640, 360)
    cv2.imwrite(os.path.join(root, "panos", "thumbs", f"{rid}.jpg"), im, [cv2.IMWRITE_JPEG_QUALITY, 82])
    print("thumb", rid)
