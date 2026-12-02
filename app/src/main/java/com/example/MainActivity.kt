package com.example

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.viewinterop.AndroidView
import com.example.ui.theme.MyApplicationTheme
import org.json.JSONObject
import java.io.ByteArrayInputStream

private const val ASSET_HOST = "https://appassets.androidplatform.net"

class MainActivity : ComponentActivity() {
  private var gameWebView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()

    onBackPressedDispatcher.addCallback(
      this,
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          val wv = gameWebView
          if (wv != null) {
            wv.evaluateJavascript("window.onAndroidBack ? window.onAndroidBack() : false") { result ->
              if (result != "true") {
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
                isEnabled = true
              }
            }
          } else {
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
          }
        }
      },
    )

    setContent {
      MyApplicationTheme {
        val insets = WindowInsets.safeDrawing.asPaddingValues()
        val density = LocalDensity.current
        val topDp = with(density) { insets.calculateTopPadding().value }
        val bottomDp = with(density) { insets.calculateBottomPadding().value }

        Box(modifier = Modifier.fillMaxSize().background(ComposeColor(0xFF1E2A5A))) {
          PahlevanWebView(
            topInsetDp = topDp,
            bottomInsetDp = bottomDp,
            onWebViewCreated = { gameWebView = it },
          )
        }
      }
    }
  }

  override fun onPause() {
    super.onPause()
    gameWebView?.evaluateJavascript(
      "window.onAndroidLifecycle && window.onAndroidLifecycle('pause')",
      null,
    )
    gameWebView?.onPause()
  }

  override fun onResume() {
    super.onResume()
    gameWebView?.onResume()
    gameWebView?.evaluateJavascript(
      "window.onAndroidLifecycle && window.onAndroidLifecycle('resume')",
      null,
    )
  }

  override fun onDestroy() {
    gameWebView?.destroy()
    gameWebView = null
    super.onDestroy()
  }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun PahlevanWebView(
  topInsetDp: Float,
  bottomInsetDp: Float,
  onWebViewCreated: (WebView) -> Unit,
) {
  AndroidView(
    modifier = Modifier.fillMaxSize(),
    factory = { context ->
      WebView(context).apply {
        layoutParams =
          ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
          )
        setBackgroundColor(Color.parseColor("#1E2A5A"))
        overScrollMode = WebView.OVER_SCROLL_NEVER

        settings.apply {
          javaScriptEnabled = true
          domStorageEnabled = true
          mediaPlaybackRequiresUserGesture = false
          allowFileAccess = false
          allowContentAccess = false
          cacheMode = WebSettings.LOAD_DEFAULT
          useWideViewPort = true
          loadWithOverviewMode = true
        }

        val bridge = AndroidNativeBridge(context, this)
        addJavascriptInterface(bridge, "AndroidNativeBridge")

        webViewClient =
          object : WebViewClient() {
            override fun shouldInterceptRequest(
              view: WebView?,
              request: WebResourceRequest?,
            ): WebResourceResponse? {
              val url = request?.url ?: return null
              if (url.scheme == "https" && url.host == "appassets.androidplatform.net") {
                val rawPath = url.path?.removePrefix("/assets/") ?: return null
                val assetPath = if (rawPath.isEmpty()) "www/index.html" else rawPath
                return try {
                  val stream = context.assets.open(assetPath)
                  WebResourceResponse(guessMimeType(assetPath), "UTF-8", stream)
                } catch (_: Exception) {
                  WebResourceResponse(
                    "text/plain",
                    "UTF-8",
                    404,
                    "Not Found",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0)),
                  )
                }
              }
              return super.shouldInterceptRequest(view, request)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
              super.onPageFinished(view, url)
              view?.evaluateJavascript(
                "window.setSafeAreaInsets && window.setSafeAreaInsets($topInsetDp, $bottomInsetDp)",
                null,
              )
            }
          }

        loadUrl("$ASSET_HOST/assets/www/index.html")
        onWebViewCreated(this)
      }
    },
  )

  LaunchedEffect(topInsetDp, bottomInsetDp) {
    // Re-sync insets if system bars change
  }
}

