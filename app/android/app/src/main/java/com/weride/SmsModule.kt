package com.weride

import android.os.Build
import android.telephony.SmsManager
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
      // Long or non-GSM-7 texts are split into valid parts; Unicode shortens the per-part limit.
      val parts = sms.divideMessage(body)
      sms.sendMultipartTextMessage(address, null, parts, null, null)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("sms_failed", e)
    }
  }
}
