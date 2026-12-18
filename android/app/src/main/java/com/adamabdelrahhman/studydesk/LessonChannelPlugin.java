package com.adamabdelrahhman.studydesk;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Owns the lesson-reminder notification channel.
 *
 * Why this exists: on Android 8+ a channel's sound is frozen at the moment the
 * channel is first created. The web code used to create the channel itself, and
 * for "system default" it left the sound out, which makes a channel whose sound
 * is null, i.e. silent. Creating the channel again with a sound changes nothing
 * on a phone that already has it, so the choice could never take effect.
 *
 * The channel id carries a config version, so a phone that already has an older
 * channel gets a fresh one, and the sound is always set explicitly (the system
 * notification sound for "system default"). Every call reads the channel back
 * from Android and returns what Android actually stored.
 */
@CapacitorPlugin(name = "LessonChannels")
public class LessonChannelPlugin extends Plugin {

    @PluginMethod
    public void ensureChannel(PluginCall call) {
        JSObject info = LessonChannels.ensure(getContext(), call.getString("sound"));
        if (info == null) {
            call.reject("channel-unavailable");
            return;
        }
        call.resolve(info);
    }

    @PluginMethod
    public void channelState(PluginCall call) {
        JSObject info = LessonChannels.describe(getContext(), call.getString("sound"), false);
        if (info == null) {
            call.reject("channel-missing");
            return;
        }
        call.resolve(info);
    }

    @PluginMethod
    public void postTest(PluginCall call) {
        Integer id = call.getInt("id");
        JSObject info = LessonChannels.post(
            getContext(),
            call.getString("sound"),
            call.getString("title") != null ? call.getString("title") : "StudyDesk",
            call.getString("body") != null ? call.getString("body") : "",
            id != null ? id : LessonChannels.TEST_ID
        );
        if (info == null) {
            call.reject("post-failed");
            return;
        }
        call.resolve(info);
    }
}

/** Shared channel code: the plugin calls it, and the emulator self-test does too. */
final class LessonChannels {

    static final int TEST_ID = 990001;
    static final String TAG = "LessonChannels";

    /** Bumped whenever the channel configuration changes. */
    private static final String CHANNEL_VERSION = "v2";

    /** Channels created by builds that got the sound wrong; dropped on sight. */
    private static final String[] LEGACY_IDS = {
        "sd_lesson_system_v1", "sd_lesson_chime_v1", "sd_lesson_bell_v1", "studydesk_default"
    };

    private LessonChannels() {}

    static String key(String sound) {
        String s = sound == null ? "" : sound;
        if (s.contains("chime")) return "chime";
        if (s.contains("bell")) return "bell";
        return "system";
    }

    static String channelId(String sound) {
        return "sd_lesson_" + key(sound) + "_" + CHANNEL_VERSION;
    }

    static String label(String sound) {
        String k = key(sound);
        if ("chime".equals(k)) return "Chime";
        if ("bell".equals(k)) return "Bell";
        return "System default";
    }

    static Uri soundUri(Context context, String sound) {
        String k = key(sound);
        if ("chime".equals(k)) return Uri.parse("android.resource://" + context.getPackageName() + "/raw/studydesk_chime");
        if ("bell".equals(k)) return Uri.parse("android.resource://" + context.getPackageName() + "/raw/studydesk_bell");
        // Never leave the sound unset: an unset channel sound is silence.
        return Settings.System.DEFAULT_NOTIFICATION_URI;
    }

    private static AudioAttributes audioAttributes() {
        return new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();
    }

