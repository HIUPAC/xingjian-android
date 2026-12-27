package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;

import javax.net.ssl.HttpsURLConnection;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.Locale;

/** 在工作线程调用。只使用高德 Web 服务的原始坐标，接口以经度、纬度为序。 */
final class AmapClient {
    private static final String ROOT = "https://restapi.amap.com";
    private static final int JSON_MAX = 2 * 1024 * 1024, IMAGE_MAX = 2 * 1024 * 1024;
    private static final String INVALID = "请检查地点坐标、城市和请求参数。";
    private static final String FORMAT = "高德返回的数据不完整，请重新查询。";
    private static final String NO_ROUTE = "未找到可用路线，请核实起终点或更换交通方式。";
    private static final String NO_PHOTO = "这张地点照片暂不可用。";
    private static final String KEY_ERROR = "请检查高德 Web 服务密钥、应用类型及接口权限。";
    private static final String NO_WEATHER = "该区域暂无可用预报，请换用所在城市或稍后再试。";
    private static final String LOCATION_NEEDED = "未匹配到明确地区，请填写市、区县全名或六位行政区划代码。";
    private static final String AMBIGUOUS = "存在多个同名地区，请填写更明确的地名或六位行政区划代码。";

    /** 仅允许本类内预设的消息传递给界面，不附带原始请求或底层异常。 */
    static final class Problem extends Exception {
        private Problem(String message) { super(message, null); }
    }
    private AmapClient() {}

    static JSONObject call(String key, JSONObject request) throws Problem {
        return call(key, request, AmapClient::fetch);
    }

    // 测试仅在此边界提供合成响应，不触网，不读取 Android 存储。
    interface Transport { byte[] get(URL url, int limit) throws Exception; }

