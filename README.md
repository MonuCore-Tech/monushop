# MonuDraft

Formerly MonuShop. Existing `.monushop` jobs open directly. The file extension, font names, installer ID and update repository stay the same for compatibility.

A free, stand-alone monument designer for the monument industry. It takes a job from order to stencil: build the stone, letter it, bring in art, set finishes, proof it, and send the cut file to the stencil cutter (any HPGL sign-shop cutter, roll or flatbed). It runs on the shop PC; no other design program is needed.

- **How every tool works, the finish map and the shop numbers:** [docs/SPEC.md](docs/SPEC.md)

## Install (shop PC, Windows)

1. Run `MonuDraft-Setup-<version>.exe` (built by `npm run dist:win`, found in `dist/`). It is not code-signed yet, so Windows SmartScreen may ask you to confirm ("More info" → "Run anyway").
2. Start MonuDraft. Open **File > Settings** and point it at your own folders:
   - **Assets folder** — the folder holding `monuclip-svg/` (MonuClip stencil SVGs with `metadata/index.csv` and `previews/`) and your fonts (`mixfont/` or `fonts/`, OTF/TTF).
   - **Cut files folder** — where `.plt` files are written.
   - **Granite library** (optional, proofs) — one folder per granite with `granite.json` (see "Granite fill spec").
3. **Cutter:** pick the *USB roll cutter* profile (or *Generic HPGL*). For USB, share the cutter as a Windows printer (Generic / Text Only driver) and type its share name (e.g. `\\localhost\Cutter`) as the port; for serial pick the COM port; for a network cutter type its address (raw TCP 9100). Do a test cut first.
4. **Self-check (optional):** from a Command Prompt run `MonuDraft.exe --smoke` in the install folder. It runs a full sample job inside the program on its own sample art and closes, with exit code 0 when everything worked.

Nothing in the program is tied to one shop: shop numbers (0.09 hard line, 3/8 raised-letter margin, panel spacing…) are editable presets, and every folder is chosen by the shop. No account is needed. The only key is optional: a shop's own MixFont API key for making AI fonts, typed into Settings and kept encrypted on that PC only.

## Run from source (Mac or Windows)

Needs Node.js 20 or newer.

```
npm install
npm start                 # opens the program
```

## Tests

```
npm test                  # the acceptance suite: PASS / FAIL / BLOCKED per test and a score line
npm run unit              # importer, proof and MixFont-client tests
npm run app-test          # the real window, driven like the shop uses it: clicks the toolbar and dialogs,
                          # checks the job and saves screenshots to test/app/shots (fresh user folder each test)
npm run smoke             # start-up check: runs the full job through the window and exits
```

- **BLOCKED** means the test needs something this machine doesn't have (fonts, a real cutter, the shop PC). It is not counted as a pass.
- `MONUSHOP_SKIP_INSTALLER=1 npm test` skips building the installer.
- App tests that need the online art or granite library are marked BLOCKED (not failed) when it can't be reached; the granite tests also run against a small local copy.
- Point the tests at your assets with `MONUSHOP_ASSETS=/path/to/monushop-assets`.

## Updates

The installed program checks for a newer version shortly after it starts and from **Help > Check for Updates**. It asks before downloading and again before restarting (and asks about unsaved work first). Versions come from this repo's Releases.

**Publishing a new version:** bump `version` in `package.json`, commit, then push a tag with the same number (`git tag v0.3.0 && git push origin v0.3.0`). GitHub builds the Windows installer and publishes the Release; installed copies pick it up.

## Build the installer

```
npm run dist:win          # dist/MonuDraft-Setup-<version>.exe
npm run dist:mac          # dist/mac*/MonuDraft.app, for testing
```

## Layout

```
app/                the desktop window: canvas, toolbars, dialogs, menus, saving, MixFont client
core/               all the drawing logic, no window needed (also what the tests drive)
  geom.js           paths, bezier math, weld/trim/intersect/offset
  finish.js         the finish map (fill IDs and grays, shared with MonuDraw)
  stone.js          Stone Builder geometry (serp, half serp, roof, oval, flat; shoulders; faces)
  panel-shapes.js   panel outlines (rectangle, oval, circle, hexagon, octagon, heart, pentagon, pyramid, star)
  text.js fonts.js  live lettering by true capital height; any OTF/TTF plus a built-in block font
  doc.js            the job: pages, layers, groups, finish tags, undo, save/open (.monushop)
  commands.js       select/move/scale/nodes/booleans/arrange
  tools/            stone, corner bevel & connector, panels & spacing, lettering & raised letters,
                    finish tools, layout (mirror/flip/space evenly), art (art library, vases, photo seat)
  library.js        the MonuClip design library (index, search, previews)
  cut/              cut page, cut check, open ends/doubles/specks, join lines, HPGL writer/reader, cutter profiles, send
  io/               SVG / DXF / .ai import, DXF export (R12, inches, TEXT/PANELS/ART/DIE/BASE layers)
  proof/            finish-map and granite proofs: SVG, PDF, JPG
test/               acceptance suite, unit tests, our own stand-in test art
scripts/            test runner, icon maker
```

