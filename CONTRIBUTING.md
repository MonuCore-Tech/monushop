# Contributing to MonuDraft

MonuDraft is built by a monument shop, for monument shops. You don't have to be a programmer to help. A shop that does a test cut on its cutter and reports what happened is as useful as a code change.

## Ways to help (easiest first)

1. **Report what broke.** Open an issue with the *Bug report* form. Attach the `.monushop` job file and a screenshot if you can.
2. **Confirm your cutter.** The cutter settings are educated guesses until a shop tests them. Open a *Cutter profile* issue with your cutter's make and model and how a test cut came out.
3. **Ask for a tool.** Use the *Shop request* form and describe the job you were trying to do, not just the button you want.
4. **Fix something.** Pick an issue labeled `good first issue`, comment that you're taking it, and send a pull request.

Questions go in [Discussions](../../discussions), not issues.

## Run it from source

Needs Node.js 20 or newer, on Mac or Windows.

```
npm install
npm start          # opens the program
```

## Before you send a pull request

```
npm test           # acceptance suite: every test PASS (BLOCKED is fine if your machine has no fonts or cutter)
npm run unit       # unit tests
```

- **One fix per pull request.** Small ones get merged fast.
- **Drawing logic goes in `core/`**, and the window goes in `app/`. `core/` must run with no window, because that's what the tests drive.
- **Add or update a test** in `test/` for what you changed. If it changes a shop number or a cut file, say what you measured.
- **Shop numbers are presets, not hard-coded.** If a shop could want a different value, it belongs in Settings.
- **No new internet calls.** MonuDraft only goes online for updates and the optional MixFont fonts ([CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md)). Ask in Discussions first if your change needs more.
- **No art, fonts or granite photos you don't have the rights to.** Stencil art goes to [monuclip-art](https://github.com/MonuCore-Tech/monuclip-art) (CC0).

## How changes get in

A maintainer reviews every pull request, usually within a day or two. The goal is to merge, so if something needs work, we'll say exactly what.

**One-time sign-off:** on your first pull request, a bot asks you to sign the [Contributor License Agreement](CLA.md) by posting one comment. You keep the copyright in your work. The agreement lets the project keep its options open for the future. MonuDraft itself is released under the [Apache License 2.0](LICENSE).

Be decent to each other. Shops that compete with one another work side by side here.
