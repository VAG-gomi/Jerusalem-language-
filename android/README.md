# Jerusalem Android — Boost APK v0.52.0

Jerusalem Boost: honest game-boost/optimizer launcher.
Measures this device only: RAM/storage/battery/display refresh
rate/network link estimate, UI fps measure, launch installed
apps, clear own cache, system settings intents, optimizer tips.
It cannot create free RAM/GPU/CPU/TPU, cannot guarantee 120 fps,
and cannot raise network speed beyond device/carrier. HOLD:
destructive actions detained; acts only on user tap.

Build (JDK 17 + Android SDK platform 34 + build-tools 34.0.0):
  bash android/build-apk.sh [out.apk]
Manual aapt2 -> javac -> d8 -> zipalign -> apksigner debug build,
minSdk 24, targetSdk 34, package org.jerusalem.boost.
APK binary is a release/evidence artifact, not committed.
Device install/run is owner-eye (production bar, parked in the
singularity loop state until evidenced).

Termux path also works: pkg install nodejs,
npm install jerusalem-language,
npx jerusalem --run examples/first-user.jerusalem
