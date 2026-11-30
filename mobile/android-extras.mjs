// Android settings the generated project needs, applied after `npx cap add android` / `cap sync` (CI and local builds):
//  - Google's QR scanner downloads with the app.
//  - A foreground service, so a business audit keeps running while the app is in the background (with a notification).
//  - Notifications (Android 13+ asks first), and a small status-bar icon for them.
//  - Share into the app: a link from Chrome or a place from Google Maps opens here and gets rated.
//  - A home-screen widget with your main business's score (SgmWidget), filled in by the app (SgmNative plugin).
//  - No cloud backup of the app's data (it holds the sync code), and the share menu can only reach the app's cache.
// Safe to run more than once.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const res = join(here, "android", "app", "src", "main");
const manifestPath = join(res, "AndroidManifest.xml");
if (!existsSync(manifestPath)) throw new Error("Run `npx cap add android` first.");
let m = readFileSync(manifestPath, "utf8");

const permissions = ["FOREGROUND_SERVICE", "FOREGROUND_SERVICE_DATA_SYNC", "WAKE_LOCK", "POST_NOTIFICATIONS"];
for (const p of permissions) {
  const line = `<uses-permission android:name="android.permission.${p}" />`;
  if (!m.includes(`android.permission.${p}"`)) m = m.replace("</manifest>", `    ${line}\n</manifest>`);
}
const inApp = [
  '<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui" />',
  '<receiver android:name="io.capawesome.capacitorjs.plugins.foregroundservice.NotificationActionBroadcastReceiver" />',
  '<service android:name="io.capawesome.capacitorjs.plugins.foregroundservice.AndroidForegroundService" android:foregroundServiceType="dataSync" />',
];
for (const tag of inApp) {
  const key = tag.match(/android:name="([^"]+)"/)[1];
  if (!m.includes(`"${key}"`)) m = m.replace("</application>", `    ${tag}\n    </application>`);
}
// Share into the app: "Share" a link or a Google Maps place, pick SEO God Mode.
if (!m.includes("android.intent.action.SEND")) m = m.replace(/(<activity[^>]*MainActivity[\s\S]*?)(\s*<\/activity>)/, `$1
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>$2`);
if (!m.includes(".SgmWidget")) m = m.replace("</application>", `    <receiver android:name=".SgmWidget" android:exported="true" android:label="SEO score">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/sgm_widget_info" />
        </receiver>
    </application>`);
m = m.replace(/android:allowBackup="true"/, 'android:allowBackup="false"');
writeFileSync(manifestPath, m);
// The share menu (pictures of reports) only ever needs the app's cache folder.
const xml = join(res, "res", "xml");
mkdirSync(xml, { recursive: true });
writeFileSync(join(xml, "file_paths.xml"), `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="my_cache_images" path="." />
</paths>
`);

// The mark: a diamond ring around a diamond core (squares turned 45°, rounded corners), the same shapes as the header logo.
const square = (h, r) => `M${r - h},${-h} H${h - r} A${r},${r} 0 0 1 ${h},${r - h} V${h - r} A${r},${r} 0 0 1 ${h - r},${h} H${r - h} A${r},${r} 0 0 1 ${-h},${h - r} V${r - h} A${r},${r} 0 0 1 ${r - h},${-h} Z`;
const RING = square(100, 18) + " " + square(74, 5), CORE = square(40, 8);

// Status-bar icon: the mark, white on transparent (Android tints it).
const drawable = join(res, "res", "drawable");
mkdirSync(drawable, { recursive: true });
writeFileSync(join(drawable, "ic_stat_sgm.xml"), `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <group android:translateX="12" android:translateY="12" android:rotation="45" android:scaleX="0.074" android:scaleY="0.074">
    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="${RING}" />
    <path android:fillColor="#FFFFFFFF" android:pathData="${CORE}" />
  </group>
</vector>
`);
// Launch screen icon (Android 12+): the ring turns and settles while the core pops in, then it holds until the app is drawn.
// 240dp canvas, the mark about 130dp tip to tip so it sits inside the launch screen's circle.
const S = 0.48;
const anim = (target, ...animators) => `  <target android:name="${target}">
    <aapt:attr name="android:animation">
      <set>
${animators.map((a) => `        <objectAnimator ${a} />`).join("\n")}
      </set>
    </aapt:attr>
  </target>`;
