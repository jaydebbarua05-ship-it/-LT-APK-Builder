# LT APK Builder

Android WebView app with an HTML Viewer and a GitHub Actions workflow that builds a debug APK.

## Project files
- `app/src/main/assets/index.html` — app home screen and HTML Viewer.
- `app/src/main/java/com/lt/apkbuilder/app/MainActivity.java` — Android WebView activity.
- `.github/workflows/build-apk.yml` — manual HTML/ZIP APK build workflow.

## Build using GitHub Actions
1. Upload the repository files while preserving their folder paths.
2. For HTML mode, place your website at `app/src/main/assets/index.html`.
3. For ZIP mode, place your website archive at `app/src/main/assets/site.zip`. The ZIP must contain `index.html` at its top level (or extraction root).
4. Open **Actions → LT APK Builder → Run workflow**.
5. Choose `html` or `zip`.
6. After the workflow succeeds, download the `LT-APK-Builder` artifact.

The workflow creates a **debug APK**. The app's HTML-to-APK screen explains the GitHub Actions process; APK compilation happens on GitHub's runner, not inside the Android WebView app.
