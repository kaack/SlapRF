package app.slaprf;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.SurfaceTexture;
import android.graphics.Typeface;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.net.Uri;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsAnimation;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONObject;
import org.opencv.android.OpenCVLoader;

import app.slaprf.gatecam.GateCamShim;

import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Native Android host shell for SlapRF:
 * - Boots the embedded Go server (libslaprf.so) inside a ForegroundService so USB/LAN timing
 *   never drops when the screen locks.
 * - Renders the embedded SlapRF SPA inside a full-screen edge-to-edge WebView.
 * - Bridges Android TextToSpeech, Keep-Screen-Awake, LAN Pocket Server toggle, and file import/export.
 */
public final class SlapRFHost extends Activity {
    private static volatile boolean nativeLoaded = false;
    private static volatile Throwable nativeLoadError = null;

    static synchronized Throwable ensureNativeLoaded(Context ctx) {
        if (nativeLoaded) {
            return null;
        }
        if (nativeLoadError != null) {
            return nativeLoadError;
        }
        try {
            OpenCVLoader.initLocal();
        } catch (Throwable ignored) {
            try {
                System.loadLibrary("c++_shared");
                System.loadLibrary("opencv_java4");
            } catch (Throwable ignored2) {
            }
        }
        SlapRFApp.step(ctx, "BEFORE System.loadLibrary(\"slaprf\")");
        try {
            System.loadLibrary("slaprf");
            nativeLoaded = true;
            SlapRFApp.step(ctx, "AFTER System.loadLibrary(\"slaprf\") OK");
            return null;
        } catch (Throwable t) {
            nativeLoadError = t;
            SlapRFApp.recordError(ctx, "System.loadLibrary(\"slaprf\") failed", t, true);
            return t;
        }
    }

    static native String nativeStartServer(String filesDir, String version, boolean lanEnabled);
    static native void nativeStopServer();
    static native String nativeSetLanEnabled(boolean enabled);
    static native String nativeGetLanStatusJson();

    private static final String PREFS_NAME = "slaprf_android_prefs";
    private static final String PREF_LAN_ENABLED = "lan_enabled";
    private static final String ACTION_STOP_ENGINE = "app.slaprf.ACTION_STOP_ENGINE";
    private static final String NOTIF_CHANNEL_ID = "slaprf_engine_channel";
    private static final int NOTIF_ID = 5800;

    private static final int REQ_OPEN_DOCUMENT = 4101;
    private static final int REQ_CREATE_DOCUMENT = 4102;
    private static final int REQ_POST_NOTIF = 4103;
    private static final int REQ_BLE_PERMS = 4104;
    private static final int REQ_GATECAM_CAMERA = 4105;
    private static final int REQ_RECORD_AUDIO = 4106;

    private static final int DARK_BG = 0xFF0B0C0F;
    private static final int LIGHT_BG = 0xFFF3F5F8;

    private static volatile TextToSpeech sharedTts;
    private static volatile boolean ttsReady = false;
    private static final AtomicInteger utteranceSeq = new AtomicInteger(1);
    private static volatile SlapRFHost activeActivity;
    private static volatile boolean gateCamDesiredEnabled = false;
    private static final Object nsdLock = new Object();
    private static NsdManager.RegistrationListener activeNsdListener = null;
    private static int activeNsdPort = 0;
    private static WifiManager.MulticastLock activeMulticastLock = null;

    private FrameLayout rootLayout;
    private FrameLayout gateCamPreviewBox;
    private TextureView gateCamPreviewView;
    private boolean gateCamUnderlayVisible = false;
    private boolean currentThemeDark = true;
    private KeepAliveWebView webView;
    private View customVideoView;
    private WebChromeClient.CustomViewCallback customVideoCallback;
    private ValueCallback<Uri[]> pendingFileChooser;
    private byte[] pendingSaveBytes;
    private SpeechRecognizer speechRecognizer;
    private int activeSpeechSid = 0;
    private String pendingSpeechLang = "en-US";
    private boolean pendingSpeechContinuous = true;
    private PermissionRequest pendingWebAudioPermReq;
    private OnBackInvokedCallback backCallback;
    private volatile long lastMultiTouchMs = 0L;
    private float lastPushedKbCssPx = -1f;
    private int activeImeAnimations = 0;
    private boolean compositorDrivenImeAnim = false;
    private int latestTargetKbPx = 0;
    private boolean latestImeVisible = false;
    private int lastSysBarsBottom = 0;

    /**
     * WebView subclass that keeps background WebSocket & WASM announcer timers alive while occluded,
     * while cleanly cancelling interrupted gesture-bar touches and pulsing a real INVISIBLE -> VISIBLE
     * compositor surface re-bind on return so Chromium scroll/fling input never locks up on Android 16/17 / HyperOS.
     */
    private static final class KeepAliveWebView extends WebView {
        private boolean spoofedVisibleWhileHidden = false;

        KeepAliveWebView(Context context) {
            super(context);
        }

        void cancelActiveTouchStream() {
            try {
                long now = SystemClock.uptimeMillis();
                MotionEvent cancel = MotionEvent.obtain(now, now, MotionEvent.ACTION_CANCEL, 0f, 0f, 0);
                try {
                    super.dispatchTouchEvent(cancel);
                } finally {
                    cancel.recycle();
                }
            } catch (Throwable ignored) {
            }
        }

        @Override
        protected void onWindowVisibilityChanged(int visibility) {
            if (visibility == View.GONE || visibility == View.INVISIBLE) {
                cancelActiveTouchStream();
                spoofedVisibleWhileHidden = true;
                // Keep WebAudio AudioContext (Piper neural announcer voices) and WS
                // callbacks alive while SlapRF runs in the background or screen is off.
                super.onWindowVisibilityChanged(View.VISIBLE);
                return;
            }
            if (spoofedVisibleWhileHidden) {
                spoofedVisibleWhileHidden = false;
                // Force Chromium AwContents to see a real false -> true window visibility edge
                // so SynchronousCompositor & GestureListenerManager re-bind to the recreated Surface.
                super.onWindowVisibilityChanged(View.INVISIBLE);
            }
            super.onWindowVisibilityChanged(visibility);
        }

        void resyncTouchAndSurfaceOnResume() {
            cancelActiveTouchStream();
            if (spoofedVisibleWhileHidden) {
                spoofedVisibleWhileHidden = false;
                super.onWindowVisibilityChanged(View.INVISIBLE);
                super.onWindowVisibilityChanged(View.VISIBLE);
            }
            try {
                onResume();
                resumeTimers();
            } catch (Throwable ignored) {
            }
            setFocusable(true);
            setFocusableInTouchMode(true);
            requestFocus();
            requestLayout();
            invalidate();
            post(() -> {
                try {
                    requestLayout();
                    invalidate();
                    evaluateJavascript("window.dispatchEvent(new CustomEvent('slaprf:host-resume'));", null);
                } catch (Throwable ignored) {
                }
            });
        }
    }

    private float physicalToCssPx(int kbPhysicalPx) {
        if (kbPhysicalPx <= 0) {
            return 0f;
        }
        float density = getResources().getDisplayMetrics().density;
        return density > 0f ? (kbPhysicalPx / density) : (float) kbPhysicalPx;
    }

    private void dispatchKeyboardOffsetPx(int kbPhysicalPx, long durationMs, boolean showing) {
        if (webView == null) {
            return;
        }
        float cssPx = physicalToCssPx(kbPhysicalPx);
        if (durationMs == 0L && Math.abs(cssPx - lastPushedKbCssPx) < 0.25f) {
            return;
        }
        lastPushedKbCssPx = cssPx;
        String cssStr = String.format(Locale.US, "%.2f", cssPx);
        webView.evaluateJavascript(
                "if(window.__slaprfSetKbOffset)window.__slaprfSetKbOffset("
                        + cssStr + "," + Math.max(0L, durationMs) + "," + (showing ? "true" : "false") + ");",
                null);
    }

    private void settleKeyboardOffsetIfNeeded(int kbPhysicalPx, boolean showing) {
        float cssPx = physicalToCssPx(kbPhysicalPx);
        if (lastPushedKbCssPx >= 0f && Math.abs(cssPx - lastPushedKbCssPx) <= 0.6f) {
            return;
        }
        dispatchKeyboardOffsetPx(kbPhysicalPx, 120L, showing);
    }

    private static final class ActiveBeepVoice {
        final double phaseInc;
        final int totalSamples;
        final int attackSamples;
        final int sustainEnd;
        final int releaseSamples;
        final double peakAmp;
        int cursor = 0;

        ActiveBeepVoice(double freqHz, int durationMs, float volume, int sampleRate) {
            this.phaseInc = freqHz / (double) sampleRate;
            this.totalSamples = Math.max(960, (sampleRate * durationMs) / 1000);
            this.attackSamples = Math.max(1, (sampleRate * 6) / 1000);
            this.releaseSamples = Math.max(1, (sampleRate * 30) / 1000);
            this.sustainEnd = Math.max(this.attackSamples, this.totalSamples - this.releaseSamples);
            this.peakAmp = 32767.0 * 0.55 * volume;
        }
    }

    private static final Object beepLock = new Object();
    private static final ArrayList<ActiveBeepVoice> activeBeepVoices = new ArrayList<>();
    private static boolean beepMixerRunning = false;
    private static volatile boolean beepMixerStopRequested = false;
    private static long keepBeepStreamWarmUntilMs = 0L;