const MARK_VECTOR = `    <vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="240dp" android:height="240dp" android:viewportWidth="240" android:viewportHeight="240">
      <group android:translateX="120" android:translateY="120">
        <group android:name="ring" android:rotation="45" android:scaleX="${S}" android:scaleY="${S}">
          <path android:name="ringpath" android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="${RING}" />
        </group>
        <group android:name="core" android:rotation="45" android:scaleX="${S}" android:scaleY="${S}">
          <path android:fillColor="#FFFFFFFF" android:pathData="${CORE}" />
        </group>
      </group>
    </vector>
`;
// The same mark standing still, on black: the window shows it for the moment between the launch screen and the app's first frame.
writeFileSync(join(drawable, "splash_mark_still.xml"), `<?xml version="1.0" encoding="utf-8"?>
${MARK_VECTOR}`);
writeFileSync(join(drawable, "splash_handoff.xml"), `<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@android:color/black" />
  <item android:drawable="@drawable/splash_mark_still" android:gravity="center" android:width="288dp" android:height="288dp" />
</layer-list>
`);
writeFileSync(join(drawable, "splash_mark.xml"), `<animated-vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt">
  <aapt:attr name="android:drawable">
${MARK_VECTOR}  </aapt:attr>
${anim("ring",
  'android:propertyName="rotation" android:duration="760" android:valueFrom="-45" android:valueTo="45" android:valueType="floatType" android:interpolator="@android:interpolator/fast_out_slow_in"',
  `android:propertyName="scaleX" android:duration="760" android:valueFrom="0.2" android:valueTo="${S}" android:valueType="floatType" android:interpolator="@android:interpolator/fast_out_slow_in"`,
  `android:propertyName="scaleY" android:duration="760" android:valueFrom="0.2" android:valueTo="${S}" android:valueType="floatType" android:interpolator="@android:interpolator/fast_out_slow_in"`)}
${anim("ringpath",
  'android:propertyName="fillAlpha" android:duration="260" android:valueFrom="0" android:valueTo="1" android:valueType="floatType"')}
${anim("core",
  'android:propertyName="scaleX" android:duration="0" android:valueFrom="0" android:valueTo="0" android:valueType="floatType"',
  'android:propertyName="scaleY" android:duration="0" android:valueFrom="0" android:valueTo="0" android:valueType="floatType"',
  `android:propertyName="scaleX" android:startOffset="380" android:duration="420" android:valueFrom="0" android:valueTo="${S}" android:valueType="floatType" android:interpolator="@android:anim/overshoot_interpolator"`,
  `android:propertyName="scaleY" android:startOffset="380" android:duration="420" android:valueFrom="0" android:valueTo="${S}" android:valueType="floatType" android:interpolator="@android:anim/overshoot_interpolator"`)}
</animated-vector>
`);
// Launch screen (Android 12+): black, with the moving mark, the same in light and dark mode. No picture behind it,
// so nothing else shows between the launch screen and the app's own opening.
const styles = join(res, "res", "values", "styles.xml");
if (existsSync(styles)) {
  let s = readFileSync(styles, "utf8");
  s = s.replace(/\s*<item name="windowSplashScreen(Background|AnimatedIcon|AnimationDuration)">[^<]*<\/item>/g, "")
    .replace(/\s*<item name="android:background">@drawable\/splash<\/item>/, "")
    .replace(/(<style name="AppTheme.NoActionBarLaunch"[^>]*>)/, `$1
        <item name="windowSplashScreenBackground">#000000</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/splash_mark</item>
        <item name="windowSplashScreenAnimationDuration">800</item>
        <item name="android:windowBackground">@android:color/black</item>`);
  writeFileSync(styles, s);
}
// Launch screen to app with no blank or white frame: the window behind the app shows the same still mark on black, and
// the web view is see-through until the page paints its own copy of the mark (same place), which then starts the opening.
const activity = join(res, "java", "com", "theagencyzero", "seogodmode", "MainActivity.java");
writeFileSync(activity, `package com.theagencyzero.seogodmode;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** A link or place shared into the app, until the page takes it (SgmNative.takeShared). */
    static String shared = null;

    private static void keepShared(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text != null && !text.trim().isEmpty()) shared = text.trim();
    }

    // Keep the app's page and the search window running while the app is in the background: a scan goes on with the
    // screen off (the foreground service keeps the app alive; this keeps its pages' timers going).
    @Override
    public void onPause() {
        super.onPause();
        if (bridge != null && bridge.getWebView() != null) { bridge.getWebView().onResume(); bridge.getWebView().resumeTimers(); }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        keepShared(intent);
        if (shared != null && bridge != null) bridge.triggerWindowJSEvent("sgmShared");
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        long shown = System.currentTimeMillis();
        registerPlugin(SgmNativePlugin.class);
        keepShared(getIntent());
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        // Let the launch animation finish on fast phones.
        splash.setKeepOnScreenCondition(() -> System.currentTimeMillis() - shown < 850);
        View decor = getWindow().getDecorView();
        decor.setBackgroundResource(R.drawable.splash_handoff);
        // Capacitor's system-bars setup repaints the window just after start; paint the mark again after it, and keep
        // what it set for later.
        Drawable[] before = { null };
        decor.post(() -> {
            before[0] = decor.getBackground();
            decor.setBackgroundResource(R.drawable.splash_handoff);
        });
        bridge.getWebView().setBackgroundColor(Color.TRANSPARENT);
        // No fade out: a straight cut to the same picture is seamless.
        splash.setOnExitAnimationListener(view -> view.remove());
        // The window goes back to normal once the page is drawn and its opening (about 1.2 seconds) is over.
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                webView.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                    @Override
                    public void onComplete(long requestId) {
                        decor.postDelayed(() -> decor.setBackground(before[0]), 1600);
                    }
                });
            }
        });
    }
}
`);
const pkgDir = join(res, "java", "com", "theagencyzero", "seogodmode");
// The app's own plugin: what was shared into it, and what the widget shows.
writeFileSync(join(pkgDir, "SgmNativePlugin.java"), `package com.theagencyzero.seogodmode;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SgmNative")
public class SgmNativePlugin extends Plugin {
    private static final String JOBS = "sgm_jobs";
    private final Handler main = new Handler(Looper.getMainLooper());

    /** Wait, timed by Android: the page's own timers are throttled to about one a minute with the screen off. */
    @PluginMethod
    public void nap(PluginCall call) {
        long ms = Math.max(0, call.getInt("ms", 0));
        main.postDelayed(call::resolve, ms);
    }

    /** Redraw the running job's notification: what it's doing, a progress bar and the time left. */
    @PluginMethod
    public void progress(PluginCall call) {
        Context c = getContext();
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(JOBS) == null) {
            NotificationChannel ch = new NotificationChannel(JOBS, "Running scans", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Progress of a scan while it runs");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        int pct = call.getInt("pct", -1);
        String left = call.getString("left", "");
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, 7101, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int icon = c.getResources().getIdentifier("ic_stat_sgm", "drawable", c.getPackageName());
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? new Notification.Builder(c, JOBS) : new Notification.Builder(c);
        b.setContentTitle(call.getString("title", "Working"))
            .setContentText(call.getString("text", ""))
            .setStyle(new Notification.BigTextStyle().bigText(call.getString("text", "")))
            .setSmallIcon(icon != 0 ? icon : c.getApplicationInfo().icon)
            .setContentIntent(tap)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setProgress(100, Math.max(0, Math.min(100, pct)), pct < 0);
        if (left != null && !left.isEmpty()) b.setSubText(left);
        if (pct >= 0) b.setShowWhen(false);
        try { nm.notify(call.getInt("id", 4711), b.build()); } catch (SecurityException e) { /* notifications are off */ }
        call.resolve();
    }

    @PluginMethod
    public void takeShared(PluginCall call) {
        JSObject r = new JSObject();
        r.put("text", MainActivity.shared);
        MainActivity.shared = null;
        call.resolve(r);
    }

    @PluginMethod
    public void setWidget(PluginCall call) {
        Context c = getContext();
        c.getSharedPreferences(SgmWidget.PREFS, Context.MODE_PRIVATE).edit().putString("data", call.getString("data", "{}")).apply();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, SgmWidget.class));
        for (int id : ids) SgmWidget.draw(c, m, id);
        call.resolve();
    }
}
`);
// The home-screen widget: your main business, its Overall score in its rating colour, SEO/AEO/GEO and its best town.
writeFileSync(join(pkgDir, "SgmWidget.java"), `package com.theagencyzero.seogodmode;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.widget.RemoteViews;
import org.json.JSONObject;

public class SgmWidget extends AppWidgetProvider {
    static final String PREFS = "sgm_widget";

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) draw(c, m, id);
    }

    static void draw(Context c, AppWidgetManager m, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.sgm_widget);
        JSONObject d;
        try { d = new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", "{}")); } catch (Exception e) { d = new JSONObject(); }
        boolean has = d.has("overall") && !d.isNull("overall");
        int n = d.optInt("overall", -1);
        v.setTextViewText(R.id.w_name, d.optString("name", "SEO God Mode"));
        v.setTextViewText(R.id.w_score, has ? String.valueOf(n) : "–");
        v.setTextColor(R.id.w_score, !has ? Color.WHITE : n >= 85 ? Color.parseColor("#4ADE80") : n >= 65 ? Color.parseColor("#FACC15") : Color.parseColor("#F87171"));
        v.setTextViewText(R.id.w_change, d.optString("change", ""));
        v.setTextViewText(R.id.w_parts, d.optString("parts", has ? "" : "Open the app and add your business"));
        v.setTextViewText(R.id.w_line, d.optString("line", ""));
        v.setTextViewText(R.id.w_when, d.optString("when", ""));
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        m.updateAppWidget(id, v);
    }
}
`);
const layout = join(res, "res", "layout");
mkdirSync(layout, { recursive: true });
const tv = (id, size, color, extra = "") => `    <TextView android:id="@+id/${id}" android:layout_width="match_parent" android:layout_height="wrap_content"
        android:textSize="${size}sp" android:textColor="${color}" android:maxLines="1" android:ellipsize="end"${extra} />`;
