# TileTour · 3D 样板间选砖

Pick floor and wall tiles in true-to-size 3D show rooms, or in a photo of your own room. It was built for a family tile shop: one static web page that opens from a WeChat link or a QR code, made for phones, in Chinese and English. Photos are processed on the device and never uploaded.

<p align="center">
  <a href="https://yzh888.github.io/tile-tour-360/"><img alt="Open it in your browser" src="https://img.shields.io/badge/%E2%96%B6%20Open%20now%20%C2%B7%20%E7%AB%8B%E5%8D%B3%E4%BD%93%E9%AA%8C-yzh888.github.io%2Ftile--tour--360-cdac72?style=for-the-badge&labelColor=0e0d0b"></a>
</p>

<p align="center">
  <a href="https://yzh888.github.io/tile-tour-360/">3D show rooms</a> ·
  <a href="https://yzh888.github.io/tile-tour-360/photo.html">Photo mode</a> ·
  <a href="https://yzh888.github.io/tile-tour-360/?lang=en">English UI</a> ·
  <a href="#中文说明">中文说明</a>
</p>

No install and no sign-up. Open the link on a phone or a computer and it runs.

<p align="center">
  <img src="docs/demo.gif" width="380" alt="Demo on a phone: swapping floor tiles, choosing walls, a top-down kitchen, an HD render and re-tiling a room photo">
</p>

| HD render (path traced in the browser) | Real-time view |
| :---: | :---: |
| ![Living room, path traced](docs/hd.jpg) | ![Living room with a black-and-gold feature wall](docs/living.jpg) |

| On a phone | Choose which walls get tiles | Your own room photo |
| :---: | :---: | :---: |
| ![3D living room on a phone](docs/phone-3d.jpg) | ![All four walls tiled](docs/phone-walls.jpg) | ![An uploaded photo with new wall tiles](docs/phone-photo.jpg) |

## Features

### 3D show rooms (`index.html`)

- **Six rooms modelled in three.js:** a modern living room, a master bedroom, an L-shaped kitchen, a bathroom, a master bathroom with a free-standing tub, and an open kitchen with an island. The rooms are real geometry, so tiles meet the corners exactly and the joints line up.
- **Floor and wall tiles** from one catalogue, laid at their real size: grid, staggered and 45° diagonal layouts, matte to polished finishes. Polished floors reflect the room.
- **Choose the walls.** Use *Feature wall only* or *All four walls*, or tap any wall in the room to tile it or take the tiles off.
- **Room size** sliders for width, depth and ceiling height.
- **Walk-through and top-down views.** Drag to look around and tap the floor to walk there. The top-down view orbits the whole room and hides the near walls.
- **HD render.** One tap path traces the current view in the browser, with sunlight through the windows, soft shadows and a denoiser.
- **Share a design.** The share button gives a link and a QR code that open the same room, tiles, tiled walls, size and viewpoint, with one slow turn to show it off. The address bar always holds the current design, so WeChat's own ··· share sends it too. It can also save a 720° panorama JPEG that 360° photo viewers recognise.
- **Materials list and quote.** Floor and wall area with doors and windows taken off, pieces and boxes with a waste allowance that grows for staggered, diagonal and large-slab layouts, plus skirting, adhesive and grout. Prices can be edited on the spot. Copy it as text or save it as a quote image with a picture of the room.
- **Motion on phones.** Turn the phone to look around the room.
- **Furnished like a real show flat:** sofa, beds, kitchen and bathroom fittings, plus rugs, cushions, a draped throw, books, framed prints, layered curtains, lamps and plants.

| Top-down view |
| :---: |
| ![Open kitchen seen from above](docs/topdown.jpg) |

**Quote and share.** Tap *Quote* for the tiles, boxes, skirting, adhesive and grout this room needs, at prices you can edit, then save it as a quote image for the customer. *Share* gives a link and QR code that open the same design.

<p align="center">
  <img src="docs/quote-sheet.jpg" height="420" alt="Quote sheet with editable prices">
  <img src="docs/quote-image.jpg" height="420" alt="Saved quote image with a picture of the room">
  <img src="docs/share.jpg" height="420" alt="Share sheet with a QR code and a 720° panorama button">
</p>

### Photo mode (`photo.html`)

