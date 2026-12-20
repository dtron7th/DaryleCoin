# Edge CAD (Android tablet app)

Edge CAD is the Sozin-X 2D CAD app: a Devin Desktop style shell (dark) with an AutoCAD style ribbon.
The app is a web app in `www/` wrapped for Android with Capacitor (app id `com.sozinx.edgecad`).

## What's in it
- Draw: Line, Polyline, Circle (center/radius, diameter, 2P, 3P), Arc (3P, SCE, CSE), Rectangle, Polygon, Ellipse, Spline, Point, Hatch, Text, Dimensions (linear, aligned, radius, diameter)
- Modify: Move, Copy, Rotate, Mirror, Scale, Stretch, Trim, Extend, Offset, Fillet, Chamfer (lines or whole polylines), Rectangular & Polar Array, Join, Break at Point, Explode, Erase, Match Properties, grip editing
- Layers (on/off, lock, color, lineweight, linetype), ByLayer or per-object color / lineweight / linetype
- Grid, snap, ortho, object snaps (endpoint, midpoint, center, quadrant, intersection, node, nearest)
- Settings: grid on/off and spacing, style presets, and a custom style editor (UI color changer) to save your own styles
- Files: Save / Open `.ecad` drawings (Documents/EdgeCAD on the tablet), open and export DXF for AutoCAD, export PNG, share
- Edge AI panel placeholder for the advanced AI features coming later

## Try it on a computer
    npm run serve        then open http://localhost:8080

## Build the APK
GitHub Actions builds it: copy `github-workflow/edge-cad-apk.yml` to `.github/workflows/` in the repo.
Every push that changes `edge-cad-app/` makes `EdgeCAD.apk` (test install) and, once the keystore secrets
are set, `EdgeCAD.aab` for Google Play Console. Instructions for the keystore are at the top of the workflow file.

## Google Play listing files
`store/` has the 512px icon, the 1024x500 feature graphic and four 2560x1600 tablet screenshots.
