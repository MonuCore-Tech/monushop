#!/bin/bash
set -euo pipefail
version=$(node -p 'require("./package.json").version')
# The Windows icon is not an icns file. Use the Mac application icon instead.
node -e "let p=require('./package.json');for(const a of p.build.fileAssociations) delete a.icon;require('fs').writeFileSync('package.json',JSON.stringify(p,null,2))"
npx electron-builder --mac dir --universal --publish never
app="dist/mac-universal/MonuDraft.app"
clang -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 -fobjc-arc -framework AppKit mac/MonuIcon.m -o "$app/Contents/Resources/MonuIcon"
codesign --force --sign - "$app/Contents/Resources/MonuIcon"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
lipo "$app/Contents/MacOS/MonuDraft" -verify_arch arm64 x86_64
lipo "$app/Contents/Resources/MonuIcon" -verify_arch arm64 x86_64
plutil -p "$app/Contents/Info.plist" | grep mdft
mkdir image
mv "$app" image/
ln -s /Applications image/Applications
dmg="MonuDraft-$version.dmg"
hdiutil create -volname MonuDraft -srcfolder image -format UDZO "dist/$dmg"
hdiutil verify "dist/$dmg"
mount="$RUNNER_TEMP/MonuMount"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "dist/$dmg"
trap 'hdiutil detach "$mount" || true' EXIT
ditto "$mount/MonuDraft.app" "$RUNNER_TEMP/MonuDraft.app"
codesign --verify --deep --strict "$RUNNER_TEMP/MonuDraft.app"
clang -fobjc-arc -framework AppKit mac/check-icon.m -o check-icon
MAC_EXE="$RUNNER_TEMP/MonuDraft.app/Contents/MacOS/MonuDraft" node scripts/check-mdft.cjs
cd dist
shasum -a 256 "$dmg" > SHA256SUMS-mac.txt

