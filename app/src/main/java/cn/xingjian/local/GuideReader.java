package cn.xingjian.local;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.Call;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.parser.Parser;
import org.jsoup.select.NodeVisitor;

/** Synchronous worker-thread reader for a single user-supplied public page. */
final class GuideReader {
    private static final int MAX_BYTES = 2 * 1024 * 1024;
    private static final int MAX_CHARS = 20_000;
    private static final String HELP = "，请改贴攻略原文或导入截图。";
    private static final Pattern LINK = Pattern.compile(
        "(?i)https?://[^\\s\\p{Z}\\p{Cc}<>\"“”‘’【】《》，。！？；、]+");
    private static final Pattern CHARSET = Pattern.compile(
        "(?i)\\bcharset\\s*=\\s*['\"]?([a-z0-9._-]{1,40})");
    private static final Pattern BLOCKED = Pattern.compile(
        "(?i)安全验证|访问验证|人机验证|操作频繁|请先登录|登录后(查看|才能|继续)|"
        + "登录小红书|笔记不存在|内容已删除|页面不存在|captcha|access denied|"
        + "just a moment|sign in to continue|enable javascript|verify you are human");
    static final class UserError extends IOException {
        private static final long serialVersionUID = 1L;
        UserError(String reason) { super(reason + HELP); }
    }

    private GuideReader() {}

    static String read(String url) throws UserError {
        try {
            // OkHttp uses these exact resolved addresses. No second name lookup, proxy,
            // inherited login cookies, auto-redirect or embedded WebView is involved.
            OkHttpClient client = new OkHttpClient.Builder()
                .dns(host -> checked(Dns.SYSTEM.lookup(host)))
                .proxy(Proxy.NO_PROXY)
                .followRedirects(false).followSslRedirects(false)
                .connectTimeout(7, TimeUnit.SECONDS).readTimeout(8, TimeUnit.SECONDS)
                .callTimeout(15, TimeUnit.SECONDS).build();
            return fetch(url, client);
        } catch (UserError e) {
            throw e;
        } catch (UnknownHostException e) {
            throw new UserError("无法解析为可访问的公网地址");
        } catch (InterruptedIOException e) {
            throw new UserError("读取网页超时或已取消");
        } catch (IOException | RuntimeException e) {
            // Do not expose signed URL parameters, network diagnostics or page markup.
            throw new UserError("网页读取失败，请检查网络或链接");
        }
    }

    // Reject the entire DNS answer if any candidate is local, special-use or reserved.
    // https://www.iana.org/assignments/iana-ipv4-special-registry/
    // https://www.iana.org/assignments/iana-ipv6-special-registry/
    static List<InetAddress> checked(List<InetAddress> addresses) throws UnknownHostException {
        if (addresses.isEmpty()) throw new UnknownHostException();
        for (InetAddress address : addresses) {
            byte[] b = address.getAddress();
            int x = b[0] & 255, y = b[1] & 255, z = b[2] & 255;
            if (b.length == 4) {
                if (x == 0 || x == 10 || x == 127 || x >= 224 ||
                    x == 100 && y >= 64 && y < 128 || x == 169 && y == 254 ||
                    x == 172 && y >= 16 && y <= 31 ||
                    x == 192 && (y == 168 || y == 0 && (z == 0 || z == 2) || y == 88 && z == 99) ||
                    x == 198 && (y == 18 || y == 19 || y == 51 && z == 100) ||
                    x == 203 && y == 0 && z == 113) throw new UnknownHostException();
            } else {
                // Only ordinary IPv6 global unicast. Exclude tunnels, documentation,
                // IETF protocol assignments, and special-use translation prefixes.
                if (b.length != 16 || (x & 0xe0) != 0x20 ||
                    x == 0x20 && (y == 2 || y == 1 && (z < 2 || z == 13 && (b[3] & 255) == 184)) ||
                    x == 0x3f && (y & 0xf0) == 0xf0) throw new UnknownHostException();
            }
        }
        return addresses;
    }

    static HttpUrl link(String text) throws UserError {
        if (text == null || text.length() > 30_000) throw new UserError("分享内容为空或过长");
        Matcher match = LINK.matcher(text);
        if (!match.find()) throw new UserError("未找到公开的 HTTPS 链接");
        String raw = match.group().replaceFirst("[)）\\]』」.,;!]+$", "");
        // Common XHS share cards still print an http short link. Upgrade before
        // any request and never accept a downgrade in a server redirect.
        raw = raw.replaceFirst("(?i)^http://(?=(?:www\\.)?xhslink\\.com/)", "https://");
        return validate(null, raw);
    }

