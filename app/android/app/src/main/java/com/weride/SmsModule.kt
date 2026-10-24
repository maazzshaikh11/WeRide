package com.weride

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Sms — the SOS text to the rider's own emergency contacts, sent from this phone's SIM (SEND_SMS).
 * JS (app/src/services/sosSms.ts) sanitizes the address and builds the body; this hands the parts to the
 * carrier and resolves with what the carrier said: {status:'sent'} once every part reported RESULT_OK,
 * {status:'unknown', code?} when a receipt was rejected or none came within 15 s. A sent receipt means the
 * OS/carrier accepted the text for delivery — not that the contact read it.
 */
class SmsModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "Sms"

  @ReactMethod
  fun send(address: String, body: String, promise: Promise) {
    val receipt = SentReceipt(promise)
    try {
      val sms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        reactApplicationContext.getSystemService(SmsManager::class.java)
      } else {
        @Suppress("DEPRECATION")
        SmsManager.getDefault()
      }
      // Short text (the SOS words are one GSM part): sendTextMessage. The multipart
      // call makes Android read the SIM group id, which throws
      // SecurityException(getGroupIdLevel1) when the app has no READ_PHONE_STATE —
      // a real failure on a Pixel 7a. Long/Unicode texts still need the multipart API.
      val parts = sms.divideMessage(body)
      // Arm before sending: a fast carrier receipt must not arrive before the receiver exists.
      val sentIntents = receipt.arm(parts.size)
      if (parts.size <= 1) {
        sms.sendTextMessage(address, null, body, sentIntents[0], null)
      } else {
        sms.sendMultipartTextMessage(address, null, parts, sentIntents, null)
      }
    } catch (e: Exception) {
      // No address in the log: emergency contact numbers are PII.
      Log.w(TAG, "SOS text failed: ${e.javaClass.name}: ${e.message}", e)
      receipt.reject("${e.javaClass.simpleName}: ${e.message}")
    }
  }

  /**
   * One message's sent-receipts. Resolves the promise exactly once (AtomicBoolean), then removes the
   * timeout and unregisters the receiver — so neither a stuck promise nor a leaked receiver survives.
   */
  private inner class SentReceipt(private val promise: Promise) {
    private val done = AtomicBoolean(false)
    private val handler = Handler(Looper.getMainLooper())
    // expected is written once in arm() (RN thread) before the send; accepted only on the main looper afterwards.
    private var expected = 1
    private var accepted = 0

    private val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        val code = resultCode
        if (code == Activity.RESULT_OK) {
          accepted++
          if (accepted >= expected) resolve("sent", null)
        } else {
          // No address in the log: emergency contact numbers are PII.
          Log.w(TAG, "carrier did not accept the SOS text: resultCode=$code")
          resolve("unknown", code)
        }
      }
    }

    /** Registers the receiver, starts the timeout and returns one sent PendingIntent per part. */
    fun arm(partCount: Int): ArrayList<PendingIntent> {
      expected = partCount
      val filter = IntentFilter(ACTION_SENT)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        // The receipt comes from the telephony process, not from this app, so EXPORTED — the action is
        // system-protected and the intent is package-scoped, so no other app can reach this receiver.
        reactApplicationContext.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
      } else {
        // shortcut: no export flag before API 33 (Android only requires it for apps targeting 33+), add one if minSdk rises
        reactApplicationContext.registerReceiver(receiver, filter)
      }
      handler.postDelayed({ resolve("unknown", null) }, TIMEOUT_MS)
      return ArrayList<PendingIntent>(partCount).also { list ->
        repeat(partCount) { list.add(pendingIntent()) }
      }
    }

    fun resolve(status: String, code: Int?) {
      if (!done.compareAndSet(false, true)) return
      teardown()
      val result = Arguments.createMap()
      result.putString("status", status)
      if (code != null) result.putInt("code", code)
      promise.resolve(result)
    }

    fun reject(message: String) {
      if (!done.compareAndSet(false, true)) return
      teardown()
      promise.reject("sms_failed", message)
    }

    private fun teardown() {
      handler.removeCallbacksAndMessages(null)
      try {
        reactApplicationContext.unregisterReceiver(receiver)
      } catch (e: IllegalArgumentException) {
        // Never registered (or already gone): nothing to unregister.
      }
    }

    private fun pendingIntent(): PendingIntent {
      // Package-scoped, and a fresh request code per part so a later SOS never inherits a receipt
      // that is still outstanding from this one.
      val intent = Intent(ACTION_SENT).setPackage(reactApplicationContext.packageName)
      return PendingIntent.getBroadcast(reactApplicationContext, SEQ.incrementAndGet(), intent, PendingIntent.FLAG_IMMUTABLE)
    }
  }

  companion object {
    private const val TAG = "WeRideSms"
    private const val ACTION_SENT = "android.provider.Telephony.SMS_SENT"
    private const val TIMEOUT_MS = 15_000L
    private val SEQ = AtomicInteger(0)
  }
}
