package com.theagencyzero.seogodmode;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The home-screen widgets. Each one (except Quick actions) is drawn as one picture, in the app's look: black, white
 * type, and green / yellow / red only for how good a score or a rank is. The score is traced around the app's diamond.
 *
 * What they show comes from the app (SgmNativePlugin.setWidget) as JSON:
 *   { main, sites: [{ o, name, role, overall, seo, aeo, geo, hist: [overall…], t }], area: { o, keyword, reach, towns: [{ n, x, y, rank, read }] } }
 * x and y are km east and north of the business.
 */
public class SgmWidgets {
    static final String PREFS = "sgm_widget";
    static final int SCORE = 0, TREND = 1, MAP = 2, ONES = 3, SITES = 4, ACTIONS = 5;
    /** Size in dp when the launcher doesn't say (the default cell sizes in the widget info). */
    static final int[] DEF_W = { 150, 300, 300, 150, 300, 300 }, DEF_H = { 160, 160, 240, 160, 240, 70 };

    static final int BG = 0xFF000000, INK = 0xFFFFFFFF, MUTED = 0xFF8A8A8A, FAINT = 0xFF3A3A3A, WASH = 0xFF1A1A1A, EDGE = 0x24FFFFFF;
    static final int PASS = 0xFF4ADE80, PART = 0xFFFACC15, FAIL = 0xFFF87171;
    static final Typeface BLACK = Typeface.create("sans-serif-black", Typeface.NORMAL);
    static final Typeface BOLD = Typeface.create("sans-serif", Typeface.BOLD);
    static final Typeface MED = Typeface.create("sans-serif-medium", Typeface.NORMAL);
    static final Typeface REG = Typeface.create("sans-serif", Typeface.NORMAL);

    /** Same cut-offs as the app: 85 and up is good, 65 to 84 fair, under 65 poor. */
    static int rate(int n) { return n >= 85 ? PASS : n >= 65 ? PART : FAIL; }
    /** A town's rank: #1 green, #2-3 yellow, lower red. */
    static int rankColor(int r) { return r == 1 ? PASS : r <= 3 ? PART : FAIL; }

