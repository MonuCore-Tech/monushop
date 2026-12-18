# MonuDraft — Tool Spec

How each tool behaves, the finish map, and the shop numbers. Every number here is an editable preset in Settings unless it says otherwise. Units are inches; the first stone's die bottom sits at y = 0, centred on x = 0.

## How a job flows

1. **Build the stone** in Stone Builder (die with any top and shoulder treatment, base, polished margin, vases; shoulder faces for the 3-D look). Corner Bevel adds tapered bevels at the shoulder corners; Frosted Connector adds the frosted band across the top. Re-open Stone Builder on a stone to change it: it opens with that stone's own settings, the bevel and connector are redrawn on the new outline, and the lettering, panels and art on the die keep their place.
2. **Letter it.** Lettering sets each line to its ordered letter height (true capital height) and style (V-Cut / Frost / Polish, outline). Raised Letters blasts the background so the letters stand up. Panel Maker builds the panel and sets exact line gaps.
3. **Bring in art.** Art Library searches the design library by number, name or subject and fits the picked design inside the selected shape. Imported line work → Join Lines.
4. **Set finishes.** Finish buttons or number keys (see the finish map). The finish is data on each shape; the gray is only how it is shown.
5. **Proof.** Finish-map view, or granite view (each finish shown as true-size granite).
6. **Cut.** Cut Page (plain outlines on a new page), Cut Check, then Cut File / Send to the cutter.

## Finish map

Each finish class has one fill ID and one gray value, the same in MonuDraw and MonuDraft.

| Class | Fill ID (key) | Gray (0–255) | Gray % | Granite view |
|---|---|---|---|---|
| Black (blast / hard line) | 0 | 0 | 100% | stays black |
| White (painted) | 3 | 255 | 0% | stays white |
| Frost | 4 | 229 | 10% | frost |
| Rock Pitch | 5 | 204 | 20% | rough |
| Polish | 6 | 178 | 30% | polish |
| Rough Rock | 7 | 153 | 40% | rough |
| Starburst | 8 | 127 | 50% | starburst (falls back to rough) |
| Dark Grey | — | 51 | 80% | older palette only |

10% = Frost, 30% = Polish. Library art: black line work → Black (blast line), everything else → Frost, outlines removed.

## Tools

| Code | Tool | What it does |
|---|---|---|
| ST | **Stone Builder** | Serp / Half Serp / Roof / Oval / Flat top; die length and height; top drop and side taper left/right (lockable); top offset slides the peak; shoulders None / Scotia / Round / Chamfer (shoulders only, never the peak; not on Oval); shoulder faces; base length/height; polished margin on the base; two vases. Live preview, fractions accepted (1 1/2). Each die keeps its own settings; re-opening shows them. "Add as new stone" builds the next stone 6 in right of the rightmost. One undo restores the previous stone. |
| CB | **Corner Bevel** | A bevel at each chosen shoulder corner, widest at the corner and tapering to nothing along the top and down the side. Follows any top. Proof shading only (pure white / pure black, see-through) — never cut. Rebuilds with the stone. |
| FC | **Frosted Connector** | Both edges follow the die top. Frost defaults to 2 inches from each side, 3 inches down and 0.75 inch thick. A separate 0.09 inch hard line surrounds it. All four dimensions are adjustable. Reapply Connector to convert a legacy cap. |
| PN | **Panel Maker** | Builds a panel around the selected lettering. Lines stacked with Text Spacing; panel spacing above/below; end spacing each end; optional fixed width. Styles: Frost Line, Single Line, Single Line with Frost, Double Line; filled; scallop corners. Shapes: Rectangle, Oval, Circle, Hexagon, Octagon, Heart, Pentagon, Pyramid, Star (smallest that holds the lettering). Open Bottom runs the panel off the die bottom (Rectangle; Oval / Circle / Hexagon / Octagon give an arch top). True rings, even-width scallops. Space Lines and Space Across set exact gaps. |
| LT | **Lettering** | Letter height by true capital height; style V-Cut / Frost / Polish; outline for Frost and Polish (never V-Cut); quick edit list of every text on the page. |
| RL | **Raised Letters** | A blasted (Frost) background around the lettering with letter-shaped holes; the letters stay live as Polish. Linked to its lettering: run it again after moving or retyping. |
| AL | **Art Library** | Picture search of the design library by number, name or subject; the design is fitted to 85% of the selected shape and centred on it; optional finish set on the way in. |
| VS | **Vases** | Vase art on the base top beside the die, mirrored on the other side; follows the base when the stone changes. |
| PH | **Photo Seat** | Oval (3 x 4 in default) or any shape: white face with a 0.09 in black hard-line seat ring. |
| MC | **Mirror Copy** | Copy to the other side of the stone the selection sits on. |
| FL | **Flip Sides** | Move to the opposite side of the stone. |
| SE | **Space Evenly** | Click two points: one object is centred between them, several get equal gaps. |
| AF | **Auto Finish** | Largest shape → Black, the rest combined → Frost (Shift = remove fills). Run on the art only. |
| SP | **Show Polish** | Click frost pieces to knock them out so the polish shows, until Esc. |
| TK | **Thicken** | 0.015 in per side per click (Shift = thinner). Re-apply the letter height after thickening lettering. |
| HB | **Hard-Line Border** | Black 0.09 in band around the shape, face Frost. |
| SL | **Size by Line** | Pick a reference line, then the object, type what the line should measure: the object is scaled and the line removed. |
| ML | **Min Line** | Every selected line to the hard-line width (0.09 in). |
| OS | **Outline to Shape** | Outlines become filled cuttable shapes. |
| HL | **Hairline** | Selected outlines to the hairline preset (0.003 in). |
| CT | **Cut Page** | Copies everything to a new page as plain outlines; proof shading left off, lettering converted. |
| CC | **Cut Check** | Open shapes, doubles, specks, live text, photos → pass or fail. |
| OE | **Open Ends** | Red dots on loose ends of open shapes. |
| DB | **Remove Doubles** | Removes stacked copies. |
| SK | **Specks** | Pieces under 0.09 in; asks before deleting. |
| JL | **Join Lines** | Joins and closes imported line work in passes (0.005, 0.05, 1 in), then Auto Finish. |
| CF | **Cut File / Send** | HPGL .plt: smallest shapes first (insides before outsides), 0.02 in overcut on closed shapes, 1016 steps per inch, origin at the job's lower-left. Cutter profiles; send to a file, USB printer share, COM port or network. |

