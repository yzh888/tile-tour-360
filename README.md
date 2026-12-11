# TileTour 360 · 360° 实景选砖

**▶ Try it: https://yzh888.github.io/tile-tour-360/** · [English](https://yzh888.github.io/tile-tour-360/?lang=en) · [中文](https://yzh888.github.io/tile-tour-360/?lang=zh)

Look around real rooms in 360° and swap the **floor and wall tiles** live, or upload a photo of your own room and tile that. The photo's own light and shadows stay on the new tiles, and polished tiles reflect the room.

It is one static page (Three.js + a custom shader), so it opens straight from a link or a QR code, including inside WeChat.

## What it does

- **11 show rooms** in five groups (living rooms, bedrooms, bathrooms, halls, bare shell). Drag or use the gyroscope to look around; pinch or scroll to zoom.
- **Floor and wall tiles.** Switch the tab and pick a tile: it is laid in perspective, at its real size, following the room's walls and corners. Grid, staggered and 45° diagonal layouts; matte, satin, polished and glossy finishes (polished floors mirror the room).
- **Your own room.** Upload a normal photo or a 360° panorama. The page finds the floor, walls and ceiling with an AI model that runs in the browser (the photo never leaves the device), then you can tile it. An adjust panel sets camera tilt and room scale, and a brush fixes areas the model got wrong.
- **Your own tiles.** Photograph a tile, choose its size, finish, layout and grout colour, and it joins the catalogue (kept in this browser).
- **Hold to compare**, **save the result** as an image with the tile names, and an enquiry button.
- **中文 / English** everywhere: the EN / 中 button switches every label. `?lang=en` or `?lang=zh` forces one.

## How it works

Each screen pixel is a view direction. Floor pixels are intersected with a plane at the camera height; wall pixels are looked up in a 1D table that gives, for each compass direction, the distance to the wall and the position along it, so wall tiles wrap around corners. Tiles are sampled at those metre coordinates, multiplied by the surface's original (blurred) brightness.

The floor / wall / ceiling masks and the room outline come from SegFormer (ADE20K). For the show rooms they were computed offline with `tools/precompute.mjs` (B5 model); uploads use a 29 MB B2 model in the browser via transformers.js. The wall outline is fitted from where the floor and ceiling meet the walls, snapped to right angles.

## Add rooms or tiles

- Rooms: put a 2:1 equirectangular JPG in a folder and run `cd tools && npm install && node precompute.mjs <folder> <id>`, then add it to `ROOMS` in `js/catalog.js` and run `python tools/room_thumbs.py`.
- Tiles: add to `TILES` in `js/catalog.js` (a material image from `materials/`, a size in mm, finish and layout). Marble materials are procedural, from `tools/gen_materials.py`.
- Shop name, tagline and contact line are at the top of `js/catalog.js`.

## Run locally

```
python -m http.server 8000
```

Then open http://localhost:8000.

## Credits

- Panoramas: CC0 from [Poly Haven](https://polyhaven.com) (Lebombo, Relax Inn Seaview Suite, Modern Bathroom, Cayley Interior, Brown Photostudio 04, Kiara Interior, Hotel Room, En Suite, Entrance Hall, Photo Studio London Hall, Small Empty House).
- Checker floor texture: *Floor Tiles 06* by Rob Tuytel, CC0, Poly Haven.
- Segmentation: SegFormer (NVIDIA) fine-tuned on ADE20K, ONNX weights from Xenova on Hugging Face. Check the model license before commercial use.
- Marble and stone: CC0 photographed materials from [ambientCG](https://ambientcg.com) (Marble004/009/012/014/016/022/024, Onyx015, Travertine009), tone-matched by `tools/stone_materials.py`. Terrazzo, wood and glazes are procedural.
- Panoramas are served in 8K on desktop (4K first, 8K swapped in); masks are refined to 4K with a guided filter, plus hand-marked exclusions in `tools/mask_fix.json` (glass showers, doorways, mirrors).

Tile names, sizes and the phone number in the demo are examples, not real products.

## License

Code: MIT. Panoramas and textures: CC0 (see credits).