    static JSONObject call(String key, JSONObject request, Transport transport) throws Problem {
        try {
            if (key == null || key.trim().isEmpty()) throw new Problem("请先在设置中配置高德 Web 服务密钥。");
            if (!key.matches("[A-Za-z0-9]{16,64}")) throw new Problem(KEY_ERROR);
            if (request == null) throw new Problem(INVALID);
            String op = value(request, "op");
            String weatherCode = op.equals("weather") ? weatherCode(key,request,transport) : "";
            boolean photo = op.equals("photo"), map = op.equals("map");
            URL url;
            if (photo) {
                String target = photoUrl(value(request, "url"));
                if (target.isEmpty() || target.contains(key)) throw new Problem(NO_PHOTO);
                url = new URL(target); // 图片服务不接收 API 密钥。
            } else {
                String query = switch (op) {
                    case "geocode" -> "/v3/geocode/geo?output=JSON&address="+encode(required(request,"address",160))
                            +(value(request,"city").isEmpty()?"":"&city="+encode(required(request,"city",32)));
                    case "search" -> "/v3/place/text?extensions=all&offset=12&page=1"
                            + (value(request, "city").isEmpty() ? "" : "&citylimit=true&city=" + encode(required(request, "city", 32)))
                            + "&keywords=" + encode(required(request, "keyword", 100));
                    case "route" -> routeQuery(request);
                    case "gps" -> "/v3/assistant/coordinate/convert?coordsys=gps&output=JSON&locations="+coordinate(request);
                    case "address" -> "/v3/geocode/regeo?extensions=base&location="+coordinate(request);
                    case "map" -> mapQuery(request);
                    case "weather" -> "/v3/weather/weatherInfo?city=" + weatherCode + "&extensions=all&output=JSON";
                    default -> throw new Problem(INVALID);
                };
                url = new URL(ROOT + query + "&key=" + key);
            }
            if (url.toString().length() > 2048) throw new Problem("地图请求过长，请减少标记或缩短搜索词。");
            byte[] bytes = transport.get(url, photo || map ? IMAGE_MAX : JSON_MAX);
            if (bytes == null || bytes.length == 0) throw new Problem(FORMAT);
            if (photo || map) {
                String mime = mime(bytes);
                if (mime != null) {
                    return new JSONObject().put("image", "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(bytes));
                }
                if (photo) throw new Problem(NO_PHOTO);
            }
            JSONObject data = checkedJson(bytes);
            if (map) throw new Problem("高德未返回静态地图，请确认服务是否可用。");
            JSONObject result = switch (op) {
                case "weather" -> weather(data,weatherCode);
                case "geocode" -> geocode(data);
                case "search" -> search(data);
                case "route" -> route(data, request.optString("mode"),request.optBoolean("guiding"));
                case "gps" -> converted(data);
                case "address" -> address(data);
                default -> throw new Problem(INVALID);
            };
            if (result.toString().contains(key)) throw new Problem(FORMAT);
            return result;
        } catch (Problem e) {
            throw e;
        } catch (SocketTimeoutException e) {
            throw new Problem("高德请求超时，请稍后重试。");
        } catch (IOException e) {
            throw new Problem("暂时无法连接高德，请检查网络后重试。");
        } catch (Exception e) {
            throw new Problem(FORMAT);
        }
    }

    private static JSONObject checkedJson(byte[] bytes) throws Exception {
        if (bytes == null || bytes.length == 0 || bytes.length > JSON_MAX) throw new Problem(FORMAT);
        JSONObject data = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
        if (!"1".equals(data.optString("status")) ||
                (data.has("infocode") && !"10000".equals(data.optString("infocode")))) {
            throw serviceError(data.optString("infocode"));
        }
        return data;
    }

    // 地点的 adcode 指向区县，可能比其 city 具体。若已指定代码，以该代码为准。
    private static String weatherCode(String key, JSONObject request, Transport transport) throws Exception {
        String code = request.isNull("adcode") ? "" : request.optString("adcode","").trim();
        if (!code.isEmpty()) {
            if (!code.matches("[1-9][0-9]{5}")) throw new Problem(LOCATION_NEEDED);
            return code;
        }
        String query = value(request,"city");
        if (query.matches("[1-9][0-9]{5}")) return query;
        if (!query.matches("[\\u3400-\\u9FFF·]{1,32}")) throw new Problem(LOCATION_NEEDED);
        URL url = new URL(ROOT + "/v3/config/district?keywords=" + encode(query)
                + "&subdistrict=0&extensions=base&offset=20&page=1&key=" + key);
        JSONObject data = checkedJson(transport.get(url,JSON_MAX));
        JSONArray districts = data.optJSONArray("districts");
        if (districts == null || districts.length() == 0) throw new Problem(LOCATION_NEEDED);
        if (districts.length() > 20 || data.optInt("count",0) > districts.length())
            throw new Problem(AMBIGUOUS);
        HashSet<String> matches = new HashSet<>();
        for (int i=0; i<districts.length(); i++) {
            JSONObject area = districts.optJSONObject(i);
            String name = value(area,"name"), level = value(area,"level"), adcode = value(area,"adcode");
            boolean eligible = level.equals("city") || level.equals("district") ||
                    (level.equals("province") && (name.endsWith("市") || name.endsWith("特别行政区")));
            if (!eligible || !adcode.matches("[1-9][0-9]{5}")) continue;
            if (query.equals(name) || name.equals(query+"市") || name.equals(query+"县") ||
                    name.equals(query+"区") || name.equals(query+"特别行政区")) matches.add(adcode);
        }
        if (matches.isEmpty()) throw new Problem(LOCATION_NEEDED);
        if (matches.size()!=1) throw new Problem(AMBIGUOUS);
        return matches.iterator().next();
    }

    private static String temperature(JSONObject forecast, String field) throws Problem {
        String t = forecast.optString(field,"").trim();
        if (!t.matches("-?[0-9]{1,2}(?:\\.[0-9]{1,2})?")) throw new Problem(FORMAT);
        return t;
    }

    private static String forecastText(JSONObject obj, String field, boolean optional) throws Problem {
        String text = value(obj,field);
        if (text.length()>32 || (!optional && text.isEmpty()) ||
                text.matches("(?s).*[\\p{Cntrl}<>].*")) throw new Problem(FORMAT);
        return text;
    }

    private static String windPower(JSONObject c) {
        String power = c.optString("daypower","").trim();
        if (power.equals("[]") || power.isEmpty()) return "";
        if (!power.matches("[0-9<>≤≥~～到至级以上下微风无转-]{1,16}")) return "";
        return power;
    }

    private static JSONObject weather(JSONObject data, String code) throws Exception {
        JSONArray sources = data.optJSONArray("forecasts");
        if (sources == null || sources.length()==0) throw new Problem(NO_WEATHER);
        if (sources.length()!=1) throw new Problem(AMBIGUOUS);
        JSONObject source = sources.optJSONObject(0);
        if (source==null || !code.equals(source.optString("adcode")))
            throw new Problem("预报地区与查询不符，请核对行政区划代码。");
        JSONArray casts = source.optJSONArray("casts"), days = new JSONArray();
        if (casts==null || casts.length()==0) throw new Problem(NO_WEATHER);
        if (casts.length()>10) throw new Problem(FORMAT);
        String report = value(source,"reporttime");
        if (!report.matches("[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}"))
            throw new Problem(FORMAT);
        LocalDateTime.parse(report.replace(' ','T'));
        LocalDate previous = null;
        for (int i=0; i<casts.length(); i++) {
            JSONObject c = casts.optJSONObject(i);
            LocalDate date = LocalDate.parse(value(c,"date"));
            if ((previous!=null && !date.isAfter(previous)) || date.getYear()<1900 || date.getYear()>2100)
                throw new Problem(FORMAT);
            previous = date;
            days.put(new JSONObject().put("date", date.toString())
                    .put("dayWeather",forecastText(c,"dayweather",false))
                    .put("nightWeather",forecastText(c,"nightweather",false))
                    .put("dayTemp",temperature(c,"daytemp")).put("nightTemp",temperature(c,"nighttemp"))
                    .put("dayWind",forecastText(c,"daywind",true)).put("dayPower",windPower(c)));
        }
        return new JSONObject().put("city",forecastText(source,"city",false)).put("adcode",code)
                .put("reportTime",report).put("days",days);
    }

    private static Problem serviceError(String code) {
        return new Problem(switch (code) {
            case "10001", "10002", "10005", "10006", "10007", "10008", "10009", "10012", "10013", "10026", "10041", "20011" -> KEY_ERROR;
            case "10003", "10004", "10010", "10014", "10015", "10019", "10020", "10021", "10029", "10044", "10045" ->
                    "高德服务额度或频率受限，请检查配额或稍后重试。";
            case "20000", "20001", "20002", "20012" -> INVALID;
            case "20800", "20801", "20802", "20803" -> NO_ROUTE;
            default -> "高德暂未返回可用结果，请稍后重试。";
        });
    }

    private static byte[] fetch(URL url, int limit) throws Exception {
        HttpsURLConnection c = (HttpsURLConnection) url.openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(12000);
            c.setRequestMethod("GET");
            c.setRequestProperty("Accept", "application/json,image/png,image/jpeg,image/webp");
            int status = c.getResponseCode();
            if (status == 401 || status == 403) throw new Problem("restapi.amap.com".equals(url.getHost()) ? KEY_ERROR : NO_PHOTO);
            if (status == 429) throw serviceError("10004");
            if (status != 200) throw new Problem("高德服务暂不可用，请稍后重试。");
            if (c.getContentLengthLong() > limit) throw new Problem("地图数据过大，请缩小范围。");
            try (InputStream in = c.getInputStream()) {
                return limited(in, limit);
            }
        } finally {
            c.disconnect();
        }
    }

