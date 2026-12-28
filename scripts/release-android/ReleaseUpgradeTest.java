package com.ilias.sololevelingfitness;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class ReleaseUpgradeTest {
    private static final String FIRST_SET = "[data-check='0']";
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private WebView web;

    @Test
    public void verifyReleaseUpgrade() throws Exception {
        String phase = InstrumentationRegistry.getArguments().getString("phase");
        Context context = instrumentation.getTargetContext();
        String version = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        assertEquals(InstrumentationRegistry.getArguments().getString("expectedVersion"), version);

        assertEquals(1, Settings.Global.getInt(context.getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, 0));
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(intent);
        try {
            web = activity.getBridge().getWebView();
            waitFor("document.querySelector('#list .exercise') !== null");
            switch (phase) {
                case "seed":
                    seedPreviousRelease();
                    break;
                case "upgrade":
                    assertSavedProgress(2);
                    verifyPhotosAndLayout();
                    click(FIRST_SET);
                    assertSavedProgress(3);
                    saveDumbbellWeight();
                    click("[data-side-set='2'][data-side='left']");
                    verifySetHistory();
                    verifyOfflineTimer();
                    verifyCoach();
                    assertDumbbellWeight();
                    awaitNativeMirror();
                    // Finish instrumentation only after WebView has had time to flush its
                    // batched localStorage writes. The runner kills the app process at exit.
                    Thread.sleep(7000);
                    break;
                case "restart":
                    assertSavedProgress(3);
                    assertDumbbellWeight();
                    verifySetHistory();
                    assertCoachPersisted();
                    break;
                case "health":
                    assertSavedProgress(3);
                    verifyHealthConnect();
                    break;
                default:
                    throw new AssertionError("Unknown phase: " + phase);
            }
        } finally {
            instrumentation.runOnMainSync(activity::finish);
        }
    }

    private void verifySetHistory() throws Exception {
        evaluate("document.getElementById('workoutHistory').open = true");
        waitFor("document.querySelectorAll('#historyList time').length >= 2");
        assertEquals("true", evaluate("""
            (() => {
              const saved = JSON.parse(localStorage.getItem('soloState'));
              const entry = saved.workoutHistory.find(e => e.id === saved.sessions.arnold.historyId);
              const before = JSON.parse(localStorage.getItem('releaseTestHistoryBaseline'));
              const last = entry.sets.slice(-2);
              return saved.workoutHistory.length === before.length && entry.mode === 'arnold' &&
                before.every(old => {
                  const current = saved.workoutHistory.find(e => e.id === old.id);
                  return current && current.completedAt === old.completedAt &&
                    JSON.stringify(current.sets.slice(0, old.sets.length)) === JSON.stringify(old.sets);
                }) &&
                entry.day === saved.sessionDate &&
                last[0].number === 3 && last[0].kg === 32 &&
                last[0].amount === 11 && last[1].side === 'left' &&
                saved.sessions.arnold.sideProgress[2].left === 1 &&
                saved.sessions.arnold.sideProgress[2].right === 0 &&
                entry.sets.every(set => /^\\d{2}:\\d{2}:\\d{2}$/.test(set.clock) &&
                  Number.isFinite(Date.parse(set.timestamp)));
            })()
            """));
    }

    private void verifyCoach() throws Exception {
        evaluate("""
            const select = document.getElementById('coachReadiness');
            select.value = 'tired';
            select.dispatchEvent(new Event('change'));
            """);
        assertEquals("true", evaluate("""
            document.getElementById('coachName').textContent === 'Stretching' &&
              document.querySelectorAll('[data-coach-mode]').length === 5 &&
              document.querySelector('[data-coach-mode="kb"]').disabled
            """));
        assertCoachPersisted();
    }

    private void assertCoachPersisted() throws Exception {
        assertEquals("true", evaluate("""
            JSON.parse(localStorage.getItem('soloState')).coach.checkIn.readiness === 'tired' &&
                document.getElementById('coachReadiness').value === 'tired'
            """));
    }

    private void verifyOfflineTimer() throws Exception {
        click("[data-rest-timer='0']");
        assertEquals("true", evaluate("!document.getElementById('workoutCountdown').hidden"));
        click("#closeCountdown");
        assertEquals("true", evaluate("document.getElementById('workoutCountdown').hidden"));
    }

    private void saveDumbbellWeight() throws Exception {
        evaluate("""
            const form = document.querySelector('[data-weight-form="1"]');
            form.elements.kg.value = '7,5';
            form.requestSubmit();
            """);
    }

    private void assertDumbbellWeight() throws Exception {
        assertEquals("true", evaluate("""
            JSON.parse(localStorage.getItem('soloState')).sessions.arnold.weights[1] === 7.5
                && document.querySelector('[data-weight-form="1"] input').value === '7,5'
                && JSON.parse(localStorage.getItem('soloState')).sessions.kb.weights[1] === 8
            """));
    }

    private void verifyHealthConnect() throws Exception {
        assertEquals("true", evaluate("Capacitor.isPluginAvailable('HealthMetrics')"));
        evaluate("""
            window.healthProbe = null;
            Capacitor.nativePromise('HealthMetrics', 'readSummary', {})
                .then(data => { window.healthProbe = data; })
                .catch(error => { window.healthProbe = { error: String(error) }; });
            """);
        waitFor("window.healthProbe !== null");
        assertEquals("true", evaluate("""
            window.healthProbe.available === true && ['steps','sleep'].every(name =>
                ['missing','ready'].includes(window.healthProbe[name]?.status))
                || window.healthProbe
            """));
        waitFor("!document.getElementById('healthMetrics').hidden");
    }

    private void seedPreviousRelease() throws Exception {
        for (int index = 0; index < 7; index++) {
            click("[data-check='" + index + "']");
            click("[data-check='" + index + "']");
        }
        click("#complete");
        click("[data-sets='0'][data-value='4']");
        click("[data-weight='0'][data-value='16']");
        click("[data-plus='0']");
        click(FIRST_SET);
        click("[data-mode='arnold']");
        click("[data-sets='0'][data-value='3']");
        click("[data-weight='0'][data-value='32']");
        click("[data-minus='0']");
        click(FIRST_SET);
        click(FIRST_SET);
        assertSavedProgress(2);
        evaluate("localStorage.setItem('releaseTestHistoryBaseline', JSON.stringify(JSON.parse(localStorage.getItem('soloState')).workoutHistory))");
        awaitNativeMirror();
        // Preserve the seed writes across the instrumentation process shutdown.
        Thread.sleep(7000);
    }

    private void awaitNativeMirror() throws Exception {
        evaluate("window.nativeMirrorVerified=false; Capacitor.nativePromise('Preferences','get',{key:'soloState'}).then(({value})=>{window.nativeMirrorVerified=value===localStorage.getItem('soloState')})");
        waitFor("window.nativeMirrorVerified === true");
    }

    private void assertSavedProgress(int arnoldSets) throws Exception {
        String stateCheck = evaluate("""
            (() => {
              const saved = JSON.parse(localStorage.getItem('soloState'));
              const full = saved.sessions.kb;
              const arnold = saved.sessions.arnold;
              const valid = saved.activeMode === 'arnold' &&
                full.sets[0] === 4 && full.setProgress[0] === 1 &&
                full.values[0] === 13 && full.weights[0] === 16 &&
                arnold.sets[0] === 3 && arnold.setProgress[0] === EXPECTED &&
                arnold.values[0] === 11 && arnold.weights[0] === 32 &&
                saved.xp === 50 && saved.questDays.length === 1 &&
                saved.lastXpDate.kb === saved.questDays[0] &&
                document.querySelector('#level').textContent === '1' &&
                document.querySelector('#xpText').textContent === '50';
              return valid || { mode: saved.activeMode, xp: saved.xp,
                full, arnold, days: saved.questDays, lastXpDate: saved.lastXpDate };
            })()
            """.replace("EXPECTED", String.valueOf(arnoldSets)));
        assertEquals("Saved workout and progress: " + stateCheck, "true", stateCheck);
        String text = arnoldSets == 3 ? "✓ 3/3" : "SET 2/3";
        assertEquals("true", evaluate("document.querySelector(\"" + FIRST_SET + "\").textContent === '" + text + "'"));
    }

    private void verifyPhotosAndLayout() throws Exception {
        verifyProgram("kb", 7);
        verifyProgram("wall", 7);
        verifyProgram("stretch", 7);
        verifyProgram("arnold", 5);
        verifyProgram("arnoldOneBell", 5);
        verifyProgram("arnold", 5);
        instrumentation.runOnMainSync(() -> {
            int[] position = new int[2];
            web.getLocationOnScreen(position);
            assertNotNull(web.getRootWindowInsets());
            int statusBar = web.getRootWindowInsets().getInsetsIgnoringVisibility(
                    android.view.WindowInsets.Type.statusBars()).top;
            assertTrue("Expected a visible status bar and WebView below it",
                    statusBar > 0 && position[1] >= statusBar);
        });
    }

    private void verifyProgram(String mode, int expected) throws Exception {
        click("[data-mode='" + mode + "']");
        assertEquals(mode, Integer.toString(expected), evaluate("document.querySelectorAll('#list .exercise').length"));
        assertEquals(mode, Integer.toString(expected), evaluate("Array.from(document.querySelectorAll('#list .exercise')).filter(card => card.querySelectorAll('.exercise-guide img').length === 2).length"));
        for (int index = 0; index < expected * 2; index++) {
            String photo = "document.querySelectorAll('.exercise-guide img')[" + index + "]";
            evaluate(photo + ".scrollIntoView({block:'center'})");
            waitFor(photo + ".naturalWidth > 0");
        }
        assertEquals(mode, "true", evaluate("scrollY > 0 && document.documentElement.scrollWidth <= innerWidth"));
    }

    private void click(String selector) throws Exception {
        evaluate("document.querySelector(\"" + selector + "\").click()");
    }

    private void waitFor(String condition) throws Exception {
        for (int attempt = 0; attempt < 60; attempt++) {
            if ("true".equals(evaluate(condition))) return;
            Thread.sleep(250);
        }
        throw new AssertionError("Timed out: " + condition);
    }

    private String evaluate(String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        instrumentation.runOnMainSync(() -> web.evaluateJavascript(script, value -> {
            result.set(value);
            done.countDown();
        }));
        assertTrue("WebView did not respond", done.await(10, TimeUnit.SECONDS));
        return result.get();
    }
}
