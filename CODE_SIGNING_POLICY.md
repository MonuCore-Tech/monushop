# Code signing policy

MonuDraft's Windows installers are built from this public repository by GitHub Actions (`.github/workflows/release.yml`) — never on a personal computer — and published on this repository's Releases page.

**Signing:** MonuShop (now MonuDraft) has applied to the SignPath Foundation open-source program. Once accepted, Windows releases will carry: *Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).* Until then, releases are unsigned.

## Team roles

| Role | Who | What they may do |
|---|---|---|
| Committers and reviewers | [MonuCore-Tech members](https://github.com/orgs/MonuCore-Tech/people) | Change the code through commits and pull requests |
| Approvers | Nick Kurz (MonuCore-Tech owner) | Approve each release for signing |

Everyone with access uses two-factor authentication on GitHub (and on SignPath once signing is active).

## What gets signed

Only the files built from this repository by the release workflow: `MonuDraft-Setup-<version>.exe` and the program inside it. Third-party open-source libraries bundled with it are not represented as MonuDraft code.

## Privacy

MonuDraft works on your own computer. Your jobs, drawings, art and settings stay there.

It only connects to the internet in these cases:

- **Update check:** shortly after it starts (can be turned off in File > Settings) and when you choose Help > Check for Updates, it reads this repository's public Releases page to see whether a newer version exists. Nothing about you or your work is sent. It downloads an update only after you say yes, and installs it only after you say yes again.
- **Online art (optional):** only when you open the Online tab in the Art Library, it reads the public list of free MonuClip designs, the previews you scroll to, and the designs you click — one at a time, from GitHub's public file service. Nothing about you or your work is sent.
- **MixFont fonts (optional):** only when you choose "Make a Font with MixFont", it sends the font description you typed to the MixFont service using **your own** MixFont API key, and downloads the finished font. Nothing else is sent.

No other information is transferred to any networked system unless you ask for it.
