package org.jerusalem.boost;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.Bundle;
import android.os.Environment;
import android.os.StatFs;
import android.provider.Settings;
import android.view.Choreographer;
import android.view.Display;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.List;
import java.util.Locale;

// Jerusalem Boost: honest game-boost/optimizer launcher.
// It measures and reports this device only. It cannot create free
// RAM/GPU/CPU/TPU, cannot guarantee 120 fps, and cannot raise
// network speed beyond the device and carrier. HOLD: destructive
// actions are detained -- it clears only its own cache, launches
// only apps the user taps, and opens system settings for the rest.
public class MainActivity extends Activity {
    private TextView info;
    private boolean measuring;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(40, 40, 40, 40);
        TextView title = new TextView(this);
        title.setText("Jerusalem Boost ◆");
        title.setTextSize(26);
        root.addView(title);
        TextView identity = new TextView(this);
        identity.setText("JEPA foresees, Jerusalem reasons, proof judges.\n"
            + "HOLD [delete, spend, send] -- this app measures first,\n"
            + "acts only on your tap, and never fakes hardware.");
        root.addView(identity);
        info = new TextView(this);
        info.setTextSize(16);
        root.addView(info);
        root.addView(button("Measure device", v -> refresh()));
        root.addView(button("Measure fps (2s)", v -> measureFps()));
        root.addView(button("Clear own cache", v -> clearOwnCache()));
        root.addView(button("Display settings (refresh rate)",
            v -> open(Settings.ACTION_DISPLAY_SETTINGS)));
        root.addView(button("Battery settings",
            v -> open(Settings.ACTION_BATTERY_SAVER_SETTINGS)));
        root.addView(button("Network settings",
            v -> open(Settings.ACTION_WIRELESS_SETTINGS)));
        root.addView(button("App settings",
            v -> open(Settings.ACTION_APPLICATION_SETTINGS)));
        TextView games = new TextView(this);
        games.setText("\nLaunch an installed app:");
        games.setTextSize(18);
        root.addView(games);
        addLaunchers(root);
        TextView tips = new TextView(this);
        tips.setText("\nOptimizer tips (honest): close heavy background apps "
            + "yourself in Recents, keep storage free, use the display "
            + "refresh rate your phone actually has, play on strong Wi-Fi "
            + "near the router, remove the case if the phone overheats. "
            + "No app can add RAM/GPU or carrier speed.");
        root.addView(tips);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        setContentView(scroll);
        refresh();
    }

    private Button button(String label, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(label);
        b.setOnClickListener(click);
        return b;
    }

    private void open(String action) {
        try { startActivity(new Intent(action)); }
        catch (Exception e) { toast("Settings screen not available"); }
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
    }

    private String gb(long bytes) {
        return String.format(Locale.US, "%.1f GB", bytes / 1e9);
    }

    private void refresh() {
        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(mi);
        StatFs fs = new StatFs(Environment.getDataDirectory().getPath());
        long storageFree = fs.getAvailableBytes();
        long storageTotal = fs.getTotalBytes();
        BatteryManager bm = (BatteryManager) getSystemService(Context.BATTERY_SERVICE);
        int battery = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        Display display = getWindowManager().getDefaultDisplay();
        float refreshHz = display.getRefreshRate();
        String net = "unknown";
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
        if (caps != null) {
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) net = "Wi-Fi";
            else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) net = "mobile data";
            else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) net = "ethernet";
            net += ", downstream estimate " + (caps.getLinkDownstreamBandwidthKbps() / 1000) + " Mbps (link estimate, not a speed test)";
        }
        info.setText("\nDevice proof (measured, not promised):"
            + "\nRAM free " + gb(mi.availMem) + " / total " + gb(mi.totalMem)
            + (mi.lowMemory ? "  LOW MEMORY" : "")
            + "\nStorage free " + gb(storageFree) + " / total " + gb(storageTotal)
            + "\nBattery " + battery + "%"
            + "\nDisplay refresh rate " + String.format(Locale.US, "%.0f", refreshHz) + " Hz (hardware limit)"
            + "\nNetwork " + net + "\n");
    }

    private void measureFps() {
        if (measuring) return;
        measuring = true;
        info.setText("\nMeasuring fps for 2 seconds...");
        final long[] frames = {0};
        final long start = System.nanoTime();
        Choreographer.getInstance().postFrameCallback(new Choreographer.FrameCallback() {
            @Override public void doFrame(long frameTimeNanos) {
                frames[0]++;
                long elapsed = System.nanoTime() - start;
                if (elapsed < 2_000_000_000L) {
                    Choreographer.getInstance().postFrameCallback(this);
                } else {
                    measuring = false;
                    double fps = frames[0] * 1e9 / elapsed;
                    info.setText("\nMeasured UI fps " + String.format(Locale.US, "%.0f", fps)
                        + " over 2s (this screen; games depend on the game and GPU).");
                }
            }
        });
    }

    private void clearOwnCache() {
        long freed = deleteDir(getCacheDir()) + deleteDir(getExternalCacheDir());
        toast("Own cache cleared: " + (freed / 1024) + " KB");
        refresh();
    }

    private long deleteDir(File dir) {
        if (dir == null || !dir.exists()) return 0;
        long freed = 0;
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) {
            if (f.isDirectory()) freed += deleteDir(f);
            else { freed += f.length(); f.delete(); }
        }
        return freed;
    }

    private void addLaunchers(LinearLayout root) {
        PackageManager pm = getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(main, 0);
        int shown = 0;
        for (ResolveInfo app : apps) {
            String pkg = app.activityInfo.packageName;
            if (pkg.equals(getPackageName())) continue;
            if (shown++ >= 30) break;
            String label = String.valueOf(app.loadLabel(pm));
            root.addView(button(label, v -> {
                Intent launch = pm.getLaunchIntentForPackage(pkg);
                if (launch != null) startActivity(launch);
                else toast("Cannot launch " + label);
            }));
        }
        if (shown == 0) {
            TextView none = new TextView(this);
            none.setText("(no launchable apps visible)");
            root.addView(none);
        }
    }
}
