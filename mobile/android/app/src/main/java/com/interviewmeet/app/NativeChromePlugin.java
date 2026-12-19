package com.interviewmeet.app;

import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.coordinatorlayout.widget.CoordinatorLayout;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.material.bottomnavigation.BottomNavigationView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The phone app's tab bar, drawn by Android itself (Material 3 BottomNavigationView) instead of by
 * the web page. The page says which tabs to show and which is selected; Android tells it when one
 * is tapped. The page learns how much room the bar takes (`layout` event, in CSS pixels) so its
 * content never sits underneath. Screen protection is untouched: the bar lives in the same
 * window, which MainActivity keeps secure.
 */
@CapacitorPlugin(name = "NativeChrome")
public class NativeChromePlugin extends Plugin {
    private BottomNavigationView bar;
    private final List<String> ids = new ArrayList<>();
    private boolean quiet = false;

    @PluginMethod
    public void show(final PluginCall call) {
        final JSArray tabs = call.getArray("tabs");
        final String selected = call.getString("selected", "");
        if (tabs == null || tabs.length() < 2 || tabs.length() > 5) {
            call.reject("two to five tabs are needed");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                WebView web = getBridge().getWebView();
                ViewGroup parent = (ViewGroup) web.getParent();
                if (bar == null) {
                    bar = new BottomNavigationView(getActivity());
                    ViewGroup.LayoutParams lp;
                    if (parent instanceof CoordinatorLayout) {
                        CoordinatorLayout.LayoutParams c = new CoordinatorLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                        c.gravity = Gravity.BOTTOM;
                        lp = c;
                    } else if (parent instanceof FrameLayout) {
                        lp = new FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                                Gravity.BOTTOM);
                    } else {
                        call.reject("unsupported window layout");
                        bar = null;
                        return;
                    }
                    parent.addView(bar, lp);
                    bar.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> report());
                    bar.setOnItemSelectedListener(item -> {
                        if (!quiet) {
                            int i = item.getItemId();
                            if (i >= 0 && i < ids.size()) {
                                bar.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                                JSObject e = new JSObject();
                                e.put("id", ids.get(i));
                                notifyListeners("tabSelected", e);
                            }
                        }
                        return true;
                    });
                    bar.setOnItemReselectedListener(item -> {
                        int i = item.getItemId();
                        if (i >= 0 && i < ids.size()) {
                            JSObject e = new JSObject();
                            e.put("id", ids.get(i));
                            notifyListeners("tabReselected", e);
                        }
                    });
                }
                quiet = true;
                bar.getMenu().clear();
                ids.clear();
                for (int i = 0; i < tabs.length(); i++) {
                    JSONObject t = tabs.getJSONObject(i);
                    String id = t.getString("id");
                    int icon = getActivity().getResources().getIdentifier(
                            "ic_tab_" + t.optString("icon", id), "drawable", getActivity().getPackageName());
                    ids.add(id);
                    bar.getMenu().add(0, i, i, t.optString("label", id))
                            .setIcon(icon != 0 ? icon : R.drawable.ic_tab_home);
                }
                select(selected);
                quiet = false;
                bar.setVisibility(View.VISIBLE);
                report();
                call.resolve();
            } catch (Exception e) {
                quiet = false;
                call.reject("could not show the tab bar", e);
            }
        });
    }

    @PluginMethod
    public void select(PluginCall call) {
        final String id = call.getString("id", "");
        getActivity().runOnUiThread(() -> {
            quiet = true;
            select(id);
            quiet = false;
            call.resolve();
        });
    }

    @PluginMethod
    public void hide(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (bar != null) {
                bar.setVisibility(View.GONE);
            }
            JSObject e = new JSObject();
            e.put("padding", 0);
            notifyListeners("layout", e);
            call.resolve();
        });
    }

    private void select(String id) {
        int i = ids.indexOf(id);
        if (bar != null && i >= 0) {
            bar.setSelectedItemId(i);
        }
    }

    /** How far the page content must stop short of the bottom, in CSS pixels. The web view already
     *  keeps clear of the system navigation bar, so only the part of the bar above that counts. */
    private void report() {
        if (bar == null || bar.getVisibility() != View.VISIBLE || bar.getHeight() == 0) {
            return;
        }
        WebView web = getBridge().getWebView();
        int margin = 0;
        ViewGroup.LayoutParams lp = web.getLayoutParams();
        if (lp instanceof ViewGroup.MarginLayoutParams) {
            margin = ((ViewGroup.MarginLayoutParams) lp).bottomMargin;
        }
        float density = getActivity().getResources().getDisplayMetrics().density;
        JSObject e = new JSObject();
        e.put("padding", Math.max(0, bar.getHeight() - margin) / density);
        notifyListeners("layout", e);
    }
}