## Shop numbers (presets)

- Hard line / blast V-line: 0.09 in. Frost line 0.125, bar line 0.25, scallop radius 0.75, text spacing 0.375.
- Line gaps in round steps (1/4 to 1/2 in) so a date added later matches.
- Letter heights are ordered as capital height in inches (1, 1.25, 1.5, 2…).
- Raised-letter margin 3/8 in (confirm with the shop).
- Stone Builder defaults: die 36 x 20, top drop 1.5/1.5, base 48 x 6, margin 0, vase 5 x 9 in.
- Inserted designs fill 85% of the selected shape.
- Corner bevel: cut in 1 in on the 45, runs 6 in along the top and 6 in down the side, both corners, light from the left, 50% see-through.
- Frosted connector: 2 in in from each side, 1 in below the lower shoulder.
- Divider between adjacent blast regions: about 0.053 in.
- Speck size: 0.09 in. Thicken step: 0.015 in per side.
- Granite samples are laid at their true width (8–12 in per tile).

## Measured checks (the acceptance suite)

- Serp 36 x 20 with a 3 in drop: shoulders at 17 in, peak at 20, curve handles meet at x = 9.
- Single Line panel on 1.5 in "SMITH": 7.99 x 2.43. Oval 11.225 x 3.362; Circle 8.308; Hexagon 10.315 x 2.43; Octagon 8.665 x 3.105; Pyramid 10.352; Star 14.637 x 13.899. Pentagon: 9.356 x 8.426 drawn (9.256 in the original notes — to be measured).
- Die 20 → 24 tall moves a panel at Y 9.783 to 11.74 (proportional), size unchanged.
- Base 48 → 60 moves the vases to ±24.
- The cut file read back matches the drawing within 0.005 in.

## Manufacturing rules

- Closed paths only — open shapes don't fill or blast.
- Adjacent regions need a divider gap or they blast as one piece.
- Shared edges get cut once, not twice.
- Tiny pieces blow out in production — enforce a minimum feature width.
- Strip see-through effects before the cutter.
- Never draw rock-pitch ends or tops; a rock-pitch front face on a base is fine.
- Panels, text, artwork and photo seats are decoration, never priced as stone.
- Scotias go on the shoulders only, never the peak; not on oval tops.
- Never resize a finished panel by stretching it — the 0.09 lines stretch too. Rebuild it.
- No outline on V-Cut letters.
- Library art: set finish classes and check line widths after scaling it to fit.
- Live lettering and outlines become shapes before cutting.
- Granite proofs go back to the finish map before cutting.
- Proof shading (bevel faces, shoulder faces, shadows) is pure white or black with transparency, never mid gray, and never goes to the cutter.
- A raised-letter background must match its lettering exactly — rebuild it whenever the lettering moves.
- Vendor die sizes are feet-inches, width x thickness x height ("3-6 X 0-6 X 2-0" = 42 x 6 x 24 in).
- Photo seats get a blasted hard-line ring; the hole is production, not decoration.
- Design work stays vector; photos and granite are only proof dressing.
