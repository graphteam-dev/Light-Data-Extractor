<p align="center">
  <img src="cover.png" alt="Light Data Extractor: lights that take their color and brightness from your footage" width="100%">
</p>

# Light Data Extractor

**Lights that take their color and brightness from your footage.** A flickering window, a TV screen, or a fire in your shot can light your 3D scene with the same color, frame by frame.

Free and open source, for **Blender** and **After Effects**. Made by Graph Team.

<p align="center">
  <a href="https://github.com/graphteam-dev/Light-Data-Extractor/releases/latest"><b>⬇ Download the latest release</b></a>
</p>

## Two ways to use it

| | For | What you get |
|---|---|---|
| **Light Data Extractor for Blender** | Blender users | A Blender add-on that does everything inside Blender. No After Effects needed |
| **Light Data Extractor for After Effects** | After Effects users | An After Effects panel that creates live, footage-driven lights, plus **LDE Bridge**, a Blender add-on that brings them into Blender with your footage and a matching camera |

The two Blender add-ons can be installed side by side. Light Data Extractor for Blender uses an **LDE** tab, and LDE Bridge uses an **LDE Bridge** tab.

## How it works

1. **Place a sample square** over a light source in your footage: a window, a screen, a fire.
2. **It reads the color** and brightness inside the square on every frame.
3. **Your lights follow**, with matching color and brightness.

## Features

- Point and spot lights, up to 9 at once in a grid
- Live lights while you work, or bake them to keyframes
- **Smooth** to reduce flicker, **Offset** to react earlier or later
- Black and white points to control when lights turn on
- Animate a sample square to follow something moving in the shot
- **In Blender:** movies, image sequences, and stills, on a plane with a camera that frames it exactly
- **From After Effects to Blender:** lights, footage on a plane with the same cut and timing, and a matching camera

## Download

Go to the [latest release](https://github.com/graphteam-dev/Light-Data-Extractor/releases/latest) and download what you need:

| File | What it is |
|---|---|
| `Light-Data-Extractor-for-Blender-1.0.0.zip` | **Light Data Extractor for Blender.** Install this zip in Blender as it is |
| `Light-Data-Extractor-for-After-Effects-v1.0.zip` | **Light Data Extractor for After Effects.** Unzip it: it has the After Effects panel, LDE Bridge for Blender, and the user guide |
| `…-User-Guide.pdf` | Each product's user guide |

> **Note:** GitHub also adds "Source code (zip)" and "Source code (tar.gz)" to every release. Those won't install. Download the files listed above.

## Install

**Blender add-ons** (Light Data Extractor for Blender, or LDE Bridge)
1. In Blender, open **Edit › Preferences › Get Extensions**.
2. Open the menu at the top right, choose **Install from Disk**, and pick the add-on's `.zip`. Don't unzip it.
3. In the 3D Viewport, press **N** and open the **LDE** or **LDE Bridge** tab.

**After Effects panel**
1. Copy `Light Data Extractor.jsx` from the `After Effects` folder into `Scripts/ScriptUI Panels/` in your After Effects folder.
2. In After Effects, open **Settings › Scripting & Expressions** and turn on **Allow Scripts to Write Files and Access Network**.
3. Restart After Effects and open the panel from the **Window** menu.

## Requirements

- Blender 4.2 or later, on Windows, macOS, or Linux
- After Effects 2026, for the After Effects panel

## Source code

| Folder | What it is |
|---|---|
| [`light_data_extractor_blender/`](light_data_extractor_blender) | Light Data Extractor for Blender |
| [`after_effects_panel/`](after_effects_panel) | The After Effects panel |
| [`lde_bridge/`](lde_bridge) | LDE Bridge, the Blender add-on that imports exports from the After Effects panel |
| [`docs/`](docs) | The user guides |

## Support

Questions or problems? Email **graph.support@gmail.com**, or [open an issue](https://github.com/graphteam-dev/Light-Data-Extractor/issues). Please include your Blender or After Effects version.

## Get updates

**In Blender:** add this link once, and Blender can tell you when there's a new version of Light Data Extractor for Blender.

```
https://graphteam-dev.github.io/addons/index.json
```

1. In **Edit › Preferences › Get Extensions**, open **Repositories** (top right), click **+** and choose **Add Remote Repository**.
2. Paste the link, turn on **Check for Updates on Startup** and click **Create**.
3. Install Light Data Extractor for Blender from the list. If you installed it from a ZIP before, uninstall that version first.

[More help](https://graphteam-dev.github.io/addons/)

**On GitHub:** click **Watch › Custom › Releases** at the top of this page to be notified about new versions. This also covers the After Effects panel and LDE Bridge, which aren't in the Blender link.

## Free forever

**Light Data Extractor is free, and always will be.** If you paid for it, you didn't need to: the official version is [free here](https://github.com/graphteam-dev/Light-Data-Extractor/releases/latest).

- **Please don't resell it**, and don't repackage or rebuild it as a paid add-on or product. Share this page instead.
- **Don't use our name or logo** on other versions, or suggest that Graph Team made or supports them.
- **Your work is yours.** Use Light Data Extractor for any project, including paid client work.

## License

Copyright (C) 2026 Graph Team. Light Data Extractor is licensed under the [GNU General Public License v2.0 or later](LICENSE). This covers the After Effects panel and both Blender add-ons. Anyone who shares or sells a version must keep it under the GPL and provide the source code. The no-resale line above is a request from us and does not change the license. See [NOTICE.txt](NOTICE.txt).