- **Your own room.** Upload a normal photo or a 360° panorama. An AI model running in the browser finds the floor, walls and ceiling, and the page works out the camera angle from the room's straight lines. New tiles keep the photo's own light and shadow.
- **Fix what the model got wrong.** After each upload a prompt offers *Fix by hand*. Tap to select a whole area, drag to paint, or outline an area corner by corner. This is useful for a wardrobe or door the same colour as the wall.
- **11 real 360° show rooms** to look around, with the gyroscope on phones.
- **Your own tiles.** Photograph a tile and set its size, finish, layout and grout colour, and it joins the catalogue (kept in this browser).
- **Hold to compare** with the original, **save the result** as an image with the tile names, and an enquiry button.

### Everywhere

- **Phone first.** The view drops to a lighter, adaptive-resolution mode while you drag and sharpens as soon as you stop, so it stays smooth on ordinary phones.
- **Opens in mainland China.** Every library is served from this repo (`vendor/`), with no CDN.
- **中文 / English.** The EN / 中 button switches every label. `?lang=en` or `?lang=zh` forces one.

## Run locally

There is no build step. Any static server works:

```bash
git clone https://github.com/yzh888/tile-tour-360.git
cd tile-tour-360
python -m http.server 8000
# 3D rooms:   http://localhost:8000
# photo mode: http://localhost:8000/photo.html
```

## Deploy your own copy

Fork the repo, then go to **Settings → Pages → Deploy from a branch → `main` / root**.

The shop name, tagline and contact line are at the top of `js/catalog.js`. Tiles are in `TILES` in the same file: a material image from `materials/`, a size in mm, a finish and a layout. Prices for the quote are in `PRICES` (per m²) and `QUOTE` (skirting, adhesive, grout, waste allowance, pieces per box); the ones shipped are samples.

## How it works

**3D rooms.** `js/three3d/rooms.js` describes each room as plain data (size, doors and windows, furniture against which wall). `room.js` builds the walls with openings, `fixtures.js` builds the procedural furniture and soft furnishing, and `viewer.js` renders with three.js. The tile maps are generated per tile with joints and relief, which drive bump and roughness. Rendering uses ambient occlusion (GTAO), sun shadows and a planar floor reflection, accumulated over a few jittered frames when the view stops. HD mode (`hdrender.js`) hands the scene to [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer).

**Photo mode.** SegFormer-B2 (ADE20K) runs in the browser through transformers.js and labels floor, wall and ceiling. Its answer is then decided region by region: the photo is cut into colour regions that cannot cross long straight edges (`js/analyze.js`), so a door or wardrobe is judged as a whole instead of breaking into blobs. Straight lines also give the camera tilt, roll and the wall directions through their vanishing points (`js/lines.js`), and the lens comes from the photo's EXIF data. In the shader, each pixel becomes a view ray: floor pixels hit a plane at camera height, and wall pixels look up the distance to the wall outline. Tiles are drawn at those real-world coordinates and multiplied by the photo's own shading.

| Folder / file | What it holds |
| --- | --- |
| `index.html`, `js/app3d.js`, `js/three3d/` | 3D show rooms |
| `js/share3d.js`, `js/quote.js` | Share link, QR code and panorama file; materials list and quote |
| `photo.html`, `js/app.js`, `js/analyze.js`, `js/lines.js`, `js/segment.js` | Photo and 360° mode |
| `js/catalog.js`, `js/tilesheet.js`, `materials/` | Tile catalogue and tile textures |
| `js/i18n.js` | Chinese / English strings |
| `models/`, `models3d/`, `panos/` | Segmentation model, furniture, 360° rooms |
| `vendor/` | three.js, three-mesh-bvh, three-gpu-pathtracer, transformers.js |
| `tools/` | Offline scripts: room masks, model downloads, materials |

## Credits

