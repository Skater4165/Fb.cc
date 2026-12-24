# Fb.cc
A Fortnite free build simulator!

# Ascent

Single-player desktop freebuilding sandbox. Requires Node 20+, a WebGL 2 browser and a mouse. Run `npm ci` then `npm start`. Open localhost on port 3000 (override with PORT). Click the arena to capture the mouse. Esc releases it and pauses simulation.

| Default | Action |
| --- | --- |
| WASD, Shift, Space | Move, sprint, jump |
| Hold Z | Crouch. Hold while sprinting to slide through a low opening. |
| 1 | Draw the pickaxe. Left click swings it without damaging builds. X still deletes the targeted piece. |
| Q / C / E / V | Wall / floor / ramp / cone |
| Hold left mouse | Place continuously, including while switching pieces |
| R / X | Rotate the ramp preview or current ramp edit / delete targeted build |
| B | Flip the targeted ramp, or reverse the next ramp when aiming at empty space |
| F | Enter edit. Drag with left mouse and release to apply. Disable Confirm edit on release in Settings to paint multiple strokes, then press F to commit. |
| G or wheel down | Restore an edited piece under the crosshair |
| Right mouse in edit | Restore the current piece |
| Tab | Settings, rebind keys, sensitivity, respawn and clear arena |

Press F with the pickaxe equipped to unfold the blueprint and edit. The stylus follows your drag. A mint pulse spreads from the last point you touched when you confirm, and an amber pulse closes inward on reset. The character draws the pickaxe again when the edit ends. You can switch to a build or start another edit during any animation.

To climb, face forward, equip a ramp, hold build and walk forward. Aim level for distant walls and floors, down for nearby pieces, or up for overhead pieces. Materials are unlimited. The arena resets on reload.

## Structural support

Every piece needs a path back to the starting platform. A red preview and “Needs support” mean the placement would float. Connect an edge to the platform or an existing build. Touching just one corner is insufficient. You can hang a wall from a floor to support a lower landing.

Edits, resets, ramp flips and deletions immediately recheck the affected connections. For example, shortening a wall removes a floor resting only on its top edge, along with any pieces that floor carries. Give the floor a second support to keep it up.

## Grid edits

Gold outlines mark the tile under your crosshair and X marks show your selection. Red selections are incomplete or invalid. Keep dragging to finish the pattern. Confirming an invalid edit leaves the original piece in place. Right click restores the original shape and direction.

- Walls use a 3×3 grid. The supported patterns include windows, doors, side arches, shortened walls and diagonal cuts. Drag down the middle two lower tiles for a doorway. Select three or six tiles in a staircase pattern against a corner for a diagonal cut.
- Floors use a 2×2 grid. Leave at least one tile, with all remaining tiles joined along edges. Two opposite corners alone cannot form a floor.
- Ramps and cones use a flat 2×2 grid. See the gestures below.

## Movement and phasing

You can jump just after leaving a ledge or press jump just before landing. Aim through an opening to place a build on the far side. Solid walls stop placements. While bridging from a floor, hold build to fill the gap before extending to the more distant square. Aim steeply down to catch a fall with a floor, or up to place a ceiling. Place floors, cones and ramps ahead during a climb to line them up with the top of the slope.

If a placement, edit or reset would trap you inside a piece, that piece turns translucent amber. If your feet are at most 52% of your current body height below the surface and there is headroom, you snap onto it. This works on floors, ramps and cones, including edits, and scales down while crouching. Otherwise walk or jump clear and the piece becomes solid again. Other pieces keep blocking movement. To slide, start sprinting and hold Z. You stay low until you have headroom.

## Ramp and cone edits

Aim at a ramp and press F. Look at the flat grid at the base of the ramp. The gold arrow points uphill and the translucent preview shows the finished shape. Drag along the center from the low end toward the high end for a full-width ramp. Drag the other way to flip it. Trace two adjacent quadrants for a half-width flight, three for an L turn or four for a switchback. Backtrack to shorten the route. During an edit, B reverses the arrow and R rotates it. Confirm the edit to apply the new path.

For a cone, press F and paint the corners you want to lift. One raised corner makes a point, two adjacent corners form a ramp, and opposite corners make two wings with a valley between them. Three raised corners leave one low corner. Leave at least one corner down. Use G or scroll down to restore the pyramid.

## Keybinds

In Settings, click a binding and press the new key or mouse button. Mouse 4 and 5 are the side buttons. Left click places and paints. Right click always resets during editing. Binds are saved in this browser.

## Owner

The server generates a private file named `.owner-key` at first launch. Copy its contents into Settings → Owner key. Keep the file private. Use HTTPS if hosting remotely. Reload to lock the controls. Auto-freebuild starts where you stand. The pilot scouts two cells ahead, strafes across open ramps and lines up with the clear side of an edit. It links overhead edits with wall cuts, opens and resets windows, and makes protected turns with side jumps. It can also turn a cone into the next slope by raising the two far corners. The pilot draws the pickaxe during open stretches between combinations. While the pilot runs, the HUD shrinks and hides key hints. Taking control restores them.

For each selection the pilot compares short paths near tile edges and corners. It scores the camera movement into the edit, across the grid and toward its next target. It can start a cone edit at the release point of the floor edit below it. It avoids reusing a stroke in either direction during the run. Each edit uses one continuous crosshair drag and only commits when the painted tiles match the intended shape. After gaining height it can hang a supporting wall and catch floor, edit down one or two levels, close the opening overhead and climb again. It can edit existing builds. Move, build, or stop it in Settings to take over. Time scale affects movement, animations, the pilot and the session clock.

Only the authenticated browser gets the pilot module and unlocks the slider. This is a local simulation. Users with developer tools can modify their own physics. There is no shared competitive server or anti-cheat.

## Tests

Run `node mechanics.test.js` to check movement, phasing, edit patterns, support after edits and chain collapses. With the server running, run `npm test` for the full suite, including browser checks for each of the 15 cone shapes and the flat ramp grid. Set CHROMIUM to the Chromium executable if it differs from /usr/bin/chromium. The tests cover ramp geometry and reach, doorway traversal, pickaxe draws and edits, mouse bindings, continuous ramp climbing, guest denial, owner controls, pilot strafing, continuous movement and manual takeover.