private fun guessMimeType(path: String): String =
  when {
    path.endsWith(".html") -> "text/html"
    path.endsWith(".js") || path.endsWith(".mjs") -> "application/javascript"
    path.endsWith(".css") -> "text/css"
    path.endsWith(".ttf") -> "font/ttf"
    path.endsWith(".svg") -> "image/svg+xml"
    path.endsWith(".png") -> "image/png"
    path.endsWith(".json") -> "application/json"
    else -> "application/octet-stream"
  }

/**
 * NativeBridge implementation for Android WebView.
 * Replace mock implementations below with Tapsell/Adivery Ad SDKs and Cafe Bazaar Poolakey IAP SDK.
 */
class AndroidNativeBridge(
  private val context: Context,
  private val webView: WebView,
) {
  private val mainHandler = Handler(Looper.getMainLooper())

  private fun resolveJs(callbackId: String, payload: JSONObject) {
    val quoted = JSONObject.quote(payload.toString())
    mainHandler.post {
      webView.evaluateJavascript("window.__nativeResolve('$callbackId', $quoted)", null)
    }
  }

  @JavascriptInterface
  fun isAdReady(): Boolean = true

  @JavascriptInterface
  fun showRewardedAd(placement: String, callbackId: String) {
    // MOCK: Replace with TapsellPlus.showRewardedVideo(...) / Adivery.show(...)
    Log.d("PahlevanBridge", "Mock Rewarded Ad requested for placement=$placement")
    mainHandler.postDelayed({
      val res = JSONObject().apply {
        put("ok", true)
        put("rewarded", true)
        put("placement", placement)
      }
      resolveJs(callbackId, res)
    }, 1200)
  }

  @JavascriptInterface
  fun showInterstitialAd(placement: String, callbackId: String) {
    // MOCK: Replace with TapsellPlus.showInterstitial(...) / Adivery.show(...)
    Log.d("PahlevanBridge", "Mock Interstitial Ad requested for placement=$placement")
    mainHandler.postDelayed({
      val res = JSONObject().apply {
        put("ok", true)
        put("shown", true)
      }
      resolveJs(callbackId, res)
    }, 600)
  }

  @JavascriptInterface
  fun purchaseProduct(productId: String, callbackId: String) {
    // MOCK: Replace with Cafe Bazaar Poolakey payment.purchaseProduct(activity, PurchaseRequest(productId))
    Log.d("PahlevanBridge", "Mock Bazaar Purchase requested for productId=$productId")
    mainHandler.postDelayed({
      val res = JSONObject().apply {
        put("ok", true)
        put("productId", productId)
        put("token", "mock_poolakey_token_${System.currentTimeMillis()}")
      }
      resolveJs(callbackId, res)
    }, 450)
  }

  @JavascriptInterface
  fun consumeProduct(productId: String, token: String, callbackId: String) {
    // MOCK: Replace with Poolakey payment.consumeProduct(token)
    val res = JSONObject().apply {
      put("ok", true)
      put("consumed", true)
    }
    resolveJs(callbackId, res)
  }

  @JavascriptInterface
  fun restorePurchases(callbackId: String) {
    // MOCK: Replace with Poolakey payment.getPurchasedProducts()
    val res = JSONObject().apply {
      put("ok", true)
      put("restoredIds", org.json.JSONArray())
    }
    resolveJs(callbackId, res)
  }

  @JavascriptInterface
  fun logAnalyticsEvent(name: String, jsonParams: String) {
    Log.d("PahlevanAnalytics", "event=$name params=$jsonParams")
  }

  @JavascriptInterface
  fun vibrate(ms: Long) {
    val dur = ms.coerceIn(5L, 120L)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
      vm?.defaultVibrator?.vibrate(
        VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE),
      )
    } else {
      @Suppress("DEPRECATION")
      val vib = context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vib?.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE))
      } else {
        @Suppress("DEPRECATION")
        vib?.vibrate(dur)
      }
    }
  }

  @JavascriptInterface
  fun shareScore(text: String) {
    mainHandler.post {
      val intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
      }
      context.startActivity(Intent.createChooser(intent, "اشتراک‌گذاری امتیاز پهلوان"))
    }
  }
}