- **Libraries** (in `vendor/`): [three.js](https://threejs.org) (MIT), [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) and [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) (MIT), [transformers.js](https://github.com/huggingface/transformers.js) (Apache-2.0) with ONNX Runtime Web (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT).
- **Segmentation:** SegFormer (NVIDIA) fine-tuned on ADE20K, ONNX weights by Xenova on Hugging Face. Check the model licence before any commercial use.
- **Tap to select:** [SlimSAM](https://github.com/czg1225/SlimSAM) (Apache-2.0), a pruned Segment Anything, ONNX weights by Xenova (`models/slimsam-77`). In fix mode one tap selects a whole wall, door or floor.
- **3D furniture:** CC0 models from [Poly Haven](https://polyhaven.com) (Modern Arm Chair 01, Coffee Table Round 01, Modern Wooden Cabinet, Side Table 01, Potted Plants 01/02/04, Modern Ceiling Lamp 01, Dining Chair 02, Bar Chair Round 01, Pachira Aquatica 01, Book Encyclopedia Set 01, Tea Set 01, and small props). The window view is *Charlottenbrunn Park* from Poly Haven (CC0).
- **Panoramas:** CC0 from Poly Haven (Lebombo, Relax Inn Seaview Suite, Modern Bathroom, Cayley Interior, Brown Photostudio 04, Kiara Interior, Hotel Room, En Suite, Entrance Hall, Photo Studio London Hall, Small Empty House).
- **Stone:** CC0 photographed materials from [ambientCG](https://ambientcg.com) (Marble004/009/012/014/016/022/024, Onyx015, Travertine009). *Floor Tiles 06* is by Rob Tuytel (CC0, Poly Haven). Terrazzo, wood and glazes are procedural.

Tile names, sizes and the phone number in the demo are examples, not real products.

## License

Code: [MIT](LICENSE). Panoramas, models and textures: CC0 (see the credits). The libraries in `vendor/` keep their own licences, included next to them.

---

## 中文说明

一个给自家瓷砖店用的选砖网页。可以在按真实尺寸搭好的 3D 样板间里换地砖、墙砖，也可以上传一张自己家的照片，直接在照片上换砖。微信里点开链接就能用，手机优先，中英文都有。**照片只在你自己的手机里处理，不会上传到任何地方。**

**▶ [点这里直接打开 → yzh888.github.io/tile-tour-360](https://yzh888.github.io/tile-tour-360/)**（不用安装、不用注册）

📖 **大白话使用说明（带截图，一步一步）：** [网页版](https://yzh888.github.io/tile-tour-360/guide.html) · [PDF 下载](docs/guide.pdf)

### 能做什么

- **6 个 3D 样板间：** 客厅、主卧、L 形厨房、卫生间、带独立浴缸的主卫、带岛台的开放式厨房。房间是真的 3D 模型，砖缝对得齐，墙角也严丝合缝。
- **地砖、墙砖随便换：** 按真实尺寸铺，支持直铺、工字铺、45° 斜铺，从哑光到抛光都有，抛光地砖能倒映出房间。
- **想铺哪面墙自己选：** 可以"只铺背景墙"或"四面墙都铺"，也可以直接点房间里的某一面墙，单独铺上或取消。
- **改房间尺寸、俯视全屋、走进去看：** 拖动看四周，点地板就走过去；俯视模式能转着看整间房。
- **高清渲染：** 停在一个角度点"高清"，几十秒就能算出接近效果图的画面。
- **分享设计：** 点分享，生成链接和二维码，对方打开就是同一个房间、同样的砖、同样的尺寸和角度，还会慢慢转一圈给他看。在微信里直接点右上角「···」转发也行。还能保存一张 720° 全景图。
- **材料清单报价：** 自动算出地面、墙面面积（扣掉门窗）、要几片几箱（错缝、斜铺、大板会多留损耗），还有踢脚线、瓷砖胶、美缝剂。单价当场能改，可以复制文字，或生成一张带效果图的报价单发给客户。
- **手机体感：** 打开后转动手机就能看四周。

报价单和分享的样子见上面英文部分的三张截图：左边是可以改单价的清单，中间是生成的报价图，右边是分享二维码。
- **照片换砖：** 上传自家照片，AI 自动认出地面、墙面，新砖保留照片原来的光影。认得不准时，识别完会弹出"手动修正"，点一下、拖一下、或者沿着墙角框一圈就能改好。
- **11 个 360° 实景样板间**，手机上可以用陀螺仪转着看。
- **国内能打开：** 所有程序都放在本仓库里，不依赖国外的 CDN。

### 自己部署一份

Fork 这个仓库，进入 **Settings → Pages**，选 `main` 分支的根目录。店名、标语、联系方式在 `js/catalog.js` 最上面，瓷砖目录也在这个文件里。报价用的单价在同一个文件的 `PRICES`（每平方米）和 `QUOTE`（踢脚线、瓷砖胶、美缝剂、损耗率、每箱几片）里，现在填的是示例价格，记得改成店里的实际价格。

觉得有用的话，欢迎点个 ⭐。
