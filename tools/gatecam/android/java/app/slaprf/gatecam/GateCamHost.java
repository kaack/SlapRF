package app.slaprf.gatecam;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.SurfaceTexture;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.opencv.android.OpenCVLoader;

/**
 * GateCamHost renders a zero-copy Camera2 TextureView underneath a transparent full-screen WebView
 * served by the embedded Go verification backend (libgatecam.so on 127.0.0.1:18095).
 */
public final class GateCamHost extends Activity {
    private static final int REQ_CAMERA = 4201;
    private static final int REQ_POST_NOTIF = 4202;
    private static final String ACTION_STOP_GATECAM = "app.slaprf.gatecam.ACTION_STOP_GATECAM";
    private static final String NOTIF_CHANNEL_ID = "slaprf_gatecam_channel";
    private static final int NOTIF_ID = 5804;
    private static volatile GateCamHost activeHost;

    static {
        try {
            OpenCVLoader.initLocal();
        } catch (Throwable ignored) {
            try {
                System.loadLibrary("c++_shared");
                System.loadLibrary("opencv_java4");
            } catch (Throwable ignored2) {
            }
        }
        System.loadLibrary("gatecam");
    }

    static native String nativeStartServer(String filesDir, String version);
    static native void nativeStopServer();

    private FrameLayout rootLayout;
    private FrameLayout previewBox;
    private TextureView previewView;
    private WebView webView;
    private String serverUrl = "";

    @Override
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeHost = this;

        Window win = getWindow();
        if (win != null) {
            win.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            win.setStatusBarColor(0xFF0B0C0F);
            win.setNavigationBarColor(0xFF0B0C0F);
        }