    private static HttpUrl validate(HttpUrl base, String raw) throws UserError {
        if (raw == null || raw.length() > 8192 || raw.indexOf('\\') >= 0 ||
            raw.matches("(?s).*[\\p{Cntrl}].*")) throw new UserError("链接格式无效");
        HttpUrl url = base == null ? HttpUrl.parse(raw) : base.resolve(raw);
        if (url == null || !url.isHttps() || url.port() != 443 ||
            !url.username().isEmpty() || !url.password().isEmpty())
            throw new UserError("仅支持无需登录的标准 HTTPS 网页");
        // Domain names only. Reject IP literals, numeric address aliases, single-label
        // names, local suffixes, and hosts containing empty labels.
        String host = url.host();
        if (host.length() > 253 || !host.matches(
                "(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z][a-z0-9-]{1,62}") ||
            host.matches(".*\\.(localhost|local|internal|lan|home|arpa|onion|test|invalid|example)"))
            throw new UserError("仅支持公网域名链接");
        return url.newBuilder().fragment(null).build();
    }

    static String fetch(String text, Call.Factory client) throws IOException {
        HttpUrl url = link(text);
        Set<HttpUrl> seen = new HashSet<>();
        long start = System.nanoTime();
        for (int hop = 0; hop <= 5; hop++) {
            if (!seen.add(url)) throw new UserError("链接发生循环跳转");
            long left = TimeUnit.SECONDS.toNanos(22) - (System.nanoTime() - start);
            if (left <= 0 || Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
            Request request = new Request.Builder().url(url)
                .header("User-Agent", "Xingjian/2.0 (Android; public guide reader)")
                .header("Accept", "text/html,application/xhtml+xml,text/plain")
                .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.5").build();
            Call call = client.newCall(request);
            call.timeout().timeout(Math.min(left, TimeUnit.SECONDS.toNanos(15)), TimeUnit.NANOSECONDS);
            try (Response response = call.execute()) {
                if (response.isRedirect()) {
                    url = validate(url, response.header("Location"));
                    continue;
                }
                if (!response.isSuccessful() || response.body() == null)
                    throw new UserError("网页不可用或需要登录");
                ResponseBody body = response.body();
                String type = response.header("Content-Type", "");
                String mime = type.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
                if (!mime.equals("text/html") && !mime.equals("application/xhtml+xml")
                        && !mime.equals("text/plain")) throw new UserError("链接没有返回可阅读的网页");
                if (body.contentLength() > MAX_BYTES) throw new UserError("网页超过 2 MB");
                return extract(limited(body.byteStream()), type);
            }
        }
        throw new UserError("链接跳转次数过多");
    }

    // Enforce the cap after OkHttp's transparent gzip decoder, even for chunked data.
    static byte[] limited(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] block = new byte[8192];
        int n;
        while ((n = in.read(block)) != -1) {
            if (out.size() + n > MAX_BYTES) throw new UserError("网页超过 2 MB");
            out.write(block, 0, n);
        }
        return out.toByteArray();
    }

    static String extract(byte[] bytes, String contentType) throws IOException {
        if (bytes.length > MAX_BYTES) throw new UserError("网页超过 2 MB");
        Matcher match = CHARSET.matcher(contentType);
        String charset = null;
        if (match.find() && Charset.isSupported(match.group(1))) charset = match.group(1);
        if (contentType.toLowerCase(Locale.ROOT).startsWith("text/plain")) {
            String text = new String(bytes, charset == null ? StandardCharsets.UTF_8 : Charset.forName(charset));
            return finish("", clean(text));
        }
        int tags = 0;
        for (byte b : bytes) if (b == '<' && ++tags > 55_000) throw new UserError("网页结构过于复杂");
        // The HTML parser handles BOM and meta charsets. It has no script runtime,
        // external XML entity loader, resource fetches or document base URL.
        Document doc = Jsoup.parse(new ByteArrayInputStream(bytes), charset, "", Parser.htmlParser());
        String title = meta(doc, "og:title", "twitter:title");
        String description = meta(doc, "og:description", "twitter:description", "description");
        Article ld = new Article();
        for (Element script : doc.select("script[type=application/ld+json]")) {
            String json = script.data();
            if (json.length() > 196608 || !boundedDepth(json)) continue;
            try { ld.visit(new JSONTokener(json).nextValue(), 0); }
            catch (JSONException ignored) { /* Fall back to the static page. */ }
        }
        if (title.isEmpty()) title = !ld.title.isEmpty() ? ld.title : clean(doc.title());
        Element heading = doc.selectFirst("#detail-title, h1");
        if (title.isEmpty() && heading != null) title = clean(heading.text());
        if (description.isEmpty()) description = ld.description;
        if (BLOCKED.matcher(title).find()) throw new UserError("网页需要验证或内容不可用");
        doc.select("script,style,iframe,svg,canvas,noscript,template,nav,aside,footer,form,"
            + "button,video,audio,object,[hidden],[aria-hidden=true],[style*=display:none],"
            + "[style*=display: none],.comments,.comment-list,"
            + ".advertisement,.recommend-list,.sidebar,.menu,.share-buttons,.mw-editsection").remove();
        String body = "";
        for (String selector : new String[] {
            "#js_content,#detail-desc,#article-content,#note-content,.note-content,.article-content,.article-body,"
                + ".post-content,.entry-content,[itemprop=articleBody],.mw-parser-output",
            "article", "main,[role=main]"
        }) {
            Element node = doc.selectFirst(selector);
            if (node != null) body = lines(node);
            if (body.length() >= 12) break;
        }
        if (ld.body.length() > body.length()) body = ld.body;
        if (body.length() < 12 && description.length() >= 12) body = description;
        if (body.length() < 12) {
            String fallback = lines(doc.body());
            if (fallback.length() > body.length()) body = fallback;
        }
        if (description.length() > body.length()) body = description;
        return finish(title, body);
    }

