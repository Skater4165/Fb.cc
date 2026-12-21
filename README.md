# Fb.cc
A Fortnite free build simulator!

# Ascent

Single-player desktop freebuilding sandbox. Requires Node 20+, a WebGL 2 browser and a mouse. Run `npm ci` then `npm start`. Open localhost on port 3000 (override with PORT). Click the arena to capture the mouse. Esc releases it and pauses simulation.

| Default | Action |
| --- | --- |
| WASD, Shift, Space | Move, sprint, jump |
| Q / C / E / V | Wall / floor / ramp / cone |
| Hold left mouse | Place continuously, including while switching pieces |
| R / X | Rotate the next ramp / delete targeted build |
| F | Enter edit. Drag with left mouse and release to apply. Disable Confirm edit on release in Settings to paint multiple strokes, then press F to commit. |
| G or wheel down | Restore an edited piece under the crosshair |
| Right mouse in edit | Restore the current piece |
| Tab | Settings, rebind keys, sensitivity, respawn and clear arena |

Walls use a 3×3 cut grid. Drag down the middle two lower tiles for a doorway. Floors and ramps use 2×2 cut grids. Cone edits raise selected corners. In ramp edit mode R turns the slope. Gold outlines mark the tile under your crosshair and X marks show your selection. Right click restores the original shape and direction. To climb, face forward, equip a ramp, hold build and walk forward. Look up for overhead pieces. Building is unrestricted by resources or structural support. The arena is temporary and resets on reload.

## Owner

The server generates a private file named `.owner-key` at first launch. Copy its contents into Settings → Owner key. Keep the file private. Use HTTPS if hosting remotely. Reload to lock the controls. Auto-freebuild starts a new arena and pilots the character through climbs, turns and edits. Stop it in Settings to take over. Time scale affects movement and playback, including the session clock.

Only the authenticated browser gets the pilot module and unlocks the slider. This is a local simulation. Users with developer tools can modify their own physics. There is no shared competitive server or anti-cheat.

## Tests

With the server running, run `npm test`. Set CHROMIUM to the Chromium executable if it differs from /usr/bin/chromium. Playwright tests a center doorway, reset, traversal, continuous ramp climbing, guest denial and owner controls.
