package com.weride

import android.content.Context
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Locale

/**
 * WeRideTts — voice guidance with the platform's own TextToSpeech engine.
 *
 * Deliberately dependency-free: no third-party TTS library, so there is nothing new
 * to keep compatible with RN 0.73 / the old architecture. Guidance ducks (but does
 * not kill) whatever the rider is listening to, via
 * AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK, and releases the engine with the module.
 *
 * The JS layer owns WHAT to say and WHEN (spec M5.6); this module only speaks.
 */
class TtsModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "WeRideTts"

  private var tts: TextToSpeech? = null
  private var ready = false
  private var focusRequest: AudioFocusRequest? = null
  /** Crew voice (STREAM_VOICE_CALL) volume before the announcement ducked it. */
  private var savedVoiceVolume = -1

  private val audioManager: AudioManager? =
    reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private val focusListener = AudioManager.OnAudioFocusChangeListener { /* guidance is fire-and-forget */ }

  init {
    tts = TextToSpeech(reactApplicationContext) { status ->
      if (status == TextToSpeech.SUCCESS) {
        val engine = tts
        engine?.language = Locale.getDefault()
        engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) = Unit
          override fun onDone(utteranceId: String?) {
            restoreCrewVoice()
            abandonFocus()
          }
          @Deprecated("Deprecated in Java")
          override fun onError(utteranceId: String?) {
            restoreCrewVoice()
            abandonFocus()
          }
        })
        ready = true
      } else {
        ready = false
      }
    }
  }

  /** True once the engine initialised and its language is usable. */
  @ReactMethod
  fun isReady(promise: Promise) {
    val engine = tts
    val usable = ready && engine != null && try {
      val r = engine.isLanguageAvailable(Locale.getDefault())
      r >= TextToSpeech.LANG_AVAILABLE
    } catch (e: Exception) {
      false
    }
    promise.resolve(usable)
  }

  /** Speak one announcement. DUMP_QUEUE_FLUSH: a newer instruction replaces an older one. */
  @ReactMethod
  fun speak(text: String, promise: Promise) {
    val engine = tts
    if (!ready || engine == null || text.isBlank()) {
      promise.resolve(false)
      return
    }
    try {
      requestDuck()
      duckCrewVoice()
      val utteranceId = "weride-" + System.currentTimeMillis()
      val result = engine.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), utteranceId)
      promise.resolve(result == TextToSpeech.SUCCESS)
    } catch (e: Exception) {
      abandonFocus()
      promise.resolve(false)
    }
  }

  /** Stop any announcement in flight (mute toggled, PTT started, ride ended). */
  @ReactMethod
  fun stop() {
    try {
      tts?.stop()
    } finally {
      restoreCrewVoice()
      abandonFocus()
    }
  }

  /**
   * Navigation announcements duck the crew's voice call (STREAM_VOICE_CALL), not just
   * media: with push-to-talk on, the instruction has to be heard over the rider
   * talking. Restored as soon as the utterance ends or is stopped. MODIFY_AUDIO_SETTINGS
   * is a normal permission (no runtime prompt).
   */
  private fun duckCrewVoice() {
    val am = audioManager ?: return
    try {
      if (savedVoiceVolume >= 0) return // already ducked
      val max = am.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL)
      val current = am.getStreamVolume(AudioManager.STREAM_VOICE_CALL)
      if (current <= 0) return
      savedVoiceVolume = current
      am.setStreamVolume(
        AudioManager.STREAM_VOICE_CALL,
        maxOf(1, (current * 0.3f).toInt()),
        0,
      )
    } catch (e: Exception) {
      savedVoiceVolume = -1
    }
  }

  private fun restoreCrewVoice() {
    val am = audioManager ?: return
    val restore = savedVoiceVolume
    if (restore < 0) return
    savedVoiceVolume = -1
    try {
      am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, restore, 0)
    } catch (e: Exception) {
      // best effort
    }
  }

  override fun invalidate() {
    try {
      tts?.stop()
      tts?.shutdown()
    } catch (e: Exception) {
      // shutting down a half-initialised engine must never crash the app
    }
    tts = null
    ready = false
    restoreCrewVoice()
    abandonFocus()
    super.invalidate()
  }

  private fun requestDuck() {
    val am = audioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
          .setOnAudioFocusChangeListener(focusListener)
          .setWillPauseWhenDucked(false)
          .build()
        focusRequest = request
        am.requestAudioFocus(request)
      } else {
        @Suppress("DEPRECATION")
        am.requestAudioFocus(
          focusListener,
          AudioManager.STREAM_MUSIC,
          AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK,
        )
      }
    } catch (e: Exception) {
      // focus is best-effort: never block the announcement
    }
  }

  private fun abandonFocus() {
    val am = audioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        focusRequest?.let { am.abandonAudioFocusRequest(it) }
        focusRequest = null
      } else {
        @Suppress("DEPRECATION")
        am.abandonAudioFocus(focusListener)
      }
    } catch (e: Exception) {
      // ignore
    }
  }
}