## MonuFont Studio drafts (.mnfnt)

Download a draft from [MonuFont.com](https://monufont.com/) and choose **File > Import MonuFont (.mnfnt)** (or **Import font...** beside the Font picker). It installs a revision in this computer's MonuDraft profile and becomes available in the Font picker; the original file is not changed. Use uppercase A and spaces only: the current Studio format is a single-glyph polygon prototype, not a complete alphabet, OTF/TTF, or a certified engraving font. Missing characters are rejected rather than substituted. Draft lettering can be sized, moved, retyped and proofed; it cannot be converted to cut shapes, used for raised-letter production geometry or exported directly as DXF. Complete an engraving test before production use.

When a draft is used, its validated geometry and content-derived revision ID are embedded in the .mdft job (version 2). The job reopens with the identical outline even on a PC without the source .mnfnt. Older MonuDraft versions reject v2 rather than silently substituting a font; jobs without native lettering remain version 1. Each edited font revision is separate, never an in-place replacement.

## Free online art

Art Library → **Online** browses the free MonuClip stencil collection ([MonuCore-Tech/monuclip-art](https://github.com/MonuCore-Tech/monuclip-art), CC0). Search, see the preview, and click to download just that design into your library folder (`online/` inside it). New designs since your last look are marked NEW.

## Granite fill spec

A granite library is a folder with one subfolder per granite. Each holds `granite.json`:

```json
{ "name": "Georgia Gray", "tileInches": 12,
  "finishes": { "polish": "polish.jpg", "frost": "frost.jpg", "rough": "rough.jpg", "starburst": "starburst.jpg" } }
```

`tileInches` is the true width of the sample, so tiles are laid at real size. One seamless image per finish. Black and White stay solid; Rock Pitch and Rough Rock use `rough`; Starburst falls back to `rough` when a granite has none.

## Code signing and privacy

Installers are built by GitHub Actions from this repository. See [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) for who can release, what gets signed, and exactly when MonuDraft uses the internet (update check, optional MixFont fonts — nothing else).

## Contributing

Shops and developers are welcome. Report a bug, confirm your cutter's settings, or pick up a `good first issue`. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MonuDraft is free software under the [Apache License 2.0](LICENSE): use it in your shop, change it, share it. It comes **as is, with no warranty**. Check every proof and cut file before cutting stone; the authors are not liable for any damage or loss. Versions 0.3.1 and earlier were released under the MIT License (see [NOTICE](NOTICE)).

The MonuShop fonts in `fonts/` ship with the program (see `fonts/README.md`). Art (MonuClip), the shop's own fonts and granite fills are **not** part of this repository and are not covered by this license; each comes with its own terms. "MonuDraft" is the project's name, and the MonuCore name and logo (in `build/`) are trademarks, and neither is covered by the Apache License. Forks are welcome under a different name and logo.

### Native MonuFont Studio fonts (format v2)

Use **Import .mnfnt** in the lettering toolbar to install a draft font from MonuFont Studio.
A mixed-case project uses distinct uppercase/lowercase glyphs; an all-caps project maps
single-character lowercase inputs to their uppercase glyphs, including supported accents.
Spacing, kerning, quadratic/cubic outlines and physical cap height are retained.
Native-format v2 designs embed their exact font revisions in `.mdft` version 3,
so another compatible MonuDraft installation can open them without the original file.
Version 1 fonts and legacy normal-font documents remain compatible. Older MonuDraft
builds must not open version 3 designs. Draft native fonts are for design/proof only:
manufacturing outline conversion and DXF export are blocked until shop qualification.

### MonuFont Library & Studio (free)
Open **MonuFont Library** or **Font Studio** from the lettering toolbar or File menu. Six licensed starters, catalog filtering, native glyph editing and installed revision browsing work offline. Use **Use in MonuDraft** to install an immutable native draft revision; no account, fee or second installer. Save/open portable .mnfnt files normally. Existing .mdft designs pin their font revision. A physical production qualification is still required; native draft lettering stays blocked from DXF/cut conversion. The licensed source notices ship intact.

`app/monufont` is the exact public static MonuFont web bundle pinned to `app/monufont-lock.json`, not an independently maintained editor. To update, commit canonical changes in MonuCore-Tech/monufont and run `node scripts/sync-monufont.cjs /path/to/clean/monufont-checkout`; verify all hashes with `node scripts/check-monufont-bundle.cjs`. The desktop native schema imports the same bundled file. Package QA must pass on Windows and Mac before publishing a new installer and matching web bundle.
