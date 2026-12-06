package com.marsx.pool;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import java.io.IOException;
import kotlin.Unit;
import sx.proxies.peer.ProxiesPeerSDK;
import sx.proxies.peer.service.PeerProxyService;

final class ProxiesPilotController {
    interface Listener { void onStatus(ProxiesPeerSDK.Status status, String deviceId); }
    private static ProxiesPilotController instance;
    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Listener listener;
    private ProxiesPeerSDK sdk;
    private boolean running;

    private ProxiesPilotController(Context context) { this.context = context.getApplicationContext(); }
    static synchronized ProxiesPilotController attach(Context context, Listener listener) {
        if (instance == null) instance = new ProxiesPilotController(context);
        instance.listener = listener;
        return instance;
    }
    void detach(Listener expected) { if (listener == expected) listener = null; }
    String deviceId() {
        String id = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
        return id == null ? "" : "psx_" + id.substring(0, Math.min(16, id.length()));
    }
    boolean active() { return running; }
    ProxiesPeerSDK.Status status() {
        return running && sdk != null ? sdk.getStatus() : ProxiesPeerSDK.Status.STOPPED;
    }
    void start(String session, String installId) throws IOException {
        if (session == null || !session.matches("[A-Za-z0-9_-]{24,512}")
                || installId == null || !installId.matches("node-[a-fA-F0-9]{32}")) {
            throw new IOException("MARS-X login required");
        }
        if (running) return;
        if (sdk == null) {
            String key = "marsx-server-managed";
            ProxiesPeerSDK.Config config = new ProxiesPeerSDK.Config(
                "https://gcqcxiqhuzfudlfosqlp.supabase.co/functions/v1/marsx-pilot-gateway",
                null, null, null, status -> {
                    main.post(() -> {
                        if (running && listener != null && sdk != null && status == sdk.getStatus()) {
                            if (status == ProxiesPeerSDK.Status.ERROR) stop();
                            listener.onStatus(status, deviceId());
                        }
                    });
                    return Unit.INSTANCE;
                });
            sdk = ProxiesPeerSDK.init(context, key, config);
        }
        sdk.setMarsxPilotAuth(session, installId);
        running = true;
        sdk.start();
        // Keep this private pilot bounded until sustained refresh is verified.
        main.postDelayed(this::stop, 45L * 60L * 1000L);
    }
    void stop() {
        running = false;
        main.removeCallbacksAndMessages(null);
        try {
            if (sdk != null) { sdk.setMarsxPilotAuth(null, null); sdk.stop(); }
        } catch (IllegalStateException backgroundStop) {
            // Android can reject ACTION_STOP when the activity is backgrounded.
        } finally {
            context.stopService(new Intent(context, PeerProxyService.class));
            if (listener != null) listener.onStatus(ProxiesPeerSDK.Status.STOPPED, deviceId());
        }
    }
}
