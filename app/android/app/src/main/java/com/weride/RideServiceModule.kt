package com.weride

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * RideService — the foreground service that keeps a ride alive while the app is in the background.
 *
 * Android kills a backgrounded app within minutes, and the rider's position then stops
 * flowing, so the crew sees them as gone. A foreground service with an ongoing
 * "Ride in progress" notification is the platform's answer: the process stays alive, the
 * rider always knows the ride is being tracked, and the location service may run in the
 * background ("Allow all the time").
 */
class RideService : Service() {

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: DEFAULT_TITLE
    val body = intent?.getStringExtra(EXTRA_BODY) ?: DEFAULT_BODY
    val notification = buildNotification(title, body)
    // Android 14+ (target 34) requires the foreground service type at startForeground
    // when the service declares foregroundServiceType=location in the manifest.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    // START_STICKY: if Android kills the process, the ride comes back (the JS side
    // re-asserts its subscription when it comes back).
    return START_STICKY
  }

  private fun buildNotification(title: String, body: String): Notification {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Ride in progress", NotificationManager.IMPORTANCE_LOW),
      )
    }
    // Tapping the notification brings the rider back to the ride.
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    val contentIntent = launch?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(title)
      .setContentText(body)
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setOngoing(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setContentIntent(contentIntent)
      .build()
  }

  companion object {
    const val CHANNEL_ID = "weride_ride"
    const val NOTIFICATION_ID = 4711
    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    const val DEFAULT_TITLE = "Ride in progress"
    const val DEFAULT_BODY = "WeRide is tracking this ride"
  }
}

/**
 * WeRideRideService — the JS bridge for the foreground service: start it when the ride
 * goes live, stop it when the ride ends or the rider leaves.
 */
class RideServiceModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  init {
    instance = this
  }

  override fun getName() = "WeRideRideService"

  @ReactMethod
  fun start(title: String?, body: String?) {
    val context = reactApplicationContext.applicationContext
    val intent = Intent(context, RideService::class.java)
      .putExtra(RideService.EXTRA_TITLE, title ?: RideService.DEFAULT_TITLE)
      .putExtra(RideService.EXTRA_BODY, body ?: RideService.DEFAULT_BODY)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    } catch (e: Exception) {
      // Never crash the ride over a notification: the app still tracks in the foreground.
      android.util.Log.w("WeRideRideService", "could not start the ride service: ${e.message}")
    }
  }

  @ReactMethod
  fun stop() {
    val context = reactApplicationContext.applicationContext
    try {
      context.stopService(Intent(context, RideService::class.java))
    } catch (e: Exception) {
      android.util.Log.w("WeRideRideService", "could not stop the ride service: ${e.message}")
    }
  }

  /** JS turns this on only while the Live map of a live ride is focused. */
  @ReactMethod
  fun setRideActive(active: Boolean) {
    MainActivity.setRideActive(active)
  }

  override fun invalidate() {
    MainActivity.setRideActive(false)
    if (instance === this) instance = null
    super.invalidate()
  }

  private fun emitPiPChanged(isInPiP: Boolean) {
    try {
      reactApplicationContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(PIP_EVENT, isInPiP)
    } catch (e: Exception) {
      android.util.Log.w("WeRidePiP", "could not emit PiP state: ${e.message}")
    }
  }

  companion object {
    private const val PIP_EVENT = "WeRideRidePiP"

    @Volatile
    private var instance: RideServiceModule? = null

    fun notifyPiPChanged(isInPiP: Boolean) {
      instance?.emitPiPChanged(isInPiP)
    }
  }
}
