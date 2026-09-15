# Rive animations (bring your own)

Drop `.riv` files here and they appear in the editor's **Rive** tab instantly
(the open UI live-refreshes). Subfolders are fine.

FableCut does not ship sample `.riv` files. Author them in
[Rive Editor](https://rive.app) (or export from the Rive desktop app) and save
the runtime file here.

Clips of kind `rive` play a named linear animation (inspector **Artboard** /
**Animation**, or `props.riveArtboard` / `props.riveAnimation`). Empty props
use the file's default artboard and that board's first linear animation.
Click a `.riv` here (or a clip on the timeline) to edit view-model
**data binding** fields in the inspector. Library selection writes
`media.riveData` (defaults for new clips); a selected clip writes
`props.riveData` (overrides). State machines
are not timeline-scrubbable. Layout, filter and motion props work like SVG
overlays. The runtime (`@rive-app/canvas-advanced`) is fetched from a CDN on
first use — not an npm dependency.
