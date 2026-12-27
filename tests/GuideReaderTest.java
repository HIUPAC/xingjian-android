package cn.xingjian.local;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Standalone JVM checks. With no arguments the suite never accesses the network.
 * Pass --live HTTPS_URL to perform a public read, or --stdin for HTML on stdin.
 * Classpath: app's OkHttp, Okio, jsoup and desktop org.json for Android's built-in API.
 */
public final class GuideReaderTest {
    private static int count;
    interface Run { void run() throws Exception; }
    private static void check(boolean ok, String label) {
        if (!ok) throw new AssertionError(label);
        count++;
    }
    private static void rejected(Run call, String label) throws Exception {
        try { call.run(); throw new AssertionError("unexpected success: " + label); }
        catch (IOException e) {
            check(e.getCause() == null && e.getMessage().contains("截图")
                && !e.getMessage().contains("https://") && !e.getMessage().contains("private_test"),
                label + " should produce a safe, actionable message");
        }
    }
    private static String page(String html) throws Exception {
        return GuideReader.extract(html.getBytes(StandardCharsets.UTF_8), "text/html; charset=UTF-8");
    }
    private static OkHttpClient fixture(String location, AtomicInteger calls, String mime) {
        // Intercept before the transport, with no sockets or DNS queries.
        return new OkHttpClient.Builder().addInterceptor(chain -> {
            int n = calls.incrementAndGet();
            check(chain.request().header("Cookie") == null &&
                chain.request().header("Authorization") == null, "no login state");
            Response.Builder response = new Response.Builder().request(chain.request())
                .protocol(Protocol.HTTP_1_1).message("fixture")
                .body(ResponseBody.create(null, "<article>早晨从灵隐寺到西湖，下午去北山街。</article>".getBytes(StandardCharsets.UTF_8)))
                .header("Content-Type", mime);
            if (n == 1 && location != null)
                return response.code(302).header("Location", location).build();
            return response.code(200).build();
        }).build();
    }
    public static void main(String[] args) throws Exception {
        if (args.length > 0) {
            String text;
            if ("--stdin".equals(args[0])) {
                text = GuideReader.extract(GuideReader.limited(System.in),
                    args.length > 1 ? args[1] : "text/html");
            } else if ("--live".equals(args[0]) && args.length == 2) {
                text = GuideReader.read(args[1]);
            } else throw new IllegalArgumentException("expected --live HTTPS_URL or --stdin [MIME]");
            check(!text.isEmpty() && text.length() <= 20_000, "usable length");
            System.out.println("Public HTML extracted. chars=" + text.length()
                + ", lines=" + text.lines().count() + ", Hangzhou=" + text.contains("杭州")
                + ", WestLake=" + text.contains("西湖"));
            return;
        }
        String article = page("<!doctype html><title>杭州三日游</title><nav>不要导航</nav><article>"
            + "<h1>杭州三日游</h1><p>第一天 <b>西湖</b>&amp;断桥</p><p>第二天 灵隐寺<br>第三天 河坊街</p>"
            + "<footer>不要页脚</footer><script>alert('不应出现')</script><span hidden>不要隐藏</span></article>");
        check(article.equals("杭州三日游\n第一天 西湖&断桥\n第二天 灵隐寺\n第三天 河坊街"), "article, title, lines, HTML entities");
        String xhs = page("<meta content='苏州散步' property='og:title'><meta property='og:description' "
            + "content='早上去拙政园&#10;午后到平江路，晚上去山塘街。'><script>window.location='x'</script>");
        check(xhs.equals("苏州散步\n早上去拙政园\n午后到平江路，晚上去山塘街。"), "notes metadata");
        String note = page("<div id='detail-title'>沿江步行</div><div id='detail-desc'>"
            + "<span>沿着滨江大道散步</span><br>傍晚去码头看晚霞"
            + "<div style='display: none'>隐藏文字</div></div><p>无关推荐</p>");
        check(note.equals("沿江步行\n沿着滨江大道散步\n傍晚去码头看晚霞"), "static XHS note");
        String structured = page("<script type='application/ld+json'>{\"@context\":\"https://schema.org\","
            + "\"@graph\":[{\"@type\":\"Article\",\"headline\":\"桂林两日游\","
            + "\"articleBody\":\"漓江游船从早上开始。\\n第二天逛东西巷。\"}]}</script>");
        check(structured.equals("桂林两日游\n漓江游船从早上开始。\n第二天逛东西巷。"), "JSON-LD graph");
        String malformed = page("<script type='application/ld+json'>" + "[".repeat(10000)
            + "</script><main><p>上午七点在外滩看日出</p><p>下午去豫园</p></main>");
        check(malformed.contains("\n下午去豫园"), "skip malformed or deeply nested JSON-LD");
        String entity = page("<!DOCTYPE html [<!ENTITY xxe SYSTEM 'file:///never/use'>]>"
            + "<article>上午在成都游览杜甫草堂 &xxe;</article>");
        check(entity.contains("&xxe;") && !entity.contains("file:"), "no external entity expansion");
        String chinese = "<meta charset='gbk'><article>厦门鼓浪屿与环岛路两天安排</article>";
        byte[] gbk = chinese.getBytes(Charset.forName("GBK"));
        check(GuideReader.extract(gbk, "text/html").contains("厦门鼓浪屿"), "GBK meta");
        check(GuideReader.extract(gbk, "text/html;charset=GBK").contains("环岛路"), "GBK HTTP header");
        check(GuideReader.extract("第一天到西湖\r\n第二天到千岛湖".getBytes(StandardCharsets.UTF_8),
            "text/plain").equals("第一天到西湖\n第二天到千岛湖"), "plain text");
        String longText = page("<article>图" + "🌅".repeat(11000) + "</article>");
        check(longText.length() == 19999 && !Character.isHighSurrogate(longText.charAt(19998)), "UTF-16 cap");
        rejected(() -> page("<title>安全验证</title><p>请登录后查看这里的全部旅行内容。</p>"), "login wall");
        rejected(() -> page("<title>标题</title><script>window.secret='未公开的内容'</script>"), "JS only");
        rejected(() -> GuideReader.limited(new ByteArrayInputStream(new byte[2097153])), "limit");
        check(GuideReader.link("攻略分享！ http://xhslink.com/a/abc?tag=1，复制到小红书")
            .toString().equals("https://xhslink.com/a/abc?tag=1"), "XHS upgrade");
        check(GuideReader.link("公开攻略 https://www.example.org/a#p").toString()
            .equals("https://www.example.org/a"), "strip fragment");
        for (String input : new String[] {
            "", "file:///data/", "data:hello", "http://example.org", "https://example.org:8080/path",
            "https://localhost/", "https://127.0.0.1/", "https://[::1]/", "https://2130706433/",
            "https://a.local/", "https://user:private_test@example.org/path", "https://a.internal/"
        }) rejected(() -> GuideReader.link(input), "invalid link");
        InetAddress good = InetAddress.getByName("8.8.8.8");
        check(GuideReader.checked(Arrays.asList(good, InetAddress.getByName("2606:4700:4700::1111"))).size() == 2,
            "ordinary IPv4 and IPv6");
        for (String address : new String[] { "0.0.0.0", "127.1.2.3", "10.1.1.1", "172.16.1.2",
            "192.168.1.1", "100.64.0.1", "169.254.169.254", "198.18.0.1", "192.0.2.4", "203.0.113.1",
            "224.0.0.1", "255.255.255.255", "::1", "fe80::1", "fd00::1", "2001:db8::1", "2002::1",
            "64:ff9b::a00:1", "::ffff:127.0.0.1" }) {
            InetAddress bad = InetAddress.getByName(address);
            try {
                GuideReader.checked(Arrays.asList(good, bad));
                throw new AssertionError("mixed DNS answer should be rejected: " + address);
            } catch (java.net.UnknownHostException expected) { count++; }
        }
        try {
            GuideReader.checked(Collections.emptyList());
            throw new AssertionError("empty DNS answer accepted");
        } catch (java.net.UnknownHostException expected) { count++; }
        for (String location : new String[] { "http://www.example.org/path", "//127.0.0.1",
            "https://a.internal", "file:///private_test", "https://www.example.org:7777/", "/first" }) {
            AtomicInteger calls = new AtomicInteger();
            rejected(() -> GuideReader.fetch("https://www.example.org/first",
                fixture(location, calls, "text/html")), "redirect blocked");
            check(calls.get() == 1, "did not follow unsafe redirect or redirect loop");
        }
        AtomicInteger calls = new AtomicInteger();
        check(GuideReader.fetch("https://www.example.org/one",
            fixture("/two", calls, "text/html")).contains("北山街") && calls.get() == 2, "relative redirect");
        rejected(() -> GuideReader.fetch("https://www.example.org/file",
            fixture(null, new AtomicInteger(), "application/pdf")), "binary download");
        System.out.println("GuideReader offline checks passed: " + count);
    }
}