    // ------------------------------------------------------------------ providers (one per widget in the picker)
    public abstract static class Base extends AppWidgetProvider {
        abstract int kind();
        @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) draw(c, m, id, kind()); }
        @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { draw(c, m, id, kind()); }
    }
    public static class Trend extends Base { int kind() { return TREND; } }
    public static class Map extends Base { int kind() { return MAP; } }
    public static class Ones extends Base { int kind() { return ONES; } }
    public static class Sites extends Base { int kind() { return SITES; } }
    public static class Actions extends Base { int kind() { return ACTIONS; } }

    @SuppressWarnings("unchecked")
    static final Class<? extends Base>[] ALL = new Class[] { SgmWidget.class, Trend.class, Map.class, Ones.class, Sites.class, Actions.class };

    /** Redraw every widget on the home screen (the app calls this when scores or the area map change). */
    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int k = 0; k < ALL.length; k++) for (int id : m.getAppWidgetIds(new ComponentName(c, ALL[k]))) draw(c, m, id, k);
    }

    static JSONObject data(Context c) {
        try { return new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    /** Opens the app; action says where (the app reads it: rate, rescan, prospect, sites, open:<site>, map:<site>). */
    static PendingIntent open(Context c, String action, int code) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .setAction(Intent.ACTION_VIEW).setData(Uri.parse("sgm://widget/" + code)).putExtra("sgm.action", action);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void draw(Context c, AppWidgetManager m, int id, int kind) {
        JSONObject d = data(c);
        if (kind == ACTIONS) { m.updateAppWidget(id, actions(c, d)); return; }
        Bundle o = m.getAppWidgetOptions(id);
        float dens = c.getResources().getDisplayMetrics().density;
        int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0), h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (w < 60) w = DEF_W[kind];
        if (h < 40) h = DEF_H[kind];
        // Drawn in dp; the picture is kept under about 1.2 million pixels (Android limits what a widget can hold).
        float s = dens;
        while ((w * s) * (h * s) > 1_200_000f) s *= 0.9f;
        Bitmap b = Bitmap.createBitmap(Math.round(w * s), Math.round(h * s), Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        cv.scale(s, s);
        String[] tap = { "sites" }, say = { "SEO God Mode" };
        try {
            switch (kind) {
                case SCORE: score(cv, w, h, d, tap, say); break;
                case TREND: trend(cv, w, h, d, tap, say); break;
                case MAP: map(cv, w, h, d, tap, say); break;
                case ONES: ones(cv, w, h, d, tap, say); break;
                default: sites(cv, w, h, d, tap, say); break;
            }
        } catch (Exception e) { /* half-drawn is better than none */ }
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.sgm_widget);
        v.setImageViewBitmap(R.id.w_img, b);
        v.setContentDescription(R.id.w_img, say[0]);
        v.setOnClickPendingIntent(R.id.w_root, open(c, tap[0], 7200 + id));
        m.updateAppWidget(id, v);
    }

    // ------------------------------------------------------------------ data helpers
    static JSONObject mainSite(JSONObject d) {
        JSONArray a = d.optJSONArray("sites");
        if (a == null || a.length() == 0) return null;
        String want = d.optString("main", "");
        for (int i = 0; i < a.length(); i++) if (want.equals(a.optJSONObject(i).optString("o"))) return a.optJSONObject(i);
        return a.optJSONObject(0);
    }
    static int num(JSONObject x, String k) { return x == null || x.isNull(k) ? -1 : x.optInt(k, -1); }
    static int[] hist(JSONObject x) {
        JSONArray a = x == null ? null : x.optJSONArray("hist");
        if (a == null) return new int[0];
        int[] r = new int[a.length()];
        for (int i = 0; i < r.length; i++) r[i] = a.optInt(i);
        return r;
    }
    /** Change since the scan before, or 0. */
    static int change(JSONObject x) { int[] h = hist(x); return h.length < 2 ? 0 : h[h.length - 1] - h[h.length - 2]; }
    static String ago(long t) {
        if (t <= 0) return "";
        long m = (System.currentTimeMillis() - t) / 60000;
        if (m < 2) return "just now";
        if (m < 60) return m + " min ago";
        if (m < 60 * 24) return (m / 60) + " h ago";
        long dd = m / (60 * 24);
        return dd == 1 ? "yesterday" : dd < 14 ? dd + " days ago" : (dd / 7) + " weeks ago";
    }

    // ------------------------------------------------------------------ drawing helpers
    static Paint fill(int color) { Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); p.setColor(color); return p; }
    static Paint line(int color, float width) { Paint p = fill(color); p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(width); p.setStrokeCap(Paint.Cap.ROUND); p.setStrokeJoin(Paint.Join.ROUND); return p; }
    static Paint text(int color, float size, Typeface tf) { Paint p = fill(color); p.setTextSize(size); p.setTypeface(tf); p.setSubpixelText(true); return p; }
    static Paint big(int color, float size) { Paint p = text(color, size, BLACK); p.setLetterSpacing(-0.04f); return p; }

    static void card(Canvas cv, float w, float h) {
        RectF r = new RectF(0, 0, w, h);
        cv.drawRoundRect(r, 24, 24, fill(BG));
        r.inset(0.5f, 0.5f);
        cv.drawRoundRect(r, 23.5f, 23.5f, line(EDGE, 1));
    }
    static String fit(String s, Paint p, float max) {
        if (s == null) return "";
        if (p.measureText(s) <= max) return s;
        while (s.length() > 1 && p.measureText(s + "…") > max) s = s.substring(0, s.length() - 1);
        return s.trim() + "…";
    }
    /** The app's diamond: a square turned 45°, corners rounded, tip at the top; r is centre to tip. Starts at the top tip, clockwise. */
    static Path diamond(float cx, float cy, float r, float round) {
        float[][] v = { { cx, cy - r }, { cx + r, cy }, { cx, cy + r }, { cx - r, cy } };
        float k = round * 1.4142f; // distance back from each corner along the edge
        float e = r * 1.4142f;     // edge length
        float f = Math.min(k / e, 0.45f);
        Path p = new Path();
        // Start just past the top corner's curve, so the score begins at the top.
        p.moveTo(v[0][0] + (v[1][0] - v[0][0]) * f, v[0][1] + (v[1][1] - v[0][1]) * f);
        for (int i = 0; i < 4; i++) {
            float[] a = v[i], b = v[(i + 1) % 4], n = v[(i + 2) % 4];
            float bx = b[0] + (a[0] - b[0]) * f, by = b[1] + (a[1] - b[1]) * f;
            float cx2 = b[0] + (n[0] - b[0]) * f, cy2 = b[1] + (n[1] - b[1]) * f;
            p.lineTo(bx, by);
            p.quadTo(b[0], b[1], cx2, cy2);
        }
        return p;
    }
    /** The logo mark, small: a diamond ring around a diamond core. */
    static void mark(Canvas cv, float cx, float cy, float r, int color) {
        cv.drawPath(diamond(cx, cy, r, r * 0.16f), line(color, r * 0.26f));
        cv.drawPath(diamond(cx, cy, r * 0.4f, r * 0.08f), fill(color));
    }
    /** The score traced around the diamond, with the number in the middle. */
    static void scoreDiamond(Canvas cv, float cx, float cy, float r, int n) {
        float sw = Math.max(5f, r * 0.13f);
        // Soft glow behind in the score's colour.
        if (n >= 0) {
            Paint g = fill(0);
            g.setShader(new RadialGradient(cx, cy, r * 1.25f, (rate(n) & 0x00FFFFFF) | 0x2E000000, 0x00000000, Shader.TileMode.CLAMP));
            cv.drawCircle(cx, cy, r * 1.25f, g);
        }
        Path p = diamond(cx, cy, r, r * 0.14f);
        cv.drawPath(p, line(WASH, sw));
        cv.drawPath(diamond(cx, cy, r * 0.74f, r * 0.08f), line(0x1FFFFFFF, 1.2f));
        if (n > 0) {
            PathMeasure pm = new PathMeasure(p, false);
            Path seg = new Path();
            pm.getSegment(0, pm.getLength() * Math.min(100, n) / 100f, seg, true);
            cv.drawPath(seg, line(rate(n), sw));
        }
        Paint t = big(INK, r * (n >= 100 ? 0.5f : 0.62f));
        t.setTextAlign(Paint.Align.CENTER);
        Paint.FontMetrics fm = t.getFontMetrics();
        cv.drawText(n >= 0 ? String.valueOf(n) : "–", cx, cy - (fm.ascent + fm.descent) / 2, t);
    }
    /** A small rounded chip like "+3", green up, red down. */
    static float chip(Canvas cv, float x, float base, int delta, float size) {
        if (delta == 0) return x;
        String s = (delta > 0 ? "▲ " : "▼ ") + Math.abs(delta);
        Paint t = text(delta > 0 ? PASS : FAIL, size, BOLD);
        float tw = t.measureText(s), padx = size * 0.55f, h = size * 1.6f;
        RectF r = new RectF(x, base - size * 1.15f, x + tw + padx * 2, base - size * 1.15f + h);
        cv.drawRoundRect(r, h / 2, h / 2, fill(((delta > 0 ? PASS : FAIL) & 0x00FFFFFF) | 0x26000000));
        cv.drawText(s, x + padx, base, t);
        return r.right;
    }
    /** A line through the scores, the newest dot in its colour. */
    static void spark(Canvas cv, RectF r, int[] h, float width) {
        if (h.length < 2) return;
        int lo = 100, hi = 0;
        for (int v : h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
        lo = Math.max(0, lo - 4); hi = Math.min(100, hi + 4);
        if (hi - lo < 10) { int mid = (hi + lo) / 2; lo = mid - 5; hi = mid + 5; }
        Path p = new Path(), area = new Path();
        float lx = 0, ly = 0;
        for (int i = 0; i < h.length; i++) {
            float x = r.left + r.width() * i / (h.length - 1), y = r.bottom - r.height() * (h[i] - lo) / (float) (hi - lo);
            if (i == 0) { p.moveTo(x, y); area.moveTo(x, r.bottom); }
            else p.lineTo(x, y);
            area.lineTo(x, y);
            lx = x; ly = y;
        }
        area.lineTo(lx, r.bottom);
        area.close();
        int col = rate(h[h.length - 1]);
        Paint a = fill(0);
        a.setShader(new LinearGradient(0, r.top, 0, r.bottom, (col & 0x00FFFFFF) | 0x40000000, 0x00000000, Shader.TileMode.CLAMP));
        cv.drawPath(area, a);
        cv.drawPath(p, line(INK, width));
        cv.drawCircle(lx, ly, width * 2.4f, fill(BG));
        cv.drawCircle(lx, ly, width * 1.7f, fill(col));
    }
    static void empty(Canvas cv, float w, float h, String title, String line) {
        mark(cv, w / 2, h / 2 - 22, 18, FAINT);
        Paint t = text(INK, 13, BOLD); t.setTextAlign(Paint.Align.CENTER);
        cv.drawText(fit(title, t, w - 24), w / 2, h / 2 + 18, t);
        Paint s = text(MUTED, 11, REG); s.setTextAlign(Paint.Align.CENTER);
        cv.drawText(fit(line, s, w - 24), w / 2, h / 2 + 34, s);
    }

    // ------------------------------------------------------------------ 1. Score (2 × 2)
    static void score(Canvas cv, float w, float h, JSONObject d, String[] tap, String[] say) {
        card(cv, w, h);
        JSONObject s = mainSite(d);
        if (s == null) { empty(cv, w, h, "Your SEO score", "Add your business in the app"); return; }
        int n = num(s, "overall");
        tap[0] = "open:" + s.optString("o");
        say[0] = s.optString("name") + ", score " + (n >= 0 ? n : "not scanned yet");
        float pad = 14;
        mark(cv, pad + 5, pad + 6, 5.5f, INK);
        Paint name = text(INK, 12, BOLD);
        cv.drawText(fit(s.optString("name"), name, w - pad * 2 - 16), pad + 16, pad + 10.5f, name);
        float bottom = 30, top = pad + 22;
        float r = Math.min(w - pad * 2, h - top - bottom) / 2f - 4;
        float cx = w / 2, cy = top + (h - top - bottom) / 2f;
        scoreDiamond(cv, cx, cy, r, n);
        float base = h - pad + 1;
        float x = chip(cv, pad, base, change(s), 10.5f);
        Paint when = text(MUTED, 10.5f, REG);
        String ago = n >= 0 ? ago(s.optLong("t")) : "Not scanned yet";
        when.setTextAlign(Paint.Align.RIGHT);
        cv.drawText(fit(ago, when, w - pad - x - 6), w - pad, base, when);
    }

    // ------------------------------------------------------------------ 2. Score and trend (4 × 2)
    static void trend(Canvas cv, float w, float h, JSONObject d, String[] tap, String[] say) {
        card(cv, w, h);
        JSONObject s = mainSite(d);
        if (s == null) { empty(cv, w, h, "Score and trend", "Add your business in the app"); return; }
        int n = num(s, "overall");
        tap[0] = "open:" + s.optString("o");
        say[0] = s.optString("name") + ", score " + (n >= 0 ? n : "not scanned yet");
        float pad = 16;
        float side = Math.min(h - pad * 2, w * 0.42f);
        float r = side / 2f - 4;
        scoreDiamond(cv, pad + side / 2f, h / 2f, r, n);
        float x0 = pad + side + 14, x1 = w - pad, cw = x1 - x0;
        Paint name = text(INK, 14, BOLD);
        cv.drawText(fit(s.optString("name"), name, cw), x0, pad + 12, name);
        Paint sub = text(MUTED, 10.5f, REG);
        float after = chip(cv, x0, pad + 29, change(s), 10);
        String ago = n >= 0 ? "Scanned " + ago(s.optLong("t")) : "Not scanned yet";
        cv.drawText(fit(ago, sub, x1 - after - 6), after == x0 ? x0 : after + 6, pad + 29, sub);
        // SEO, AEO and GEO as bars.
        String[] k = { "seo", "aeo", "geo" }, label = { "SEO", "AEO", "GEO" };
        boolean hasSpark = hist(s).length >= 2;
        float area = h - pad - (pad + 38);
        float sparkH = hasSpark ? Math.max(22, Math.min(64, area * 0.36f)) : 0;
        float rows = area - sparkH - (hasSpark ? 10 : 0);
        float rowH = Math.max(14, Math.min(30, rows / 3f));
        float barsTop = pad + 38 + (rows - rowH * 3) / 2f;
        Paint lab = text(MUTED, 10, BOLD); lab.setLetterSpacing(0.06f);
        Paint val = big(INK, 13); val.setTextAlign(Paint.Align.RIGHT);
        for (int i = 0; i < 3; i++) {
            float y = barsTop + rowH * i + rowH / 2f;
            int v = num(s, k[i]);
            cv.drawText(label[i], x0, y + 3.5f, lab);
            float bx0 = x0 + 30, bx1 = x1 - 26;
            cv.drawRoundRect(new RectF(bx0, y - 3, bx1, y + 3), 3, 3, fill(WASH));
            if (v > 0) cv.drawRoundRect(new RectF(bx0, y - 3, bx0 + (bx1 - bx0) * Math.min(100, v) / 100f, y + 3), 3, 3, fill(rate(v)));
            cv.drawText(v >= 0 ? String.valueOf(v) : "–", x1, y + 4.5f, val);
        }
        int[] hs = hist(s);
        if (hs.length >= 2) {
            RectF sp = new RectF(x0, h - pad - sparkH + 2, x1 - 4, h - pad - 2);
            cv.drawLine(x0, sp.bottom + 1, x1, sp.bottom + 1, line(WASH, 1));
            spark(cv, sp, hs, 1.6f);
        }
    }

    // ------------------------------------------------------------------ 3. Area map (4 × 3)
    static void map(Canvas cv, float w, float h, JSONObject d, String[] tap, String[] say) {
        card(cv, w, h);
        JSONObject a = d.optJSONObject("area");
        JSONArray towns = a == null ? null : a.optJSONArray("towns");
        if (towns == null || towns.length() == 0) { empty(cv, w, h, "Area map", "Run an area scan in the app"); return; }
        tap[0] = "map:" + a.optString("o");
        float pad = 16;
        int ones = 0, shown = 0, read = 0;
        for (int i = 0; i < towns.length(); i++) {
            JSONObject t = towns.optJSONObject(i);
            if (!t.optBoolean("read")) continue;
            read++;
            int rk = num(t, "rank");
            if (rk > 0) shown++;
            if (rk == 1) ones++;
        }
        say[0] = "Area map: number 1 in " + ones + " of " + read + " towns";
        // Header: keyword on the left, the #1 count on the right.
        Paint kw = text(INK, 14, BOLD), nm = text(MUTED, 10.5f, REG);
        Paint cnt = big(ones > 0 ? PASS : INK, 26); cnt.setTextAlign(Paint.Align.RIGHT);
        Paint of = text(MUTED, 10, REG); of.setTextAlign(Paint.Align.RIGHT);
        String c1 = String.valueOf(ones);
        float cntW = cnt.measureText(c1);
        cv.drawText(c1, w - pad, pad + 22, cnt);
        cv.drawText(ones == 1 ? "town at #1" : "towns at #1", w - pad, pad + 35, of);
        float tw = w - pad * 2 - Math.max(cntW, of.measureText("towns at #1")) - 10;
        cv.drawText(fit(a.optString("keyword"), kw, tw), pad, pad + 12, kw);
        cv.drawText(fit(a.optString("name", "") + (a.optString("name", "").isEmpty() ? "" : " ") + "shows in " + shown + " of " + read + " towns", nm, tw), pad, pad + 28, nm);
        // The plot: you in the middle, each town where it is, coloured by your rank there.
        float top = pad + 44, bot = h - pad;
        float R = Math.min(w - pad * 2, bot - top) / 2f - 6, cx = w / 2f, cy = (top + bot) / 2f;
        float reach = (float) a.optDouble("reach", 0);
        for (int i = 0; i < towns.length(); i++) {
            JSONObject t = towns.optJSONObject(i);
            reach = Math.max(reach, (float) Math.hypot(t.optDouble("x"), t.optDouble("y")) * 1.08f);
        }
        if (reach < 5) reach = 5;
        Paint glow = fill(0);
        glow.setShader(new RadialGradient(cx, cy, R, 0x16FFFFFF, 0x00FFFFFF, Shader.TileMode.CLAMP));
        cv.drawCircle(cx, cy, R, glow);
        Paint ring = line(0x22FFFFFF, 1); ring.setPathEffect(new DashPathEffect(new float[] { 2, 4 }, 0));
        Paint km = text(0x66FFFFFF, 8.5f, REG); km.setTextAlign(Paint.Align.CENTER);
        List<RectF> used = new ArrayList<>();
        for (int k = 1; k <= 3; k++) {
            float rr = R * k / 3f;
            cv.drawCircle(cx, cy, rr, ring);
        }
        // How far the outer ring is, at its foot (towns are drawn over it if one is there).
        String ks = Math.round(reach) + " km";
        float kw2 = km.measureText(ks);
        cv.drawText(ks, cx, cy + R - 4, km);
        used.add(new RectF(cx - kw2 / 2, cy + R - 12, cx + kw2 / 2, cy + R - 2));
        cv.drawLine(cx - R, cy, cx + R, cy, line(0x14FFFFFF, 1));
        cv.drawLine(cx, cy - R, cx, cy + R, line(0x14FFFFFF, 1));
        // Draw the worst first so the #1s sit on top.
        List<JSONObject> order = new ArrayList<>();
        for (int i = 0; i < towns.length(); i++) order.add(towns.optJSONObject(i));
        order.sort((p, q) -> Integer.compare(sortRank(q), sortRank(p)));
        float dot = Math.max(8, Math.min(11, R / 9f));
        Paint lbl = text(0xB3FFFFFF, 9, MED);
        Paint in = big(BG, dot * 1.05f); in.setTextAlign(Paint.Align.CENTER);
        boolean homeTown = false;
        for (JSONObject t : order) {
            float x = cx + R * (float) t.optDouble("x") / reach, y = cy - R * (float) t.optDouble("y") / reach;
            int rk = num(t, "rank");
            boolean rd = t.optBoolean("read");
            if (!rd) {
                Paint q = line(0x66FFFFFF, 1.2f); q.setPathEffect(new DashPathEffect(new float[] { 2, 2 }, 0));
                cv.drawCircle(x, y, dot * 0.8f, q);
            } else if (rk <= 0) {
                cv.drawCircle(x, y, dot * 0.8f, line(0x80FFFFFF, 1.4f));
            } else {
                boolean home = Math.hypot(t.optDouble("x"), t.optDouble("y")) < 1.5;
                if (home) { homeTown = true; cv.drawCircle(x, y, dot + 5, line(INK, 2)); }
                cv.drawCircle(x, y, dot + 1.5f, fill(BG));
                cv.drawCircle(x, y, dot, fill(rankColor(rk)));
                Paint.FontMetrics fm = in.getFontMetrics();
                cv.drawText(String.valueOf(rk), x, y - (fm.ascent + fm.descent) / 2, in);
            }
            String n = t.optString("n");
            float lw = lbl.measureText(n);
            float off = rd && rk > 0 && Math.hypot(t.optDouble("x"), t.optDouble("y")) < 1.5 ? dot + 9 : dot + 3; // clear of the home ring
            float lx = x + off + lw > w - pad ? x - off - lw : x + off;
            RectF box = new RectF(lx, y - 7, lx + lw, y + 4);
            boolean clash = false;
            for (RectF u : used) if (RectF.intersects(u, box)) { clash = true; break; }
            if (!clash && lx > pad - 4) { cv.drawText(n, lx, y + 3, lbl); used.add(box); }
        }
        // You: the mark in the middle, unless your own town is there (its dot gets a white ring instead).
        if (!homeTown) mark(cv, cx, cy, 7, INK);
    }
    static int sortRank(JSONObject t) { int r = num(t, "rank"); return !t.optBoolean("read") ? 1000 : r <= 0 ? 500 : r; }

    // ------------------------------------------------------------------ 4. Number ones (2 × 2)
    static void ones(Canvas cv, float w, float h, JSONObject d, String[] tap, String[] say) {
        card(cv, w, h);
        JSONObject a = d.optJSONObject("area");
        JSONArray towns = a == null ? null : a.optJSONArray("towns");
        if (towns == null || towns.length() == 0) { empty(cv, w, h, "Towns at #1", "Run an area scan in the app"); return; }
        tap[0] = "map:" + a.optString("o");
        int ones = 0, read = 0;
        List<Integer> ranks = new ArrayList<>();
        String best = null;
        for (int i = 0; i < towns.length(); i++) {
            JSONObject t = towns.optJSONObject(i);
            if (!t.optBoolean("read")) continue;
            read++;
            int r = num(t, "rank");
            ranks.add(r);
            if (r == 1) { ones++; if (best == null) best = t.optString("n"); }
        }
        say[0] = "Number 1 in " + ones + " of " + read + " towns";
        float pad = 14, sq = 9;
        Paint head = text(MUTED, 11, BOLD);
        cv.drawText("#1 in", pad, pad + 11, head);
        // From the bottom up: the strip of towns, the keyword, the best town, then the count as big as fits.
        float stripTop = h - pad - sq;
        float kwBase = stripTop - 10, bestBase = kwBase - 14;
        String s = String.valueOf(ones);
        float base = bestBase - 19;
        float room = base - (pad + 20);
        Paint num = big(ones > 0 ? PASS : INK, 10);
        num.setTextSize(Math.min(room / 0.73f, (w - pad * 2 - 44) / Math.max(1, num.measureText(s) / 10f)));
        cv.drawText(s, pad - 2, base, num);
        Paint of = text(MUTED, 13, BOLD);
        cv.drawText("of " + read, pad + num.measureText(s) + 4, base, of);
        Paint kw = text(INK, 11, MED);
        cv.drawText(fit(best != null ? "incl. " + best : "towns", kw, w - pad * 2), pad, bestBase, kw);
        Paint k2 = text(MUTED, 10, REG);
        cv.drawText(fit("for “" + a.optString("keyword") + "”", k2, w - pad * 2), pad, kwBase, k2);
        // A strip of the towns: one square each, best first.
        ranks.sort((p, q) -> Integer.compare(p <= 0 ? 999 : p, q <= 0 ? 999 : q));
        float gap = 4, x = pad, y = stripTop;
        for (int r : ranks) {
            if (x + sq > w - pad) break;
            RectF b = new RectF(x, y, x + sq, y + sq);
            if (r > 0) cv.drawRoundRect(b, 2.5f, 2.5f, fill(rankColor(r)));
            else { b.inset(0.7f, 0.7f); cv.drawRoundRect(b, 2.5f, 2.5f, line(0x66FFFFFF, 1.2f)); }
            x += sq + gap;
        }
    }

    // ------------------------------------------------------------------ 5. All sites (4 × 3)
    static void sites(Canvas cv, float w, float h, JSONObject d, String[] tap, String[] say) {
        card(cv, w, h);
        JSONArray a = d.optJSONArray("sites");
        if (a == null || a.length() == 0) { empty(cv, w, h, "Your sites", "Add a business or client in the app"); return; }
        say[0] = a.length() + " businesses and clients";
        float pad = 16;
        Paint head = text(INK, 14, BOLD), cnt = text(MUTED, 11, REG);
        cv.drawText("Businesses and clients", pad, pad + 12, head);
        cnt.setTextAlign(Paint.Align.RIGHT);
        cv.drawText(String.valueOf(a.length()), w - pad, pad + 12, cnt);
        float top = pad + 26, avail = h - top - pad + 4;
        int fitRows = Math.max(1, (int) (avail / 30));
        int n = Math.min(a.length(), fitRows);
        float rowH = Math.min(50, avail / n);
        Paint name = text(INK, 12.5f, BOLD), role = text(MUTED, 9.5f, REG);
        Paint sc = big(INK, 17); sc.setTextAlign(Paint.Align.RIGHT);
        for (int i = 0; i < n; i++) {
            JSONObject s = a.optJSONObject(i);
            float y0 = top + rowH * i, mid = y0 + rowH / 2f;
            if (i > 0) cv.drawLine(pad, y0, w - pad, y0, line(0x1AFFFFFF, 1));
            int v = num(s, "overall"), dl = change(s);
            float scoreX = w - pad;
            sc.setColor(v >= 0 ? rate(v) : MUTED);
            cv.drawText(v >= 0 ? String.valueOf(v) : "–", scoreX, mid + 6, sc);
            // Columns from the right: score, change, then the line.
            float deltaR = scoreX - sc.measureText("100") - 6;
            Paint dp = text(dl > 0 ? PASS : FAIL, 10, BOLD); dp.setTextAlign(Paint.Align.RIGHT);
            if (dl != 0) cv.drawText((dl > 0 ? "+" : "−") + Math.abs(dl), deltaR, mid + 4, dp);
            float sparkR = deltaR - dp.measureText("+10") - 6, sparkL = sparkR - Math.min(70, w * 0.2f);
            int[] hs = hist(s);
            if (hs.length >= 2) spark(cv, new RectF(sparkL, mid - 8, sparkR - 4, mid + 8), hs, 1.3f);
            float nameW = (hs.length >= 2 ? sparkL : sparkR) - pad - 10;
            cv.drawText(fit(s.optString("name"), name, nameW), pad, mid + 1, name);
            cv.drawText("mine".equals(s.optString("role")) ? "Your business" : "Client", pad, mid + 13, role);
        }
        if (a.length() > n) {
            Paint more = text(MUTED, 10, REG); more.setTextAlign(Paint.Align.RIGHT);
            cv.drawText("+" + (a.length() - n) + " more", w - pad, h - 6, more);
        }
    }

    // ------------------------------------------------------------------ 6. Quick actions (4 × 1): real buttons
    static RemoteViews actions(Context c, JSONObject d) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.sgm_widget_actions);
        JSONObject s = mainSite(d);
        JSONObject a = d.optJSONObject("area");
        v.setOnClickPendingIntent(R.id.a_rate, open(c, "rate", 7101));
        v.setOnClickPendingIntent(R.id.a_rescan, open(c, "rescan", 7102));
        v.setOnClickPendingIntent(R.id.a_map, open(c, a != null ? "map:" + a.optString("o") : s != null ? "map:" + s.optString("o") : "sites", 7103));
        v.setOnClickPendingIntent(R.id.a_prospect, open(c, "prospect", 7104));
        return v;
    }
}
