package com.weride

import android.os.Build
import android.telephony.SmsManager
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Sms — the SOS text to the rider's own emergency contacts, sent from this phone's SIM (SEND_SMS).
 * JS (app/src/services/sosSms.ts) sanitizes the address and builds the body; this just hands the parts
 * to the carrier. iOS cannot do this at all — the JS side keeps the composer there.
 */
class SmsModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "Sms"

  @ReactMethod
  fun send(address: String, body: String, promise: Promise) {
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
      if (parts.size <= 1) {
        sms.sendTextMessage(address, null, body, null, null)
      } else {
        sms.sendMultipartTextMessage(address, null, parts, null, null)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      // No address in the log: emergency contact numbers are PII.
      Log.w("WeRideSms", "SOS text failed: ${e.javaClass.name}: ${e.message}", e)
      promise.reject("sms_failed", "${e.javaClass.simpleName}: ${e.message}")
    }
  }
}
