# LT APK Builder - Starter Android Build Project

This starter project builds an Android APK that opens a website packaged inside a WebView.

## Important
- Netlify hosts your builder webpage. It does not compile APKs.
- This GitHub project is a **starter build template**. The upload button on your Netlify page is not connected to GitHub yet.
- Never put GitHub passwords, personal access tokens, or other secrets in HTML/JavaScript or share them in chat.
- Use a parent/guardian's help when creating or managing online accounts.

## Add your website files

Choose ONE method for each build:

### Method A: HTML folder
1. Put your website's main file at `app/src/main/assets/www/index.html`.
2. Put its CSS, JavaScript, images, and other files in the same `www` folder, keeping their folder structure.
3. In GitHub, commit the files.

### Method B: ZIP upload
1. Put your website ZIP at `app/src/main/assets/site.zip`.
2. The ZIP must contain `index.html` at its top level, or in a single top-level folder.
3. In GitHub Actions, run **Build APK**, choose `zip`, and start the workflow.

## Build
1. Open the repository's **Actions** tab.
2. Select **Build APK**.
3. Press **Run workflow**.
4. Choose `html` if you already placed files in `app/src/main/assets/www/`, or `zip` if you placed `site.zip`.
5. Press **Run workflow**.
6. When it finishes successfully, open the workflow run and download the `LT-APK-Builder-debug-apk` artifact.
7. The APK is a debug/test APK. It is not a Play Store release.

## App name and package name
The starter currently uses:
- App name: `LT APK App`
- Package/application ID: `com.lt.apkbuilder.app`

Change these in `app/build.gradle` before building if needed. Package IDs should be unique and use lowercase letters/numbers/dots.
