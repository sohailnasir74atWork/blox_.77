package com.bloxfruitevalues

import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

/**
 * Sign in with Roblox (2026-12-15): opens Roblox's login page in a Chrome
 * Custom Tab on top of the app instead of switching to the browser app. The
 * tab shares Chrome's Roblox login. The page sends the player back with
 * bloxvalues://roblox-login (intent filter, MainActivity singleTask), which
 * brings MainActivity forward and closes the tab; JS (Helper/robloxLink.js)
 * hears it through Linking as before. Resolves null: the result comes by link.
 */
class RobloxAuthTabModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "RobloxAuthTab"

  @ReactMethod
  fun open(url: String, @Suppress("UNUSED_PARAMETER") callbackScheme: String, promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "No activity")
      return
    }
    activity.runOnUiThread {
      try {
        CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(activity, Uri.parse(url))
        promise.resolve(null)
      } catch (e: Exception) {
        promise.reject("no_browser", e)
      }
    }
  }
}

class RobloxAuthTabPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(RobloxAuthTabModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