writeFileSync(join(layout, "sgm_widget.xml"), `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/w_root"
    android:layout_width="match_parent" android:layout_height="match_parent" android:orientation="vertical"
    android:padding="14dp" android:background="@drawable/sgm_widget_bg">
${tv("w_name", 13, "#FFFFFFFF", ' android:textStyle="bold"')}
    <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="bottom">
        <TextView android:id="@+id/w_score" android:layout_width="wrap_content" android:layout_height="wrap_content" android:textSize="44sp" android:textStyle="bold" android:textColor="#FFFFFFFF" android:includeFontPadding="false" />
        <TextView android:id="@+id/w_change" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="6dp" android:layout_marginBottom="6dp" android:textSize="13sp" android:textStyle="bold" android:textColor="#B3FFFFFF" />
    </LinearLayout>
${tv("w_parts", 12, "#CCFFFFFF")}
${tv("w_line", 12, "#CCFFFFFF", ' android:layout_marginTop="2dp"')}
${tv("w_when", 10, "#80FFFFFF", ' android:layout_marginTop="2dp"')}
</LinearLayout>
`);
writeFileSync(join(drawable, "sgm_widget_bg.xml"), `<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="#F2000000" /><corners android:radius="22dp" /><stroke android:width="1dp" android:color="#33FFFFFF" />
</shape>
`);
writeFileSync(join(xml, "sgm_widget_info.xml"), `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="140dp" android:minHeight="110dp" android:targetCellWidth="2" android:targetCellHeight="2"
    android:resizeMode="horizontal|vertical" android:updatePeriodMillis="0" android:widgetCategory="home_screen"
    android:initialLayout="@layout/sgm_widget" android:description="@string/app_name" />
`);
console.log("android extras applied");
