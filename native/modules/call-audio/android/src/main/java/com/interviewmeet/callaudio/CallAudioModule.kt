package com.interviewmeet.callaudio

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.jni.NativeArrayBuffer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.ByteBuffer
import java.nio.ByteOrder

private const val ASK = 20243

/** The sound the phone itself is playing (the interviewer, when the call app allows it), as 16-bit
 *  mono PCM. Android 10 and newer; the person agrees on Android's own screen each time. Only sound is
 *  read: no picture of the screen is ever taken. The microphone is handled by expo-audio. */
class CallAudioModule : Module() {
  private var waiting: Promise? = null
  private var rate = 24000
  private var projection: MediaProjection? = null

  @Volatile private var recorder: AudioRecord? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("CallAudio")
    Events("frame", "ended")

    Function("supported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

    AsyncFunction("start") { sampleRate: Int, promise: Promise ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        promise.reject(CodedException("unsupported", "This needs Android 10 or newer.", null))
        return@AsyncFunction
      }
      if (waiting != null || recorder != null) {
        promise.reject(CodedException("busy", "Already listening.", null))
        return@AsyncFunction
      }
      val activity = appContext.throwingActivity
      val manager = context.getSystemService(MediaProjectionManager::class.java)
      rate = sampleRate
      waiting = promise
      activity.startActivityForResult(manager.createScreenCaptureIntent(), ASK)
    }

    OnActivityResult { _, (requestCode, resultCode, data) ->
      if (requestCode == ASK) answered(resultCode, data)
    }

    Function("stop") { stop() }

    OnDestroy { stop() }
  }

  private fun answered(resultCode: Int, data: Intent?) {
    val promise = waiting ?: return
    if (resultCode != Activity.RESULT_OK || data == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      waiting = null
      promise.reject(CodedException("cancelled", "Listening to the phone was not allowed.", null))
      return
    }
    CallAudioService.start(context) { problem ->
      waiting = null
      try {
        if (problem != null) throw problem
        open(resultCode, data)
        promise.resolve(null)
      } catch (e: Exception) {
        stop()
        promise.reject(CodedException("failed", "The phone's sound could not be opened.", e))
      }
    }
  }

  @SuppressLint("MissingPermission") // asked for in JavaScript before start()
  @RequiresApi(Build.VERSION_CODES.Q)
  private fun open(resultCode: Int, data: Intent) {
    val manager = context.getSystemService(MediaProjectionManager::class.java)
    val source = manager.getMediaProjection(resultCode, data)
      ?: throw IllegalStateException("no projection")
    projection = source
    source.registerCallback(
      object : MediaProjection.Callback() {
        override fun onStop() { // from the phone's status bar
          if (projection === source) {
            ended()
          }
        }
      },
      Handler(Looper.getMainLooper())
    )
    val wanted = AudioPlaybackCaptureConfiguration.Builder(source)
      .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
      .addMatchingUsage(AudioAttributes.USAGE_GAME)
      .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
      .build()
    val format = AudioFormat.Builder()
      .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
      .setSampleRate(rate)
      .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
      .build()
    val bytes = rate / 5 // a tenth of a second
    val least = AudioRecord.getMinBufferSize(
      rate,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )
    val rec = AudioRecord.Builder()
      .setAudioPlaybackCaptureConfig(wanted)
      .setAudioFormat(format)
      .setBufferSizeInBytes(maxOf(least * 2, bytes * 2))
      .build()
    rec.startRecording()
    recorder = rec
    Thread({ pump(rec, bytes) }, "call-audio").start()
  }

  private fun pump(rec: AudioRecord, bytes: Int) {
    try {
      while (recorder === rec) {
        val buffer = ByteBuffer.allocateDirect(bytes).order(ByteOrder.nativeOrder())
        val n = rec.read(buffer, bytes, AudioRecord.READ_BLOCKING)
        if (n < 0) {
          if (recorder === rec) ended() // not because we stopped it
          break
        }
        if (n == 0 || recorder !== rec) continue
        buffer.limit(n)
        sendEvent("frame", mapOf("data" to NativeArrayBuffer(buffer.slice())))
      }
    } finally {
      rec.release() // by the only thread that reads it
    }
  }

  private fun ended() {
    stop()
    sendEvent("ended", emptyMap<String, Any?>())
  }

  private fun stop() {
    val rec = recorder
    recorder = null
    try {
      rec?.stop()
    } catch (_: IllegalStateException) {
      // already stopped
    }
    val source = projection
    projection = null
    source?.stop()
    appContext.reactContext?.let { CallAudioService.stop(it) }
  }
}
