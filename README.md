# TileTour 360 · 360° 实景选砖

**▶ Try it: https://yzh888.github.io/tile-tour-360/** · [English](https://yzh888.github.io/tile-tour-360/?lang=en) · [中文](https://yzh888.github.io/tile-tour-360/?lang=zh)

Walk through real rooms in 360° and swap the floor tiles live. Drag to look around, tap a doorway to move to the next room, tap a tile to lay it on the floor. The photo's own sunlight and shadows stay on the new tiles.

It is one static page (Three.js + a custom shader), so it opens straight from a link or a QR code, including inside WeChat.

## What it does

- **360° rooms.** Drag (or turn your phone with the gyroscope on) to look around; pinch or scroll to zoom.
- **Room to room.** Hotspots on the doors move you between the living room, bedroom and bathroom with a short walk-in transition.
- **Swap the floor.** In the living room, pick a tile and it is laid across the real floor in perspective, at its real size. Hold **按住看原图 / Hold: before** to compare with the original floor.
- **Product cards.** Tap an ⓘ on a wall or floor to see the tile's name, size, finish and a contact button.
- **Phone first.** Bottom-sheet tile picker, safe-area aware, works in mobile browsers and WeChat.
- **中文 / English.** The EN / 中 button switches every label, tile and product card. It follows the browser language on first visit; add `?lang=en` or `?lang=zh` to a link to force one.

## How the tile swap works

Each panorama pixel is a view direction. For directions that point at the floor, the shader intersects the ray with a flat floor plane at the camera's height, so it knows where on the floor (in metres) that pixel is. It samples the tile texture there, which gives correct perspective and tile size.

Two extra channels come from a small mask image per room:

- **R**: where the floor is, so walls, skirting and doors are left alone.
- **G**: the floor's brightness, blurred so the wood grain disappears but the sun patch and soft shadows stay. The tile colour is multiplied by it.

The living-room mask was traced by hand along the skirting board, then generated with a short Python script.

## Use your own photos

1. Shoot each room with a 360° camera (or export a 720° panorama from 酷家乐 / 三维家). You need a 2:1 equirectangular JPG; 4096×2048 is plenty.
2. Put it in `panos/` and add the room to `js/scenes.js`. Hotspot positions are fractions of the image: `u` from left to right, `v` from top to bottom.
3. For a room where tiles should be swappable, add a floor mask (`R` = floor, `G` = floor lighting) and set `cameraHeight` (metres) and `yaw` (turns the tile grid to line up with the walls).
4. Add tiles to `TILES` in the same file: a seamless texture and how many metres of floor one copy covers.

Shop name, tagline and the contact line are at the top of `js/scenes.js`.

## Run locally

Any static server works:

```
python -m http.server 8000
```

Then open http://localhost:8000.

## Credits

All panoramas and tile textures are CC0 from [Poly Haven](https://polyhaven.com):

- Panoramas: *Lebombo* by Greg Zaal (living room), *Relax Inn Seaview Suite* by Dario Barresi & Jenelle van Heerden (bedroom), *Modern Bathroom* by Adrian Kubasa (bathroom)
- Textures: *Marble 01* and *Floor Tiles 06* by Rob Tuytel; *Granite Tile* and *Interior Tiles* by Charlotte Baglioni

Tile names, sizes and descriptions in the demo are examples, not real products.

## License

Code: MIT. Images: CC0 (see credits).
