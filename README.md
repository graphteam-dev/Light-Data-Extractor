<p align="center">
  <img src="cover.png" alt="Light Data Extractor for Blender: lights that take their color and brightness from your footage" width="100%">
</p>

# Light Data Extractor for Blender

**Lights that take their color and brightness from your footage.** A flickering window, a TV screen, or a fire in your shot can light your 3D scene with the same color, frame by frame, all inside Blender.

Free and open source. Made by Graph Team.

<p align="center">
  <a href="https://github.com/graphteam-dev/Light-Data-Extractor/releases/latest"><b>⬇ Download the latest release</b></a>
</p>

## How it works

1. **Load your footage.** You get it on a plane, with a camera that frames it exactly.
2. **Add lights.** Each light has a green sample square on the footage. Move it over a window, a screen, or a fire.
3. **Scrub the timeline.** With Live Preview on, each light takes the color and brightness inside its square.
4. **Bake.** Every light's color and power is keyframed for rendering.

## Features

- Movies, image sequences, and still images
- A footage plane and a matching 50 mm camera, with the timeline set to match
- Point and spot lights, up to 9 at once in a grid
- Live preview while you scrub, move a square, or change a setting
- **Smooth** to reduce flicker, **Offset** to react earlier or later
- Black and white points to control when lights turn on
- Animate a sample square to follow something moving in the shot
- Bake to keyframes for rendering, or for a render farm

## Download and install

1. Go to the [latest release](https://github.com/graphteam-dev/Light-Data-Extractor/releases/latest) and download **`Light-Data-Extractor-for-Blender-1.0.0.zip`**.
2. In Blender, open **Edit › Preferences › Get Extensions**.
3. Open the menu at the top right, choose **Install from Disk**, and pick the zip. Don't unzip it.
4. In the 3D Viewport, press **N** and open the **LDE** tab.

> **Note:** GitHub also adds "Source code (zip)" and "Source code (tar.gz)" to every release. Those won't install. Download `Light-Data-Extractor-for-Blender-1.0.0.zip`.

The release also has the full **User Guide (PDF)**.

## Requirements

Blender 4.2 or later, on Windows, macOS, or Linux.

## Source code

The add-on's code is in [`light_data_extractor_blender/`](light_data_extractor_blender), and the user guide in [`docs/`](docs).

## Support

Questions or problems? Email **graph.support@gmail.com**, or [open an issue](https://github.com/graphteam-dev/Light-Data-Extractor/issues). Please include your Blender version.

## License

Light Data Extractor for Blender is free software, licensed under the [GNU General Public License v2.0 or later](LICENSE).
