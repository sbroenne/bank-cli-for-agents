#!/bin/sh
# Builds the Mac helper for both Apple and Intel processors.
set -eu
cd "$(dirname "$0")"
mkdir -p bin
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos12" main.swift -o "bin/$arch"
done
lipo -create bin/arm64 bin/x86_64 -output bin/bank-key-helper
rm bin/arm64 bin/x86_64
codesign --force --sign - bin/bank-key-helper
chmod 755 bin/bank-key-helper
