# NOVA Android Capacitor Native Plugins

These Kotlin files provide the native Android plugins and Capacitor registration consumed by `src/bridge/capacitorBridge.js` and `src/analyzer/linkAnalyzer.js`:

- `NovaDownloaderPlugin.kt`: OkHttp-based URL inspector (`inspectUrl`) returning structured HTTP status, MIME type, `Content-Length`, `Accept-Ranges`, `Content-Disposition`, `finalUrl`, `isDirectMedia`, bounded public HTML/manifest snippets, and safe timeout/redirect/auth/network error reporting, plus WorkManager download scheduling.
- `NovaStoragePlugin.kt`: Storage Access Framework (`ACTION_OPEN_DOCUMENT_TREE`) folder picker and Android `MediaStore` entries.
- `NovaMedia3Plugin.kt`: Android `Media3` adaptive playback and download integration.
- `MainActivity.kt`: Capacitor `BridgeActivity` registering `NovaDownloaderPlugin`, `NovaStoragePlugin`, and `NovaMedia3Plugin`.

## Integration Steps (Requires Android Studio & Capacitor CLI)

1. Build the web app: `npm run build`
2. Initialize Capacitor Android locally: `npm install @capacitor/core @capacitor/cli @capacitor/android && npx cap add android`
3. Copy `MainActivity.kt` into `android/app/src/main/java/com/nova/downloader/MainActivity.kt` and the plugin `.kt` files into `android/app/src/main/java/com/nova/downloader/plugins/`.
4. Add `okhttp`, `work-runtime-ktx`, and `media3` dependencies in `android/app/build.gradle`.
5. Sync and build the APK in Android Studio (`npx cap sync android && npx cap open android`).
