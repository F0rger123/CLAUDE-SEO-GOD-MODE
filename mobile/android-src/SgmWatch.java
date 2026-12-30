package com.theagencyzero.seogodmode;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Site watch: every few hours, with the app closed, opens the homepage of each business and client and says when one is
 * down, hidden from Google (noindex) or about to lose its security certificate. The same rules as lib/watch.js.
 * A problem is checked twice before it counts, and each one is announced once; so is the site coming back.
 */
public class SgmWatch extends JobService {
    static final String PREFS = "sgm_watch";
    private static final int JOB = 7201;
    private static final String CHANNEL = "sgm_watch";
    private static final Pattern META = Pattern.compile("<meta\\b[^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern ROBOTS = Pattern.compile("name\\s*=\\s*[\"']?(robots|googlebot)(?=[\"'\\s/>])", Pattern.CASE_INSENSITIVE);
    private static final Pattern NOINDEX = Pattern.compile("\\bnoindex\\b|(?<!:\\s{0,3})\\bnone\\b", Pattern.CASE_INSENSITIVE);
    /** A header for another crawler ("otherbot: noindex") isn't about Google. */
    private static final Pattern OTHER_BOT = Pattern.compile("^\\s*(?!googlebot\\s*:)[\\w-]*bot[\\w-]*\\s*:", Pattern.CASE_INSENSITIVE);
    private volatile boolean stopped = false;

    /** Watch these sites ([{ origin, name }]), or none (an empty list turns it off). */
    static void set(Context c, String sites) {
        c.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("sites", sites).apply();
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        boolean any;
        try { any = new JSONArray(sites).length() > 0; } catch (Exception e) { any = false; }
        if (!any) { js.cancel(JOB); return; }
        for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == JOB) return; // already set: don't restart its clock
        js.schedule(new JobInfo.Builder(JOB, new ComponentName(c, SgmWatch.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(6 * 3600_000L, 2 * 3600_000L)
            .build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try { run(); } catch (Exception e) { /* next time */ }
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { stopped = true; return false; }

    private void run() throws Exception {
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        JSONArray sites = new JSONArray(p.getString("sites", "[]"));
        JSONObject state = new JSONObject(p.getString("state", "{}")), next = new JSONObject();
        for (int i = 0; i < sites.length() && !stopped; i++) {
            JSONObject s = sites.getJSONObject(i);
            String origin = s.getString("origin"), name = s.optString("name", origin);
            JSONObject was = state.optJSONObject(origin);
            String[] r = check(origin);
            if (r != null && r != UNKNOWN && !r[0].equals("cert")) {
                // Once more after half a minute: a hiccup isn't news. No answer at all only counts if the internet works.
                Thread.sleep(30_000);
                r = check(origin);
                if (r != null && (r[0].equals("down") || r[0].equals("ssl")) && !online()) r = UNKNOWN;
            }
            // Can't tell: what was known stands, for three days at most.
            if (r == UNKNOWN) {
                if (was != null && System.currentTimeMillis() - was.optLong("at") < 3 * 86_400_000L) next.put(origin, was);
                continue;
            }
            JSONObject now = new JSONObject().put("at", System.currentTimeMillis());
            if (r != null) {
                boolean same = was != null && r[0].equals(was.optString("problem"));
                now.put("problem", r[0]).put("title", r[2]).put("text", r[1]).put("since", same ? was.optLong("since") : System.currentTimeMillis());
                if (!same) tell(origin, name + ": " + r[2], r[1], i);
            } else if (was != null && was.has("problem")) {
                tell(origin, name + " is fine again", "The homepage opens and Google can list it.", i);
            }
            next.put(origin, now);
            // Saved after each site, so a check that Android cuts short doesn't say the same thing again next time.
            state.put(origin, now);
            p.edit().putString("state", state.toString()).apply();
        }
        if (!stopped) p.edit().putString("state", next.toString()).apply();
    }

    private static final String[] UNKNOWN = { "unknown", "", "" };

    /** { problem, what it means, headline }, null when the homepage is fine, or UNKNOWN. */
    private String[] check(String origin) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(origin + "/").openConnection();
            c.setConnectTimeout(20_000);
            c.setReadTimeout(20_000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (compatible; SEOGodModeWatch/1.0)");
            int code = c.getResponseCode();
            if (code >= 500 || code == 404 || code == 410)
                return new String[] { "error", "The homepage answers with error " + code + ", so visitors and Google can't open it. Check the hosting.", "the website is showing an error" };
            if (code >= 400) return UNKNOWN; // 401, 403, 429: the site turns away automatic visits, which says nothing about people
            String header = c.getHeaderField("X-Robots-Tag");
            if ((header != null && !OTHER_BOT.matcher(header).find() && NOINDEX.matcher(header).find()) || hidden(head(c.getInputStream())))
                return new String[] { "noindex", "The homepage tells Google not to list it (noindex). Turn that off, or it drops out of search.", "hidden from Google" };
            if (c instanceof HttpsURLConnection) {
                Certificate[] certs = ((HttpsURLConnection) c).getServerCertificates();
                long days = certs.length > 0 && certs[0] instanceof X509Certificate ? (((X509Certificate) certs[0]).getNotAfter().getTime() - System.currentTimeMillis()) / 86_400_000L : 99;
                if (days < 5) return new String[] { "cert", "The security certificate runs out in " + Math.max(0, days) + " day" + (days == 1 ? "" : "s") + ". After that, browsers warn visitors away. Renew it with the host.", "security certificate about to run out" };
            }
            return null;
        } catch (SSLException e) {
            return new String[] { "ssl", "The secure connection fails, so browsers warn visitors away. The certificate may have run out. Check it with the host.", "the secure connection is broken" };
        } catch (Exception e) {
            return new String[] { "down", "The homepage didn't open twice in a row. Check the hosting and the domain.", "the website is down" };
        } finally { if (c != null) c.disconnect(); }
    }

    private static boolean hidden(String html) {
        Matcher m = META.matcher(html);
        while (m.find()) if (ROBOTS.matcher(m.group()).find() && NOINDEX.matcher(m.group()).find()) return true;
        return false;
    }

    /** The start of the page (its head), without comments. */
    private static String head(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while (out.size() < 300_000 && (n = in.read(b)) > 0) out.write(b, 0, n);
        return out.toString("UTF-8").replaceAll("(?s)<!--.*?-->", "").split("(?i)<body\\b", 2)[0];
    }

    private static boolean online() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("https://connectivitycheck.gstatic.com/generate_204").openConnection();
            c.setConnectTimeout(10_000);
            c.setReadTimeout(10_000);
            boolean ok = c.getResponseCode() == 204;
            c.disconnect();
            return ok;
        } catch (Exception e) { return false; }
    }

    private void tell(String origin, String title, String text, int i) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Website problems", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("A business's or client's website is down or hidden from Google");
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).putExtra("sgm.action", "open:" + origin).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 7300 + i, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int icon = getResources().getIdentifier("ic_stat_sgm", "drawable", getPackageName());
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
            .setSmallIcon(icon != 0 ? icon : getApplicationInfo().icon).setContentIntent(tap).setAutoCancel(true);
        try { nm.notify("watch:" + origin, 7200, b.build()); } catch (SecurityException e) { /* notifications are off */ }
    }
}