    private static AudioTrack buildStreamingBeepTrack(int sampleRate, int chunkSamples) {
        AudioAttributes.Builder attrBuilder = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC);
        if (Build.VERSION.SDK_INT >= 29) {
            attrBuilder.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL);
        }
        AudioFormat fmt = new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(sampleRate)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build();
        int minBuf = AudioTrack.getMinBufferSize(
                sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
        int targetBufBytes = Math.max(minBuf > 0 ? minBuf : 1920, chunkSamples * 2 * 2);
        AudioTrack.Builder tb = new AudioTrack.Builder()
                .setAudioAttributes(attrBuilder.build())
                .setAudioFormat(fmt)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .setBufferSizeInBytes(targetBufBytes);
        if (Build.VERSION.SDK_INT >= 26) {
            // Standard mixer path guarantees Android AudioPlaybackCapture (screen/phone audio recorders) can tap the stream.
            tb.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_NONE);
        }
        return tb.build();
    }

    private static void safeReleaseBeepTrack(AudioTrack track) {
        if (track == null) {
            return;
        }
        try {
            track.stop();
        } catch (Exception ignored) {
        }
        try {
            track.release();
        } catch (Exception ignored) {
        }
    }

    private static void shutdownSharedBeepTrack() {
        synchronized (beepLock) {
            beepMixerStopRequested = true;
            activeBeepVoices.clear();
            beepLock.notifyAll();
        }
    }

    private static final Object pcmSpeechLock = new Object();
    private static final java.util.ArrayDeque<byte[]> pcmSpeechQueue = new java.util.ArrayDeque<>();
    private static AudioTrack activePcmSpeechTrack = null;
    private static boolean pcmSpeechStreamFinal = true;
    private static boolean pcmSpeechStreamCancelled = false;
    private static int lastPcmSpeechSampleRate = 22050;
    private static float lastPcmSpeechVolume = 1.0f;
    private static int pcmSpeechSeq = 0;

    private static void stopNativePcmSpeech() {
        final AudioTrack prev;
        synchronized (pcmSpeechLock) {
            pcmSpeechSeq++;
            pcmSpeechQueue.clear();
            pcmSpeechStreamFinal = true;
            pcmSpeechStreamCancelled = true;
            prev = activePcmSpeechTrack;
            activePcmSpeechTrack = null;
            pcmSpeechLock.notifyAll();
        }
        safeReleaseBeepTrack(prev);
    }

    private static void beginNativePcm16Stream(String base64Pcm16, int sampleRate, float volume, boolean isFinal) {
        if (base64Pcm16 == null || base64Pcm16.isEmpty()) {
            return;
        }
        final byte[] firstBytes;
        try {
            firstBytes = Base64.decode(base64Pcm16, Base64.DEFAULT);
        } catch (Throwable ignored) {
            return;
        }
        if (firstBytes == null || firstBytes.length < 4) {
            return;
        }
        final int safeRate = Math.max(8000, Math.min(48000, sampleRate));
        final float safeVol = Math.max(0.0f, Math.min(1.0f, volume));
        stopNativePcmSpeech();

        final int mySeq;
        final AudioTrack track;
        try {
            AudioAttributes.Builder attrBuilder = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH);
            if (Build.VERSION.SDK_INT >= 29) {
                attrBuilder.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL);
            }
            AudioFormat fmt = new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(safeRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build();
            int minBuf = AudioTrack.getMinBufferSize(
                    safeRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int bufBytes = Math.max(minBuf > 0 ? minBuf : 2048, (safeRate / 10) * 2);
            track = new AudioTrack.Builder()
                    .setAudioAttributes(attrBuilder.build())
                    .setAudioFormat(fmt)
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .setBufferSizeInBytes(bufBytes)
                    .build();
            track.setVolume(safeVol);
            synchronized (pcmSpeechLock) {
                mySeq = ++pcmSpeechSeq;
                pcmSpeechQueue.clear();
                pcmSpeechQueue.addLast(firstBytes);
                pcmSpeechStreamFinal = isFinal;
                pcmSpeechStreamCancelled = false;
                lastPcmSpeechSampleRate = safeRate;
                lastPcmSpeechVolume = safeVol;
                activePcmSpeechTrack = track;
            }
            Thread feeder = new Thread(() -> {
                final byte[] silence8ms = new byte[Math.max(4, ((safeRate * 8) / 1000) * 2)];
                final long keepWarmFloorFrames = Math.max(64L, (safeRate * 14L) / 1000L);
                long writtenFrames = 0L;
                long waitStartMs = 0L;
                boolean started = false;
                try {
                    while (true) {
                        byte[] chunk;
                        boolean done;
                        synchronized (pcmSpeechLock) {
                            if (pcmSpeechSeq != mySeq || activePcmSpeechTrack != track) {
                                return;
                            }
                            chunk = pcmSpeechQueue.pollFirst();
                            done = pcmSpeechStreamFinal;
                        }
                        if (chunk != null) {
                            waitStartMs = 0L;
                            int evenLen = chunk.length & ~1;
                            int pos = 0;
                            final int stepBytes = 1024;
                            while (pos < evenLen) {
                                synchronized (pcmSpeechLock) {
                                    if (pcmSpeechSeq != mySeq || activePcmSpeechTrack != track) {
                                        return;
                                    }
                                }
                                int toWrite = Math.min(stepBytes, evenLen - pos);
                                if (!started) {
                                    track.play();
                                    started = true;
                                }
                                int w = track.write(chunk, pos, toWrite, AudioTrack.WRITE_BLOCKING);
                                if (w <= 0) break;
                                pos += w;
                                writtenFrames += (w / 2);
                            }
                            continue;
                        }
                        if (done) {
                            break;
                        }
                        long now = SystemClock.uptimeMillis();
                        if (waitStartMs == 0L) {
                            waitStartMs = now;
                        } else if (now - waitStartMs > 4500L) {
                            break;
                        }
                        // Do NOT pre-fill AudioTrack's ~180 ms ring buffer with silence while real speech
                        // frames are still queued in hardware; wait on pcmSpeechLock so Clause 1 appends
                        // immediately behind Clause 0 with zero buffered dead air.
                        if (started) {
                            long playedFrames = track.getPlaybackHeadPosition() & 0xFFFFFFFFL;
                            long pendingFrames = writtenFrames - playedFrames;
                            if (pendingFrames > keepWarmFloorFrames) {
                                synchronized (pcmSpeechLock) {
                                    if (pcmSpeechQueue.isEmpty()
                                            && !pcmSpeechStreamFinal
                                            && pcmSpeechSeq == mySeq
                                            && activePcmSpeechTrack == track) {
                                        pcmSpeechLock.wait(5L);
                                    }
                                }
                                continue;
                            }
                        } else {
                            track.play();
                            started = true;
                        }
                        int sw = track.write(silence8ms, 0, silence8ms.length, AudioTrack.WRITE_BLOCKING);
                        if (sw > 0) {
                            writtenFrames += (sw / 2);
                        }
                    }
                    // Drain remaining hardware frames cleanly before releasing AudioTrack
                    long drainDeadline = SystemClock.uptimeMillis() + 260L;
                    while (started && SystemClock.uptimeMillis() < drainDeadline) {
                        synchronized (pcmSpeechLock) {
                            if (pcmSpeechSeq != mySeq || activePcmSpeechTrack != track) {
                                return;
                            }
                        }
                        long playedFrames = track.getPlaybackHeadPosition() & 0xFFFFFFFFL;
                        if (writtenFrames - playedFrames <= 0L) {
                            break;
                        }
                        Thread.sleep(12L);
                    }
                    Thread.sleep(20L);
                } catch (Throwable ignored) {
                } finally {
                    AudioTrack toRelease = null;
                    synchronized (pcmSpeechLock) {
                        if (pcmSpeechSeq == mySeq && activePcmSpeechTrack == track) {
                            activePcmSpeechTrack = null;
                            toRelease = track;
                        }
                    }
                    safeReleaseBeepTrack(toRelease);
                }
            }, "slaprf-pcm-speech");
            feeder.setDaemon(true);
            feeder.start();
        } catch (Throwable ignored) {
        }
    }

    private static void appendNativePcm16Stream(String base64Pcm16, boolean isFinal) {
        byte[] nextBytes = null;
        if (base64Pcm16 != null && !base64Pcm16.isEmpty()) {
            try {
                nextBytes = Base64.decode(base64Pcm16, Base64.DEFAULT);
            } catch (Throwable ignored) {
            }
        }
        boolean restartFresh = false;
        int rate = 22050;
        float vol = 1.0f;
        synchronized (pcmSpeechLock) {
            if (activePcmSpeechTrack == null) {
                if (!pcmSpeechStreamCancelled && nextBytes != null && nextBytes.length >= 4) {
                    restartFresh = true;
                    rate = lastPcmSpeechSampleRate;
                    vol = lastPcmSpeechVolume;
                } else {
                    return;
                }
            } else {
                if (nextBytes != null && nextBytes.length >= 2) {
                    pcmSpeechQueue.addLast(nextBytes);
                }
                if (isFinal) {
                    pcmSpeechStreamFinal = true;
                }
                pcmSpeechLock.notifyAll();
            }
        }
        if (restartFresh) {
            beginNativePcm16Stream(base64Pcm16, rate, vol, isFinal);
        }
    }

    private static void playNativePcm16Base64(String base64Pcm16, int sampleRate, float volume) {
        beginNativePcm16Stream(base64Pcm16, sampleRate, volume, true);
    }

    private static void runBeepMixerLoop() {
        final int sampleRate = 48000;
        final int chunkSamples = 240; // 5 ms low-latency mixer frames -> minimal queue ahead of Bluetooth/speaker output
        final short[] pcm = new short[chunkSamples];
        final ArrayList<ActiveBeepVoice> localVoices = new ArrayList<>(8);
        AudioTrack track = null;
        try {
            track = buildStreamingBeepTrack(sampleRate, chunkSamples);
            // Prime 20 ms of silent lead-in before play() so AudioFlinger + AudioPlaybackCapture
            // attach cleanly before sample 0 of the very first beep, while continuous 20 ms frames
            // immediately push total queued frames past bufferSizeInFrames on Click #1!
            Arrays.fill(pcm, (short) 0);
            track.write(pcm, 0, chunkSamples, AudioTrack.WRITE_BLOCKING);
            track.play();

            while (true) {
                localVoices.clear();
                synchronized (beepLock) {
                    if (beepMixerStopRequested) {
                        beepMixerRunning = false;
                        break;
                    }
                    if (activeBeepVoices.isEmpty()
                            && SystemClock.uptimeMillis() >= keepBeepStreamWarmUntilMs) {
                        beepMixerRunning = false;
                        break;
                    }
                    localVoices.addAll(activeBeepVoices);
                }

                if (localVoices.isEmpty()) {
                    Arrays.fill(pcm, (short) 0);
                } else {
                    for (int i = 0; i < chunkSamples; i++) {
                        double sum = 0.0;
                        for (int v = 0; v < localVoices.size(); v++) {
                            ActiveBeepVoice voice = localVoices.get(v);
                            int pos = voice.cursor;
                            if (pos >= voice.totalSamples) {
                                continue;
                            }
                            voice.cursor = pos + 1;
                            double phase = (pos * voice.phaseInc) % 1.0;
                            double tri = phase < 0.5 ? (4.0 * phase - 1.0) : (3.0 - 4.0 * phase);
                            double env;
                            if (pos < voice.attackSamples) {
                                env = (double) pos / (double) voice.attackSamples;
                            } else if (pos < voice.sustainEnd) {
                                env = 1.0;
                            } else {
                                double relFrac = Math.min(
                                        1.0,
                                        (double) (pos - voice.sustainEnd) / (double) voice.releaseSamples);
                                env = 0.5 * (1.0 + Math.cos(Math.PI * relFrac));
                            }
                            sum += tri * env * voice.peakAmp;
                        }
                        int val = (int) Math.round(sum);
                        if (val > 32767) val = 32767;
                        else if (val < -32768) val = -32768;
                        pcm[i] = (short) val;
                    }
                    synchronized (beepLock) {
                        for (int v = activeBeepVoices.size() - 1; v >= 0; v--) {
                            if (activeBeepVoices.get(v).cursor >= activeBeepVoices.get(v).totalSamples) {
                                activeBeepVoices.remove(v);
                            }
                        }
                    }
                }

                if (track == null || track.getState() != AudioTrack.STATE_INITIALIZED) {
                    safeReleaseBeepTrack(track);
                    track = buildStreamingBeepTrack(sampleRate, chunkSamples);
                    track.play();
                } else if (track.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                    track.play();
                }
                int written = track.write(pcm, 0, chunkSamples, AudioTrack.WRITE_BLOCKING);
                if (written < 0) {
                    safeReleaseBeepTrack(track);
                    track = buildStreamingBeepTrack(sampleRate, chunkSamples);
                    track.play();
                    track.write(pcm, 0, chunkSamples, AudioTrack.WRITE_BLOCKING);
                }
            }
        } catch (Exception ignored) {
            synchronized (beepLock) {
                beepMixerRunning = false;
            }
        } finally {
            safeReleaseBeepTrack(track);
        }
    }

    private static void playCapturableGateBeep(final double freqHz, final int durationMs, final float volume) {
        final double safeFreq = Math.max(220.0, Math.min(8000.0, freqHz));
        final int safeDurMs = Math.max(80, Math.min(500, durationMs));
        final float safeVol = Math.max(0.08f, Math.min(1.0f, volume));
        synchronized (beepLock) {
            if (activeBeepVoices.size() >= 8) {
                activeBeepVoices.remove(0);
            }
            activeBeepVoices.add(new ActiveBeepVoice(safeFreq, safeDurMs, safeVol, 48000));
            keepBeepStreamWarmUntilMs = SystemClock.uptimeMillis() + 90_000L;
            beepMixerStopRequested = false;
            if (!beepMixerRunning) {
                beepMixerRunning = true;
                Thread mixer = new Thread(SlapRFHost::runBeepMixerLoop, "slaprf-beep-mixer");
                mixer.setDaemon(true);
                mixer.start();
            }
            beepLock.notifyAll();
        }
    }

    private static synchronized void ensureTtsInitialized(Context context) {
        if (sharedTts != null) {
            return;
        }
        final Context appCtx = context.getApplicationContext();
        sharedTts = new TextToSpeech(appCtx, status -> {
            if (status == TextToSpeech.SUCCESS && sharedTts != null) {
                try {
                    sharedTts.setLanguage(Locale.US);
                    AudioAttributes.Builder ttsAttr = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH);
                    if (Build.VERSION.SDK_INT >= 29) {
                        ttsAttr.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL);
                    }
                    sharedTts.setAudioAttributes(ttsAttr.build());
                } catch (Exception ignored) {
                }
                ttsReady = true;
            }
        });
    }

    private static synchronized void shutdownSharedTts() {
        ttsReady = false;
        if (sharedTts != null) {
            try {
                sharedTts.stop();
                sharedTts.shutdown();
            } catch (Exception ignored) {
            }
            sharedTts = null;
        }
    }

    static String resolveVersionName(Context ctx) {
        try {
            PackageManager pm = ctx.getPackageManager();
            PackageInfo pi = Build.VERSION.SDK_INT >= 33
                    ? pm.getPackageInfo(ctx.getPackageName(), PackageManager.PackageInfoFlags.of(0))
                    : pm.getPackageInfo(ctx.getPackageName(), 0);
            if (pi != null && pi.versionName != null && !pi.versionName.isEmpty()) {
                return "v" + pi.versionName.replaceFirst("^v", "");
            }
        } catch (Exception ignored) {
        }
        return "v0.0.6";
    }

    static boolean isLanPrefEnabled(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return sp.getBoolean(PREF_LAN_ENABLED, false);
    }

    static void saveLanPref(Context ctx, boolean enabled) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(PREF_LAN_ENABLED, enabled)
                .apply();
    }

    private static boolean isCellularOrTunnelInterface(String name) {
        if (name == null) return true;
        String n = name.toLowerCase(Locale.US);
        return n.startsWith("rmnet")
                || n.startsWith("v4-rmnet")
                || n.startsWith("ccmni")
                || n.startsWith("pdp")
                || n.startsWith("clat")
                || n.startsWith("tun")
                || n.startsWith("ppp")
                || n.startsWith("epdg")
                || n.startsWith("dummy")
                || n.startsWith("lo");
    }

    private static boolean isPreferredHotspotOrWifiInterface(String name) {
        if (name == null) return false;
        String n = name.toLowerCase(Locale.US);
        return n.startsWith("ap")
                || n.startsWith("softap")
                || n.startsWith("swlan")
                || n.startsWith("wlan")
                || n.startsWith("wifi")
                || n.startsWith("rndis")
                || n.startsWith("usb")
                || n.startsWith("eth");
    }

    private static boolean isPrivateIPv4(byte[] raw) {
        if (raw == null || raw.length != 4) return false;
        int b0 = raw[0] & 0xFF;
        int b1 = raw[1] & 0xFF;
        if (b0 == 10) return true;
        if (b0 == 192 && b1 == 168) return true;
        return b0 == 172 && b1 >= 16 && b1 <= 31;
    }

    /**
     * Enumerates active Wi-Fi, Personal Hotspot (ap0/swlan0/wlan1), USB tether, and Ethernet IPv4
     * addresses while excluding cellular data interfaces (rmnet/ccmni) so 4G/5G never masks Hotspot IPs.
     */
    static List<String> resolveAndroidLanIPs() {
        List<String> preferred = new ArrayList<>();
        List<String> fallback = new ArrayList<>();
        try {
            List<NetworkInterface> ifaces = Collections.list(NetworkInterface.getNetworkInterfaces());
            for (NetworkInterface nif : ifaces) {
                if (nif == null || !nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName();
                if (isCellularOrTunnelInterface(name)) continue;
                boolean isPref = isPreferredHotspotOrWifiInterface(name);
                List<InetAddress> addrs = Collections.list(nif.getInetAddresses());
                for (InetAddress addr : addrs) {
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress() || addr.isLinkLocalAddress()) {
                        continue;
                    }
                    String ip = addr.getHostAddress();
                    if (ip == null || ip.isEmpty()) continue;
                    if (isPref) {
                        if (!preferred.contains(ip)) preferred.add(ip);
                    } else if (isPrivateIPv4(addr.getAddress())) {
                        if (!fallback.contains(ip)) fallback.add(ip);
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        List<String> out = new ArrayList<>(preferred);
        for (String ip : fallback) {
            if (!out.contains(ip)) out.add(ip);
        }
        return out;
    }

    static void syncNsdRegistration(Context ctx, boolean enabled, int port) {
        if (ctx == null) return;
        synchronized (nsdLock) {
            Context appCtx = ctx.getApplicationContext();
            if (!enabled || port <= 0) {
                if (activeMulticastLock != null) {
                    try {
                        if (activeMulticastLock.isHeld()) {
                            activeMulticastLock.release();
                        }
                    } catch (Throwable ignored) {
                    }
                    activeMulticastLock = null;
                }
                NsdManager nsd = (NsdManager) appCtx.getSystemService(Context.NSD_SERVICE);
                if (nsd != null && activeNsdListener != null) {
                    try {
                        nsd.unregisterService(activeNsdListener);
                    } catch (Throwable ignored) {
                    }
                }
                activeNsdListener = null;
                activeNsdPort = 0;
                return;
            }
            try {
                WifiManager wm = (WifiManager) appCtx.getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    if (activeMulticastLock == null) {
                        activeMulticastLock = wm.createMulticastLock("SlapRF::LanDiscoveryMulticastLock");
                        activeMulticastLock.setReferenceCounted(false);
                    }
                    if (!activeMulticastLock.isHeld()) {
                        activeMulticastLock.acquire();
                    }
                }
            } catch (Throwable ignored) {
            }
            NsdManager nsd = (NsdManager) appCtx.getSystemService(Context.NSD_SERVICE);
            if (nsd == null) return;
            if (activeNsdListener != null && activeNsdPort == port) {
                return;
            }
            if (activeNsdListener != null) {
                try {
                    nsd.unregisterService(activeNsdListener);
                } catch (Throwable ignored) {
                }
                activeNsdListener = null;
                activeNsdPort = 0;
            }
            try {
                NsdServiceInfo info = new NsdServiceInfo();
                info.setServiceName("SlapRF");
                info.setServiceType("_slaprf._tcp.");
                info.setPort(port);
                NsdManager.RegistrationListener listener = new NsdManager.RegistrationListener() {
                    @Override
                    public void onRegistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
                    @Override
                    public void onUnregistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
                    @Override
                    public void onServiceRegistered(NsdServiceInfo serviceInfo) {}
                    @Override
                    public void onServiceUnregistered(NsdServiceInfo serviceInfo) {}
                };
                nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener);
                activeNsdListener = listener;
                activeNsdPort = port;
            } catch (Throwable ignored) {
            }
        }
    }

    static String enrichLanStatusJson(Context ctx, String rawGoJson) {
        List<String> ips = resolveAndroidLanIPs();
        try {
            JSONObject obj = (rawGoJson != null && !rawGoJson.isEmpty())
                    ? new JSONObject(rawGoJson)
                    : new JSONObject();
            boolean enabled = obj.optBoolean("enabled", false);
            int port = obj.optInt("port", 0);
            if (enabled && ctx != null && !isLanPrefEnabled(ctx)) {
                saveLanPref(ctx, true);
            }
            syncNsdRegistration(ctx, enabled, port);

            JSONArray ipsArr = new JSONArray();
            for (String ip : ips) {
                ipsArr.put(ip);
            }
            obj.put("ips", ipsArr);

            if (enabled && port > 0 && !ips.isEmpty()) {
                JSONArray urlsArr = new JSONArray();
                for (String ip : ips) {
                    urlsArr.put("http://" + ip + ":" + port);
                }
                obj.put("urls", urlsArr);
            }
            return obj.toString();
        } catch (Throwable t) {
            return rawGoJson != null ? rawGoJson : "{\"enabled\":false,\"port\":0,\"urls\":[],\"ips\":[]}";
        }
    }

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeActivity = this;
        SlapRFApp.step(this, "SlapRFHost.onCreate entered");

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(DARK_BG);
        try {
            Window w = getWindow();
            if (w != null) {
                w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            configureSystemBarsAndInsets(true);
        } catch (Throwable t) {
            SlapRFApp.recordError(this, "configureSystemBarsAndInsets", t, false);
        }
        setContentView(rootLayout);

        try {
            GateCamShim.init(getApplicationContext(), this);
            gateCamPreviewBox = new FrameLayout(this);
            gateCamPreviewBox.setClipChildren(true);
            gateCamPreviewBox.setClipToPadding(true);
            gateCamPreviewView = new TextureView(this);
            gateCamPreviewView.setPivotX(0f);
            gateCamPreviewView.setPivotY(0f);
            gateCamPreviewBox.addView(
                    gateCamPreviewView,
                    new FrameLayout.LayoutParams(1280, 720, Gravity.TOP | Gravity.START));
            rootLayout.addView(
                    gateCamPreviewBox,
                    new FrameLayout.LayoutParams(1, 1, Gravity.TOP | Gravity.START));
            gateCamPreviewView.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
                @Override
                public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
                    if (activeActivity != SlapRFHost.this) return;
                    GateCamShim.onPreviewSurfaceAvailable(gateCamPreviewView, width, height);
                    if (gateCamDesiredEnabled && hasGateCamPermission()) {
                        GateCamShim.startCameraIfReady();
                    }
                }

                @Override
                public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
                    if (activeActivity != SlapRFHost.this) return;
                    GateCamShim.onPreviewSurfaceSizeChanged(gateCamPreviewView, width, height);
                }

                @Override
                public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
                    GateCamShim.onPreviewSurfaceDestroyed(gateCamPreviewView);
                    return true;
                }

                @Override
                public void onSurfaceTextureUpdated(SurfaceTexture surface) {
                }
            });
        } catch (Throwable t) {
            SlapRFApp.recordError(this, "GateCam preview init", t, false);
        }

        try {
            SlapRFUsbShim.init(this);
            SlapRFBleShim.init(this);
            // Bluetooth runtime permissions are requested lazily, the first time the Go engine lists
            // or opens a Bluetooth hub port (see SlapRFBleShim.ensurePermissions).
            SlapRFBleShim.setPermissionRequester(SlapRFHost::requestBlePermissionsFromActiveActivity);
        } catch (Throwable t) {
            SlapRFApp.recordError(this, "USB/BLE shim init", t, false);
        }
        try {
            ensureTtsInitialized(this);
        } catch (Throwable t) {
            SlapRFApp.recordError(this, "ensureTtsInitialized", t, false);
        }
        try {
            requestNotificationPermissionIfNeeded();
        } catch (Throwable t) {
            SlapRFApp.recordError(this, "requestNotificationPermissionIfNeeded", t, false);
        }

        Throwable jniErr = ensureNativeLoaded(this);
        if (jniErr != null) {
            showFatalStartupScreen("Native library (libslaprf.so) failed to load", jniErr);
            return;
        }

        // Start foreground service so USB/LAN timing survives screen lock & app switching.
        // Guarded against Android 15–17+ Restricted Settings / ForegroundServiceStartNotAllowedException
        // so browser-sideloaded APKs always boot the in-process Go server + WebView cleanly.
        try {
            SlapRFApp.step(this, "BEFORE startForegroundService(EngineService)");
            Intent svcIntent = new Intent(this, EngineService.class);
            if (Build.VERSION.SDK_INT >= 26) {
                startForegroundService(svcIntent);
            } else {
                startService(svcIntent);
            }
            SlapRFApp.step(this, "AFTER startForegroundService(EngineService) dispatched");
        } catch (Throwable fgsErr) {
            SlapRFApp.recordError(this, "startForegroundService(EngineService) blocked (continuing in-process)", fgsErr, false);
        }

        String serverUrl;
        try {
            SlapRFApp.step(this, "BEFORE nativeStartServer");
            serverUrl = nativeStartServer(
                    getFilesDir().getAbsolutePath(),
                    resolveVersionName(this),
                    isLanPrefEnabled(this));
            enrichLanStatusJson(this, nativeGetLanStatusJson());
            SlapRFApp.step(this, "AFTER nativeStartServer -> " + serverUrl);
        } catch (Throwable srvErr) {
            SlapRFApp.recordError(this, "nativeStartServer threw", srvErr, true);
            showFatalStartupScreen("Embedded timing server threw during startup", srvErr);
            return;
        }
        if (serverUrl == null || serverUrl.isEmpty()) {
            IllegalStateException emptyUrlErr = new IllegalStateException("nativeStartServer returned empty URL");
            SlapRFApp.recordError(this, "nativeStartServer returned empty URL", emptyUrlErr, true);
            showFatalStartupScreen("Embedded timing server failed to bind 127.0.0.1", emptyUrlErr);
            return;
        }

        try {
            SlapRFApp.step(this, "BEFORE new WebView");
            webView = new KeepAliveWebView(this);
            webView.setBackgroundColor(DARK_BG);
            if (Build.VERSION.SDK_INT >= 26) {
                // Keep WASM neural VITS worker & WebSocket dispatcher on top-app performance cores even when occluded
                webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            }
            WebSettings ws = webView.getSettings();
            ws.setJavaScriptEnabled(true);
            ws.setDomStorageEnabled(true);
            ws.setDatabaseEnabled(true);
            ws.setMediaPlaybackRequiresUserGesture(false);
            ws.setAllowFileAccess(false);
            ws.setAllowContentAccess(true);
            ws.setSupportZoom(false);
            ws.setBuiltInZoomControls(false);
            ws.setDisplayZoomControls(false);
            ws.setTextZoom(100);
            ws.setCacheMode(WebSettings.LOAD_NO_CACHE);
            webView.clearCache(true);

            webView.addJavascriptInterface(new JsBridge(), "SlapRFAndroid");

            webView.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                    super.onPageStarted(view, url, favicon);
                    SlapRFApp.step(SlapRFHost.this, "WebView.onPageStarted: " + url);
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    SlapRFApp.markBootCompleted(SlapRFHost.this);
                    SlapRFApp.step(SlapRFHost.this, "WebView.onPageFinished: " + url);
                    SlapRFApp.appendGoLogSnapshot(SlapRFHost.this);
                }

                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    super.onReceivedError(view, request, error);
                    if (request != null && request.isForMainFrame()) {
                        String desc = (Build.VERSION.SDK_INT >= 23 && error != null)
                                ? (error.getErrorCode() + " " + error.getDescription())
                                : "main_frame_error";
                        SlapRFApp.recordError(
                                SlapRFHost.this,
                                "WebView main-frame error (" + request.getUrl() + "): " + desc,
                                null,
                                true);
                    }
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    boolean didCrash = Build.VERSION.SDK_INT >= 26 && detail != null && detail.didCrash();
                    RuntimeException err = new RuntimeException("WebView renderer exited (didCrash=" + didCrash + ")");
                    SlapRFApp.recordError(SlapRFHost.this, "WebView.onRenderProcessGone", err, true);
                    showFatalStartupScreen("Android System WebView renderer crashed", err);
                    return true;
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (request == null || request.getUrl() == null) {
                        return false;
                    }
                    Uri uri = request.getUrl();
                    String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
                    String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";
                    if (!request.isForMainFrame()) {
                        String path = uri.getPath() != null ? uri.getPath() : "";
                        if (request.hasGesture()
                                && ("http".equals(scheme) || "https".equals(scheme))
                                && !"127.0.0.1".equals(host)
                                && !"localhost".equals(host)
                                && !path.startsWith("/embed/")) {
                            try {
                                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                            } catch (Exception ignored) {
                            }
                            return true;
                        }
                        return !("http".equals(scheme) || "https".equals(scheme)
                                || "about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme));
                    }
                    if ("127.0.0.1".equals(host) || "localhost".equals(host)) {
                        return false;
                    }
                    try {
                        Intent external = new Intent(Intent.ACTION_VIEW, uri);
                        startActivity(external);
                    } catch (Exception ignored) {
                    }
                    return true;
                }
            });

            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onShowCustomView(View view, CustomViewCallback callback) {
                    if (customVideoView != null) {
                        if (callback != null) {
                            callback.onCustomViewHidden();
                        }
                        return;
                    }
                    customVideoView = view;
                    customVideoCallback = callback;
                    customVideoView.setBackgroundColor(Color.BLACK);
                    if (webView != null) {
                        webView.setVisibility(View.GONE);
                    }
                    if (rootLayout != null) {
                        rootLayout.addView(
                                customVideoView,
                                new FrameLayout.LayoutParams(
                                        ViewGroup.LayoutParams.MATCH_PARENT,
                                        ViewGroup.LayoutParams.MATCH_PARENT));
                    }
                }

                @Override
                public void onHideCustomView() {
                    exitCustomVideoFullscreen();
                }

                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request == null) {
                        return;
                    }
                    String[] res = request.getResources();
                    boolean wantsAudio = false;
                    if (res != null) {
                        for (String r : res) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                                wantsAudio = true;
                                break;
                            }
                        }
                    }
                    if (!wantsAudio) {
                        request.deny();
                        return;
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                            && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        pendingWebAudioPermReq = request;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
                        return;
                    }
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                }

                @Override
                public boolean onShowFileChooser(
                        WebView view,
                        ValueCallback<Uri[]> filePathCallback,
                        FileChooserParams fileChooserParams) {
                    if (pendingFileChooser != null) {
                        pendingFileChooser.onReceiveValue(null);
                    }
                    pendingFileChooser = filePathCallback;
                    try {
                        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        pick.addCategory(Intent.CATEGORY_OPENABLE);
                        pick.setType("*/*");
                        startActivityForResult(Intent.createChooser(pick, "Select Backup File"), REQ_OPEN_DOCUMENT);
                        return true;
                    } catch (Exception e) {
                        pendingFileChooser = null;
                        return false;
                    }
                }
            });

            rootLayout.addView(
                    webView,
                    new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT));

            if (Build.VERSION.SDK_INT >= 33) {
                backCallback = this::handleBackNavigation;
                getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                        OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
            }

            SlapRFApp.step(this, "Calling WebView.loadUrl(" + serverUrl + ")");
            webView.loadUrl(serverUrl);
        } catch (Throwable wvErr) {
            SlapRFApp.recordError(this, "WebView initialization failed", wvErr, true);
            showFatalStartupScreen("Android System WebView failed to initialize", wvErr);
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void showFatalStartupScreen(String headline, Throwable err) {
        String dlStatus = SlapRFApp.exportNowToDownloads(this);
        final String fullReport = SlapRFApp.snapshotText(this);

        if (rootLayout == null) {
            rootLayout = new FrameLayout(this);
            rootLayout.setBackgroundColor(DARK_BG);
            setContentView(rootLayout);
        }
        rootLayout.removeAllViews();

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setBackgroundColor(DARK_BG);
        container.setPadding(dp(18), dp(24), dp(18), dp(18));

        TextView title = new TextView(this);
        title.setText("SlapRF Startup Diagnostic");
        title.setTextColor(0xFFF87171);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        container.addView(title);

        TextView sub = new TextView(this);
        sub.setText(headline + "\nSaved log: " + dlStatus + " (check Files -> Downloads -> " + SlapRFApp.BOOT_LOG_FILENAME + ")");
        sub.setTextColor(0xFFD1D5DB);
        sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        sub.setPadding(0, dp(8), 0, dp(12));
        container.addView(sub);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.START);

        Button shareBtn = new Button(this);
        shareBtn.setText("Share Log");
        shareBtn.setOnClickListener(v -> {
            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_SUBJECT, "SlapRF Android Startup Log");
                send.putExtra(Intent.EXTRA_TEXT, SlapRFApp.snapshotText(this));
                startActivity(Intent.createChooser(send, "Send SlapRF Startup Log"));
            } catch (Throwable ignored) {
            }
        });
        btnRow.addView(shareBtn);

        Button copyBtn = new Button(this);
        copyBtn.setText("Copy Log");
        copyBtn.setOnClickListener(v -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("SlapRF Startup Log", SlapRFApp.snapshotText(this)));
                    Toast.makeText(this, "Copied startup log to clipboard", Toast.LENGTH_SHORT).show();
                }
            } catch (Throwable ignored) {
            }
        });
        btnRow.addView(copyBtn);

        Button saveAsBtn = new Button(this);
        saveAsBtn.setText("Save File...");
        saveAsBtn.setOnClickListener(v -> {
            try {
                pendingSaveBytes = SlapRFApp.snapshotText(this).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                create.addCategory(Intent.CATEGORY_OPENABLE);
                create.setType("text/plain");
                create.putExtra(Intent.EXTRA_TITLE, SlapRFApp.BOOT_LOG_FILENAME);
                startActivityForResult(create, REQ_CREATE_DOCUMENT);
            } catch (Throwable ignored) {
            }
        });
        btnRow.addView(saveAsBtn);

        container.addView(btnRow);

        ScrollView scroll = new ScrollView(this);
        LinearLayout.LayoutParams scrollLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        scrollLp.topMargin = dp(12);
        scroll.setLayoutParams(scrollLp);
        scroll.setBackgroundColor(0xFF14171D);

        TextView logView = new TextView(this);
        logView.setText(fullReport);
        logView.setTextColor(0xFFE5E7EB);
        logView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        logView.setTypeface(Typeface.MONOSPACE);
        logView.setTextIsSelectable(true);
        logView.setPadding(dp(12), dp(12), dp(12), dp(12));
        scroll.addView(logView);
        container.addView(scroll);

        rootLayout.addView(
                container,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // When a USB timer is plugged in via OTG, Android delivers USB_DEVICE_ATTACHED here;
        // trigger a soft USB port refresh inside the running SPA if mounted.
        if (webView != null) {
            webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('slaprf-usb-attached'));", null);
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_POST_NOTIF);
            }
        }
    }

    /** Called on the main thread by SlapRFBleShim when Bluetooth permissions are missing. */
    static void requestBlePermissionsFromActiveActivity() {
        SlapRFHost act = activeActivity;
        if (act == null || act.isFinishing()) {
            return;
        }
        act.requestBlePermissionsIfNeeded();
    }

    private void requestBlePermissionsIfNeeded() {
        if (SlapRFBleShim.hasPermissions(this)) {
            return;
        }
        requestPermissions(SlapRFBleShim.requiredPermissions(), REQ_BLE_PERMS);
    }

    private boolean hasGateCamPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    static void onNativeGateCamEnabledChanged(final boolean enabled) {
        gateCamDesiredEnabled = enabled;
        final SlapRFHost act = activeActivity;
        if (!enabled) {
            try {
                GateCamShim.stopCamera();
            } catch (Throwable ignored) {
            }
            if (act != null) {
                act.runOnUiThread(() -> act.applyGateCamPreviewVisible(false));
            }
            return;
        }
        if (act != null && !act.isFinishing()) {
            act.runOnUiThread(act::ensureGateCamStartedIfPermitted);
        }
    }

    private void ensureGateCamStartedIfPermitted() {
        if (!gateCamDesiredEnabled) {
            return;
        }
        if (!hasGateCamPermission()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_GATECAM_CAMERA);
            }
            return;
        }
        GateCamShim.startCameraIfReady();
    }

    private void applyGateCamPreviewVisible(boolean visible) {
        gateCamUnderlayVisible = visible;
        if (webView != null) {
            webView.setBackgroundColor(visible ? Color.TRANSPARENT : (currentThemeDark ? DARK_BG : LIGHT_BG));
        }
        if (!visible && gateCamPreviewBox != null) {
            // Shrink to 1x1 behind opaque WebView rather than View.GONE so SurfaceTexture & 240 FPS ring stay alive across tabs!
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(1, 1, Gravity.TOP | Gravity.START);
            gateCamPreviewBox.setLayoutParams(lp);
        }
    }

    @Override
    protected void onPause() {
        activeImeAnimations = 0;
        compositorDrivenImeAnim = false;
        if (webView != null) {
            webView.cancelActiveTouchStream();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activeActivity = this;
        if (webView != null) {
            webView.resyncTouchAndSurfaceOnResume();
        }
        if (rootLayout != null && Build.VERSION.SDK_INT >= 20) {
            rootLayout.requestApplyInsets();
        }
        try {
            GateCamShim.setActivity(this);
            if (gateCamDesiredEnabled && hasGateCamPermission()) {
                GateCamShim.startCameraIfReady();
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && webView != null) {
            webView.resyncTouchAndSurfaceOnResume();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_GATECAM_CAMERA && grantResults != null && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            if (gateCamDesiredEnabled) {
                GateCamShim.startCameraIfReady();
            }
        } else if (requestCode == REQ_RECORD_AUDIO) {
            boolean granted = grantResults != null && grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            PermissionRequest webReq = pendingWebAudioPermReq;
            pendingWebAudioPermReq = null;
            if (webReq != null) {
                if (granted) {
                    webReq.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    webReq.deny();
                }
            }
            if (activeSpeechSid != 0) {
                if (granted) {
                    startNativeSpeechRecognizerOnUiThread(activeSpeechSid, pendingSpeechLang, pendingSpeechContinuous);
                } else {
                    int sid = activeSpeechSid;
                    activeSpeechSid = 0;
                    dispatchNativeSpeechEvent(sid, "error", "", false, "not-allowed");
                    dispatchNativeSpeechEvent(sid, "end", "", false, "");
                }
            }
        }
    }

    private void configureSystemBarsAndInsets(boolean darkTheme) {
        currentThemeDark = darkTheme;
        if (webView != null && !gateCamUnderlayVisible) {
            webView.setBackgroundColor(darkTheme ? DARK_BG : LIGHT_BG);
        }
        Window window = getWindow();
        if (window == null) {
            return;
        }
        int bgColor = darkTheme ? DARK_BG : LIGHT_BG;
        window.setStatusBarColor(bgColor);
        window.setNavigationBarColor(bgColor);
        if (rootLayout != null) {
            rootLayout.setBackgroundColor(bgColor);
        }

        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController ctrl = window.getInsetsController();
            if (ctrl != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ctrl.setSystemBarsAppearance(darkTheme ? 0 : mask, mask);
            }
            if (rootLayout != null) {
                rootLayout.setOnApplyWindowInsetsListener((v, insets) -> {
                    Insets sysBars = insets.getInsets(
                            WindowInsets.Type.systemBars()
                                    | WindowInsets.Type.displayCutout());
                    if (v.getPaddingLeft() != sysBars.left
                            || v.getPaddingTop() != sysBars.top
                            || v.getPaddingRight() != sysBars.right
                            || v.getPaddingBottom() != sysBars.bottom) {
                        v.setPadding(sysBars.left, sysBars.top, sysBars.right, sysBars.bottom);
                    }
                    lastSysBarsBottom = sysBars.bottom;
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    int kbPx = Math.max(0, ime.bottom - sysBars.bottom);
                    latestTargetKbPx = kbPx;
                    latestImeVisible = insets.isVisible(WindowInsets.Type.ime());
                    // Only apply directly when no IME WindowInsetsAnimation is in flight;
                    // otherwise onApplyWindowInsets fires BEFORE onStart with the post-animation
                    // end state, which would jump the drawer to the target and snap it back.
                    if (activeImeAnimations == 0) {
                        dispatchKeyboardOffsetPx(kbPx, lastPushedKbCssPx < 0f ? 0L : 150L, latestImeVisible);
                    }
                    return WindowInsets.CONSUMED;
                });
                rootLayout.setWindowInsetsAnimationCallback(
                        new WindowInsetsAnimation.Callback(WindowInsetsAnimation.Callback.DISPATCH_MODE_STOP) {
                            @Override
                            public void onPrepare(WindowInsetsAnimation animation) {
                                if ((animation.getTypeMask() & WindowInsets.Type.ime()) != 0) {
                                    activeImeAnimations++;
                                }
                            }

                            @Override
                            public WindowInsetsAnimation.Bounds onStart(
                                    WindowInsetsAnimation animation,
                                    WindowInsetsAnimation.Bounds bounds) {
                                if ((animation.getTypeMask() & WindowInsets.Type.ime()) != 0) {
                                    boolean showing = latestImeVisible;
                                    WindowInsets rw = rootLayout.getRootWindowInsets();
                                    if (rw != null) {
                                        showing = rw.isVisible(WindowInsets.Type.ime());
                                        Insets sb = rw.getInsets(
                                                WindowInsets.Type.systemBars()
                                                        | WindowInsets.Type.displayCutout());
                                        lastSysBarsBottom = sb.bottom;
                                        int rwKb = Math.max(0, rw.getInsets(WindowInsets.Type.ime()).bottom - sb.bottom);
                                        if (showing && rwKb > 0) {
                                            latestTargetKbPx = rwKb;
                                        }
                                    }
                                    int boundUpperKb = Math.max(0, bounds.getUpperBound().bottom - lastSysBarsBottom);
                                    int targetKbPx = showing ? Math.max(latestTargetKbPx, boundUpperKb) : 0;
                                    long durMs = animation.getDurationMillis();
                                    if (durMs > 0L
                                            && animation.getInterpolator() != null
                                            && (!showing || targetKbPx > 0)) {
                                        compositorDrivenImeAnim = true;
                                        dispatchKeyboardOffsetPx(targetKbPx, durMs, showing);
                                    } else {
                                        compositorDrivenImeAnim = false;
                                    }
                                }
                                return bounds;
                            }

                            @Override
                            public WindowInsets onProgress(
                                    WindowInsets insets,
                                    List<WindowInsetsAnimation> runningAnimations) {
                                if (!compositorDrivenImeAnim) {
                                    boolean hasIme = false;
                                    for (WindowInsetsAnimation anim : runningAnimations) {
                                        if ((anim.getTypeMask() & WindowInsets.Type.ime()) != 0) {
                                            hasIme = true;
                                            break;
                                        }
                                    }
                                    if (hasIme) {
                                        Insets sysBars = insets.getInsets(
                                                WindowInsets.Type.systemBars()
                                                        | WindowInsets.Type.displayCutout());
                                        Insets ime = insets.getInsets(WindowInsets.Type.ime());
                                        int kbPx = Math.max(0, ime.bottom - sysBars.bottom);
                                        dispatchKeyboardOffsetPx(kbPx, 0L, kbPx > 0);
                                    }
                                }
                                return insets;
                            }

                            @Override
                            public void onEnd(WindowInsetsAnimation animation) {
                                if ((animation.getTypeMask() & WindowInsets.Type.ime()) != 0) {
                                    activeImeAnimations = Math.max(0, activeImeAnimations - 1);
                                    if (activeImeAnimations == 0) {
                                        compositorDrivenImeAnim = false;
                                        WindowInsets rw = rootLayout.getRootWindowInsets();
                                        if (rw != null) {
                                            Insets sysBars = rw.getInsets(
                                                    WindowInsets.Type.systemBars()
                                                            | WindowInsets.Type.displayCutout());
                                            lastSysBarsBottom = sysBars.bottom;
                                            boolean visible = rw.isVisible(WindowInsets.Type.ime());
                                            Insets ime = rw.getInsets(WindowInsets.Type.ime());
                                            int kbPx = visible ? Math.max(0, ime.bottom - sysBars.bottom) : 0;
                                            latestTargetKbPx = kbPx;
                                            latestImeVisible = visible;
                                            settleKeyboardOffsetIfNeeded(kbPx, visible);
                                        }
                                    }
                                }
                            }
                        });
                rootLayout.requestApplyInsets();
            }
        } else {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            if (!darkTheme) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            } else {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            }
            decor.setSystemUiVisibility(flags);
        }
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        if (ev != null && ev.getPointerCount() >= 2) {
            lastMultiTouchMs = SystemClock.uptimeMillis();
        }
        return super.dispatchTouchEvent(ev);
    }

    private void exitCustomVideoFullscreen() {
        if (customVideoView == null) {
            return;
        }
        if (rootLayout != null) {
            rootLayout.removeView(customVideoView);
        }
        customVideoView = null;
        if (webView != null) {
            webView.setVisibility(View.VISIBLE);
        }
        if (customVideoCallback != null) {
            try {
                customVideoCallback.onCustomViewHidden();
            } catch (Exception ignored) {
            }
            customVideoCallback = null;
        }
    }

    private void handleBackNavigation() {
        if (customVideoView != null) {
            exitCustomVideoFullscreen();
            return;
        }
        if (SystemClock.uptimeMillis() - lastMultiTouchMs < 800L) {
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        moveTaskToBack(true);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackNavigation();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_OPEN_DOCUMENT) {
            ValueCallback<Uri[]> cb = pendingFileChooser;
            pendingFileChooser = null;
            if (cb != null) {
                Uri[] results = null;
                if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
                cb.onReceiveValue(results);
            }
        } else if (requestCode == REQ_CREATE_DOCUMENT) {
            byte[] payload = pendingSaveBytes;
            pendingSaveBytes = null;
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null && payload != null) {
                Uri dest = data.getData();
                try (OutputStream out = getContentResolver().openOutputStream(dest)) {
                    if (out != null) {
                        out.write(payload);
                        out.flush();
                    }
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void destroySpeechRecognizerOnUiThread() {
        activeSpeechSid = 0;
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
            } catch (Exception ignored) {
            }
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {
            }
            speechRecognizer = null;
        }
        if (webView != null) {
            webView.evaluateJavascript("window.__slaprfNativeMicLevel=0;", null);
        }
    }

    private void dispatchNativeSpeechEvent(int sid, String type, String transcript, boolean isFinal, String errCode) {
        if (webView == null || sid <= 0) {
            return;
        }
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", type);
            if (transcript != null && !transcript.isEmpty()) {
                ev.put("transcript", transcript);
            }
            if (isFinal) {
                ev.put("isFinal", true);
            }
            if (errCode != null && !errCode.isEmpty()) {
                ev.put("error", errCode);
            }
            final String js = "if(window.__slaprfOnNativeSpeechEvent)window.__slaprfOnNativeSpeechEvent("
                    + sid + "," + ev.toString() + ");";
            runOnUiThread(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(js, null);
                }
            });
        } catch (Exception ignored) {
        }
    }

    private void startNativeSpeechRecognizerOnUiThread(final int sid, final String lang, final boolean continuous) {
        destroySpeechRecognizerOnUiThread();
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            dispatchNativeSpeechEvent(sid, "error", "", false, "service-not-allowed");
            dispatchNativeSpeechEvent(sid, "end", "", false, "");
            return;
        }
        activeSpeechSid = sid;
        try {
            SpeechRecognizer sr = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer = sr;
            sr.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                }

                @Override
                public void onBeginningOfSpeech() {
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    if (activeSpeechSid != sid || webView == null) {
                        return;
                    }
                    float norm = Math.max(0f, Math.min(1f, (rmsdB + 2f) / 12f));
                    webView.evaluateJavascript("window.__slaprfNativeMicLevel=" + norm + ";", null);
                }

                @Override
                public void onBufferReceived(byte[] buffer) {
                }

                @Override
                public void onEndOfSpeech() {
                }

                @Override
                public void onError(int error) {
                    if (activeSpeechSid != sid) {
                        return;
                    }
                    // When continuous click-to-talk is active and user pauses briefly (NO_MATCH / SPEECH_TIMEOUT), keep listening until stopped
                    if (continuous && (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
                        try {
                            sr.startListening(buildRecognizerIntent(lang));
                            return;
                        } catch (Exception ignored) {
                        }
                    }
                    String code = "audio-capture";
                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        code = "not-allowed";
                    } else if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
                        code = "network";
                    } else if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        code = "no-speech";
                    }
                    activeSpeechSid = 0;
                    destroySpeechRecognizerOnUiThread();
                    dispatchNativeSpeechEvent(sid, "error", "", false, code);
                    dispatchNativeSpeechEvent(sid, "end", "", false, "");
                }

                @Override
                public void onResults(Bundle results) {
                    if (activeSpeechSid != sid) {
                        return;
                    }
                    String text = extractBestTranscript(results);
                    if (!text.isEmpty()) {
                        dispatchNativeSpeechEvent(sid, "result", text, true, "");
                    }
                    if (continuous && activeSpeechSid == sid && speechRecognizer == sr) {
                        try {
                            sr.startListening(buildRecognizerIntent(lang));
                            return;
                        } catch (Exception ignored) {
                        }
                    }
                    activeSpeechSid = 0;
                    destroySpeechRecognizerOnUiThread();
                    dispatchNativeSpeechEvent(sid, "end", "", false, "");
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    if (activeSpeechSid != sid) {
                        return;
                    }
                    String text = extractBestTranscript(partialResults);
                    if (!text.isEmpty()) {
                        dispatchNativeSpeechEvent(sid, "result", text, false, "");
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {
                }
            });
            sr.startListening(buildRecognizerIntent(lang));
        } catch (Exception e) {
            activeSpeechSid = 0;
            destroySpeechRecognizerOnUiThread();
            dispatchNativeSpeechEvent(sid, "error", "", false, "audio-capture");
            dispatchNativeSpeechEvent(sid, "end", "", false, "");
        }
    }

    private Intent buildRecognizerIntent(String lang) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        if (lang != null && !lang.trim().isEmpty()) {
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang.trim());
        }
        return intent;
    }

    private static String extractBestTranscript(Bundle bundle) {
        if (bundle == null) {
            return "";
        }
        java.util.ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty() || matches.get(0) == null) {
            return "";
        }
        return matches.get(0).trim();
    }

    @Override
    protected void onDestroy() {
        destroySpeechRecognizerOnUiThread();
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            try {
                getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
            } catch (Exception ignored) {
            }
            backCallback = null;
        }
        if (webView != null) {
            rootLayout.removeView(webView);
            webView.destroy();
            webView = null;
        }
        if (activeActivity == this) {
            activeActivity = null;
        }
        super.onDestroy();
    }

    private final class JsBridge {
        @JavascriptInterface
        public boolean isAndroidApp() {
            return true;
        }

        @JavascriptInterface
        public void speak(String text, float rate, float volume, boolean flush) {
            speakWithLang(text, rate, volume, flush, "en-US");
        }

        @JavascriptInterface
        public void speakWithLang(String text, float rate, float volume, boolean flush, String lang) {
            if (text == null || text.trim().isEmpty()) {
                return;
            }
            ensureTtsInitialized(SlapRFHost.this);
            TextToSpeech tts = sharedTts;
            if (tts == null || !ttsReady) {
                return;
            }
            float clampedRate = Math.max(0.5f, Math.min(2.5f, rate));
            float clampedVol = Math.max(0.0f, Math.min(1.0f, volume));
            try {
                Locale targetLocale = (lang != null && !lang.trim().isEmpty())
                        ? Locale.forLanguageTag(lang.trim())
                        : Locale.US;
                int langRes = tts.setLanguage(targetLocale);
                if (langRes == TextToSpeech.LANG_MISSING_DATA
                        || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.US);
                }
                tts.setSpeechRate(clampedRate);
                Bundle params = new Bundle();
                params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, clampedVol);
                int queueMode = flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                tts.speak(text, queueMode, params, "slaprf-utt-" + utteranceSeq.getAndIncrement());
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void stopSpeech() {
            stopNativePcmSpeech();
            TextToSpeech tts = sharedTts;
            if (tts != null) {
                try {
                    tts.stop();
                } catch (Exception ignored) {
                }
            }
        }

        @JavascriptInterface
        public void playPcm16Base64(String base64Pcm16, int sampleRate, float volume) {
            playNativePcm16Base64(base64Pcm16, sampleRate, volume);
        }

        @JavascriptInterface
        public void beginPcm16Stream(String base64Pcm16, int sampleRate, float volume, boolean isFinal) {
            beginNativePcm16Stream(base64Pcm16, sampleRate, volume, isFinal);
        }

        @JavascriptInterface
        public void appendPcm16Stream(String base64Pcm16, boolean isFinal) {
            appendNativePcm16Stream(base64Pcm16, isFinal);
        }

        @JavascriptInterface
        public void stopPcm16() {
            stopNativePcmSpeech();
        }

        @JavascriptInterface
        public boolean isSpeaking() {
            TextToSpeech tts = sharedTts;
            try {
                return tts != null && ttsReady && tts.isSpeaking();
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void playBeep(double freqHz, int durationMs, float volume) {
            playCapturableGateBeep(freqHz, durationMs, volume);
        }

        @JavascriptInterface
        public void setKeepScreenOn(boolean enabled) {
            runOnUiThread(() -> {
                Window w = getWindow();
                if (w == null) {
                    return;
                }
                if (enabled) {
                    w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public void setThemeMode(String mode) {
            final boolean dark = !"light".equalsIgnoreCase(mode);
            runOnUiThread(() -> configureSystemBarsAndInsets(dark));
        }

        @JavascriptInterface
        public boolean isGateCamSupported() {
            return true;
        }

        @JavascriptInterface
        public boolean setGateCamEnabled(final boolean enabled) {
            onNativeGateCamEnabledChanged(enabled);
            return enabled;
        }

        @JavascriptInterface
        public void setGateCamPreviewVisible(final boolean visible) {
            runOnUiThread(() -> applyGateCamPreviewVisible(visible && gateCamDesiredEnabled));
        }

        @JavascriptInterface
        public void setGateCamPreviewBounds(
                final double leftCss,
                final double topCss,
                final double widthCss,
                final double heightCss,
                final double dpr) {
            runOnUiThread(() -> {
                if (gateCamPreviewBox == null || gateCamPreviewView == null || widthCss <= 1 || heightCss <= 1) {
                    return;
                }
                if (!gateCamUnderlayVisible) {
                    return;
                }
                double scale = dpr > 0 ? dpr : getResources().getDisplayMetrics().density;
                int x = (int) Math.round(leftCss * scale);
                int y = (int) Math.round(topCss * scale);
                int w = (int) Math.round(widthCss * scale);
                int h = (int) Math.round(heightCss * scale);
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(w, h, Gravity.TOP | Gravity.START);
                lp.leftMargin = x;
                lp.topMargin = y;
                gateCamPreviewBox.setLayoutParams(lp);
                gateCamPreviewView.setPivotX(0f);
                gateCamPreviewView.setPivotY(0f);
                gateCamPreviewView.setScaleX((float) w / 1280f);
                gateCamPreviewView.setScaleY((float) h / 720f);
                GateCamShim.onPreviewSurfaceSizeChanged(gateCamPreviewView, 1280, 720);
            });
        }

        @JavascriptInterface
        public String getLanStatusJson() {
            if (ensureNativeLoaded(SlapRFHost.this) != null) {
                return "{\"enabled\":false,\"port\":0,\"urls\":[],\"ips\":[]}";
            }
            return enrichLanStatusJson(SlapRFHost.this, nativeGetLanStatusJson());
        }

        @JavascriptInterface
        public String setLanEnabled(boolean enabled) {
            saveLanPref(SlapRFHost.this, enabled);
            if (ensureNativeLoaded(SlapRFHost.this) != null) {
                return "{\"enabled\":false,\"port\":0,\"urls\":[],\"ips\":[]}";
            }
            String res = enrichLanStatusJson(SlapRFHost.this, nativeSetLanEnabled(enabled));
            EngineService.refreshNotification(SlapRFHost.this);
            return res;
        }

        @JavascriptInterface
        public String getStringPref(String key) {
            if (key == null || key.trim().isEmpty()) {
                return "";
            }
            SharedPreferences sp = SlapRFHost.this.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String v = sp.getString("web_" + key.trim(), "");
            return v != null ? v : "";
        }

        @JavascriptInterface
        public void setStringPref(String key, String value) {
            if (key == null || key.trim().isEmpty()) {
                return;
            }
            SlapRFHost.this.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString("web_" + key.trim(), value != null ? value : "")
                    .apply();
        }

        @JavascriptInterface
        public void saveBase64File(String filename, String mimeType, String base64Data) {
            if (base64Data == null || base64Data.isEmpty()) {
                return;
            }
            try {
                pendingSaveBytes = Base64.decode(base64Data, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                pendingSaveBytes = null;
                return;
            }
            final String safeName = (filename == null || filename.trim().isEmpty()) ? "slaprf-export.json" : filename.trim();
            final String safeMime = (mimeType == null || mimeType.trim().isEmpty()) ? "application/json" : mimeType.trim();
            runOnUiThread(() -> {
                try {
                    Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    create.addCategory(Intent.CATEGORY_OPENABLE);
                    create.setType(safeMime);
                    create.putExtra(Intent.EXTRA_TITLE, safeName);
                    startActivityForResult(create, REQ_CREATE_DOCUMENT);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void startSpeechRecognition(final int sid, final String lang, final boolean continuous) {
            final String safeLang = (lang == null || lang.trim().isEmpty()) ? "en-US" : lang.trim();
            runOnUiThread(() -> {
                pendingSpeechLang = safeLang;
                pendingSpeechContinuous = continuous;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    activeSpeechSid = sid;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
                    return;
                }
                startNativeSpeechRecognizerOnUiThread(sid, safeLang, continuous);
            });
        }

        @JavascriptInterface
        public void stopSpeechRecognition(final int sid) {
            runOnUiThread(() -> {
                if (activeSpeechSid == sid && speechRecognizer != null) {
                    activeSpeechSid = 0;
                    try {
                        speechRecognizer.stopListening();
                    } catch (Exception ignored) {
                    }
                    destroySpeechRecognizerOnUiThread();
                    dispatchNativeSpeechEvent(sid, "end", "", false, "");
                }
            });
        }

        @JavascriptInterface
        public void abortSpeechRecognition(final int sid) {
            runOnUiThread(() -> {
                if (activeSpeechSid == sid) {
                    destroySpeechRecognizerOnUiThread();
                }
            });
        }
    }

    /**
     * Foreground Service keeping the native Go timing engine, USB OTG serial reader, and optional
     * LAN Wi-Fi server alive while the screen is off or another app is foregrounded.
     */
    public static final class EngineService extends Service {
        private PowerManager.WakeLock wakeLock;
        private WifiManager.WifiLock wifiLock;

        static void refreshNotification(Context ctx) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIF_ID, buildEngineNotification(ctx));
            }
        }

        private static Notification buildEngineNotification(Context ctx) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(
                        NOTIF_CHANNEL_ID,
                        "SlapRF Timing Engine",
                        NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("Keeps USB & Wi-Fi race timing active while screen is off");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }

            String subtitle = "Local timing engine active";
            try {
                if (ensureNativeLoaded(ctx) == null) {
                    String lanJson = nativeGetLanStatusJson();
                    if (lanJson != null && !lanJson.isEmpty()) {
                        JSONObject obj = new JSONObject(lanJson);
                        if (obj.optBoolean("enabled", false)) {
                            JSONArray urls = obj.optJSONArray("urls");
                            if (urls != null && urls.length() > 0) {
                                subtitle = "LAN server: " + urls.optString(0);
                            } else {
                                subtitle = "LAN server active on :" + obj.optInt("port", 8090);
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {
            }

            int immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

            Intent openIntent = new Intent(ctx, SlapRFHost.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent contentPi = PendingIntent.getActivity(ctx, 1, openIntent, immutableFlags);

            Intent stopIntent = new Intent(ctx, EngineService.class);
            stopIntent.setAction(ACTION_STOP_ENGINE);
            PendingIntent stopPi = PendingIntent.getService(ctx, 2, stopIntent, immutableFlags);

            Notification.Action stopAction = new Notification.Action.Builder(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Stop Server",
                    stopPi).build();

            return new Notification.Builder(ctx, NOTIF_CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_slaprf)
                    .setContentTitle("SlapRF")
                    .setContentText(subtitle)
                    .setContentIntent(contentPi)
                    .setOngoing(true)
                    .setColor(Color.parseColor("#15181D"))
                    .addAction(stopAction)
                    .build();
        }

        @Override
        public void onCreate() {
            super.onCreate();
            try {
                SlapRFUsbShim.init(this);
                SlapRFBleShim.init(this);
                ensureTtsInitialized(this);
                acquireLocks();
            } catch (Throwable t) {
                SlapRFApp.recordError(this, "EngineService.onCreate", t, false);
            }
        }

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {
            if (intent != null && ACTION_STOP_ENGINE.equals(intent.getAction())) {
                SlapRFHost act = activeActivity;
                if (act != null) {
                    act.runOnUiThread(act::finishAndRemoveTask);
                }
                if (ensureNativeLoaded(this) == null) {
                    try {
                        nativeStopServer();
                    } catch (Throwable ignored) {
                    }
                }
                try {
                    GateCamShim.stopCamera();
                } catch (Throwable ignored) {
                }
                stopNativePcmSpeech();
                shutdownSharedBeepTrack();
                shutdownSharedTts();
                syncNsdRegistration(this, false, 0);
                releaseLocks();
                try {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } catch (Throwable ignored) {
                }
                stopSelf();
                return START_NOT_STICKY;
            }

            if (ensureNativeLoaded(this) != null) {
                stopSelf();
                return START_NOT_STICKY;
            }

            try {
                Notification notif = buildEngineNotification(this);
                if (Build.VERSION.SDK_INT >= 34) {
                    try {
                        startForeground(
                                NOTIF_ID,
                                notif,
                                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                                        | ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
                    } catch (Throwable typeErr) {
                        startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
                    }
                } else {
                    startForeground(NOTIF_ID, notif);
                }
                SlapRFApp.step(this, "EngineService.startForeground OK");
            } catch (Throwable fgsErr) {
                SlapRFApp.recordError(this, "EngineService.startForeground denied (stopping background service; Activity server stays live)", fgsErr, false);
                releaseLocks();
                stopSelf();
                return START_NOT_STICKY;
            }

            try {
                nativeStartServer(
                        getFilesDir().getAbsolutePath(),
                        resolveVersionName(this),
                        isLanPrefEnabled(this));
                enrichLanStatusJson(this, nativeGetLanStatusJson());
            } catch (Throwable srvErr) {
                SlapRFApp.recordError(this, "EngineService.nativeStartServer", srvErr, false);
            }
            return START_STICKY;
        }

        @SuppressWarnings("deprecation")
        private void acquireLocks() {
            try {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null && wakeLock == null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SlapRF::TimingEngineWakeLock");
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire();
                }
            } catch (Exception ignored) {
            }
            try {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null && wifiLock == null) {
                    int mode = Build.VERSION.SDK_INT >= 29
                            ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                            : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "SlapRF::TimingWifiLock");
                    wifiLock.setReferenceCounted(false);
                    wifiLock.acquire();
                }
            } catch (Exception ignored) {
            }
        }

        private void releaseLocks() {
            if (wakeLock != null) {
                try {
                    if (wakeLock.isHeld()) {
                        wakeLock.release();
                    }
                } catch (Exception ignored) {
                }
                wakeLock = null;
            }
            if (wifiLock != null) {
                try {
                    if (wifiLock.isHeld()) {
                        wifiLock.release();
                    }
                } catch (Exception ignored) {
                }
                wifiLock = null;
            }
        }

        @Override
        public void onDestroy() {
            releaseLocks();
            super.onDestroy();
        }

        @Override
        public IBinder onBind(Intent intent) {
            return null;
        }
    }
}