    static byte[] limited(InputStream in, int limit) throws IOException, Problem {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        long start = System.nanoTime();
        for (int n; (n = in.read(buf)) != -1;) {
            if (n > limit - out.size()) throw new Problem("地图数据过大，请缩小范围。");
            if (Thread.currentThread().isInterrupted() || System.nanoTime() - start > 20_000_000_000L)
                throw new SocketTimeoutException();
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static String mime(byte[] data) {
        if (data.length < 16) return null;
        if (data[0] == -1 && data[1] == -40 && data[2] == -1) return "image/jpeg";
        if (data[0] == -119 && new String(data,1,7,StandardCharsets.US_ASCII).equals("PNG\r\n\u001a\n")) return "image/png";
        if (new String(data,0,4,StandardCharsets.US_ASCII).equals("RIFF")
                && new String(data,8,4,StandardCharsets.US_ASCII).equals("WEBP")) return "image/webp";
        return null; // 禁止 SVG、HTML 等可执行内容。
    }

    private static String value(JSONObject object, String field) {
        Object v = object == null ? null : object.opt(field);
        return v instanceof String ? ((String) v).trim() : "";
    }
    private static String required(JSONObject o, String field, int max) throws Problem {
        String s = value(o, field);
        if (s.isEmpty() || s.length() > max) throw new Problem(INVALID);
        return s;
    }
    private static String encode(String s) throws Exception {
        return URLEncoder.encode(s, "UTF-8").replace("+", "%20");
    }
    private static boolean valid(double lng, double lat) {
        return Math.abs(lng) <= 180 && Math.abs(lat) <= 90;
    }
    private static String pair(double lng, double lat) throws Problem {
        if (!valid(lng, lat)) throw new Problem(INVALID);
        return String.format(Locale.ROOT, "%.6f,%.6f", lng, lat);
    }
    private static String coordinate(JSONObject p) throws Problem {
        if (p == null) throw new Problem(INVALID);
        return pair(p.optDouble("lng", Double.NaN), p.optDouble("lat", Double.NaN));
    }
    private static String coordinate(JSONArray a) throws Problem {
        if (a == null || a.length() != 2) throw new Problem(INVALID);
        return pair(a.optDouble(0, Double.NaN), a.optDouble(1, Double.NaN));
    }
    private static double[] location(String raw) {
        if (raw.length() > 60) return null;
        int comma = raw.indexOf(',');
        if (comma <= 0) return null;
        try {
            double x = Double.parseDouble(raw.substring(0, comma)), y = Double.parseDouble(raw.substring(comma + 1));
            return valid(x,y) ? new double[]{x,y} : null;
        } catch (NumberFormatException e) { return null; }
    }

    private static String photoUrl(String raw) {
        if (raw.isEmpty() || raw.length() > 1024) return "";
        try {
            URI uri = new URI(raw);
            String host = uri.getHost();
            if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null
                    || !host.equalsIgnoreCase(uri.getRawAuthority()) || uri.getRawFragment() != null
                    || uri.getRawPath().length() < 2 || !uri.normalize().equals(uri)) return "";
            if (!"store.is.autonavi.com".equalsIgnoreCase(host) && !"aos-comment.amap.com".equalsIgnoreCase(host)) return "";
            return uri.toASCIIString();
        } catch (Exception e) { return ""; }
    }
    private static String firstPhoto(JSONArray photos) {
        if (photos == null) return "";
        String upgraded = "";
        for (int i = 0; i < Math.min(photos.length(), 24); i++) {
            String raw = value(photos.optJSONObject(i), "url");
            String https = photoUrl(raw);
            if (!https.isEmpty()) return https;
            if (upgraded.isEmpty() && raw.startsWith("http://")) upgraded = photoUrl("https://" + raw.substring(7));
        }
        return upgraded;
    }
    // The platform can omit prices, return an empty array, or a non-price placeholder.
    // All JS money values use integer fen. Never substitute zero for missing data.
    private static void referencePrice(JSONObject target,String key,JSONObject obj,String field) throws Exception {
        if(obj==null)return;
        String raw=obj.optString(field,"").trim();
        if(raw.length()>24||!raw.matches("[0-9]{1,7}(?:\\.[0-9]{1,2}0*)?"))return;
        int amount=new java.math.BigDecimal(raw).movePointRight(2).intValueExact();
        if(amount>0)target.put(key,amount);
    }

    private static JSONObject geocode(JSONObject data) throws Exception {
        JSONArray input = data.optJSONArray("geocodes"), items = new JSONArray();
        if (input == null) throw new Problem(FORMAT);
        HashSet<String> seen = new HashSet<>();
        for (int i=0;i<Math.min(24,input.length()) && items.length()<8;i++) {
            JSONObject g = input.optJSONObject(i);
            if (g==null) continue;
            double[] xy = location(value(g,"location"));
            String province=value(g,"province"), city=value(g,"city"), district=value(g,"district");
            String label=value(g,"formatted_address"), code=value(g,"adcode"), level=value(g,"level");
            if (city.isEmpty() && province.matches("北京[市]?|上海[市]?|天津[市]?|重庆[市]?")) city=province;
            if (xy==null || province.isEmpty() || province.length()>32 || city.length()>32 || district.length()>32
                    || !code.matches("[0-9]{6}") || label.isEmpty() || label.length()>160
                    || !seen.add(label+code) || label.contains("://") || level.length()>24) continue;
            // An administrative centre is not a navigable door. Preserve precision from the provider.
            boolean precise = level.matches("门牌号|单元号|楼层|房间|兴趣点|公交站台|地铁站点|交叉口");
            items.put(new JSONObject().put("address",label).put("province",province).put("city",city)
                    .put("district",district).put("adcode",code).put("level",level).put("precise",precise)
                    .put("lng",xy[0]).put("lat",xy[1]));
        }
        return new JSONObject().put("matches",items);
    }

    private static JSONObject search(JSONObject data) throws Exception {
        JSONArray pois = data.optJSONArray("pois"), result = new JSONArray();
        if (pois == null) throw new Problem(FORMAT);
        HashSet<String> seen = new HashSet<>();
        for (int i = 0; i < Math.min(pois.length(), 32) && result.length() < 12; i++) {
            JSONObject p = pois.optJSONObject(i);
            String id = value(p,"id"), name = value(p,"name"), city = value(p,"cityname");
            double[] xy = location(value(p, "location"));
            if (xy == null || !id.matches("[A-Za-z0-9_-]{1,60}") || name.isEmpty() || name.length() > 64
                    || city.isEmpty() || city.length() > 32 || !seen.add(id)) continue;
            String address = value(p,"address"), district = value(p,"adname");
            if (!district.isEmpty() && !address.startsWith(district)) address = (district + " " + address).trim();
            String adcode = value(p,"adcode"), photo = firstPhoto(p.optJSONArray("photos"));
            JSONObject place = new JSONObject().put("id",id).put("name",name).put("city",city)
                    .put("address",address.substring(0, Math.min(160, address.length())))
                    .put("lng",xy[0]).put("lat",xy[1]).put("adcode",adcode.matches("[0-9]{6}") ? adcode : "");
            if (!photo.isEmpty()) place.put("photo",photo);
            referencePrice(place,"average",p.optJSONObject("biz_ext"),"cost");
            result.put(place);
        }
        return new JSONObject().put("places",result);
    }

    private static JSONObject converted(JSONObject source)throws Exception{
        double[] xy=location(value(source,"locations"));
        if(xy==null||xy[0]==0&&xy[1]==0)throw new Problem(FORMAT);
        return new JSONObject().put("lng",xy[0]).put("lat",xy[1]);
    }
    // The MCP server and the conventional Web Service use different wrappers.
    // Only the short address and city are returned, never the raw tool output.
    static JSONObject address(JSONObject source)throws Exception{
        JSONObject root=source;
        if(root.optJSONObject("data")!=null)root=root.optJSONObject("data");
        if(root.optJSONObject("regeocode")!=null)root=root.optJSONObject("regeocode");
        JSONObject c=root.optJSONObject("addressComponent");
        if(c==null)c=root;
        String province=value(c,"province"),city=value(c,"city"),district=value(c,"district");
        if(city.isEmpty()&&province.matches("北京[市]?|上海[市]?|天津[市]?|重庆[市]?"))city=province;
        String pretty=value(root,"formatted_address");
        if(pretty.isEmpty())pretty=value(root,"formattedAddress");
        if(pretty.isEmpty())pretty=province+(city.equals(province)?"":city)+district+value(c,"township");
        if(pretty.isEmpty()||pretty.length()>170||city.length()>48||pretty.contains("://"))throw new Problem(FORMAT);
        String code=value(c,"adcode");
        if(province.length()>48 || district.length()>48)throw new Problem(FORMAT);
        return new JSONObject().put("address",pretty).put("city",city)
                .put("province",province).put("district",district)
                .put("adcode",code.matches("[1-9][0-9]{5}")?code:"");
    }

    // A single-purpose district lookup must not expose the native fix, street
    // address, town, nor any unparsed supplier data to the planner or to fares.
    static JSONObject districtResult(JSONObject area,int id,int accuracy,boolean fine)throws Exception{
        JSONObject out=new JSONObject().put("id",id).put("accuracy",accuracy).put("fine",fine);
        if(area!=null){
            for(String key:new String[]{"province","city","district"}){
                String name=value(area,key);
                if(name.matches("[\\p{L}·\\-（）() ]{1,48}"))out.put(key,name);
            }
            String code=value(area,"adcode");
            if(code.matches("[1-9][0-9]{5}"))out.put("adcode",code);
        }
        if(!out.has("adcode")&&!out.has("city")&&!out.has("district"))
            out.put("reason","高德没有返回可核对的城市或区县，请手动选择。");
        return out;
    }

    private static String routeQuery(JSONObject r) throws Exception {
        String mode = value(r, "mode");
        JSONObject from = r.optJSONObject("from"), to = r.optJSONObject("to");
        String ends = "?origin=" + coordinate(from) + "&destination=" + coordinate(to);
        return switch (mode) {
            case "walking", "bicycling", "driving" -> "/v5/direction/" + mode + ends + "&show_fields=cost,polyline" + (r.optBoolean("guiding")?",navi":"");
            case "transit" -> "/v3/direction/transit/integrated" + ends
                    + "&city=" + encode(required(from,"city",32)) + "&cityd=" + encode(required(to,"city",32))
                    + "&extensions=all";
            default -> throw new Problem(INVALID);
        };
    }

    private static int measure(JSONObject o, String key) {
        double v = o == null ? Double.NaN : o.optDouble(key, Double.NaN);
        return v >= 0 && v < Integer.MAX_VALUE ? (int)Math.ceil(v) : -1;
    }

    private static final class Trace {
        final JSONArray steps = new JSONArray();
        final JSONArray turns=new JSONArray();
        final ArrayList<double[]> points = new ArrayList<>();
        boolean continuous = true;
        long distance;
        boolean complete = true;

        void describe(String text) {
            if (steps.length() < 80 && !text.isEmpty()) steps.put(text.substring(0,Math.min(160,text.length())));
        }
        void line(String raw) throws Problem {
            if (raw.isEmpty()) { continuous = false; return; }
            for (String token : raw.split(";", 50001)) {
                double[] xy = location(token);
                if (xy == null) { continuous = false; return; }
                double[] last = points.isEmpty() ? null : points.get(points.size()-1);
                if (last == null || last[0] != xy[0] || last[1] != xy[1]) points.add(xy);
                if (points.size() > 50000) throw new Problem("路线过长，请分段查询。");
            }
        }
        void walkOrDrive(JSONObject route) throws Problem {
            JSONArray parts = route.optJSONArray("steps");
            if (parts == null || parts.length() == 0) {
                if (measure(route,"distance") != 0) line(value(route,"polyline"));
                return;
            }
            if (parts.length() > 3000) throw new Problem("路线过长，请分段查询。");
            for (int i=0; i<parts.length(); ++i) {
                JSONObject step = parts.optJSONObject(i);
                String instruction=value(step,"instruction");
                describe(instruction);
                line(value(step,"polyline"));
                if(continuous&&turns.length()<300&&!points.isEmpty()){
                    try{
                        JSONObject cue=new JSONObject().put("end",points.size()-1).put("distance",measure(step,"step_distance"))
                                .put("instruction",instruction.substring(0,Math.min(160,instruction.length())));
                        String action=value(step==null?null:step.optJSONObject("navi"),"action");
                        if(!action.isEmpty()&&action.length()<=40)cue.put("action",action);
                        turns.put(cue);
                    }catch(Exception invalid){continuous=false;}
                }
            }
        }
        void addDistance(JSONObject leg) {
            int meters = measure(leg,"distance");
            if (meters < 0) complete = false;
            else distance += meters;
        }
        void ride(JSONObject leg, String kind) throws Problem {
            if (leg == null || leg.length() == 0) return;
            addDistance(leg);
            String name = value(leg,"name");
            if (name.isEmpty()) name = value(leg,"trip");
            String from = value(leg.optJSONObject("departure_stop"),"name");
            String to = value(leg.optJSONObject("arrival_stop"),"name");
            describe((from.isEmpty() ? "" : from + "上车，") + kind + name + (to.isEmpty() ? "" : "，" + to + "下车"));
            line(value(leg,"polyline"));
        }
        void transit(JSONObject transit) throws Problem {
            JSONArray segments = transit.optJSONArray("segments");
            if (segments == null || segments.length() == 0 || segments.length() > 100) { complete=false; return; }
            for (int i=0; i<segments.length(); ++i) {
                JSONObject segment = segments.optJSONObject(i);
                if (segment == null) { complete=false; continuous=false; continue; }
                JSONObject walking = segment.optJSONObject("walking"), bus = segment.optJSONObject("bus");
                if (walking != null && walking.length() > 0) {
                    addDistance(walking);
                    walkOrDrive(walking);
                }
                JSONArray lines = bus == null ? null : bus.optJSONArray("buslines");
                JSONObject line = lines == null ? null : lines.optJSONObject(0);
                if (lines != null && lines.length()>0 && line == null) { complete=false; continuous=false; }
                if (walking == null && line == null && segment.optJSONObject("railway")==null
                        && segment.optJSONObject("taxi")==null) { complete=false; continuous=false; }
                ride(line, "乘坐");
                ride(segment.optJSONObject("railway"), "乘火车");
                ride(segment.optJSONObject("taxi"), "乘出租车");
            }
        }
        JSONArray path() throws Exception {
            JSONArray result = new JSONArray();
            if (!continuous || points.size() < 2) return result;
            int count = Math.min(512, points.size());
            for (int i=0; i<count; i++) {
                double[] xy = points.get(i * (points.size()-1) / (count-1));
                result.put(new JSONArray().put(xy[0]).put(xy[1]));
            }
            return result;
        }
    }

    private static JSONObject route(JSONObject data, String mode,boolean guiding) throws Exception {
        boolean transit = "transit".equals(mode);
        JSONObject route = data.optJSONObject("route");
        JSONArray options = route == null ? null : route.optJSONArray(transit ? "transits" : "paths");
        JSONObject option = options == null ? null : options.optJSONObject(0);
        if (option == null) throw new Problem(NO_ROUTE);
        int meters = measure(option,"distance");
        int seconds = measure(option.optJSONObject("cost"),"duration");
        if (seconds < 0) seconds = measure(option,"duration");
        Trace trace = new Trace();
        if (transit) {
            trace.transit(option);
            // 不使用 v3 route.distance，那是全程步行距离。仅在各段数据齐全时求和。
            if (meters < 0 && trace.complete && trace.distance > 0 && trace.distance < Integer.MAX_VALUE)
                meters = (int)trace.distance;
        } else trace.walkOrDrive(option);
        if (meters < 0 || seconds < 0 || (meters > 0 && seconds == 0)) throw new Problem(FORMAT);
        JSONObject result = new JSONObject().put("distance",meters).put("duration",seconds)
                .put("steps",trace.steps).put("path",trace.path());
        if(guiding&&!transit&&trace.continuous){
            if(trace.points.size()>10000||trace.turns.length()>=300)throw new Problem("路线过长，请选择较近的目的地分段引导。");
            JSONArray full=new JSONArray();
            for(double[] xy:trace.points)full.put(new JSONArray().put(xy[0]).put(xy[1]));
            result.put("path",full).put("turns",trace.turns);
        }
        if(transit)referencePrice(result,"fare",option,"cost");
        else if("driving".equals(mode))referencePrice(result,"tolls",option.optJSONObject("cost"),"tolls");
        if(transit||"driving".equals(mode))referencePrice(result,"taxi",route,"taxi_cost");
        return result;
    }

    private static int bounded(JSONObject request, String field, int max) throws Problem {
        double number = request.optDouble(field, Double.NaN);
        if (number != (int)number || number < 1 || number > max) throw new Problem(INVALID);
        return (int)number;
    }
    private static String mapQuery(JSONObject request) throws Problem {
        StringBuilder query = new StringBuilder("/v3/staticmap?location=").append(coordinate(request))
                .append("&zoom=").append(bounded(request,"zoom",17))
                .append("&size=").append(bounded(request,"width",1024)).append('*').append(bounded(request,"height",1024));
        JSONArray markers = request.optJSONArray("markers"), path = request.optJSONArray("path");
        if (markers != null && markers.length() > 10) throw new Problem("一张地图最多支持 10 个标记。");
        if (markers != null) for (int i=0; i<markers.length(); ++i) {
            query.append(i == 0 ? "&markers=" : "%7C").append("mid,0x000000,")
                    .append(i == 9 ? "%E5%8D%81" : String.valueOf(i+1)).append(':')
                    .append(coordinate(markers.optJSONArray(i)));
        }
        if (path != null && path.length() >= 2) {
            if (path.length() > 50000) throw new Problem("路线过长，请分段查询。");
            int count = Math.min(50, path.length());
            query.append("&paths=5,0x000000,1,,:");
            for (int i=0; i<count; ++i) {
                if (i > 0) query.append(';');
                query.append(coordinate(path.optJSONArray(i * (path.length()-1) / (count-1))));
            }
        }
        return query.toString();
    }
}
