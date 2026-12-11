"""python make_thumbs.py <materials-dir>: 384 px versions of each material for the picker swatches."""
import sys, os
import cv2

d = sys.argv[1]
os.makedirs(os.path.join(d, "thumbs"), exist_ok=True)
for f in os.listdir(d):
    if f.endswith(".jpg"):
        im = cv2.imread(os.path.join(d, f))
        cv2.imwrite(os.path.join(d, "thumbs", f), cv2.resize(im, (384, 384), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 85])
