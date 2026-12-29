package cn.xingjian.local;

import org.json.JSONObject;

/**
 * A physical hold grants at most one question. ASR can take longer than a WebView
 * user activation. Bind the question to the context at release and the native
 * transcript, rather than accepting a new prompt after an asynchronous callback.
 * Only touched on the activity thread.
 */
final class VoiceTurn {
    static final long RELEASE_MS = 1500;
    private static final String EMPTY_QUESTION = "\"提问\":\"\"}";
    private int delivery;
    private long deadline;
    private String prompt;

    static boolean released(long start, long up, long now) {
        return start > 0 && up >= start && now >= up && now - up <= RELEASE_MS;
    }

    static boolean canAsk(long start, long up, long now, String template) {
        return released(start, up, now) && up - start >= 300
                && template != null && template.length() <= 12000
                && template.startsWith("[JSON] 你是旅行助手。") && template.endsWith(EMPTY_QUESTION);
    }

    boolean prepare(int id, String template, String text, long now) {
        clear();
        if (id <= 0 || text == null || text.trim().isEmpty() || text.length() > 4000
                || template == null || !template.endsWith(EMPTY_QUESTION)
                || !template.startsWith("[JSON] 你是旅行助手。") || template.length() > 12000) return false;
        String ready = template.substring(0, template.length() - 3) + JSONObject.quote(text) + "}";
        if (ready.length() > 12000) return false;
        delivery = id;
        prompt = ready;
        deadline = now + 5000;
        return true;
    }

    String take(int id, long now) {
        if (id <= 0 || delivery != id) return null;
        String value = now <= deadline ? prompt : null;
        clear();
        return value;
    }

    void revoke(int id) { if (delivery == id) clear(); }
    void clear() { prompt = null; deadline = delivery = 0; }
}