    private static NotificationManager manager(Context context) {
        return (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private static NotificationChannel build(Context context, String sound) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null;
        NotificationChannel channel = new NotificationChannel(
            channelId(sound),
            "Lessons: " + label(sound),
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("StudyDesk lesson reminders (" + label(sound) + ")");
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        channel.enableVibration(true);
        Uri uri = soundUri(context, sound);
        if (uri != null) channel.setSound(uri, audioAttributes());
        return channel;
    }

    private static boolean sameSound(NotificationChannel channel, Uri want) {
        if (want == null || channel == null) return false;
        Uri got = channel.getSound();
        return got != null && got.toString().equals(want.toString());
    }

    /**
     * Make sure the channel for this sound exists with that sound, and return
     * what Android actually stored for it.
     */
    static JSObject ensure(Context context, String sound) {
        NotificationManager nm = manager(context);
        if (nm == null) return null;

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return describe(context, sound, false);
        }

        String id = channelId(sound);
        Uri want = soundUri(context, sound);
        boolean recreated = false;

        for (String old : LEGACY_IDS) {
            if (!old.equals(id)) nm.deleteNotificationChannel(old);
        }

        android.content.SharedPreferences prefs =
            context.getSharedPreferences("studydesk_lesson_channels", Context.MODE_PRIVATE);
        NotificationChannel existing = nm.getNotificationChannel(id);
        String wrote = prefs.getString(id, null);

        if (existing == null || wrote == null || !sameSound(existing, want)) {
            if (existing != null) {
                nm.deleteNotificationChannel(id);
                recreated = true;
            }
            NotificationChannel fresh = build(context, sound);
            if (fresh == null) return null;
            nm.createNotificationChannel(fresh);
            prefs.edit().putString(id, key(sound)).apply();
        }

        NotificationChannel channel = nm.getNotificationChannel(id);
        if (!sameSound(channel, want)) {
            // The platform kept the previous sound; one clean delete and create.
            nm.deleteNotificationChannel(id);
            NotificationChannel fresh = build(context, sound);
            if (fresh == null) return null;
            nm.createNotificationChannel(fresh);
            channel = nm.getNotificationChannel(id);
            recreated = true;
        }

        Log.i(TAG, "ensure sound=" + key(sound)
            + " id=" + id
            + " channelSound=" + (channel != null && channel.getSound() != null ? channel.getSound().toString() : "null")
            + " importance=" + (channel != null ? channel.getImportance() : -1)
            + " recreated=" + recreated);

        return describe(context, sound, recreated);
    }

    static JSObject describe(Context context, String sound, boolean recreated) {
        NotificationManager nm = manager(context);
        if (nm == null) return null;
        JSObject out = new JSObject();
        String id = channelId(sound);
        out.put("id", id);
        out.put("key", key(sound));
        out.put("label", label(sound));
        out.put("recreated", recreated);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = nm.getNotificationChannel(id);
            if (channel == null) return null;
            out.put("sound", channel.getSound() != null ? channel.getSound().toString() : "");
            out.put("importance", channel.getImportance());
            out.put("vibration", channel.shouldVibrate());
        } else {
            Uri uri = soundUri(context, sound);
            out.put("sound", uri != null ? uri.toString() : "");
            out.put("importance", NotificationManager.IMPORTANCE_HIGH);
            out.put("vibration", true);
        }
        return out;
    }

    /** Post a notification on the lesson channel, the same way a reminder does. */
    static JSObject post(Context context, String sound, String title, String body, int id) {
        ensure(context, sound);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId(sound))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            builder.setSound(soundUri(context, sound));
        }
        try {
            NotificationManagerCompat.from(context).notify(id, builder.build());
        } catch (SecurityException e) {
            Log.w(TAG, "post denied: " + e.getMessage());
            return null;
        }
        Log.i(TAG, "post id=" + id + " channel=" + channelId(sound));
        return describe(context, sound, false);
    }

    /** Drives every sound once, posting a notification on each channel. */
    static void selfTest(Context context) {
        // Reproduce what an older build left on the phone: a channel with the
        // lesson id and no sound at all, i.e. silent. ensure() must replace it.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = manager(context);
            if (nm != null) {
                NotificationChannel legacy = new NotificationChannel(
                    "sd_lesson_system_v1", "Lessons: System default (older build)",
                    NotificationManager.IMPORTANCE_DEFAULT);
                legacy.setSound(null, null);
                nm.createNotificationChannel(legacy);
                NotificationChannel readBack = nm.getNotificationChannel("sd_lesson_system_v1");
                Log.i(TAG, "SELFTEST-LEGACY created sd_lesson_system_v1 sound="
                    + (readBack != null && readBack.getSound() != null ? readBack.getSound().toString() : "null")
                    + " importance=" + (readBack != null ? readBack.getImportance() : -1));
            }
        }
        String[] sounds = {"sd_lesson_system_v1", "sd_lesson_chime_v1", "sd_lesson_bell_v1"};
        for (int i = 0; i < sounds.length; i++) {
            JSObject info = ensure(context, sounds[i]);
            Log.i(TAG, "SELFTEST " + sounds[i] + " -> " + (info != null ? info.toString() : "null"));
            post(context, sounds[i], "Lesson reminder", "Starts at 09:00 · 15 min to go", TEST_ID + i);
            Log.i(TAG, "SELFTEST-POST " + sounds[i] + " -> channel " + channelId(sounds[i]));
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = manager(context);
            if (nm != null) {
                for (NotificationChannel ch : nm.getNotificationChannels()) {
                    if (ch.getId().startsWith("sd_lesson") || ch.getId().startsWith("studydesk_")) {
                        Log.i(TAG, "SELFTEST-CHANNEL id=" + ch.getId()
                            + " sound=" + (ch.getSound() != null ? ch.getSound().toString() : "null")
                            + " importance=" + ch.getImportance());
                    }
                }
            }
        }
    }
}
