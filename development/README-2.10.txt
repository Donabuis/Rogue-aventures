Common Atlas 2.10.0 — Android asset candidate (NOT an APK)

This archive contains two replacement web assets for the verified baseline APK archive, Common Atlas 2.09.0 (reported Android build 112). No native code, engine modules, or save schemas are modified. It is not installable and is not a replacement for the signed Android distribution.

Baseline APK SHA-256: f21bc7931c2dd214a44938eb2f45856c714a7df87eb9378478d4af5c4757af06

The desktop edition was exercised in Chromium using the reconstructed offline HTML through the title screen and real UI controls at 320×732, 345×820, 690×360, 760×705 and 1280×800. Browser navigation was blocked in the environment; tests used set_content, with storage unavailable and no external HTTP requests. An exported 2.09 world was imported and re-exported from 2.10; world, view and replay objects matched. The Android candidate assets have not been installed or signed.

Before Android release: integrate assets into the existing build project, increment versionCode from 112 to 113 and versionName to 2.10.0, rebuild using the existing private signing identity, verify the original certificate pin and signatures/alignment, and test native launch and update over 2.09.0. Do not generate a replacement signing identity. Keep original APK and ZIP until the candidate passes.
