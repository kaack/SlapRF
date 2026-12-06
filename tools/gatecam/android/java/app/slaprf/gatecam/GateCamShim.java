package app.slaprf.gatecam;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.SurfaceTexture;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraConstrainedHighSpeedCaptureSession;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
import android.hardware.camera2.params.MeteringRectangle;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Range;
import android.util.Size;
import android.view.Surface;
import android.view.TextureView;
import android.view.WindowManager;

import org.json.JSONArray;
import org.json.JSONObject;
import org.opencv.android.OpenCVLoader;
import org.opencv.core.Core;
import org.opencv.core.CvType;
import org.opencv.core.Mat;
import org.opencv.core.MatOfByte;
import org.opencv.core.MatOfFloat;
import org.opencv.core.MatOfInt;
import org.opencv.core.MatOfPoint;
import org.opencv.core.MatOfPoint2f;
import org.opencv.core.Point;
import org.opencv.core.Scalar;
import org.opencv.imgcodecs.Imgcodecs;
import org.opencv.imgproc.Imgproc;
import org.opencv.video.BackgroundSubtractor;
import org.opencv.video.Video;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * GateCamShim manages Camera2 60/120 fps capture, the pre-allocated 168-slot zero-GC 640x360 NV21
 * circular ring buffer, and retrospective OpenCV 4.12 motion/optical-flow lookback analysis.
 */
public final class GateCamShim {
    private static final int RING_W = 640;
    private static final int RING_H = 360;
    private static final int NV21_BYTES = RING_W * RING_H * 3 / 2;
    private static final int RING_CAP = 180; // ~62 MB static allocation: 3.0s @ 60fps (120/240fps uses HighSpeedCodecRing)
    private static final int META_CAP = 4096;
    private static final int META_MASK = META_CAP - 1;

    private static Context appCtx;
    private static volatile Activity activeActivity;
    private static volatile TextureView previewTexture;
    private static volatile SurfaceTexture boundSurfaceTexture;
    private static volatile int previewWidth = 1280;
    private static volatile int previewHeight = 720;
    private static volatile int capW = 1280;
    private static volatile int capH = 960;
    private static volatile int hsCapW = 1280;
    private static volatile int hsCapH = 720;

    private static HandlerThread camThread;
    private static Handler camHandler;
    private static HandlerThread cbThread;
    private static Handler cbHandler;
    private static volatile boolean wantCameraOpen = false;
    private static boolean cameraOpening = false;
    private static volatile CameraDevice cameraDevice;
    private static volatile CameraCaptureSession captureSession;
    private static HighSpeedGlPipe glPipe;
    private static volatile HighSpeedCodecRing codecRing;
    private static volatile boolean activeHighSpeedSession = false;
    private static volatile int activeSessionFps = 0;
    private static boolean sessionClosing = false;
    private static boolean sessionCreating = false;
    private static boolean pendingSessionSwitch = false;

    private static String cameraId = "";
    private static int sensorOrientation = 90;
    private static volatile int lastRotDeg = 90;
    private static volatile int timestampSource = CameraMetadata.SENSOR_INFO_TIMESTAMP_SOURCE_UNKNOWN;
    private static Rect activeArrayRect = new Rect(0, 0, 4032, 3024);
    private static Range<Integer> isoRange = new Range<>(50, 6400);
    private static Range<Integer> boostRange = new Range<>(100, 100);
    private static Range<Long> expRangeNs = new Range<>(50_000L, 33_333_333L);
    private static float minFocusDist = 10.0f;
    private static float minZoomRatio = 1.0f;
    private static float maxZoomRatio = 8.0f;
    private static List<Range<Integer>> availableFpsRanges = new ArrayList<>();
    private static List<Range<Integer>> availableHsFpsRanges = new ArrayList<>();
    private static boolean supports120Fps = false;
    private static boolean supports240Fps = false;
    private static boolean characteristicsLoaded = false;

    // Requested camera configuration
    private static volatile int requestedTargetFps = 120;
    private static volatile int targetFps = 120;
    private static volatile int shutterUs = 0; // 0=Auto, 4000=1/250s, 2000=1/500s, 1000=1/1000s, 500=1/2000s, 250=1/4000s
    private static volatile float zoomRatio = 1.0f;
    private static volatile String focusMode = "gate"; // "gate" (2.8m), "near" (1.0m), "inf" (0.0), "tap"
    private static volatile Float lockedFocusDist = 0.35f;
    private static volatile boolean oneShotAfActive = false;
    private static volatile MeteringRectangle[] activeAfRegions = null;
    private static volatile String lastError = "";

    // Shutter-Priority (Tv) Auto-ISO state when shutterUs > 0
    private static volatile double lastSceneEvNsIso = 8_000_000.0 * 400.0;
    private static volatile double currentTotalIso = 400.0;
    private static volatile int manualIso = 400;
    private static volatile int manualBoost = 100;
    private static int aeTick = 0;

    // Zero-GC Circular Frame + Metadata Ring Buffer (allocated lazily only in 60 fps non-codec mode)
    private static final Object ringLock = new Object();
    private static byte[][] ringNV21 = null;
    private static final long[] ringSensorTsNs = new long[RING_CAP];
    private static final long[] ringExposureNs = new long[RING_CAP];
    private static final long[] ringSkewNs = new long[RING_CAP];
    private static int ringHead = 0;
    private static int ringCount = 0;
    private static volatile double measuredFps = 60.0;
    private static long prevFrameTsNs = 0;

    // Recent CaptureResult metadata cache (keyed by SENSOR_TIMESTAMP, 1024-entry ring)
    private static final Object metaLock = new Object();
    private static final long[] metaTsKey = new long[META_CAP];
    private static final long[] metaExpNs = new long[META_CAP];
    private static final long[] metaSkewNs = new long[META_CAP];
    private static int metaHead = 0;
    private static volatile long latestCaptureSensorTsNs = 0L;
    private static volatile boolean ptsEpochCalibrated = false;
    private static volatile long ptsEpochOffsetNs = 0L;
    private static volatile boolean loggedSnapDelta = false;
    private static volatile long latestExposureNs = 8_000_000L;
    private static volatile long latestSkewNs = 8_000_000L;
    private static volatile int latestIso = 200;
    private static volatile float latestFocusDiopters = 0.35f;

    // Transient extracted burst JPEG cache retrieved by Go over JNI
    private static final class BurstBuffers {
        final byte[][] colorJpegs;
        final byte[][] maskJpegs;
        BurstBuffers(int n) {
            this.colorJpegs = new byte[n][];
            this.maskJpegs = new byte[n][];
        }
    }
    private static final AtomicInteger nextBurstId = new AtomicInteger(1);
    private static final ConcurrentHashMap<Integer, BurstBuffers> activeBursts = new ConcurrentHashMap<>();
    private static final Object extractLock = new Object();
    private static final ThreadLocal<byte[]> yPlaneScratchTl = new ThreadLocal<>();
    private static final ThreadLocal<byte[]> uPlaneScratchTl = new ThreadLocal<>();
    private static final ThreadLocal<byte[]> vPlaneScratchTl = new ThreadLocal<>();

    private GateCamShim() {}

    public static void init(Context ctx, Activity act) {
        appCtx = ctx.getApplicationContext();
        activeActivity = act;
        ensureThreads();
    }

    public static void setActivity(Activity act) {
        activeActivity = act;
    }

    private static synchronized void ensureThreads() {
        if (camThread == null) {
            camThread = new HandlerThread("GateCamControl", android.os.Process.THREAD_PRIORITY_DISPLAY);
            camThread.start();
            camHandler = new Handler(camThread.getLooper());
        }
        if (cbThread == null) {
            cbThread = new HandlerThread("GateCamCallbacks", android.os.Process.THREAD_PRIORITY_VIDEO);
            cbThread.start();
            cbHandler = new Handler(cbThread.getLooper());
        }
    }

    // All UI-thread surface callbacks are strictly non-blocking (never wait on Camera2 or GL locks!)
    public static void onPreviewSurfaceAvailable(final TextureView tv, final int w, final int h) {
        previewTexture = tv;
        previewWidth = w;
        previewHeight = h;
        applyPreviewTransform(tv, w, h);
        ensureThreads();
        camHandler.post(new Runnable() {
            @Override
            public void run() {
                SurfaceTexture st = (tv != null && tv.isAvailable()) ? tv.getSurfaceTexture() : null;
                if (cameraDevice != null && glPipe != null) {
                    if (st != null && st != boundSurfaceTexture) {
                        boundSurfaceTexture = st;
                        glPipe.attachPreviewSurface(st);
                    }
                    return;
                }
                if (wantCameraOpen) {
                    openCameraOnControlThread();
                }
            }
        });
    }

    public static void onPreviewSurfaceSizeChanged(TextureView tv, int w, int h) {
        if (previewTexture != null && previewTexture != tv) {
            return;
        }
        previewTexture = tv;
        previewWidth = w;
        previewHeight = h;
        applyPreviewTransform(tv, w, h);
    }

    public static void onPreviewSurfaceDestroyed(final TextureView tv) {
        if (previewTexture != tv) {
            return;
        }
        previewTexture = null;
        final HighSpeedGlPipe pipe = glPipe;
        if (pipe != null) {
            // Detach only the window preview EGLSurface so background 240 FPS Camera2 + H.264
            // ring capture continues uninterrupted while another app is in the foreground.
            pipe.detachPreviewSurface();
        }
        ensureThreads();
        camHandler.post(new Runnable() {
            @Override
            public void run() {
                if (previewTexture == null) {
                    boundSurfaceTexture = null;
                }
            }
        });
    }

    private static int getDisplayRotation() {
        Activity act = activeActivity;
        if (act != null) {
            WindowManager wm = act.getWindowManager();
            if (wm != null && wm.getDefaultDisplay() != null) {
                return wm.getDefaultDisplay().getRotation();
            }
        }
        return Surface.ROTATION_0;
    }

