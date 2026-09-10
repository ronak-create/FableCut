# Rive animations (bring your own)

Drop `.riv` files here and they appear in the editor's **Rive** tab instantly
(the open UI live-refreshes). Subfolders are fine.

FableCut does not ship sample `.riv` files. Author them in
[Rive Editor](https://rive.app) (or export from the Rive desktop app) and save
the runtime file here.

Clips of kind `rive` play the default artboard's first linear animation
(or the first state machine if there isn't one). Layout, filter and motion
props work like SVG overlays. The runtime (`@rive-app/canvas-advanced`) is
fetched from a CDN on first use — not an npm dependency.
