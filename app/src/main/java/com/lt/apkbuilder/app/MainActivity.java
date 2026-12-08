
package com.lt.apkbuilder.app;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.ValueCallback;
import android.webkit.DownloadListener;
import android.app.DownloadManager;
import android.os.Environment;
import android.content.Context;
import android.widget.Toast;
import android.webkit.CookieManager;
import android.webkit.URLUtil;

public class MainActivity extends Activity {

    private WebView webView;
    private ValueCallback<Uri[]> uploadCallback;
    private static final int FILE_REQUEST = 1001;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();

        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);

        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);

        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);

        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient());

        webView.setWebChromeClient(new WebChromeClient() {

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params) {

                if (uploadCallback != null) {
                    uploadCallback.onReceiveValue(null);
                }

                uploadCallback = callback;

                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, FILE_REQUEST);
                    return true;

                } catch (Exception e) {
                    uploadCallback = null;

                    Toast.makeText(
                        MainActivity.this,
                        "Unable to open file picker",
                        Toast.LENGTH_SHORT
                    ).show();

                    return false;
                }
            }
        });

        // Website download support
        webView.setDownloadListener(
            new DownloadListener() {

                @Override
                public void onDownloadStart(
                        String url,
                        String userAgent,
                        String contentDisposition,
                        String mimeType,
                        long contentLength) {

                    try {
                        if (url == null ||
                            !(url.startsWith("http://") ||
                              url.startsWith("https://"))) {

                            Toast.makeText(
                                MainActivity.this,
                                "This download type needs extra handling",
                                Toast.LENGTH_LONG
                            ).show();
                            return;
                        }

                        DownloadManager.Request request =
                            new DownloadManager.Request(Uri.parse(url));

                        String fileName =
                            URLUtil.guessFileName(
                                url,
                                contentDisposition,
                                mimeType
                            );

                        request.setTitle(fileName);
                        request.setDescription("Downloading file...");
                        request.setMimeType(mimeType);

                        request.addRequestHeader(
                            "User-Agent",
                            userAgent
                        );

                        String cookies =
                            CookieManager.getInstance().getCookie(url);

                        if (cookies != null) {
                            request.addRequestHeader("Cookie", cookies);
                        }

                        request.setNotificationVisibility(
                            DownloadManager.Request
                                .VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                        );

                        request.setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS,
                            fileName
                        );

                        DownloadManager manager =
                            (DownloadManager) getSystemService(
                                Context.DOWNLOAD_SERVICE
                            );

                        manager.enqueue(request);

                        Toast.makeText(
                            MainActivity.this,
                            "Download started",
                            Toast.LENGTH_SHORT
                        ).show();

                    } catch (Exception e) {
                        Toast.makeText(
                            MainActivity.this,
                            "Download failed: " + e.getMessage(),
                            Toast.LENGTH_LONG
                        ).show();
                    }
                }
            }
        );

        webView.loadUrl(
            "file:///android_asset/www/index.html"
        );
    }

    @Override
    protected void onActivityResult(
            int requestCode,
            int resultCode,
            Intent data) {

        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == FILE_REQUEST &&
            uploadCallback != null) {

            Uri[] results = null;

            if (resultCode == RESULT_OK && data != null) {

                if (data.getData() != null) {
                    results = new Uri[]{data.getData()};

                } else if (data.getClipData() != null) {

                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];

                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData()
                            .getItemAt(i).getUri();
                    }
                }
            }

            uploadCallback.onReceiveValue(results);
            uploadCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {

        if (uploadCallback != null) {
            uploadCallback.onReceiveValue(null);
            uploadCallback = null;
        }

        if (webView != null) {
            webView.destroy();
            webView = null;
        }

        super.onDestroy();
    }
}