    private static int computeSensorToDisplayDegrees() {
        int rot = getDisplayRotation();
        int deg = 0;
        switch (rot) {
            case Surface.ROTATION_0: deg = 0; break;
            case Surface.ROTATION_90: deg = 90; break;
            case Surface.ROTATION_180: deg = 180; break;
            case Surface.ROTATION_270: deg = 270; break;
        }
        return (sensorOrientation - deg + 360) % 360;
    }

    private static void applyPreviewTransform(final TextureView tv, final int viewW, final int viewH) {
        if (tv == null || viewW <= 0 || viewH <= 0) return;
        tv.post(new Runnable() {
            @Override
            public void run() {
                // HighSpeedGlPipe renders upright 16:9 directly into TextureView across all 60/120/240 fps modes
                tv.setTransform(new Matrix());
            }
        });
    }

    public static void startCameraIfReady() {
        wantCameraOpen = true;
        ensureThreads();
        camHandler.post(new Runnable() {
            @Override
            public void run() {
                openCameraOnControlThread();
            }
        });
    }

    public static void stopCamera() {
        wantCameraOpen = false;
        ensureThreads();
        camHandler.post(new Runnable() {
            @Override
            public void run() {
                if (!wantCameraOpen) {
                    closeCameraOnControlThread();
                }
            }
        });
    }

