"""python contact_sheet.py <dir> <out.jpg> [crop_px]: preview every JPG in a folder."""
import sys, os
import cv2, numpy as np

d, out = sys.argv[1], sys.argv[2]
crop = int(sys.argv[3]) if len(sys.argv) > 3 else 900
fs = sorted(f for f in os.listdir(d) if f.endswith(".jpg"))
t = []
for f in fs:
    im = cv2.resize(cv2.imread(os.path.join(d, f))[:crop, :crop], (300, 300))
    cv2.putText(im, f[:-4], (5, 18), 0, 0.5, (0, 0, 255), 1)
    t.append(im)
while len(t) % 5:
    t.append(np.zeros((300, 300, 3), np.uint8))
cv2.imwrite(out, np.vstack([np.hstack(t[i:i + 5]) for i in range(0, len(t), 5)]))