        GateCamShim.init(getApplicationContext(), this);

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(0xFF0B0C0F);
        if (Build.VERSION.SDK_INT >= 30 && win != null) {
            win.setDecorFitsSystemWindows(false);
            WindowInsetsController ctrl = win.getInsetsController();
            if (ctrl != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ctrl.setSystemBarsAppearance(0, mask);
            }
            rootLayout.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets sysBars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                if (v.getPaddingLeft() != sysBars.left
                        || v.getPaddingTop() != sysBars.top
                        || v.getPaddingRight() != sysBars.right
                        || v.getPaddingBottom() != sysBars.bottom) {
                    v.setPadding(sysBars.left, sysBars.top, sysBars.right, sysBars.bottom);
                }
                return WindowInsets.CONSUMED;
            });
        }

        previewBox = new FrameLayout(this);
        previewBox.setClipChildren(true);
        previewBox.setClipToPadding(true);
        previewView = new TextureView(this);
        previewView.setPivotX(0f);
        previewView.setPivotY(0f);
        // Keep TextureView's layout size fixed at 1280x720 so TextureView.onSizeChanged never resets
        // SurfaceTexture's default buffer size away from Camera2's high-speed [1280x720] size!
        previewBox.addView(previewView, new FrameLayout.LayoutParams(1280, 720, Gravity.TOP | Gravity.START));
        FrameLayout.LayoutParams pvLp = new FrameLayout.LayoutParams(
                1, 1, Gravity.TOP | Gravity.START);
        rootLayout.addView(previewBox, pvLp);

        previewView.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            @Override
            public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
                if (activeHost != GateCamHost.this) return;
                GateCamShim.onPreviewSurfaceAvailable(previewView, width, height);
                ensureCameraStarted();
            }

            @Override
            public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
                if (activeHost != GateCamHost.this) return;
                GateCamShim.onPreviewSurfaceSizeChanged(previewView, width, height);
            }

            @Override
            public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
                GateCamShim.onPreviewSurfaceDestroyed(previewView);
                return true;
            }

            @Override
            public void onSurfaceTextureUpdated(SurfaceTexture surface) {
            }
        });

        WebView.setWebContentsDebuggingEnabled(true);
        webView = new WebView(this) {
            @Override
            protected void onWindowVisibilityChanged(int visibility) {
                if (visibility != View.GONE && visibility != View.INVISIBLE) {
                    super.onWindowVisibilityChanged(visibility);
                } else {
                    super.onWindowVisibilityChanged(View.VISIBLE);
                }
            }
        };
        webView.setBackgroundColor(Color.TRANSPARENT);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setCacheMode(WebSettings.LOAD_NO_CACHE);

        webView.addJavascriptInterface(new JSBridge(), "GateCamAndroid");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient());
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    startActivity(i);
                } catch (Throwable ignored) {
                }
            }
        });

        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(rootLayout);

        String ver = "0.1.0";
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (pi != null && pi.versionName != null) {
                ver = pi.versionName;
            }
        } catch (Throwable ignored) {
        }

        serverUrl = nativeStartServer(getFilesDir().getAbsolutePath(), ver);
        if (serverUrl != null && !serverUrl.isEmpty()) {
            webView.loadUrl(serverUrl);
        }

        ensureCameraStarted();
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_POST_NOTIF);
            }
        }
    }

    private void startCaptureForegroundService() {
        try {
            Intent svc = new Intent(this, CaptureService.class);
            if (Build.VERSION.SDK_INT >= 26) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Throwable ignored) {
        }
    }

    private void ensureCameraStarted() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                return;
            }
        }
        startCaptureForegroundService();
        GateCamShim.startCameraIfReady();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA && grantResults != null && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            startCaptureForegroundService();
            GateCamShim.startCameraIfReady();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        GateCamShim.setActivity(this);
        ensureCameraStarted();
    }

    @Override
    protected void onPause() {
        // Keep Camera2 + 240 FPS H.264 ring active via CaptureService when switching to SlapRF.
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            if (rootLayout != null) {
                rootLayout.removeView(webView);
            }
            webView.destroy();
            webView = null;
        }
        if (activeHost == this && isFinishing()) {
            GateCamShim.stopCamera();
            try {
                stopService(new Intent(this, CaptureService.class));
            } catch (Throwable ignored) {
            }
            nativeStopServer();
            activeHost = null;
        }
        super.onDestroy();
    }

    public static final class CaptureService extends Service {
        private PowerManager.WakeLock wakeLock;

        private static Notification buildCaptureNotification(Context ctx) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(
                        NOTIF_CHANNEL_ID,
                        "SlapRF GateCam Capture",
                        NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("Keeps high-speed optical gate verification active in the background");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }

            int immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

            Intent openIntent = new Intent(ctx, GateCamHost.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent contentPi = PendingIntent.getActivity(ctx, 1, openIntent, immutableFlags);

            Intent stopIntent = new Intent(ctx, CaptureService.class);
            stopIntent.setAction(ACTION_STOP_GATECAM);
            PendingIntent stopPi = PendingIntent.getService(ctx, 2, stopIntent, immutableFlags);

            Notification.Action stopAction = new Notification.Action.Builder(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Stop GateCam",
                    stopPi).build();

            return new Notification.Builder(ctx, NOTIF_CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.ic_menu_camera)
                    .setContentTitle("SlapRF GateCam")
                    .setContentText("High-speed optical gate verification active")
                    .setContentIntent(contentPi)
                    .setOngoing(true)
                    .setColor(Color.parseColor("#15181D"))
                    .addAction(stopAction)
                    .build();
        }

        @Override
        public void onCreate() {
            super.onCreate();
            acquireWakeLock();
        }

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {
            if (intent != null && ACTION_STOP_GATECAM.equals(intent.getAction())) {
                GateCamShim.stopCamera();
                GateCamHost act = activeHost;
                if (act != null) {
                    act.runOnUiThread(act::finishAndRemoveTask);
                }
                try {
                    nativeStopServer();
                } catch (Throwable ignored) {
                }
                releaseWakeLock();
                try {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } catch (Throwable ignored) {
                }
                stopSelf();
                return START_NOT_STICKY;
            }

            try {
                Notification notif = buildCaptureNotification(this);
                if (Build.VERSION.SDK_INT >= 34) {
                    startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA);
                } else {
                    startForeground(NOTIF_ID, notif);
                }
            } catch (Throwable fgsErr) {
                releaseWakeLock();
                stopSelf();
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }

        @SuppressWarnings("deprecation")
        private void acquireWakeLock() {
            try {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null && wakeLock == null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SlapRFGateCam::CaptureWakeLock");
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire();
                }
            } catch (Throwable ignored) {
            }
        }

        private void releaseWakeLock() {
            if (wakeLock != null) {
                try {
                    if (wakeLock.isHeld()) {
                        wakeLock.release();
                    }
                } catch (Throwable ignored) {
                }
                wakeLock = null;
            }
        }

        @Override
        public void onDestroy() {
            releaseWakeLock();
            super.onDestroy();
        }

        @Override
        public IBinder onBind(Intent intent) {
            return null;
        }
    }

    public final class JSBridge {
        @JavascriptInterface
        public void setPreviewVisible(final boolean visible) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (previewBox != null) {
                        previewBox.setVisibility(visible ? View.VISIBLE : View.INVISIBLE);
                    }
                }
            });
        }

        @JavascriptInterface
        public void setPreviewBounds(final double leftCss, final double topCss, final double widthCss, final double heightCss, final double dpr) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (previewBox == null || previewView == null || widthCss <= 1 || heightCss <= 1) return;
                    double scale = dpr > 0 ? dpr : getResources().getDisplayMetrics().density;
                    int x = (int) Math.round(leftCss * scale);
                    int y = (int) Math.round(topCss * scale);
                    int w = (int) Math.round(widthCss * scale);
                    int h = (int) Math.round(heightCss * scale);
                    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(w, h, Gravity.TOP | Gravity.START);
                    lp.leftMargin = x;
                    lp.topMargin = y;
                    previewBox.setLayoutParams(lp);
                    previewView.setPivotX(0f);
                    previewView.setPivotY(0f);
                    previewView.setScaleX((float) w / 1280f);
                    previewView.setScaleY((float) h / 720f);
                    GateCamShim.onPreviewSurfaceSizeChanged(previewView, 1280, 720);
                }
            });
        }
    }
}