    private static void scheduleCameraRetryOnControlThread() {
        if (!wantCameraOpen) return;
        camHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (wantCameraOpen && cameraDevice == null && !cameraOpening) {
                    openCameraOnControlThread();
                }
            }
        }, 700);
    }

    @SuppressLint("MissingPermission")
    private static void openCameraOnControlThread() {
        if (!wantCameraOpen || appCtx == null || cameraDevice != null || cameraOpening) {
            return;
        }
        try {
            CameraManager cm = (CameraManager) appCtx.getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) return;

            String chosen = null;
            for (String id : cm.getCameraIdList()) {
                CameraCharacteristics cc = cm.getCameraCharacteristics(id);
                Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    chosen = id;
                    break;
                }
                if (chosen == null) chosen = id;
            }
            if (chosen == null) {
                lastError = "Waiting for camera service...";
                scheduleCameraRetryOnControlThread();
                return;
            }
            cameraId = chosen;
            CameraCharacteristics cc = cm.getCameraCharacteristics(cameraId);
            Integer so = cc.get(CameraCharacteristics.SENSOR_ORIENTATION);
            if (so != null) sensorOrientation = so;
            Integer tsSrc = cc.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE);
            if (tsSrc != null) timestampSource = tsSrc;
            Rect aa = cc.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
            if (aa != null) activeArrayRect = aa;
            Range<Integer> sensRange = cc.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE);
            if (sensRange != null) isoRange = sensRange;
            Range<Integer> bRange = cc.get(CameraCharacteristics.CONTROL_POST_RAW_SENSITIVITY_BOOST_RANGE);
            if (bRange != null) boostRange = bRange;
            Range<Long> eRange = cc.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE);
            if (eRange != null) expRangeNs = eRange;
            Float mfd = cc.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
            if (mfd != null && mfd > 0f) minFocusDist = mfd;
            if (Build.VERSION.SDK_INT >= 30) {
                Range<Float> zRange = cc.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
                if (zRange != null) {
                    minZoomRatio = Math.max(0.4f, zRange.getLower());
                    maxZoomRatio = Math.max(1.0f, zRange.getUpper());
                }
            }

            Range<Integer>[] ranges = cc.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
            availableFpsRanges.clear();
            availableHsFpsRanges.clear();
            supports120Fps = false;
            supports240Fps = false;
            if (ranges != null) {
                availableFpsRanges.addAll(Arrays.asList(ranges));
            }

            capW = 1280;
            capH = 720;
            hsCapW = 1280;
            hsCapH = 720;
            StreamConfigurationMap map = cc.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            if (map != null) {
                Size[] sizes = map.getOutputSizes(ImageFormat.YUV_420_888);
                if (sizes != null) {
                    for (Size s : sizes) {
                        if (s.getWidth() == 1280 && s.getHeight() == 960) {
                            capW = 1280;
                            capH = 960;
                            break;
                        }
                    }
                }
                Size[] hsSizes = map.getHighSpeedVideoSizes();
                if (hsSizes != null && hsSizes.length > 0) {
                    Size chosenHs = hsSizes[0];
                    for (Size s : hsSizes) {
                        if (s.getWidth() == 1280 && s.getHeight() == 720) {
                            chosenHs = s;
                            break;
                        }
                    }
                    hsCapW = chosenHs.getWidth();
                    hsCapH = chosenHs.getHeight();
                    Range<Integer>[] hsRanges = map.getHighSpeedVideoFpsRangesFor(chosenHs);
                    if (hsRanges != null) {
                        availableHsFpsRanges.addAll(Arrays.asList(hsRanges));
                        for (Range<Integer> r : hsRanges) {
                            if (r.getUpper() >= 120) supports120Fps = true;
                            if (r.getUpper() >= 240) supports240Fps = true;
                        }
                    }
                }
            }
            characteristicsLoaded = true;
            if (requestedTargetFps >= 240 && supports240Fps) {
                targetFps = 240;
            } else if (requestedTargetFps >= 120 && supports120Fps) {
                targetFps = 120;
            } else {
                targetFps = 60;
            }

            cameraOpening = true;
            cm.openCamera(cameraId, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(final CameraDevice camera) {
                    camHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            cameraOpening = false;
                            if (!wantCameraOpen || cameraDevice != null) {
                                try { camera.close(); } catch (Throwable ignored) {}
                                return;
                            }
                            cameraDevice = camera;
                            lastError = "";
                            openGlAndSessionOnControlThread();
                        }
                    });
                }

                @Override
                public void onDisconnected(final CameraDevice camera) {
                    camHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            cameraOpening = false;
                            if (cameraDevice == camera) {
                                closeCameraOnControlThread();
                            } else {
                                try { camera.close(); } catch (Throwable ignored) {}
                            }
                        }
                    });
                }

                @Override
                public void onError(final CameraDevice camera, final int error) {
                    camHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            cameraOpening = false;
                            lastError = "CameraDevice error " + error;
                            if (cameraDevice == camera) {
                                closeCameraOnControlThread();
                            } else {
                                try { camera.close(); } catch (Throwable ignored) {}
                            }
                            scheduleCameraRetryOnControlThread();
                        }
                    });
                }
            }, cbHandler);
        } catch (Throwable t) {
            cameraOpening = false;
            activeHighSpeedSession = false;
            captureSession = null;
            lastError = String.valueOf(t.getMessage());
            scheduleCameraRetryOnControlThread();
        }
    }

    private static void releaseCodecRingOnControlThread() {
        HighSpeedCodecRing ring = codecRing;
        codecRing = null;
        if (ring != null) {
            try { ring.release(); } catch (Throwable ignored) {}
        }
    }

    private static void closeCameraOnControlThread() {
        cameraOpening = false;
        sessionClosing = false;
        sessionCreating = false;
        pendingSessionSwitch = false;
        CameraCaptureSession cs = captureSession;
        captureSession = null;
        if (cs != null) {
            try { cs.close(); } catch (Throwable ignored) {}
        }
        CameraDevice cd = cameraDevice;
        cameraDevice = null;
        if (cd != null) {
            try { cd.close(); } catch (Throwable ignored) {}
        }
        releaseCodecRingOnControlThread();
        if (glPipe != null) {
            try { glPipe.release(); } catch (Throwable ignored) {}
            glPipe = null;
        }
        activeHighSpeedSession = false;
        activeSessionFps = 0;
        boundSurfaceTexture = null;
        synchronized (ringLock) {
            ringNV21 = null;
            ringHead = 0;
            ringCount = 0;
            prevFrameTsNs = 0;
        }
    }

    private static void openGlAndSessionOnControlThread() {
        if (cameraDevice == null) return;
        TextureView tv = previewTexture;
        SurfaceTexture st = (tv != null && tv.isAvailable()) ? tv.getSurfaceTexture() : null;

        if (glPipe == null) {
            boundSurfaceTexture = st;
            if (tv != null) {
                applyPreviewTransform(tv, previewWidth, previewHeight);
            }
            boolean wantHs = (targetFps >= 120 && supports120Fps && !availableHsFpsRanges.isEmpty());
            int initW = wantHs ? hsCapW : capW;
            int initH = wantHs ? hsCapH : capH;
            HighSpeedGlPipe pipe = new HighSpeedGlPipe(initW, initH, RING_W, RING_H, new HighSpeedGlPipe.FrameSink() {
                @Override
                public int getRotationDegrees() {
                    int r = computeSensorToDisplayDegrees();
                    lastRotDeg = r;
                    return r;
                }

                @Override
                public void onHighSpeedFrameReady(ByteBuffer mappedNv21Pbo, long sensorTimestampNs) {
                    ingestGlFrame(mappedNv21Pbo, sensorTimestampNs);
                }
            });
            if (!pipe.start(st) || pipe.getCameraInputSurface() == null) {
                pipe.release();
                lastError = "GL camera pipeline initialization failed";
                return;
            }
            glPipe = pipe;
        } else if (st != null && st != boundSurfaceTexture) {
            boundSurfaceTexture = st;
            if (tv != null) {
                applyPreviewTransform(tv, previewWidth, previewHeight);
            }
            glPipe.attachPreviewSurface(st);
        }
        startCaptureSessionOnControlThread();
    }

    private static void requestSessionSwitchOnControlThread() {
        if (cameraDevice == null || glPipe == null) return;
        if (captureSession != null) {
            CameraCaptureSession old = captureSession;
            captureSession = null;
            sessionClosing = true;
            pendingSessionSwitch = true;
            try {
                old.close();
            } catch (Throwable ignored) {
                sessionClosing = false;
                pendingSessionSwitch = false;
                startCaptureSessionOnControlThread();
            }
            return;
        }
        if (sessionClosing || sessionCreating) {
            pendingSessionSwitch = true;
            return;
        }
        startCaptureSessionOnControlThread();
    }

    private static void startCaptureSessionOnControlThread() {
        final CameraDevice cd = cameraDevice;
        final HighSpeedGlPipe pipe = glPipe;
        if (cd == null || pipe == null || pipe.getCameraInputSurface() == null || sessionClosing || sessionCreating) {
            return;
        }
        // Safe to release previous H.264 encoder here: any prior CaptureSession has already fired onClosed.
        releaseCodecRingOnControlThread();

        synchronized (ringLock) {
            ringHead = 0;
            ringCount = 0;
            prevFrameTsNs = 0;
        }
        final int sessionFps = targetFps;
        final boolean wantHs = (sessionFps >= 120 && supports120Fps && !availableHsFpsRanges.isEmpty());
        activeHighSpeedSession = wantHs;
        activeSessionFps = sessionFps;
        ptsEpochCalibrated = false;
        ptsEpochOffsetNs = 0L;
        loggedSnapDelta = false;

        List<Surface> targets;
        if (wantHs) {
            synchronized (ringLock) {
                ringNV21 = null;
            }
            HighSpeedCodecRing ring = new HighSpeedCodecRing(
                    hsCapW,
                    hsCapH,
                    sessionFps,
                    RING_W,
                    RING_H,
                    GateCamShim::resolveCodecSensorTimestampNs);
            if (ring.start() && ring.getInputSurface() != null) {
                codecRing = ring;
                pipe.setCaptureConfig(hsCapW, hsCapH, true);
                targets = Arrays.asList(pipe.getCameraInputSurface(), ring.getInputSurface());
            } else {
                ring.release();
                synchronized (ringLock) {
                    if (ringNV21 == null) ringNV21 = new byte[RING_CAP][NV21_BYTES];
                }
                pipe.setCaptureConfig(hsCapW, hsCapH, false);
                targets = Collections.singletonList(pipe.getCameraInputSurface());
            }
        } else {
            synchronized (ringLock) {
                if (ringNV21 == null) ringNV21 = new byte[RING_CAP][NV21_BYTES];
            }
            pipe.setCaptureConfig(capW, capH, false);
            targets = Collections.singletonList(pipe.getCameraInputSurface());
        }

        sessionCreating = true;
        CameraCaptureSession.StateCallback stateCb = new CameraCaptureSession.StateCallback() {
            @Override
            public void onConfigured(final CameraCaptureSession session) {
                camHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        sessionCreating = false;
                        if (cameraDevice != cd || glPipe != pipe) {
                            try { session.close(); } catch (Throwable ignored) {}
                            return;
                        }
                        boolean curWantHs = (targetFps >= 120 && supports120Fps && !availableHsFpsRanges.isEmpty());
                        if (pendingSessionSwitch || curWantHs != wantHs || (curWantHs && targetFps != sessionFps)) {
                            pendingSessionSwitch = true;
                            sessionClosing = true;
                            try {
                                session.close();
                            } catch (Throwable ignored) {
                                sessionClosing = false;
                                pendingSessionSwitch = false;
                                startCaptureSessionOnControlThread();
                            }
                            return;
                        }
                        captureSession = session;
                        lastError = "";
                        applyRepeatingRequestOnControlThread();
                    }
                });
            }

            @Override
            public void onConfigureFailed(CameraCaptureSession session) {
                camHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        sessionCreating = false;
                        captureSession = null;
                        releaseCodecRingOnControlThread();
                        lastError = wantHs ? "High-speed session configure failed" : "Capture session configure failed";
                        if (pendingSessionSwitch && cameraDevice == cd && glPipe == pipe) {
                            pendingSessionSwitch = false;
                            startCaptureSessionOnControlThread();
                        }
                    }
                });
            }

            @Override
            public void onClosed(CameraCaptureSession session) {
                camHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        sessionClosing = false;
                        if (pendingSessionSwitch && cameraDevice == cd && glPipe == pipe) {
                            pendingSessionSwitch = false;
                            startCaptureSessionOnControlThread();
                        }
                    }
                });
            }
        };

        try {
            if (wantHs) {
                cd.createConstrainedHighSpeedCaptureSession(targets, stateCb, cbHandler);
            } else {
                cd.createCaptureSession(targets, stateCb, cbHandler);
            }
        } catch (Throwable t) {
            sessionCreating = false;
            activeHighSpeedSession = false;
            activeSessionFps = 0;
            captureSession = null;
            releaseCodecRingOnControlThread();
            lastError = String.valueOf(t.getMessage());
        }
    }

    private static Range<Integer> pickBestFpsRange(int desiredFps) {
        Range<Integer> best = null;
        for (Range<Integer> r : availableFpsRanges) {
            if (r.getUpper() == desiredFps && r.getLower() == desiredFps) {
                return r;
            }
            if (r.getUpper() <= desiredFps) {
                if (best == null || r.getUpper() > best.getUpper()
                        || (r.getUpper().equals(best.getUpper()) && r.getLower() > best.getLower())) {
                    best = r;
                }
            }
        }
        if (best != null) return best;
        return availableFpsRanges.isEmpty() ? new Range<>(30, 60) : availableFpsRanges.get(availableFpsRanges.size() - 1);
    }

    private static float resolveFixedFocusDiopters() {
        if ("inf".equalsIgnoreCase(focusMode)) {
            return 0.0f;
        }
        if ("near".equalsIgnoreCase(focusMode)) {
            return Math.min(minFocusDist, 1.0f); // ~1.0 m
        }
        if ("tap".equalsIgnoreCase(focusMode) && lockedFocusDist != null) {
            return Math.max(0.0f, Math.min(minFocusDist, lockedFocusDist));
        }
        return Math.min(minFocusDist, 0.35f); // Default "gate": ~2.85 m hyperfocal
    }

    private static void updateManualIsoFromTotal(double totalIso) {
        int isoMin = isoRange.getLower();
        int isoMax = isoRange.getUpper();
        int bMin = boostRange.getLower();
        int bMax = boostRange.getUpper();
        double maxCombined = (double) isoMax * ((double) bMax / 100.0);
        currentTotalIso = Math.max((double) isoMin, Math.min(maxCombined, totalIso));
        if (currentTotalIso <= isoMax) {
            manualIso = Math.max(isoMin, Math.min(isoMax, (int) Math.round(currentTotalIso)));
            manualBoost = bMin;
        } else {
            manualIso = isoMax;
            int b = (int) Math.round(100.0 * currentTotalIso / (double) isoMax);
            manualBoost = Math.max(bMin, Math.min(bMax, b));
        }
    }

    private static Range<Integer> pickBestHsFpsRange(int desiredFps) {
        Range<Integer> fixedMatch = null;
        Range<Integer> upperMatch = null;
        for (Range<Integer> r : availableHsFpsRanges) {
            if (r.getUpper() == desiredFps && r.getLower() == desiredFps) {
                fixedMatch = r;
                break;
            }
            if (r.getUpper() == desiredFps) {
                upperMatch = r;
            }
        }
        if (fixedMatch != null) return fixedMatch;
        if (upperMatch != null) return upperMatch;
        for (Range<Integer> r : availableHsFpsRanges) {
            if (r.getUpper() >= 120 && r.getLower() >= 120) {
                return r;
            }
        }
        return availableHsFpsRanges.get(0);
    }

    private static void applyRepeatingRequestOnControlThread() {
        if (cameraDevice == null || captureSession == null) return;
        try {
            if (activeHighSpeedSession && captureSession instanceof CameraConstrainedHighSpeedCaptureSession && glPipe != null) {
                CameraConstrainedHighSpeedCaptureSession hsSession = (CameraConstrainedHighSpeedCaptureSession) captureSession;
                Surface camSurf = glPipe.getCameraInputSurface();
                if (camSurf == null) return;
                Surface encSurf = (codecRing != null) ? codecRing.getInputSurface() : null;

                Range<Integer> hsRange = pickBestHsFpsRange(targetFps);
                float dist = resolveFixedFocusDiopters();
                try {
                    CaptureRequest.Builder b = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                    b.addTarget(camSurf);
                    if (encSurf != null) {
                        b.addTarget(encSurf);
                    }
                    b.set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO);
                    b.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON);
                    b.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, hsRange);
                    if (oneShotAfActive) {
                        b.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_AUTO);
                        if (activeAfRegions != null) {
                            b.set(CaptureRequest.CONTROL_AF_REGIONS, activeAfRegions);
                        }
                    } else {
                        b.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF);
                        b.set(CaptureRequest.LENS_FOCUS_DISTANCE, dist);
                        latestFocusDiopters = dist;
                    }
                    List<CaptureRequest> burst = hsSession.createHighSpeedRequestList(b.build());
                    hsSession.setRepeatingBurst(burst, captureCallback, cbHandler);
                } catch (IllegalArgumentException iae) {
                    CaptureRequest.Builder b2 = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                    b2.addTarget(camSurf);
                    if (encSurf != null) {
                        b2.addTarget(encSurf);
                    }
                    b2.set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO);
                    b2.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON);
                    b2.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, hsRange);
                    List<CaptureRequest> burst2 = hsSession.createHighSpeedRequestList(b2.build());
                    hsSession.setRepeatingBurst(burst2, captureCallback, cbHandler);
                }
                return;
            }

            if (glPipe == null || glPipe.getCameraInputSurface() == null) return;
            CaptureRequest.Builder b = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
            b.addTarget(glPipe.getCameraInputSurface());

            Range<Integer> fpsRange = pickBestFpsRange(targetFps);
            b.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fpsRange);

            if (Build.VERSION.SDK_INT >= 30) {
                float z = Math.max(minZoomRatio, Math.min(maxZoomRatio, zoomRatio));
                b.set(CaptureRequest.CONTROL_ZOOM_RATIO, z);
            }

            if (shutterUs > 0) {
                long expNs = Math.max(expRangeNs.getLower(), Math.min(expRangeNs.getUpper(), (long) shutterUs * 1000L));
                b.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF);
                b.set(CaptureRequest.SENSOR_EXPOSURE_TIME, expNs);
                long frameDurNs = Math.max(expNs, 1_000_000_000L / Math.max(30, fpsRange.getUpper()));
                b.set(CaptureRequest.SENSOR_FRAME_DURATION, frameDurNs);
                int iso = Math.max(isoRange.getLower(), Math.min(isoRange.getUpper(), manualIso));
                b.set(CaptureRequest.SENSOR_SENSITIVITY, iso);
                int boost = Math.max(boostRange.getLower(), Math.min(boostRange.getUpper(), manualBoost));
                b.set(CaptureRequest.CONTROL_POST_RAW_SENSITIVITY_BOOST, boost);
            } else {
                b.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON);
            }

            if (oneShotAfActive) {
                b.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_AUTO);
                if (activeAfRegions != null) {
                    b.set(CaptureRequest.CONTROL_AF_REGIONS, activeAfRegions);
                }
            } else {
                b.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF);
                float dist = resolveFixedFocusDiopters();
                b.set(CaptureRequest.LENS_FOCUS_DISTANCE, dist);
                latestFocusDiopters = dist;
            }

            captureSession.setRepeatingRequest(b.build(), captureCallback, cbHandler);
        } catch (Throwable e) {
            lastError = String.valueOf(e.getMessage());
        }
    }

    private static final CameraCaptureSession.CaptureCallback captureCallback = new CameraCaptureSession.CaptureCallback() {
        @Override
        public void onCaptureCompleted(CameraCaptureSession session, CaptureRequest request, TotalCaptureResult result) {
            Long ts = result.get(CaptureResult.SENSOR_TIMESTAMP);
            Long exp = result.get(CaptureResult.SENSOR_EXPOSURE_TIME);
            Long skew = result.get(CaptureResult.SENSOR_ROLLING_SHUTTER_SKEW);
            Integer iso = result.get(CaptureResult.SENSOR_SENSITIVITY);
            Integer boost = result.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST);
            Float fd = result.get(CaptureResult.LENS_FOCUS_DISTANCE);

            if (exp != null && exp > 0) latestExposureNs = exp;
            if (skew != null && skew > 0) latestSkewNs = skew;
            if (iso != null && iso > 0) latestIso = iso;
            if (fd != null) latestFocusDiopters = fd;

            if (shutterUs == 0 && exp != null && exp > 0 && iso != null && iso > 0) {
                double bMult = (boost != null && boost > 0) ? (boost / 100.0) : 1.0;
                lastSceneEvNsIso = (double) exp * (double) iso * bMult;
            }

            if (oneShotAfActive) {
                Integer afState = result.get(CaptureResult.CONTROL_AF_STATE);
                if (afState != null && (afState == CaptureResult.CONTROL_AF_STATE_FOCUSED_LOCKED
                        || afState == CaptureResult.CONTROL_AF_STATE_NOT_FOCUSED_LOCKED)) {
                    if (fd != null) {
                        lockedFocusDist = fd;
                    }
                    oneShotAfActive = false;
                    camHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            applyRepeatingRequestOnControlThread();
                        }
                    });
                }
            }

            if (ts != null) {
                latestCaptureSensorTsNs = ts;
                synchronized (metaLock) {
                    metaTsKey[metaHead] = ts;
                    metaExpNs[metaHead] = latestExposureNs;
                    metaSkewNs[metaHead] = latestSkewNs;
                    metaHead = (metaHead + 1) & META_MASK;
                }
            }
        }
    };

    private static long resolveCodecSensorTimestampNs(long presentationTimeUs) {
        long rawNs = presentationTimeUs * 1000L;
        long capRefNs = latestCaptureSensorTsNs;
        boolean driftDetected = ptsEpochCalibrated && capRefNs > 0L
                && Math.abs((rawNs + ptsEpochOffsetNs) - capRefNs) > 25_000_000L;
        if (!ptsEpochCalibrated || driftDetected) {
            long boot1 = SystemClock.elapsedRealtimeNanos();
            long mono = System.nanoTime();
            long boot2 = SystemClock.elapsedRealtimeNanos();
            long bootNow = (boot1 >>> 1) + (boot2 >>> 1);
            if (timestampSource == CameraMetadata.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME) {
                if (Math.abs(bootNow - rawNs) < 5_000_000_000L) {
                    ptsEpochOffsetNs = 0L;
                } else if (Math.abs(mono - rawNs) < 5_000_000_000L) {
                    // GraphicBufferSource converted BOOTTIME -> MONOTONIC; restore exact kernel BOOTTIME-MONOTONIC offset
                    ptsEpochOffsetNs = bootNow - mono;
                } else {
                    long refNs = capRefNs > 0L ? capRefNs : bootNow;
                    ptsEpochOffsetNs = refNs - rawNs;
                }
            } else {
                if (Math.abs(mono - rawNs) < 5_000_000_000L) {
                    ptsEpochOffsetNs = 0L;
                } else {
                    long refNs = capRefNs > 0L ? capRefNs : mono;
                    ptsEpochOffsetNs = refNs - rawNs;
                }
            }
            ptsEpochCalibrated = true;
        }
        long approxNs = rawNs + ptsEpochOffsetNs;
        // Snap to exact nanosecond SENSOR_TIMESTAMP from TotalCaptureResult (within ±1.5 ms)
        synchronized (metaLock) {
            long bestTs = approxNs;
            long bestDiff = 1_500_000L;
            for (int k = 1; k <= 256; k++) {
                int idx = (metaHead - k) & META_MASK;
                long key = metaTsKey[idx];
                if (key == 0L) break;
                long diff = Math.abs(key - approxNs);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    bestTs = key;
                    if (diff <= 2000L) break;
                }
            }
            if (!loggedSnapDelta && bestTs != approxNs) {
                loggedSnapDelta = true;
                android.util.Log.i("GateCamCodec", "Snapped H.264 PTS to Camera2 SENSOR_TIMESTAMP: diffNs=" + bestDiff);
            }
            return bestTs;
        }
    }

    private static void lookupCaptureMeta(long tsNs, long[] outExpAndSkew) {
        outExpAndSkew[0] = latestExposureNs;
        outExpAndSkew[1] = latestSkewNs;
        synchronized (metaLock) {
            long bestDiff = 600_000L;
            for (int i = 0; i < META_CAP; i++) {
                long key = metaTsKey[i];
                if (key == 0L) continue;
                if (key == tsNs) {
                    outExpAndSkew[0] = metaExpNs[i];
                    outExpAndSkew[1] = metaSkewNs[i];
                    return;
                }
                long diff = Math.abs(key - tsNs);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    outExpAndSkew[0] = metaExpNs[i];
                    outExpAndSkew[1] = metaSkewNs[i];
                }
            }
        }
    }

    private static void ingestGlFrame(ByteBuffer mappedNv21Pbo, long tsNs) {
        if (tsNs <= 0 || mappedNv21Pbo == null) return;
        if (prevFrameTsNs > 0 && tsNs > prevFrameTsNs) {
            double instFps = 1e9 / (double) (tsNs - prevFrameTsNs);
            if (instFps >= 15.0 && instFps <= 320.0) {
                measuredFps = measuredFps * 0.90 + instFps * 0.10;
            }
        }
        prevFrameTsNs = tsNs;

        long[] meta = new long[2];
        lookupCaptureMeta(tsNs, meta);

        int slot;
        byte[] dst;
        synchronized (ringLock) {
            if (ringNV21 == null) {
                ringNV21 = new byte[RING_CAP][NV21_BYTES];
            }
            slot = ringHead;
            dst = ringNV21[slot];
        }

        mappedNv21Pbo.get(dst, 0, NV21_BYTES);

        synchronized (ringLock) {
            ringSensorTsNs[slot] = tsNs;
            ringExposureNs[slot] = meta[0];
            ringSkewNs[slot] = meta[1];
            ringHead = (slot + 1) % RING_CAP;
            if (ringCount < RING_CAP) ringCount++;
        }

        // Closed-loop Shutter-Priority (Tv) Auto-ISO adjustment every 8 frames in 60 fps manual shutter mode
        if (!activeHighSpeedSession && shutterUs > 0 && (++aeTick & 7) == 0) {
            int lumaLen = RING_W * RING_H;
            int step = Math.max(1, lumaLen / 256);
            long sumY = 0;
            int cnt = 0;
            for (int idx = step / 2; idx < lumaLen; idx += step) {
                sumY += (dst[idx] & 0xFF);
                cnt++;
            }
            if (cnt > 0) {
                double meanY = (double) sumY / (double) cnt;
                if (meanY < 92.0 || meanY > 138.0) {
                    double ratio = 112.0 / Math.max(10.0, meanY);
                    double damped = Math.max(0.55, Math.min(2.1, Math.pow(ratio, 0.65)));
                    final double nextTotalIso = currentTotalIso * damped;
                    camHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            if (!activeHighSpeedSession && shutterUs > 0) {
                                int prevIso = manualIso;
                                int prevBoost = manualBoost;
                                updateManualIsoFromTotal(nextTotalIso);
                                lastSceneEvNsIso = (double) shutterUs * 1000.0 * currentTotalIso;
                                if (Math.abs(manualIso - prevIso) >= Math.max(10, prevIso / 12)
                                        || Math.abs(manualBoost - prevBoost) >= 6) {
                                    applyRepeatingRequestOnControlThread();
                                }
                            }
                        }
                    });
                }
            }
        }
    }

    private static byte[] borrowScratch(ThreadLocal<byte[]> tl, int minLen) {
        byte[] buf = tl.get();
        if (buf == null || buf.length < minLen) {
            buf = new byte[minLen];
            tl.set(buf);
        }
        return buf;
    }

    /**
     * Converts sensor/decoder YUV_420_888 (e.g. 1280x960 or 1280x720) into an upright 640x360 (16:9)
     * Landscape widescreen NV21 frame using bulk JNI plane copies + pure Java array indexing (zero
     * per-pixel DirectByteBuffer JNI calls).
     */
    private static void downsampleLandscapeWidescreenToNV21(Image img, byte[] dst, int rotDeg) {
        Image.Plane[] planes = img.getPlanes();
        ByteBuffer yBuf = planes[0].getBuffer();
        ByteBuffer uBuf = planes[1].getBuffer();
        ByteBuffer vBuf = planes[2].getBuffer();
        int yRowStride = planes[0].getRowStride();
        int yPixStride = planes[0].getPixelStride();
        int uvRowStride = planes[1].getRowStride();
        int uvPixStride = planes[1].getPixelStride();
        int yLim = yBuf.limit();
        int uLim = uBuf.limit();
        int vLim = vBuf.limit();
        int maxYOff = yLim - 1;
        int maxUvOff = Math.min(uLim, vLim) - 1;
        if (maxYOff < 0 || maxUvOff < 0) return;

        byte[] yArr = borrowScratch(yPlaneScratchTl, yLim);
        byte[] uArr = borrowScratch(uPlaneScratchTl, uLim);
        byte[] vArr = borrowScratch(vPlaneScratchTl, vLim);
        yBuf.duplicate().get(yArr, 0, yLim);
        uBuf.duplicate().get(uArr, 0, uLim);
        vBuf.duplicate().get(vArr, 0, vLim);

        int srcW = img.getWidth();  // 1280
        int srcH = img.getHeight(); // 960 or 720
        Rect crop = img.getCropRect();
        if (crop != null && crop.width() >= RING_W && crop.height() >= RING_H) {
            srcW = Math.min(srcW, crop.width());
            srcH = Math.min(srcH, crop.height());
        }

        if (rotDeg == 90 || rotDeg == 270) {
            boolean rot270 = (rotDeg == 270);
            int cropH = Math.min(srcW, (srcH * RING_H) / RING_W);
            int uTop = (srcW - cropH) / 2;

            int[] syRowTable = new int[RING_W];
            for (int dx = 0; dx < RING_W; dx++) {
                int ux = (dx * srcH) / RING_W;
                int sy = rot270 ? ux : (srcH - 1 - ux);
                syRowTable[dx] = sy * yRowStride;
            }

            int outIdx = 0;
            for (int dy = 0; dy < RING_H; dy++) {
                int uy = uTop + (dy * cropH) / RING_H;
                int sx = rot270 ? (srcW - 1 - uy) : uy;
                int sxOff = sx * yPixStride;
                for (int dx = 0; dx < RING_W; dx++) {
                    int yOff = syRowTable[dx] + sxOff;
                    if (yOff < 0) yOff = 0;
                    else if (yOff > maxYOff) yOff = maxYOff;
                    dst[outIdx++] = yArr[yOff];
                }
            }

            int uvW = RING_W / 2;
            int uvH = RING_H / 2;
            int srcUvW = srcW / 2;
            int srcUvH = srcH / 2;
            int cropUvH = Math.min(srcUvW, (srcUvH * uvH) / uvW);
            int uUvTop = (srcUvW - cropUvH) / 2;
            int[] syUvRowTable = new int[uvW];
            for (int dx = 0; dx < uvW; dx++) {
                int ux = (dx * srcUvH) / uvW;
                int sy = rot270 ? ux : (srcUvH - 1 - ux);
                syUvRowTable[dx] = sy * uvRowStride;
            }
            for (int dy = 0; dy < uvH; dy++) {
                int uy = uUvTop + (dy * cropUvH) / uvH;
                int sx = rot270 ? (srcUvW - 1 - uy) : uy;
                int sxOff = Math.min(srcUvW - 1, Math.max(0, sx)) * uvPixStride;
                for (int dx = 0; dx < uvW; dx++) {
                    int off = syUvRowTable[dx] + sxOff;
                    if (off < 0) off = 0;
                    else if (off > maxUvOff) off = maxUvOff;
                    dst[outIdx++] = vArr[off];
                    dst[outIdx++] = uArr[off];
                }
            }
            return;
        }

        // Landscape device hold fallback (rotDeg == 0 or 180)
        boolean rot180 = (rotDeg == 180);
        int cropH = Math.min(srcH, (srcW * RING_H) / RING_W);
        int yTop = (srcH - cropH) / 2;
        int[] sxColTable = new int[RING_W];
        for (int dx = 0; dx < RING_W; dx++) {
            int sx = (dx * srcW) / RING_W;
            if (rot180) sx = srcW - 1 - sx;
            sxColTable[dx] = sx * yPixStride;
        }
        int outIdx = 0;
        for (int dy = 0; dy < RING_H; dy++) {
            int sy = yTop + (dy * cropH) / RING_H;
            if (rot180) sy = srcH - 1 - sy;
            int rowBase = sy * yRowStride;
            for (int dx = 0; dx < RING_W; dx++) {
                int yOff = rowBase + sxColTable[dx];
                if (yOff < 0) yOff = 0;
                else if (yOff > maxYOff) yOff = maxYOff;
                dst[outIdx++] = yArr[yOff];
            }
        }
        int uvW = RING_W / 2;
        int uvH = RING_H / 2;
        int srcUvW = srcW / 2;
        int srcUvH = srcH / 2;
        int cropUvH = Math.min(srcUvH, (srcUvW * uvH) / uvW);
        int uvTop = (srcUvH - cropUvH) / 2;
        int[] sxUvColTable = new int[uvW];
        for (int dx = 0; dx < uvW; dx++) {
            int sx = Math.min(srcUvW - 1, (dx * srcUvW) / uvW);
            if (rot180) sx = Math.min(srcUvW - 1, srcUvW - 1 - sx);
            sxUvColTable[dx] = sx * uvPixStride;
        }
        for (int dy = 0; dy < uvH; dy++) {
            int sy = uvTop + (dy * cropUvH) / uvH;
            if (rot180) sy = srcUvH - 1 - sy;
            int rowBase = sy * uvRowStride;
            for (int dx = 0; dx < uvW; dx++) {
                int off = rowBase + sxUvColTable[dx];
                if (off < 0) off = 0;
                else if (off > maxUvOff) off = maxUvOff;
                dst[outIdx++] = vArr[off];
                dst[outIdx++] = uArr[off];
            }
        }
    }

    // --- Static Methods Invoked by Go via JNI ---

    public static long currentSensorClockNs() {
        if (timestampSource == CameraMetadata.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME) {
            return SystemClock.elapsedRealtimeNanos();
        }
        return System.nanoTime();
    }

    public static String statusJson() {
        try {
            int ringCap = RING_CAP;
            int filled;
            double spanMs = 0.0;
            double fpsVal = measuredFps;
            long newestSensorNs = 0L;
            HighSpeedCodecRing hsRing = activeHighSpeedSession ? codecRing : null;
            if (hsRing != null) {
                double[] stats = new double[3];
                hsRing.getStats(stats);
                ringCap = hsRing.getCapacity();
                filled = (int) Math.round(stats[0]);
                spanMs = stats[1];
                fpsVal = stats[2];
                newestSensorNs = hsRing.getNewestSensorTimestampNs();
            } else {
                synchronized (ringLock) {
                    filled = ringCount;
                    if (ringCount >= 1) {
                        int newest = (ringHead - 1 + RING_CAP) % RING_CAP;
                        newestSensorNs = ringSensorTsNs[newest];
                    }
                    if (ringCount >= 2) {
                        int newest = (ringHead - 1 + RING_CAP) % RING_CAP;
                        int oldest = (ringHead - ringCount + RING_CAP) % RING_CAP;
                        long dtNs = ringSensorTsNs[newest] - ringSensorTsNs[oldest];
                        if (dtNs > 0) spanMs = dtNs / 1e6;
                        int win = Math.min(ringCount - 1, 32);
                        int winOld = (ringHead - 1 - win + RING_CAP) % RING_CAP;
                        long winDtNs = ringSensorTsNs[newest] - ringSensorTsNs[winOld];
                        if (winDtNs > 0) {
                            fpsVal = (win * 1e9) / (double) winDtNs;
                        }
                    }
                }
            }
            JSONObject o = new JSONObject();
            o.put("active", cameraDevice != null && captureSession != null);
            o.put("frameWidth", RING_W);
            o.put("frameHeight", RING_H);
            o.put("actualFps", Math.round(fpsVal * 10.0) / 10.0);
            JSONArray fpsArr = new JSONArray();
            fpsArr.put(60);
            if (supports120Fps) fpsArr.put(120);
            if (supports240Fps) fpsArr.put(240);
            o.put("supportedFps", fpsArr);
            o.put("shutterUs", activeHighSpeedSession ? 0 : shutterUs);
            o.put("exposureUs", (int) Math.max(1L, latestExposureNs / 1000L));
            o.put("iso", latestIso * Math.max(100, activeHighSpeedSession ? 100 : manualBoost) / 100);
            o.put("zoomRatio", activeHighSpeedSession ? 1.0 : Math.round(zoomRatio * 100.0) / 100.0);
            o.put("minZoomRatio", activeHighSpeedSession ? 1.0 : Math.round(minZoomRatio * 100.0) / 100.0);
            o.put("focusMode", focusMode);
            o.put("focusDistDiopters", Math.round(latestFocusDiopters * 100.0) / 100.0);
            o.put("focusLocked", !oneShotAfActive);
            o.put("ringCapacity", ringCap);
            o.put("ringFilled", filled);
            o.put("ringSpanMs", Math.round(spanMs * 10.0) / 10.0);
            if (newestSensorNs > 0L) {
                o.put("newestSensorNs", newestSensorNs);
            }
            o.put("timestampSource", timestampSource);
            o.put("opencvVersion", OpenCVLoader.OPENCV_VERSION);
            if (lastError != null && !lastError.isEmpty()) {
                o.put("lastError", lastError);
            }
            return o.toString();
        } catch (Throwable t) {
            return "{}";
        }
    }

    public static String configureJson(String cfgJson) {
        try {
            JSONObject o = new JSONObject(cfgJson);
            if (o.has("targetFps")) {
                int want = o.optInt("targetFps", 120);
                requestedTargetFps = want;
                if (!characteristicsLoaded) {
                    targetFps = want;
                } else if (want >= 240 && supports240Fps) {
                    targetFps = 240;
                } else if (want >= 120 && supports120Fps) {
                    targetFps = 120;
                } else {
                    targetFps = 60;
                }
            }
            if (o.has("zoomRatio")) {
                double z = o.optDouble("zoomRatio", 1.0);
                if (z > 0.0) {
                    zoomRatio = Math.max(minZoomRatio, Math.min(4.0f, (float) z));
                }
            }
            if (o.has("shutterUs")) {
                int nextShutter = Math.max(0, o.optInt("shutterUs", 0));
                if (nextShutter > 0) {
                    double desiredIso = lastSceneEvNsIso / ((double) nextShutter * 1000.0);
                    updateManualIsoFromTotal(desiredIso);
                } else {
                    manualBoost = 100;
                }
                shutterUs = nextShutter;
            }
            if (o.has("focusMode")) {
                String fm = o.optString("focusMode", "").trim();
                if (!fm.isEmpty()) {
                    focusMode = fm;
                    oneShotAfActive = false;
                }
            }
            ensureThreads();
            camHandler.post(new Runnable() {
                @Override
                public void run() {
                    if (cameraDevice == null) return;
                    boolean wantHs = (targetFps >= 120 && supports120Fps && !availableHsFpsRanges.isEmpty());
                    if (wantHs != activeHighSpeedSession
                            || (wantHs && targetFps != activeSessionFps)
                            || (captureSession == null && !sessionCreating && !sessionClosing)) {
                        requestSessionSwitchOnControlThread();
                    } else {
                        applyRepeatingRequestOnControlThread();
                    }
                }
            });
        } catch (Throwable t) {
            lastError = String.valueOf(t.getMessage());
        }
        return statusJson();
    }

    public static String triggerFocusLock(final double normX, final double normY) {
        if (cameraDevice == null || captureSession == null) {
            return "Camera is not active";
        }
        ensureThreads();
        camHandler.post(new Runnable() {
            @Override
            public void run() {
                if (cameraDevice == null || captureSession == null) return;
                try {
                    int curW = activeHighSpeedSession ? hsCapW : capW;
                    int curH = activeHighSpeedSession ? hsCapH : capH;
                    double cropFrac = Math.min(1.0, ((double) curH * (double) RING_H / (double) RING_W) / (double) Math.max(1, curW));
                    double topFrac = (1.0 - cropFrac) * 0.5;
                    double sxNorm = Math.max(0.0, Math.min(1.0, topFrac + Math.max(0.0, Math.min(1.0, normY)) * cropFrac));
                    double syNorm = Math.max(0.0, Math.min(1.0, 1.0 - normX));

                    int cx = activeArrayRect.left + (int) Math.round(sxNorm * activeArrayRect.width());
                    int cy = activeArrayRect.top + (int) Math.round(syNorm * activeArrayRect.height());
                    int half = Math.max(60, activeArrayRect.width() / 16);
                    Rect r = new Rect(
                            Math.max(activeArrayRect.left, cx - half),
                            Math.max(activeArrayRect.top, cy - half),
                            Math.min(activeArrayRect.right, cx + half),
                            Math.min(activeArrayRect.bottom, cy + half));
                    MeteringRectangle mr = new MeteringRectangle(r, MeteringRectangle.METERING_WEIGHT_MAX - 1);

                    activeAfRegions = new MeteringRectangle[]{mr};
                    focusMode = "tap";
                    oneShotAfActive = true;
                    applyRepeatingRequestOnControlThread();

                    if (activeHighSpeedSession && captureSession instanceof CameraConstrainedHighSpeedCaptureSession
                            && glPipe != null && glPipe.getCameraInputSurface() != null) {
                        try {
                            CameraConstrainedHighSpeedCaptureSession hsSession = (CameraConstrainedHighSpeedCaptureSession) captureSession;
                            CaptureRequest.Builder trig = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                            trig.addTarget(glPipe.getCameraInputSurface());
                            Surface encSurf = (codecRing != null) ? codecRing.getInputSurface() : null;
                            if (encSurf != null) {
                                trig.addTarget(encSurf);
                            }
                            trig.set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO);
                            trig.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON);
                            trig.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, pickBestHsFpsRange(targetFps));
                            trig.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_AUTO);
                            trig.set(CaptureRequest.CONTROL_AF_REGIONS, activeAfRegions);
                            trig.set(CaptureRequest.CONTROL_AF_TRIGGER, CameraMetadata.CONTROL_AF_TRIGGER_START);
                            hsSession.captureBurst(hsSession.createHighSpeedRequestList(trig.build()), captureCallback, cbHandler);
                        } catch (Throwable ignored) {
                        }
                    } else if (glPipe != null && glPipe.getCameraInputSurface() != null) {
                        CaptureRequest.Builder trig = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                        trig.addTarget(glPipe.getCameraInputSurface());
                        if (Build.VERSION.SDK_INT >= 30) {
                            trig.set(CaptureRequest.CONTROL_ZOOM_RATIO, Math.max(minZoomRatio, Math.min(maxZoomRatio, zoomRatio)));
                        }
                        if (shutterUs > 0) {
                            long expNs = Math.max(expRangeNs.getLower(), Math.min(expRangeNs.getUpper(), (long) shutterUs * 1000L));
                            trig.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF);
                            trig.set(CaptureRequest.SENSOR_EXPOSURE_TIME, expNs);
                            trig.set(CaptureRequest.SENSOR_SENSITIVITY, Math.max(isoRange.getLower(), Math.min(isoRange.getUpper(), manualIso)));
                            trig.set(CaptureRequest.CONTROL_POST_RAW_SENSITIVITY_BOOST, Math.max(boostRange.getLower(), Math.min(boostRange.getUpper(), manualBoost)));
                        } else {
                            trig.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON);
                        }
                        trig.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_AUTO);
                        trig.set(CaptureRequest.CONTROL_AF_REGIONS, activeAfRegions);
                        trig.set(CaptureRequest.CONTROL_AF_TRIGGER, CameraMetadata.CONTROL_AF_TRIGGER_START);
                        captureSession.capture(trig.build(), captureCallback, cbHandler);
                    }

                    camHandler.postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            if (oneShotAfActive) {
                                lockedFocusDist = latestFocusDiopters;
                                oneShotAfActive = false;
                                applyRepeatingRequestOnControlThread();
                            }
                        }
                    }, 700);
                } catch (Throwable ignored) {
                    oneShotAfActive = false;
                }
            }
        });
        return "";
    }

    public static byte[] latestPreviewJpeg() {
        byte[] copy = null;
        HighSpeedCodecRing hsRing = activeHighSpeedSession ? codecRing : null;
        if (hsRing != null) {
            int rotDeg = computeSensorToDisplayDegrees();
            lastRotDeg = rotDeg;
            copy = hsRing.decodeLatestFrameNV21(rotDeg, GateCamShim::downsampleLandscapeWidescreenToNV21);
        }
        if (copy == null) {
            synchronized (ringLock) {
                if (ringNV21 != null && ringCount > 0) {
                    int newest = (ringHead - 1 + RING_CAP) % RING_CAP;
                    copy = Arrays.copyOf(ringNV21[newest], NV21_BYTES);
                }
            }
        }
        if (copy == null) return null;
        return encodeNV21ToJpeg(copy, 75);
    }

    private static byte[] encodeNV21ToJpeg(byte[] nv21, int quality) {
        try {
            YuvImage yuv = new YuvImage(nv21, ImageFormat.NV21, RING_W, RING_H, null);
            ByteArrayOutputStream out = new ByteArrayOutputStream(28672);
            yuv.compressToJpeg(new Rect(0, 0, RING_W, RING_H), quality, out);
            return out.toByteArray();
        } catch (Throwable t) {
            return null;
        }
    }

    public static byte[] getBurstFrameJpeg(int burstId, int frameIdx, boolean isMask) {
        BurstBuffers b = activeBursts.get(burstId);
        if (b == null) return null;
        byte[][] arr = isMask ? b.maskJpegs : b.colorJpegs;
        if (frameIdx < 0 || frameIdx >= arr.length) return null;
        return arr[frameIdx];
    }

    public static void releaseBurst(int burstId) {
        activeBursts.remove(burstId);
    }

    private static final class RawBlob {
        final double cx;
        final double cy;
        final int bx;
        final int by;
        final int bw;
        final int bh;
        final int area;

        RawBlob(double cx, double cy, int bx, int by, int bw, int bh, int area) {
            this.cx = cx;
            this.cy = cy;
            this.bx = bx;
            this.by = by;
            this.bw = bw;
            this.bh = bh;
            this.area = area;
        }
    }

    /**
     * Slices buffered frames inside [startSensorNs, endSensorNs], scans full-frame OpenCV 4.12
     * BackgroundSubtractorMOG2/KNN across the entire 640x360 field of view so the drone is tracked
     * continuously from frame entry to frame exit, trims outer dead-air margins while preserving
     * both the complete visual flight and t_RF, and encodes JPEGs + optical flow on the active clip.
     */
    public static String extractAndAnalyzeJson(String reqJson) {
        synchronized (extractLock) {
            return extractAndAnalyzeJsonLocked(reqJson);
        }
    }

    private static String extractAndAnalyzeJsonLocked(String reqJson) {
        int burstIdToClean = 0;
        try {
            JSONObject req = new JSONObject(reqJson);
            long startNs = req.optLong("startSensorNs", 0);
            long endNs = req.optLong("endSensorNs", 0);
            long rfSensorNs = req.optLong("rfSensorNs", (startNs >>> 1) + (endNs >>> 1));
            String model = req.optString("motionModel", "mog2");
            double sens = req.optDouble("sensitivity", 16.0);
            JSONObject gateObj = req.optJSONObject("gate");
            double p1x = gateObj != null ? gateObj.optDouble("p1x", 0.5) : 0.5;
            double p1y = gateObj != null ? gateObj.optDouble("p1y", 0.14) : 0.14;
            double p2x = gateObj != null ? gateObj.optDouble("p2x", 0.5) : 0.5;
            double p2y = gateObj != null ? gateObj.optDouble("p2y", 0.86) : 0.86;
            int dirSign = (gateObj != null && gateObj.optInt("dirSign", 1) < 0) ? -1 : 1;
            double bandNorm = gateObj != null ? gateObj.optDouble("bandHalfWidthNorm", 0.18) : 0.18;

            // 1. Decode wide H.264 FIFO slice (up to 520 frames ~2.17s @ 240 fps) or copy raw NV21 ring slots (60 fps)
            final int MAX_SCAN_FRAMES = 520;
            List<byte[]> slicedNV21 = new ArrayList<>();
            List<Long> slicedTs = new ArrayList<>();
            List<Long> slicedExp = new ArrayList<>();
            List<Long> slicedSkew = new ArrayList<>();

            HighSpeedCodecRing hsRing = activeHighSpeedSession ? codecRing : null;
            if (hsRing != null) {
                int rotDeg = computeSensorToDisplayDegrees();
                lastRotDeg = rotDeg;
                List<HighSpeedCodecRing.DecodedFrame> decoded = hsRing.decodeWindowToNV21(
                        startNs,
                        endNs,
                        MAX_SCAN_FRAMES,
                        rotDeg,
                        GateCamShim::downsampleLandscapeWidescreenToNV21);
                long[] meta = new long[2];
                for (HighSpeedCodecRing.DecodedFrame df : decoded) {
                    lookupCaptureMeta(df.sensorTsNs, meta);
                    slicedNV21.add(df.nv21);
                    slicedTs.add(df.sensorTsNs);
                    slicedExp.add(meta[0]);
                    slicedSkew.add(meta[1]);
                }
                decoded.clear();
            } else {
                synchronized (ringLock) {
                    if (ringNV21 != null) {
                        int oldest = (ringHead - ringCount + RING_CAP) % RING_CAP;
                        for (int i = 0; i < ringCount; i++) {
                            int idx = (oldest + i) % RING_CAP;
                            long ts = ringSensorTsNs[idx];
                            if (ts >= startNs && ts <= endNs) {
                                slicedNV21.add(Arrays.copyOf(ringNV21[idx], NV21_BYTES));
                                slicedTs.add(ts);
                                slicedExp.add(ringExposureNs[idx]);
                                slicedSkew.add(ringSkewNs[idx]);
                            }
                        }
                    }
                }
            }

            while (slicedNV21.size() > MAX_SCAN_FRAMES) {
                slicedNV21.remove(slicedNV21.size() - 1);
                slicedTs.remove(slicedTs.size() - 1);
                slicedExp.remove(slicedExp.size() - 1);
                slicedSkew.remove(slicedSkew.size() - 1);
                if (slicedNV21.size() > MAX_SCAN_FRAMES) {
                    slicedNV21.remove(0);
                    slicedTs.remove(0);
                    slicedExp.remove(0);
                    slicedSkew.remove(0);
                }
            }

            int totalScan = slicedNV21.size();
            burstIdToClean = nextBurstId.getAndIncrement();
            int burstId = burstIdToClean;
            if (totalScan == 0) {
                activeBursts.put(burstId, new BurstBuffers(0));
                JSONObject empty = new JSONObject();
                empty.put("burstId", burstId);
                empty.put("frames", new JSONArray());
                return empty.toString();
            }

            // 2. Stage 1: Fast full-frame luma MOG2/KNN scan across all decoded frames (no narrow corridor mask!)
            BackgroundSubtractor bgSub = "knn".equalsIgnoreCase(model)
                    ? Video.createBackgroundSubtractorKNN(90, Math.max(100.0, sens * 25.0), true)
                    : Video.createBackgroundSubtractorMOG2(90, Math.max(4.0, sens), true);

            Mat kOpen = Imgproc.getStructuringElement(Imgproc.MORPH_ELLIPSE, new org.opencv.core.Size(3, 3));
            Mat kClose = Imgproc.getStructuringElement(Imgproc.MORPH_ELLIPSE, new org.opencv.core.Size(9, 9));
            Mat gray = new Mat(RING_H, RING_W, CvType.CV_8UC1);
            Mat prevGray = new Mat();
            Mat bgImg = new Mat();
            Mat fgRaw = new Mat();
            Mat fgBin = new Mat();
            Mat labels = new Mat();
            Mat stats = new Mat();
            Mat centroids = new Mat();
            MatOfInt jpgParams = new MatOfInt(Imgcodecs.IMWRITE_JPEG_QUALITY, 74);
            byte[] lumaScratch = new byte[RING_W * RING_H];

            @SuppressWarnings("unchecked")
            List<RawBlob>[] frameBlobs = new List[totalScan];
            JSONArray framesJson = new JSONArray();

            try {
                // Seed background model across 8 evenly-spaced anchor frames spanning the ~2.1s window
                int anchorStep = Math.max(1, totalScan / 8);
                for (int pass = 0; pass < 2; pass++) {
                    for (int k = 0; k < totalScan; k += anchorStep) {
                        System.arraycopy(slicedNV21.get(k), 0, lumaScratch, 0, RING_W * RING_H);
                        gray.put(0, 0, lumaScratch);
                        bgSub.apply(gray, fgRaw, 0.22);
                    }
                }

                int maxAllowedArea = RING_W * RING_H * 30 / 100;
                int[] statRow = new int[5];
                double[] cent = new double[2];

                for (int i = 0; i < totalScan; i++) {
                    System.arraycopy(slicedNV21.get(i), 0, lumaScratch, 0, RING_W * RING_H);
                    gray.put(0, 0, lumaScratch);
                    bgSub.apply(gray, fgRaw, 0.004);
                    Imgproc.threshold(fgRaw, fgBin, 200, 255, Imgproc.THRESH_BINARY);
                    Imgproc.morphologyEx(fgBin, fgBin, Imgproc.MORPH_OPEN, kOpen);
                    Imgproc.morphologyEx(fgBin, fgBin, Imgproc.MORPH_CLOSE, kClose);

                    int numLabels = Imgproc.connectedComponentsWithStats(fgBin, labels, stats, centroids);
                    List<RawBlob> cands = new ArrayList<>(4);
                    for (int lbl = 1; lbl < numLabels; lbl++) {
                        stats.get(lbl, 0, statRow);
                        int area = statRow[4];
                        // >= 22 px catches small TinyWhoops at frame edges while suppressing single-speckle sensor grain
                        if (area >= 22 && area <= maxAllowedArea) {
                            centroids.get(lbl, 0, cent);
                            double cx = Double.isFinite(cent[0]) ? cent[0] : (statRow[0] + statRow[2] * 0.5);
                            double cy = Double.isFinite(cent[1]) ? cent[1] : (statRow[1] + statRow[3] * 0.5);
                            cands.add(new RawBlob(cx, cy, statRow[0], statRow[1], statRow[2], statRow[3], area));
                        }
                    }
                    if (cands.size() > 1) {
                        Collections.sort(cands, (a, b) -> Integer.compare(b.area, a.area));
                        if (cands.size() > 4) {
                            cands = new ArrayList<>(cands.subList(0, 4));
                        }
                    }
                    frameBlobs[i] = cands;
                }

                try {
                    bgSub.getBackgroundImage(bgImg);
                } catch (Throwable ignored) {
                }

                // 3. Locate active drone entry-to-exit trajectory + t_RF so we keep 100% of the flight without dead air
                int rfIdx = 0;
                long bestRfDiff = Long.MAX_VALUE;
                for (int i = 0; i < totalScan; i++) {
                    long d = Math.abs(slicedTs.get(i) - rfSensorNs);
                    if (d < bestRfDiff) {
                        bestRfDiff = d;
                        rfIdx = i;
                    }
                }

                int[] span = findSmartActiveSpan(frameBlobs, slicedTs, rfIdx, p1x, p1y, p2x, p2y, dirSign, bandNorm);
                int keepStart = span[0];
                int keepEnd = span[1];
                int keptCount = Math.max(1, keepEnd - keepStart + 1);
                // Immediately release NV21 buffers outside [keepStart..keepEnd] before encoding JPEGs
                for (int i = 0; i < totalScan; i++) {
                    if (i < keepStart || i > keepEnd) {
                        slicedNV21.set(i, null);
                    }
                }

                BurstBuffers burst = new BurstBuffers(keptCount);
                activeBursts.put(burstId, burst);

                // 4. Stage 2: Encode color JPEGs + emit candidate metadata on the kept entry-to-exit clip
                for (int k = keepStart; k <= keepEnd; k++) {
                    int outIdx = k - keepStart;
                    byte[] nv21 = slicedNV21.get(k);
                    slicedNV21.set(k, null);
                    burst.colorJpegs[outIdx] = encodeNV21ToJpeg(nv21, 76);

                    List<RawBlob> cands = frameBlobs[k];
                    JSONObject fObj = new JSONObject();
                    fObj.put("index", outIdx);
                    fObj.put("sensorTimestampNs", slicedTs.get(k));
                    fObj.put("exposureTimeNs", slicedExp.get(k));
                    fObj.put("rollingShutterSkewNs", slicedSkew.get(k));
                    fObj.put("frameWidth", RING_W);
                    fObj.put("frameHeight", RING_H);
                    fObj.put("sensorRotDeg", lastRotDeg);

                    if (cands != null && !cands.isEmpty()) {
                        RawBlob primary = cands.get(0);
                        fObj.put("hasBlob", true);
                        fObj.put("blobCx", primary.cx / RING_W);
                        fObj.put("blobCy", primary.cy / RING_H);
                        fObj.put("blobBoxX", (double) primary.bx / RING_W);
                        fObj.put("blobBoxY", (double) primary.by / RING_H);
                        fObj.put("blobBoxW", (double) primary.bw / RING_W);
                        fObj.put("blobBoxH", (double) primary.bh / RING_H);
                        fObj.put("blobAreaPx", primary.area);
                        fObj.put("flowVx", 0.0);
                        fObj.put("flowVy", 0.0);

                        JSONArray candArr = new JSONArray();
                        for (RawBlob rb : cands) {
                            JSONObject cObj = new JSONObject();
                            cObj.put("cx", rb.cx / RING_W);
                            cObj.put("cy", rb.cy / RING_H);
                            cObj.put("bx", (double) rb.bx / RING_W);
                            cObj.put("by", (double) rb.by / RING_H);
                            cObj.put("bw", (double) rb.bw / RING_W);
                            cObj.put("bh", (double) rb.bh / RING_H);
                            cObj.put("areaPx", rb.area);
                            candArr.put(cObj);
                        }
                        fObj.put("candidates", candArr);
                    } else {
                        fObj.put("hasBlob", false);
                    }

                    framesJson.put(fObj);
                }
            } finally {
                kOpen.release();
                kClose.release();
                gray.release();
                prevGray.release();
                bgImg.release();
                fgRaw.release();
                fgBin.release();
                labels.release();
                stats.release();
                centroids.release();
                jpgParams.release();
            }

            JSONObject res = new JSONObject();
            res.put("burstId", burstId);
            res.put("frames", framesJson);
            burstIdToClean = 0;
            return res.toString();
        } catch (Throwable t) {
            if (burstIdToClean > 0) {
                activeBursts.remove(burstIdToClean);
            }
            android.util.Log.e("GateCamShim", "extractAndAnalyzeJson failed: " + t.getMessage(), t);
            try {
                JSONObject err = new JSONObject();
                err.put("error", t.getClass().getSimpleName() + ": " + String.valueOf(t.getMessage()));
                err.put("frames", new JSONArray());
                return err.toString();
            } catch (Throwable ignored) {
                return "{\"frames\":[]}";
            }
        }
    }

    /**
     * Finds the complete entry-to-exit frame range [keepStart, keepEnd] covering the drone entering the
     * 640x360 frame, crossing the Gate Line, and clearing the opposite edge (plus t_RF context).
     * Falls back to a bounded window around rfIdx when no drone crossed (false RF trigger).
     */
    private static int[] findSmartActiveSpan(
            List<RawBlob>[] frameBlobs,
            List<Long> slicedTs,
            int rfIdx,
            double p1xNorm,
            double p1yNorm,
            double p2xNorm,
            double p2yNorm,
            int dirSign,
            double bandNorm) {
        int n = frameBlobs.length;
        if (n <= 1) return new int[]{0, Math.max(0, n - 1)};

        double gx1 = p1xNorm * RING_W;
        double gy1 = p1yNorm * RING_H;
        double dx = p2xNorm * RING_W - gx1;
        double dy = p2yNorm * RING_H - gy1;
        double segLen = Math.hypot(dx, dy);
        double tx = segLen > 1e-3 ? dx / segLen : 0.0;
        double ty = segLen > 1e-3 ? dy / segLen : 1.0;
        double nx = dirSign * ty;
        double ny = -dirSign * tx;
        double corridorHalfPx = Math.max(145.0, bandNorm * RING_W * 1.6);

        // Seed candidate tracks near the Gate Line and extend bidirectionally across the entire frame
        int bestEnter = -1;
        int bestExit = -1;
        double bestScore = -1e9;

        for (int i = 0; i < n; i++) {
            List<RawBlob> cands = frameBlobs[i];
            if (cands == null) continue;
            for (RawBlob seed : cands) {
                double rx = seed.cx - gx1;
                double ry = seed.cy - gy1;
                double along = rx * tx + ry * ty;
                double d0 = rx * nx + ry * ny;
                // Seed near the gate crossing plane (|d| <= 45 px) inside gate height with a substantive drone area
                if (seed.area < 40 || Math.abs(d0) > 45.0 || along < -0.25 * segLen || along > 1.25 * segLen) {
                    continue;
                }

                // Walk backward to frame entry edge
                int enterIdx = i;
                double curX = seed.cx;
                double curY = seed.cy;
                double curD = d0;
                double minD = d0;
                int count = 1;
                int miss = 0;
                for (int b = i - 1; b >= 0 && miss < 6; b--) {
                    double rad = (Math.abs(curD) <= 68.0 ? 105.0 : 52.0) + 22.0 * miss;
                    RawBlob match = pickNearestBlob(frameBlobs[b], curX, curY, rad);
                    if (match != null) {
                        double md = (match.cx - gx1) * nx + (match.cy - gy1) * ny;
                        if (curD - md >= -6.0) {
                            curX = match.cx;
                            curY = match.cy;
                            curD = md;
                            if (md < minD) minD = md;
                            enterIdx = b;
                            count++;
                            miss = 0;
                            continue;
                        }
                    }
                    miss++;
                }

                // Walk forward to frame exit edge
                int exitIdx = i;
                curX = seed.cx;
                curY = seed.cy;
                curD = d0;
                double maxD = d0;
                miss = 0;
                for (int f = i + 1; f < n && miss < 6; f++) {
                    double rad = (Math.abs(curD) <= 68.0 ? 105.0 : 52.0) + 22.0 * miss;
                    RawBlob match = pickNearestBlob(frameBlobs[f], curX, curY, rad);
                    if (match != null) {
                        double md = (match.cx - gx1) * nx + (match.cy - gy1) * ny;
                        if (md - curD >= -6.0) {
                            curX = match.cx;
                            curY = match.cy;
                            curD = md;
                            if (md > maxD) maxD = md;
                            exitIdx = f;
                            count++;
                            miss = 0;
                            continue;
                        }
                    }
                    miss++;
                }

                double advance = maxD - minD;
                boolean straddles = (minD <= 6.0 && maxD >= -6.0 && advance >= Math.min(corridorHalfPx * 0.15, 16.0));
                if (!straddles || count < 4) continue;

                double rfDistMs = Math.abs(slicedTs.get(i) - slicedTs.get(rfIdx)) / 1e6;
                if (rfDistMs > 650.0) continue;
                double score = 600.0 - rfDistMs * 0.4 + Math.min(120.0, count * 2.5) + Math.min(100.0, advance * 0.25);
                if (score > bestScore) {
                    bestScore = score;
                    bestEnter = enterIdx;
                    bestExit = exitIdx;
                }
            }
        }

        final int MAX_KEPT_FRAMES = 320;
        if (bestEnter >= 0 && bestExit >= bestEnter) {
            int pad = 16;   // ~67 ms @ 240 fps before entry and after exit
            int rfPad = 20; // ~83 ms @ 240 fps around t_RF
            int s = Math.max(0, Math.min(bestEnter - pad, rfIdx - rfPad));
            int e = Math.min(n - 1, Math.max(bestExit + pad, rfIdx + rfPad));
            while (e - s + 1 > MAX_KEPT_FRAMES) {
                // Trim excess furthest from the optical flight [bestEnter .. bestExit] first
                int leftExcess = bestEnter - s;
                int rightExcess = e - bestExit;
                if (leftExcess >= rightExcess && s < bestEnter) {
                    s++;
                } else if (e > bestExit) {
                    e--;
                } else {
                    e--;
                    if (e - s + 1 > MAX_KEPT_FRAMES) s++;
                }
            }
            return new int[]{s, e};
        }

        // False pass / no crossing detected: bound review clip to ±110 frames (~0.92s @ 240 fps) around t_RF
        int half = 110;
        int s = Math.max(0, rfIdx - half);
        int e = Math.min(n - 1, rfIdx + half);
        return new int[]{s, e};
    }

    private static RawBlob pickNearestBlob(List<RawBlob> cands, double targetX, double targetY, double maxDistPx) {
        if (cands == null || cands.isEmpty()) return null;
        RawBlob best = null;
        double bestDist = maxDistPx;
        for (RawBlob b : cands) {
            double d = Math.hypot(b.cx - targetX, b.cy - targetY);
            if (d <= bestDist) {
                bestDist = d;
                best = b;
            }
        }
        return best;
    }

    private static double[] computeBlobOpticalFlow(Mat prevGray, Mat curGray, int bx, int by, int bw, int bh) {
        Mat roiMask = Mat.zeros(RING_H, RING_W, CvType.CV_8UC1);
        MatOfPoint corners = new MatOfPoint();
        MatOfPoint2f prevPts = new MatOfPoint2f();
        MatOfPoint2f nextPts = new MatOfPoint2f();
        MatOfByte status = new MatOfByte();
        MatOfFloat err = new MatOfFloat();
        try {
            int x0 = Math.max(0, bx - 8);
            int y0 = Math.max(0, by - 8);
            int x1 = Math.min(RING_W - 1, bx + bw + 8);
            int y1 = Math.min(RING_H - 1, by + bh + 8);
            Imgproc.rectangle(roiMask, new Point(x0, y0), new Point(x1, y1), new Scalar(255), -1);

            Imgproc.goodFeaturesToTrack(curGray, corners, 16, 0.08, 4.0, roiMask);
            Point[] pts = corners.toArray();
            if (pts.length == 0) return new double[]{0.0, 0.0};

            // Track backwards curGray -> prevGray and negate to get forward velocity (prev -> cur)
            nextPts.fromArray(pts);
            Video.calcOpticalFlowPyrLK(curGray, prevGray, nextPts, prevPts, status, err);
            Point[] pPrev = prevPts.toArray();
            byte[] st = status.toArray();
            double sumVx = 0.0;
            double sumVy = 0.0;
            int valid = 0;
            for (int i = 0; i < st.length && i < pts.length && i < pPrev.length; i++) {
                if (st[i] == 1) {
                    sumVx += (pts[i].x - pPrev[i].x);
                    sumVy += (pts[i].y - pPrev[i].y);
                    valid++;
                }
            }
            if (valid == 0) return new double[]{0.0, 0.0};
            return new double[]{sumVx / valid, sumVy / valid};
        } catch (Throwable t) {
            return new double[]{0.0, 0.0};
        } finally {
            roiMask.release();
            corners.release();
            prevPts.release();
            nextPts.release();
            status.release();
            err.release();
        }
    }
}
