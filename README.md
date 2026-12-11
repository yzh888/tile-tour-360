# TileTour · 3D 样板间选砖

**▶ 3D rooms: https://yzh888.github.io/tile-tour-360/** · [English](https://yzh888.github.io/tile-tour-360/?lang=en) · [中文](https://yzh888.github.io/tile-tour-360/?lang=zh) · **Photo mode: https://yzh888.github.io/tile-tour-360/photo.html**

## 3D show rooms (main page)

Six true-to-size rooms modelled in three.js: modern living room, master bedroom, L-shaped kitchen, bathroom, master bathroom with a free-standing tub, and an open kitchen with island and dining table. The rooms are real geometry, so tiles meet the corners exactly and the joints line up.

- Pick floor and wall tiles from the same catalogue; "as is" means bare screed or white paint. Living room and bedroom tile one feature wall (TV wall, headboard); kitchens and bathrooms tile all walls.
- **Room size** sliders change width, depth and ceiling height.
- **Walk-through view** (drag to look, tap the floor to walk, scroll or pinch to zoom) and **top-down view** (orbit; the near walls hide).
- Sun through the windows with soft shadows, ambient occlusion, a real planar reflection on polished floors (blurred by finish), mirror reflections, and bump and roughness maps from each tile's joints.
- HD render (sparkle button): the current view is path traced in the browser with [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) (MIT) and three-mesh-bvh, lit by the park HDRI through the windows and denoised as it converges (`js/three3d/hdrender.js`). Moving the camera or changing a tile returns to the real-time view.
- Furniture: CC0 glTF models from Poly Haven (`tools/get_models.py`); sofa, bed, kitchen and bathroom fittings, doors and windows, and the soft furnishing (patterned wool rugs, cushions, a draped throw, coffee-table books, framed prints, layered curtains, a floor lamp, a bed bench, planters) are built in code in `js/three3d/fixtures.js`. Rooms are plain data in `js/three3d/rooms.js`.

## Photo / 360° mode (`photo.html`)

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

Then open http://localhost:8000 (3D) or http://localhost:8000/photo.html.

## Credits

- Panoramas: CC0 from [Poly Haven](https://polyhaven.com) (Lebombo, Relax Inn Seaview Suite, Modern Bathroom, Cayley Interior, Brown Photostudio 04, Kiara Interior, Hotel Room, En Suite, Entrance Hall, Photo Studio London Hall, Small Empty House).
- Checker floor texture: *Floor Tiles 06* by Rob Tuytel, CC0, Poly Haven.
- Segmentation: SegFormer (NVIDIA) fine-tuned on ADE20K, ONNX weights from Xenova on Hugging Face. Check the model license before commercial use.
- Marble and stone: CC0 photographed materials from [ambientCG](https://ambientcg.com) (Marble004/009/012/014/016/022/024, Onyx015, Travertine009), tone-matched by `tools/stone_materials.py`. Terrazzo, wood and glazes are procedural.
- Panoramas are served in 8K on desktop (4K first, 8K swapped in); masks are refined to 4K with a guided filter, plus hand-marked exclusions in `tools/mask_fix.json` (glass showers, doorways, mirrors).

- 3D furniture: CC0 models from [Poly Haven](https://polyhaven.com) (Modern Arm Chair 01, Coffee Table Round 01, Modern Wooden Cabinet, Side Table 01, Potted Plants 01/02/04, Modern Ceiling Lamp 01, Dining Chair 02, Bar Chair Round 01, Pachira Aquatica 01, Book Encyclopedia Set 01, Tea Set 01, and small props). Window view: *Charlottenbrunn Park*, Poly Haven, CC0.

Tile names, sizes and the phone number in the demo are examples, not real products.

## License

Code: MIT. Panoramas and textures: CC0 (see credits).