    private static String meta(Document doc, String... keys) {
        for (String key : keys) {
            Element node = doc.selectFirst("meta[property=" + key + "],meta[name=" + key + "]");
            if (node != null && !node.attr("content").trim().isEmpty()) return clean(node.attr("content"));
        }
        return "";
    }

    private static String lines(Element root) {
        StringBuilder out = new StringBuilder();
        root.traverse(new NodeVisitor() {
            private void boundary(Node n) {
                if (n instanceof Element && (((Element)n).isBlock() || n.nodeName().equals("br")))
                    out.append('\n');
                else if (n.nodeName().equals("td") || n.nodeName().equals("th")) out.append(' ');
            }
            @Override public void head(Node n, int depth) {
                if (n instanceof TextNode) out.append(((TextNode)n).getWholeText());
                else boundary(n);
            }
            @Override public void tail(Node n, int depth) { boundary(n); }
        });
        return clean(out.toString());
    }

    private static String clean(String text) {
        StringBuilder out = new StringBuilder();
        char pending = 0;
        for (int i = 0; i < text.length() && out.length() < MAX_CHARS; i++) {
            char c = text.charAt(i);
            if (c == '\u200B' || c == '\u200E' || c == '\u200F' || c == '\uFEFF'
                || c >= '\u202A' && c <= '\u202E' || c >= '\u2066' && c <= '\u2069') continue;
            if (c == '\n' || c == '\r' || c == '\u2028' || c == '\u2029') {
                pending = '\n';
            } else if (Character.isSpaceChar(c) || Character.isISOControl(c)) {
                if (pending == 0) pending = ' ';
            } else {
                if (pending != 0 && out.length() > 0) out.append(pending);
                out.append(c);
                pending = 0;
            }
        }
        if (out.length() > 0 && Character.isHighSurrogate(out.charAt(out.length()-1)))
            out.setLength(out.length()-1);
        return clip(out.toString(), MAX_CHARS);
    }

    private static String finish(String title, String body) throws UserError {
        title = clip(title.replace('\n', ' '), 250);
        if (body.length() < 8 || body.equals(title) || body.length() < 400 && BLOCKED.matcher(body).find())
            throw new UserError("未读到公开正文，网页可能需要登录或动态加载");
        if (!title.isEmpty() && !body.startsWith(title + "\n")) body = title + "\n" + body;
        return clip(body, MAX_CHARS);
    }

    private static String clip(String text, int max) {
        if (text.length() <= max) return text;
        return text.substring(0, Character.isHighSurrogate(text.charAt(max-1)) ? max-1 : max);
    }

    // Limit nesting before handing untrusted JSON-LD to Android's recursive parser.
    private static boolean boundedDepth(String json) {
        int depth = 0;
        boolean quoted = false;
        for (int i = 0; i < json.length(); i++) {
            char ch = json.charAt(i);
            if (quoted && ch == '\\') { i++; continue; }
            if (ch == '"') quoted = !quoted;
            if (quoted) continue;
            if (ch == '\'' || ch == '/' || ch == '#') return false;
            if (ch == '[' || ch == '{') { if (++depth > 24) return false; }
            if (ch == ']' || ch == '}') { if (--depth < 0) return false; }
        }
        return depth == 0 && !quoted;
    }

    private static final class Article {
        String title = "", description = "", body = "";
        void visit(Object node, int depth) {
            if (depth > 16) return;
            if (node instanceof JSONArray) {
                JSONArray array = (JSONArray)node;
                for (int i = 0; i < array.length(); i++) visit(array.opt(i), depth+1);
            } else if (node instanceof JSONObject) {
                JSONObject item = (JSONObject)node;
                String text = field(item, "articleBody");
                if (text.isEmpty() && item.has("headline")) text = field(item, "text");
                if (text.length() > body.length() || body.isEmpty() && title.isEmpty()) {
                    title = field(item, "headline");
                    description = field(item, "description");
                    body = text;
                }
                visit(item.opt("@graph"), depth+1);
                visit(item.opt("mainEntity"), depth+1);
            }
        }
        String field(JSONObject item, String key) {
            Object value = item.opt(key);
            if (!(value instanceof String)) return "";
            String s = (String)value;
            return s.indexOf('<') < 0 ? clean(Parser.unescapeEntities(s, false))
                : lines(Jsoup.parseBodyFragment(s).body());
        }
    }
}

