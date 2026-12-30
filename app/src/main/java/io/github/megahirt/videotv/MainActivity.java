package io.github.megahirt.videotv;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

import org.json.JSONObject;

/**
 * Full-screen WebView for the family video site, tuned for a TV remote.
 *
 * - Injects assets/tv-nav.js into every page, which adds D-pad (arrow key)
 *   navigation, a big focus highlight, and player shortcuts. The site
 *   switches to a TV layout when it sees the HirtVideosTV user agent.
 * - Handles full-screen video and forwards remote buttons to the player.
 * - Back: leaves full screen, then goes back a page, then exits the app.
 */
public class MainActivity extends Activity {

    private static final int REQ_VOICE = 1001;
    private static final int REQ_MICROPHONE = 1002;
    /** Listening ends by itself, but not if Google's service never answers. */
    private static final int VOICE_TIMEOUT_MS = 15000;
    private static final int VOICE_MESSAGE_MS = 2500;

    private WebView webView;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private SpeechRecognizer recognizer;
    private TextView voiceBox;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String navScript;
    private String siteHost;
    private String siteDomain;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Set at build time from the SITE_URL secret; see README.
        String siteUrl = BuildConfig.SITE_URL;
        siteHost = Uri.parse(siteUrl).getHost();
        siteDomain = parentDomain(siteHost);
        navScript = readAsset("tv-nav.js");

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        // Identify as a TV: the site looks for this marker and switches to TV mode.
        s.setUserAgentString(s.getUserAgentString() + " HirtVideosTV/1.0");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                // Stay inside the app for the video site (and its subdomains).
                if (host != null && siteHost != null
                        && (host.equals(siteHost) || (siteDomain != null && host.endsWith(siteDomain)))) {
                    return false;
                }
                // Anything else: let Android decide (or ignore if nothing can open it).
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                injectNav();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                webView.setVisibility(View.GONE);
                view.requestFocus();
            }

            @Override
            public void onHideCustomView() {
                exitFullscreenView();
            }
        });

        // Offer voice search to the site only when a speech recognizer exists.
        if (new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).resolveActivity(getPackageManager()) != null) {
            webView.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void voiceSearch() {
                    runOnUiThread(() -> startVoiceSearch());
                }
            }, "HirtTV");
        }

        webView.requestFocus();
        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(siteUrl);
        }
    }

    private void startVoiceSearch() {
        // On Android 10 (a Sony BRAVIA) Google's voice window hears the words but
        // stays open without giving them back, so there the app listens itself.
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.Q && SpeechRecognizer.isRecognitionAvailable(this)) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                listen();
            } else {
                requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_MICROPHONE);
            }
            return;
        }
        askVoiceWindow();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQ_MICROPHONE) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) listen();
        else askVoiceWindow();
    }

    private void listen() {
        stopListening();
        voiceBox = new TextView(this);
        voiceBox.setTextColor(Color.WHITE);
        voiceBox.setBackgroundColor(0xE62F2A26);
        voiceBox.setTextSize(28);
        voiceBox.setGravity(Gravity.CENTER);
        voiceBox.setPadding(60, 50, 60, 50);
        voiceBox.setText("Getting ready…");
        root.addView(voiceBox, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        recognizer.setRecognitionListener(new RecognitionListener() {
            private String heard = "";

            private String best(Bundle bundle) {
                ArrayList<String> found = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                return found == null || found.isEmpty() ? "" : found.get(0).trim();
            }

            @Override
            public void onReadyForSpeech(Bundle params) {
                if (voiceBox != null) voiceBox.setText("Say what to look for");
            }

            @Override
            public void onPartialResults(Bundle partial) {
                String text = best(partial);
                if (text.isEmpty() || voiceBox == null) return;
                heard = text;
                voiceBox.setText(text);
            }

            @Override
            public void onResults(Bundle results) {
                String text = best(results);
                finish(text.isEmpty() ? heard : text, 0);
            }

            @Override
            public void onError(int error) {
                android.util.Log.w("HirtVideosTV", "voice search error " + error);
                finish(heard, error);
            }

            private void finish(String text, int error) {
                if (text.isEmpty()) {
                    endVoice(error == 0 || error == SpeechRecognizer.ERROR_NO_MATCH
                            || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                            ? "Didn’t catch that. Try again." : "Voice search isn’t working (" + error + ").");
                    return;
                }
                stopListening();
                searchFor(text);
            }

            @Override public void onBeginningOfSpeech() { }
            @Override public void onRmsChanged(float rms) { }
            @Override public void onBufferReceived(byte[] buffer) { }
            @Override public void onEndOfSpeech() { }
            @Override public void onEvent(int type, Bundle params) { }
        });

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        recognizer.startListening(intent);
        handler.postDelayed(() -> endVoice("Voice search didn’t answer. Try again."), VOICE_TIMEOUT_MS);
    }

    /** Stop listening, and show why for a moment. */
    private void endVoice(String message) {
        handler.removeCallbacksAndMessages(null);
        if (recognizer != null) recognizer.destroy();
        recognizer = null;
        if (voiceBox == null) return;
        voiceBox.setText(message);
        handler.postDelayed(this::stopListening, VOICE_MESSAGE_MS);
    }

    private void stopListening() {
        handler.removeCallbacksAndMessages(null);
        if (recognizer != null) recognizer.destroy();
        recognizer = null;
        if (voiceBox != null) root.removeView(voiceBox);
        voiceBox = null;
    }

    /** Google's voice window, which answers in onActivityResult. */
    private void askVoiceWindow() {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Search videos");
        try {
            startActivityForResult(intent, REQ_VOICE);
        } catch (Exception ignored) { }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_VOICE || resultCode != RESULT_OK || data == null) return;
        ArrayList<String> results = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (results == null || results.isEmpty()) return;
        searchFor(results.get(0));
    }

    private void searchFor(String text) {
        js("window.__tvVoiceResult && window.__tvVoiceResult(" + JSONObject.quote(text) + ")");
    }

    private void injectNav() {
        if (navScript != null) webView.evaluateJavascript(navScript, null);
    }

    private void exitFullscreenView() {
        if (customView == null) return;
        root.removeView(customView);
        customView = null;
        webView.setVisibility(View.VISIBLE);
        if (customViewCallback != null) customViewCallback.onCustomViewHidden();
        customViewCallback = null;
        webView.requestFocus();
        webView.evaluateJavascript("window.__tvRefocus && window.__tvRefocus()", null);
    }

    private void js(String code) {
        webView.evaluateJavascript(code, null);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();

        // Back while listening only stops that.
        if (voiceBox != null && code == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) stopListening();
            return true;
        }

        // While a video is full screen, key events go to the native video view,
        // not the page, so translate the remote buttons into player actions here.
        if (customView != null) {
            if (event.getAction() != KeyEvent.ACTION_DOWN) {
                return code == KeyEvent.KEYCODE_BACK || isPlayerKey(code) || super.dispatchKeyEvent(event);
            }
            switch (code) {
                case KeyEvent.KEYCODE_BACK:
                    js("document.exitFullscreen && document.exitFullscreen().catch(function(){})");
                    exitFullscreenView();
                    return true;
                case KeyEvent.KEYCODE_DPAD_CENTER:
                case KeyEvent.KEYCODE_ENTER:
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                case KeyEvent.KEYCODE_SPACE:
                    js("window.__tvPlayer && window.__tvPlayer('toggle')");
                    return true;
                case KeyEvent.KEYCODE_MEDIA_PLAY:
                    js("window.__tvPlayer && window.__tvPlayer('play')");
                    return true;
                case KeyEvent.KEYCODE_MEDIA_PAUSE:
                    js("window.__tvPlayer && window.__tvPlayer('pause')");
                    return true;
                case KeyEvent.KEYCODE_DPAD_RIGHT:
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                    js("window.__tvPlayer && window.__tvPlayer('seek', 10)");
                    return true;
                case KeyEvent.KEYCODE_DPAD_LEFT:
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                    js("window.__tvPlayer && window.__tvPlayer('seek', -10)");
                    return true;
                default:
                    return super.dispatchKeyEvent(event);
            }
        }

        // Media buttons on the remote work on the page too.
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            switch (code) {
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                    js("window.__tvPlayer && window.__tvPlayer('toggle')");
                    return true;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                    js("window.__tvPlayer && window.__tvPlayer('seek', 30)");
                    return true;
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                    js("window.__tvPlayer && window.__tvPlayer('seek', -30)");
                    return true;
            }
        }

        if (code == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                // Let the page handle Back first (close a menu, leave full screen…).
                webView.evaluateJavascript("(window.__tvBack && window.__tvBack()) ? 'y' : 'n'", result -> {
                    if (result != null && result.contains("y")) return;
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        finish();
                    }
                });
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    /** ".example.com" for "video.example.com"; ".example.com" for "example.com". */
    private static String parentDomain(String host) {
        if (host == null) return null;
        int first = host.indexOf('.');
        return first != host.lastIndexOf('.') ? host.substring(first) : "." + host;
    }

    private static boolean isPlayerKey(int code) {
        return code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER
                || code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT
                || code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_SPACE
                || code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE
                || code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD || code == KeyEvent.KEYCODE_MEDIA_REWIND;
    }

    @Override
    protected void onPause() {
        super.onPause();
        stopListening();
        // Pause playback when the user presses Home or the TV switches inputs.
        js("document.querySelectorAll('video').forEach(function(v){v.pause()})");
        webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        webView.destroy();
        super.onDestroy();
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return null;
        }
    }
}
