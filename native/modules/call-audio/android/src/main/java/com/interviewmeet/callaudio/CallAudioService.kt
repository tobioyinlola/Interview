package com.interviewmeet.callaudio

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

/** Android asks for a visible notification while an app listens to the phone's sound. From Android 14
 *  it must be showing before the sound can be opened, so `whenShown` runs only after that. */
class CallAudioService : Service() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val ready = whenShown
    whenShown = null
    try {
      val note = notification()
      when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ->
          startForeground(
            NOTE,
            note,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or
              ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
          )
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ->
          startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        else -> startForeground(NOTE, note)
      }
      ready?.invoke(null)
    } catch (e: Exception) {
      ready?.invoke(e)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun notification(): Notification {
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
          NotificationChannel(CHANNEL, "Live interview", NotificationManager.IMPORTANCE_LOW)
        )
        Notification.Builder(this, CHANNEL)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(this)
      }
    return builder
      .setContentTitle("Interview in progress")
      .setContentText("InterviewMeet is listening")
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentIntent(open)
      .setOngoing(true)
      .build()
  }

  companion object {
    private const val CHANNEL = "live-interview"
    private const val NOTE = 20242

    @Volatile private var whenShown: ((Exception?) -> Unit)? = null

    fun start(context: Context, then: (Exception?) -> Unit) {
      whenShown = then
      val intent = Intent(context, CallAudioService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    }

    fun stop(context: Context) {
      whenShown = null
      context.stopService(Intent(context, CallAudioService::class.java))
    }
  }
}
