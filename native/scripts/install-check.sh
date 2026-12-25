#!/usr/bin/env bash
# Installs the app on the running Android emulator and opens it, as a person would after downloading it.
# Usage: install-check.sh <file.apk> [package]
set -uo pipefail
APK=$1
PKG=${2:-com.interviewmeet.next}
echo "Android $(adb shell getprop ro.build.version.release) ($(adb shell getprop ro.product.cpu.abilist))"
OUT=$(adb install -r "$APK" 2>&1)
echo "$OUT"
if ! grep -q "^Success" <<<"$OUT"; then
  echo "::error::Android refused to install it: $(grep -m1 -i -E 'failure|failed' <<<"$OUT")"
  adb logcat -d | grep -iE "PackageParser|PackageManager|PackageInstaller|ParsingPackage" | tail -40
  exit 1
fi
adb logcat -c
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
for _ in $(seq 12); do sleep 5; adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml 2>/dev/null | grep -q "Sign in\|Next\|Get started" && break; done
if ! adb shell pidof "$PKG" >/dev/null; then
  echo "::error::It installed but closed when opened"
  adb logcat -b crash -d | tail -60
  adb logcat -d | grep -E "FATAL|SoLoader|ReactNative|linker|libc  |DEBUG |ActivityManager.*$PKG" | grep -v uiautomator | head -60
  exit 1
fi
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
echo "On screen: $(adb shell cat /sdcard/ui.xml 2>/dev/null | grep -oE '(text|content-desc)="[^"]+"' | head -12 | tr '\n' ' ')"
echo "Installed and open."
