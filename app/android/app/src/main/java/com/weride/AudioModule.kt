package com.weride

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * WeRideAudio — audio routing the WebRTC stack doesn't do itself on Android:
 * crew voice plays on the voice-call stream (USAGE_VOICE_COMMUNICATION) and the
 * default route is the earpiece, which reads as "too quiet even at full volume".
 * Set the loudspeaker explicitly while the crew channel is live; restore the
 * rider's setting when it closes.
 */
class AudioModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "WeRideAudio"

  /** Call-stream volume before we raised it, restored when the channel closes. */
  private var savedCallVolume = -1

  @ReactMethod
  fun setSpeakerphone(on: Boolean, promise: Promise) {
    Log.d("WeRideAudio", "setSpeakerphone(on=$on)")
    try {
      val am = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      if (on) {
        savedCallVolume = am.getStreamVolume(AudioManager.STREAM_VOICE_CALL)
        am.mode = AudioManager.MODE_IN_COMMUNICATION
        // Android 12+: route explicitly — setSpeakerphoneOn is ignored when the
        // communication-device ownership is held elsewhere.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          am.availableCommunicationDevices
            .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
            ?.let { speaker -> am.setCommunicationDevice(speaker) }
        } else {
          @Suppress("DEPRECATION")
          am.isSpeakerphoneOn = true
        }
        am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, am.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL), 0)
      } else {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          am.clearCommunicationDevice()
        } else {
          @Suppress("DEPRECATION")
          am.isSpeakerphoneOn = false
        }
        am.mode = AudioManager.MODE_NORMAL
        if (savedCallVolume >= 0) {
          am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, savedCallVolume, 0)
          savedCallVolume = -1
        }
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("audio_failed", e)
    }
  }
}
