package io.github.jakariatanjim_svg.p2pawn;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

/**
 * The launcher icon follows the season. Each season is an activity alias in
 * AndroidManifest.xml, and exactly one of them is enabled at a time.
 */
final class SeasonIcon {
    private static final String PREFS = "season-icon";
    private static final String KEY = "shown";
    /** The spring alias is the one enabled in the manifest, so it is shown until told otherwise. */
    private static final String FIRST = "spring";

    private static final String[] SEASONS = {"summer", "monsoon", "autumn", "late-autumn", "winter", "spring"};
    private static final String[] ALIASES = {
            "IconSummer", "IconMonsoon", "IconAutumn", "IconLateAutumn", "IconWinter", "IconSpring"};

    private SeasonIcon() {}

    /**
     * Shows the icon of this season. Changing the icon makes some launchers drop
     * it from the home screen, so this does nothing unless the season really changed.
     */
    static void show(Context context, String season) {
        int chosen = -1;
        for (int i = 0; i < SEASONS.length; i++) {
            if (SEASONS[i].equals(season)) chosen = i;
        }
        if (chosen < 0) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (season.equals(prefs.getString(KEY, FIRST))) return;

        PackageManager pm = context.getPackageManager();
        String base = SeasonIcon.class.getPackage().getName() + ".";
        try {
            // Turn the new one on first, so there is never a moment with no icon.
            pm.setComponentEnabledSetting(
                    new ComponentName(context, base + ALIASES[chosen]),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP);
            for (int i = 0; i < ALIASES.length; i++) {
                if (i == chosen) continue;
                pm.setComponentEnabledSetting(
                        new ComponentName(context, base + ALIASES[i]),
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP);
            }
            prefs.edit().putString(KEY, season).apply();
        } catch (RuntimeException e) {
            // The icon stays as it was; the app itself is not affected.
        }
    }
}
