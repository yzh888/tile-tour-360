"""python get_models.py [--dry]  Downloads CC0 Poly Haven models (glTF, 1k textures) into models3d/<id>/."""
import json, os, sys, urllib.request, time

IDS = [
    # living / dining
    "modern_arm_chair_01", "coffee_table_round_01", "side_table_01",
    "modern_wooden_cabinet", "potted_plant_01", "potted_plant_02", "potted_plant_04", "modern_ceiling_lamp_01",
    "ceramic_vase_01", "ceramic_vase_02", "standing_picture_frame_01",
    "dining_chair_02", "bar_chair_round_01",
    # kitchen props
    "pot_enamel_01", "wooden_bowl_01", "metal_jug",
    # bath props
    "wicker_basket_02",
    # soft furnishing and styling
    "book_encyclopedia_set_01", "ceramic_vase_03", "ceramic_vase_04", "brass_vase_01", "pachira_aquatica_01",
    "tea_set_01", "wooden_cutting_board", "jug_01",
]
dry = "--dry" in sys.argv
root = os.path.join(os.path.dirname(__file__), "..", "models3d")
UA = {"User-Agent": "tile-showroom-model-fetch"}

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()

total = 0
for mid in IDS:
    files = json.loads(get(f"https://api.polyhaven.com/files/{mid}"))
    g = files["gltf"]["1k"]["gltf"]
    size = g["size"] + sum(v["size"] for v in g.get("include", {}).values())
    total += size
    print(f"{mid:28s} {size / 1e6:5.1f} MB", flush=True)
    out = os.path.join(root, mid)
    if dry or os.path.exists(os.path.join(out, f"{mid}.gltf")):
        continue
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, f"{mid}.gltf"), "wb") as f:
        f.write(get(g["url"]))
    for rel, v in g.get("include", {}).items():
        p = os.path.join(out, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(get(v["url"]))
    time.sleep(0.3)
print(f"total {total / 1e6:.1f} MB")
