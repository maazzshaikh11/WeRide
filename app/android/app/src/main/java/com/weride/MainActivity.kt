package com.weride

import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.Rational
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "weride"

  /**
   * Orientation policy (docs/RESPONSIVE.md): phones are portrait-only, tablets (smallest width >= 600 dp, which
   * includes an unfolded foldable's inner screen) rotate freely. Applied before the first frame so a phone never
   * flashes in landscape, and again when the configuration changes (a foldable opening or closing).
   */
  private fun applyOrientationPolicy(config: Configuration = resources.configuration) {
    requestedOrientation =
        if (config.smallestScreenWidthDp < TABLET_MIN_SMALLEST_WIDTH_DP)
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    applyOrientationPolicy()
    current = this
    // react-native-screens must rebuild its fragments from the JS navigator;
    // Android restoring them after process death crashes before JS starts.
    super.onCreate(null)
  }

  override fun onResume() {
    super.onResume()
    current = this
    applyRidePiPParams()
  }

  override fun onDestroy() {
    if (current === this) current = null
    super.onDestroy()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    applyOrientationPolicy(newConfig)
  }

  /** Android 12+ auto-enters from the PiP params; older versions enter here. */
  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return
    if (!rideActive || isInPictureInPictureMode || isFinishing) return
    try {
      enterPictureInPictureMode(pipParams(autoEnter = false))
    } catch (e: Exception) {
      // A device that refuses PiP must still leave the ride tracking in the background.
      Log.w("WeRidePiP", "could not enter picture-in-picture: ${e.message}")
    }
  }

  override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    RideServiceModule.notifyPiPChanged(isInPictureInPictureMode)
  }

  private fun applyRidePiPParams() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    try {
      setPictureInPictureParams(pipParams(rideActive))
    } catch (e: Exception) {
      Log.w("WeRidePiP", "could not update picture-in-picture params: ${e.message}")
    }
  }

  private fun pipParams(autoEnter: Boolean): android.app.PictureInPictureParams {
    val builder = android.app.PictureInPictureParams.Builder()
      .setAspectRatio(Rational(9, 16))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setAutoEnterEnabled(autoEnter)
    }
    return builder.build()
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  companion object {
    /** Same threshold as the JS side (theme/responsive.ts TABLET_MIN_SIDE). */
    const val TABLET_MIN_SMALLEST_WIDTH_DP = 600

    /** Set from JS while the Live map of a live ride is focused. */
    @Volatile private var rideActive = false
    @Volatile private var current: MainActivity? = null

    fun setRideActive(active: Boolean) {
      rideActive = active
      val activity = current ?: return
      activity.runOnUiThread {
        if (current === activity) activity.applyRidePiPParams()
      }
    }
  }
}
