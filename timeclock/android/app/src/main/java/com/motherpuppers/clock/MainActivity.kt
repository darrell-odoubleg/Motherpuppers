package com.motherpuppers.clock

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature

/**
 * Mother Puppers Timeclock: thepack.motherpuppers.net/timeclock/phone full screen. Only a person's own
 * clock. The location is read by the page when Clock in / Clock out is tapped, never in the background.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var bio: BioKey
    private val home = Uri.parse(BuildConfig.BASE_URL)
    private var waiting: Pair<String, GeolocationPermissions.Callback>? = null

    private val askLocation = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        waiting?.let { (origin, answer) -> answer.invoke(origin, mayLocate(), false) }
        waiting = null
    }

    private fun mayLocate() = LOCATION.any { ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = FrameLayout(this)
        webView = WebView(this)
        root.addView(webView)
        setContentView(root)

        // Android 15 draws apps edge to edge; keep the page clear of the bars and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false   // the offline page in assets still opens
            setSupportZoom(false)
            userAgentString = "$userAgentString MPTimeclock/${BuildConfig.VERSION_NAME}"
        }
        // Passkeys for thepack.motherpuppers.net (its /.well-known/assetlinks.json names this app).
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(webView.settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP)
        }
        CookieManager.getInstance().setAcceptCookie(true)
        bio = BioKey(this) { r -> webView.evaluateJavascript("window.TCBio && TCBio($r)", null) }
        webView.addJavascriptInterface(AppBridge(), "MPApp")
        webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                when {
                    Uri.parse(origin).host != home.host -> callback.invoke(origin, false, false)
                    mayLocate() -> callback.invoke(origin, true, false)
                    else -> { waiting = origin to callback; askLocation.launch(LOCATION) }
                }
            }
        }
        webView.webViewClient = object : WebViewClient() {
            // Only the clock opens in the app; anything else goes to the phone's browser.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.scheme == "https" && url.host == home.host && url.path == home.path) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, url)) } catch (_: ActivityNotFoundException) { }
                return true
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) view.loadUrl("file:///android_asset/offline.html")
            }
        }

        webView.loadUrl(home.toString())
        // Asked when the app opens, so the question isn't in the way when it's time to clock in.
        if (savedInstanceState == null && !mayLocate()) askLocation.launch(LOCATION)
    }

    override fun onResume() { super.onResume(); webView.onResume() }

    override fun onPause() { webView.onPause(); CookieManager.getInstance().flush(); super.onPause() }

    override fun onDestroy() { webView.destroy(); super.onDestroy() }

    private inner class AppBridge {
        @JavascriptInterface
        fun retry() { runOnUiThread { webView.loadUrl(home.toString()) } }
        @JavascriptInterface
        fun bioStatus(): String = bio.status()
        @JavascriptInterface
        fun bioMake(code: String) { runOnUiThread { bio.make(code) } }
        @JavascriptInterface
        fun bioSign(code: String) { runOnUiThread { bio.sign(code) } }
        @JavascriptInterface
        fun bioForget() { bio.forget() }
    }

    private companion object {
        val LOCATION = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
    }
}
