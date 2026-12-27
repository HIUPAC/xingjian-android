package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Base64;

/** JVM 离线测试。运行时使用 Android Studio 自带 layoutlib.jar 中的 org.json。 */
public final class AmapClientTest {
    private static final String DUMMY = "SYNTHETIC" + "Q".repeat(23);
    private static final String PHOTO = "https://store.is.autonavi.com/showpic/test.jpg";
    private static final byte[] PNG = Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");
    private static int checks;
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError("AmapClient check " + (checks + 1));
        checks++;
    }
    private interface Operation { void run() throws Exception; }
    private static void reject(Operation op, String expected) throws Exception {
        try {
            op.run();
            throw new AssertionError("Invalid input accepted");
        } catch (AmapClient.Problem e) {
            check(e.getMessage().contains(expected));
            check(e.getCause() == null && !e.getMessage().contains(DUMMY)
                    && !e.getMessage().contains("http") && !e.getMessage().contains("key="));
        }
    }
    private static final AmapClient.Transport NONE = (url, limit) -> {throw new AssertionError("Unexpected request");};
    private static byte[] utf8(String s) {return s.getBytes(StandardCharsets.UTF_8);}
    private static JSONObject mock(JSONObject request, String payload, String expected) throws Exception {
        return AmapClient.call(DUMMY,request,(url,limit)->{
            check("https".equals(url.getProtocol()) && "restapi.amap.com".equals(url.getHost()));
            check(url.toString().contains(expected));
            check(url.getQuery().endsWith("&key=" + DUMMY));
            return utf8(payload);
        });
    }
    private static JSONObject point(double lng,double lat) throws Exception {
        return new JSONObject().put("lng",lng).put("lat",lat).put("city","苏州市");
    }
    private static void offlineErrors() throws Exception {
        JSONObject search = new JSONObject().put("op","search").put("keyword","测试").put("city","成都");
        reject(()->AmapClient.call("",search), "配置");
        reject(()->AmapClient.call(null,search), "配置");
        reject(()->AmapClient.call("bad&key=wrong",search,NONE),"密钥");
        reject(()->AmapClient.call(DUMMY,new JSONObject().put("op","unknown"),NONE),"参数");
        reject(()->AmapClient.call(DUMMY,search,(url,limit)->{throw new IOException(url.toString());}),"连接");
        reject(()->AmapClient.call(DUMMY,search,(url,limit)->{throw new SocketTimeoutException(url.toString());}),"超时");
        reject(()->mock(search,"not JSON " + DUMMY,"place/text"),"不完整");
        reject(()->mock(search,"{\"status\":\"0\",\"infocode\":\"10001\",\"info\":\"key=" + DUMMY + "\"}","place/text"),"权限");
        reject(()->mock(search,"{\"status\":\"0\",\"infocode\":\"10003\"}","place/text"),"额度");
        reject(()->mock(search,"{\"status\":\"1\"}","place/text"),"不完整");
        reject(()->AmapClient.limited(new ByteArrayInputStream(new byte[4097]),4096),"过大");
        check(AmapClient.limited(new ByteArrayInputStream(new byte[4096]),4096).length==4096);
    }
    private static void searchAndPhoto() throws Exception {
        JSONObject search = new JSONObject().put("op","search").put("keyword","拙政园&key=x").put("city","苏州");
        String data = """
          {"status":"1","infocode":"10000","pois":[
            {"id":"A123","location":"120.6259,31.3221","name":"示例园","cityname":"苏州市","adname":"姑苏区",
             "biz_ext":{"cost":"137.50"},"address":"测试路","adcode":"320508","photos":[{"url":"https://untrusted.invalid/f.png"},
               {"url":"http://aos-comment.amap.com/first.jpg"},{"url":"https://store.is.autonavi.com/showpic/test.jpg"}]},
            {"id":"B456","name":"测试站","cityname":"苏州市","location":"120.631,31.296","address":[],
             "photos":[{"url":"https://store.is.autonavi.com.invalid/test.jpg"}]},
            {"id":"bad","name":"无效数据","cityname":"苏州市","location":"120.631,102.5"},
            {"id":"A123","location":"120.6259,31.3221","name":"重复","cityname":"苏州市"}
          ]}
          """;
        JSONArray places = mock(search,data,"citylimit=true&city=%E8%8B%8F%E5%B7%9E&keywords=%E6%8B%99%E6%94%BF%E5%9B%AD%26key%3Dx").getJSONArray("places");
        for (String city : new String[]{null,"","  "}) {
            JSONObject anywhere = search.put("city",city);
            JSONObject all = AmapClient.call(DUMMY,anywhere,(url,limit) -> {
                check(!url.getQuery().contains("citylimit") && !url.getQuery().contains("&city="));
                return utf8(data);
            });
            check(all.getJSONArray("places").length()==2);
        }
        check(places.length()==2);
        JSONObject p = places.getJSONObject(0);
        check(p.getString("id").equals("A123") && p.getString("adcode").equals("320508"));
        check(p.getString("address").equals("姑苏区 测试路") && p.getString("city").equals("苏州市"));
        check(p.getDouble("lng")==120.6259 && p.getDouble("lat")==31.3221);
        check(p.getInt("average")==13750 && !places.getJSONObject(1).has("average"));
        check(PHOTO.equals(p.getString("photo")) && !places.getJSONObject(1).has("photo"));
        JSONObject photo = new JSONObject().put("op","photo").put("url",PHOTO);
        String image = AmapClient.call(DUMMY,photo,(url,limit)->{
            check(url.toString().equals(PHOTO) && !url.toString().contains(DUMMY));
            return PNG;
        }).getString("image");
        check(image.equals("data:image/png;base64," + Base64.getEncoder().encodeToString(PNG)));
        reject(()->AmapClient.call(DUMMY,photo,(url,limit)->utf8("<svg>not an image</svg>")),"照片");
        for (String bad : new String[]{"http://store.is.autonavi.com/f","https://store.is.autonavi.com.invalid/f",
                "https://aos-comment.amap.com@other.invalid/f","https://other@aos-comment.amap.com/f",
                "https://store.is.autonavi.com:81/f","https://restapi.amap.com/v3/staticmap","file:///tmp/f"}) {
            reject(()->AmapClient.call(DUMMY,photo.put("url",bad),NONE),"照片");
        }
    }
    private static void geoAddresses() throws Exception {
        JSONObject ask = new JSONObject().put("op","geocode").put("address","测试区 示例路 10 号").put("city","北京市");
        JSONObject county = new JSONObject().put("province","北京市").put("city",new JSONArray())
                .put("district","测试区").put("location","116.320000,39.940000")
                .put("level","区县").put("adcode","110099").put("formatted_address","北京市测试区");
        JSONObject door = new JSONObject(county.toString()).put("level","门牌号").put("formatted_address","北京市测试区示例路10号");
        JSONArray list = new JSONArray().put(county).put(door).put(door)
                .put(new JSONObject(county.toString()).put("formatted_address","https://url.invalid/path"))
                .put(new JSONObject(county.toString()).put("formatted_address","错误").put("adcode","bad"));
        String payload=new JSONObject().put("status","1").put("infocode","10000").put("geocodes",list).toString();
        JSONArray rows = mock(ask,payload,"/v3/geocode/geo?output=JSON&address=").getJSONArray("matches");
        check(rows.length()==2);
        check(rows.getJSONObject(0).getString("city").equals("北京市"));
        check(!rows.getJSONObject(0).getBoolean("precise"));
        check(rows.getJSONObject(1).getBoolean("precise"));
        check(rows.getJSONObject(1).getDouble("lng")==116.32);
        check(mock(ask,payload,"&city=").getJSONArray("matches").length()==2);
        JSONObject back=AmapClient.address(new JSONObject().put("regeocode",new JSONObject()
                .put("addressComponent",door).put("formatted_address",door.getString("formatted_address"))));
        check(back.getString("province").equals("北京市"));
        check(back.getString("district").equals("测试区"));
        check(back.getString("adcode").equals("110099"));
        JSONObject result=AmapClient.districtResult(back.put("lng",116.32).put("lat",39.94),81,25,true);
        check(result.getInt("id")==81 && result.getInt("accuracy")==25 && result.getBoolean("fine"));
        check(result.getString("district").equals("测试区") && result.getString("city").equals("北京市"));
        check(!result.has("lng")&&!result.has("lat")&&!result.has("address")&&!result.toString().contains("示例路"));
        check(AmapClient.districtResult(null,82,2500,false).has("reason"));
        check(AmapClient.districtResult(new JSONObject().put("district","https://url.invalid").put("adcode","bad"),83,100,true).has("reason"));
    }
    private static void routes() throws Exception {
        JSONObject request = new JSONObject().put("op","route").put("from",point(120.1,31.1)).put("to",point(120.3,31.3));
        String road = """
            {"status":"1","route":{"paths":[{"distance":"2100","cost":{"duration":"900","tolls":"12"},"steps":[
              {"instruction":"向东行驶","polyline":"120.1,31.1;120.2,31.2"},
              {"instruction":"到达终点","polyline":"120.2,31.2;120.3,31.3"}
            ]}]}}
            """;
        for (String mode : new String[]{"walking","driving","bicycling"}) {
            JSONObject route = mock(request.put("mode",mode),road,"/v5/direction/"+mode+"?");
            check("driving".equals(mode)?route.getInt("tolls")==1200:!route.has("tolls"));
            check(!route.has("fare"));
            check(route.getInt("distance")==2100 && route.getInt("duration")==900);
            check(route.getJSONArray("steps").length()==2 && route.getJSONArray("path").length()==3);
            check(route.getJSONArray("path").getJSONArray(2).getDouble(0)==120.3);
        }
        reject(()->mock(request,road.replace("duration","notDuration"),"show_fields=cost,polyline"),"不完整");
        reject(()->mock(request,"{\"status\":\"1\",\"route\":{\"paths\":[]}}","bicycling"),"路线");
        String transit = """
            {"status":"1","route":{"distance":"99000","taxi_cost":"18.50","transits":[{"cost":"4","duration":"1200","segments":[
              {"walking":{"distance":"100","steps":[{"instruction":"步行至车站","polyline":"120.1,31.1;120.2,31.2"}]},
               "bus":{"buslines":[{"name":"示例线","departure_stop":{"name":"甲站"},"arrival_stop":{"name":"乙站"},
                 "distance":"2000","polyline":"120.2,31.2;120.3,31.3"}]}}
            ]}]}}
            """;
        JSONObject bus = mock(request.put("mode","transit"),transit,"/v3/direction/transit/integrated");
        check(bus.getInt("fare")==400 && bus.getInt("taxi")==1850);
        check(bus.getInt("distance")==2100 && bus.getInt("duration")==1200);
        check(bus.getJSONArray("steps").getString(1).contains("甲站上车，乘坐示例线，乙站下车"));
        check(bus.getJSONArray("path").length()==3);
        reject(()->mock(request,transit.replace("\"distance\":\"2000\"","\"length\":\"2000\""),"cityd="),"不完整");
        reject(()->AmapClient.call(DUMMY,request.put("mode","flight"),NONE),"参数");
        reject(()->AmapClient.call(DUMMY,request.put("mode","walking").put("to",point(190,31.2)),NONE),"参数");
    }
    private static void maps() throws Exception {
        JSONObject map = point(120.1,31.1).put("op","map").put("zoom",14).put("width",680).put("height",480);
        check(AmapClient.call(DUMMY,map,(url,limit)->{
            check(url.getPath().equals("/v3/staticmap") && url.getQuery().contains("zoom=14&size=680*480"));
            check(!url.getQuery().contains("paths=") && !url.getQuery().contains("markers="));
            return PNG;
        }).getString("image").startsWith("data:image/png;base64,"));
        JSONArray markers = new JSONArray(), path = new JSONArray();
        for (int i=0;i<10;i++) markers.put(new JSONArray().put(120+i*0.01).put(30));
        for (int i=0;i<=2500;i++) path.put(new JSONArray().put(120+i*0.0001).put(30));
        map.put("markers",markers).put("path",path);
        AmapClient.call(DUMMY,map,(url,limit)->{
            check(url.toString().length() <= 2048);
            check(url.getQuery().contains("mid,0x000000,1:120.000000,30.000000"));
            check(url.getQuery().contains("paths=5,0x000000,1,,:120.000000,30.000000;"));
            check(url.getQuery().contains("120.250000,30.000000&key="));
            return PNG;
        });
        reject(()->mock(map,"{\"status\":\"0\",\"infocode\":\"10001\"}","staticmap"),"权限");
        reject(()->AmapClient.call(DUMMY,map.put("zoom",18),NONE),"参数");
        reject(()->AmapClient.call(DUMMY,map.put("zoom",16).put("width",1025),NONE),"参数");
        reject(()->AmapClient.call(DUMMY,map.put("width",640).put("markers",markers.put(markers.opt(0))),NONE),"标记");
    }
    private static void weather() throws Exception {
        String districts = """
            {"status":"1","infocode":"10000","count":"2","districts":[
               {"name":"南京市","adcode":"320100","level":"city"},
               {"name":"南京街道","adcode":"320199","level":"street"}]}
            """;
        String forecast = """
            {"status":"1","forecasts":[{"city":"南京市","adcode":"320100",
             "reporttime":"2027-02-25 08:00:00","casts":[
              {"date":"2027-02-25","dayweather":"晴","nightweather":"阴","daytemp":"9","nighttemp":"-1",
               "daywind":"北","daypower":"<3"},
              {"date":"2027-02-26","dayweather":"阴","nightweather":"小雨","daytemp":7,"nighttemp":2}]}]}
            """;
        JSONObject byName = new JSONObject().put("op","weather").put("city","南京").put("adcode","");
        int[] calls = {0};
        JSONObject answer = AmapClient.call(DUMMY, byName, (url,max) -> {
            check(url.getHost().equals("restapi.amap.com") && "https".equals(url.getProtocol()));
            check(url.getQuery().endsWith("&key="+DUMMY));
            if (++calls[0] == 1) {
                check(url.getPath().equals("/v3/config/district"));
                check(url.getQuery().contains("keywords=%E5%8D%97%E4%BA%AC&subdistrict=0"));
                return utf8(districts);
            }
            check(url.getPath().equals("/v3/weather/weatherInfo"));
            check(url.getQuery().startsWith("city=320100&extensions=all&"));
            return utf8(forecast);
        });
        check(calls[0]==2 && answer.getString("city").equals("南京市"));
        check(answer.getString("reportTime").equals("2027-02-25 08:00:00"));
        JSONArray days = answer.getJSONArray("days");
        check(days.length()==2 && days.getJSONObject(0).getString("date").equals("2027-02-25"));
        check(days.getJSONObject(0).getString("dayPower").equals("<3"));
        check(days.getJSONObject(0).getString("nightTemp").equals("-1"));
        check(days.getJSONObject(1).getString("dayWind").isEmpty());
        check(days.getJSONObject(1).getString("nightWeather").equals("小雨"));
        check(days.getJSONObject(1).getString("nightTemp").equals("2"));
        JSONObject direct = new JSONObject().put("op","weather").put("adcode","320100");
        String expected = "/v3/weather/weatherInfo?city=320100&extensions=all";
        check(mock(direct,forecast,expected).getString("adcode").equals("320100"));
        check(mock(new JSONObject().put("op","weather").put("city","320100"),forecast,expected)
                .getJSONArray("days").length()==2);
        reject(()->mock(byName,districts.replace("南京街道","南京区").replace("street","district"),"district"),"同名");
        reject(()->mock(byName,districts.replace("南京市","济南市"),"district"),"匹配");
        reject(()->mock(byName,"{\"status\":\"0\",\"infocode\":\"10003\"}","district"),"额度");
        reject(()->mock(direct,"{\"status\":\"1\",\"forecasts\":[]}",expected),"暂无");
        reject(()->mock(direct,forecast.replace("320100","320102"),expected),"地区");
        for (String bad : new String[]{"2027-02-25","2027-02-24","2027-02-29","not-a-date"})
            reject(()->mock(direct,forecast.replace("2027-02-26",bad),expected),"不完整");
        reject(()->mock(direct,forecast.replace("08:00:00","25:00:00"),expected),"不完整");
        reject(()->mock(direct,forecast.replace("daytemp","missing"),expected),"不完整");
        reject(()->mock(direct,forecast.replace("南京市",DUMMY),expected),"不完整");
        reject(()->AmapClient.call(DUMMY,byName.put("adcode","320100&key=oops"),NONE),"区划");
        reject(()->AmapClient.call(DUMMY,byName.put("adcode","").put("city","南京&key=oops"),NONE),"区划");
        reject(()->AmapClient.call(DUMMY,byName.put("city",""),NONE),"区划");
    }

    private static void outbound() {
        ZoneId zone = ZoneId.of("Asia/Shanghai");
        long[] span = TravelAction.times("周末行程","2028-02-29","08:40","17:20","地点一\n地点二",zone);
        check(span!=null && span[0]==Instant.parse("2028-02-29T00:40:00Z").toEpochMilli());
        check(span[1]-span[0]==520L*60*1000);
        for (String day : new String[]{null, "2027-02-29", "1899-12-31","2027-2-01","2101-01-01"})
            check(TravelAction.times("周末",day,"09:00","10:00","",zone)==null);
        for (String end : new String[]{null,"12:00","11:58","13:60","24:00","13:00:00"})
            check(TravelAction.times("行程","2027-02-01","12:00",end,"",zone)==null);
        for (String title : new String[]{null,""," ","a\nb","a".repeat(121)})
            check(TravelAction.times(title,"2027-02-01","12:00","13:00","",zone)==null);
        check(TravelAction.times("行程","2027-02-01","12:00","13:00","a".repeat(4001),zone)==null);
        ZoneId dst = ZoneId.of("America/New_York");
        check(TravelAction.times("行程","2026-03-08","02:30","04:00","",dst)==null);
        check(TravelAction.times("行程","2026-11-01","01:30","04:00","",dst)==null);
        check(TravelAction.site("railOrders").startsWith("https://kyfw.12306.cn/otn/view/train_order"));
        check(TravelAction.site("ctripOrders").startsWith("https://my.ctrip.com/"));
        check(TravelAction.checkout(TravelAction.site("railOrders"))!=null);
        check(TravelAction.checkout("https://m.ctrip.com/order/detail/")!=null);
        for(String link:new String[]{null,"","http://m.ctrip.com/order","https://m.ctrip.com.invalid/pay",
                "https://m.ctrip.com@evil.invalid/pay","https://m.ctrip.com:2091/pay","https://m.ctrip.com/other",
                "https://m.ctrip.com/pay?redirect=other","https://m.ctrip.com/pay%0A","https://m.ctrip.com/pay/../",
                "javascript:foo","intent://m.ctrip.com/pay"})check(TravelAction.checkout(link)==null);
        for (String c : new String[]{"rail","hotel","flight","ticket"}) {
            String url = TravelAction.site(c);
            check(url.startsWith("https://") && !url.contains("?") && !url.contains("#"));
        }
        for (String c : new String[]{null,"","javascript:void(0)","ticket?x=1","https://example.invalid"})
            check(TravelAction.site(c)==null);
    }

    private static void calendarFiles() {
        ZoneId zone = ZoneId.of("Asia/Shanghai");
        String text = "周末,车站;B\\2\r\nATTENDEE:fake\rEND:VEVENT\n" + "🌅南京行程".repeat(30);
        String ics = TravelAction.calendarFile("🚄出发;A,B","2028-02-29","07:00","14:28",text,zone);
        check(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
        check(ics.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n"));
        check(ics.contains("\r\n ") && !ics.replace("\r\n","").matches("(?s).*[\r\n].*"));
        check(ics.lines().allMatch(s->utf8(s).length<=75 && StandardCharsets.UTF_8.newEncoder().canEncode(s)));
        check(ics.lines().filter(s->s.equals("BEGIN:VEVENT")).count()==1);
        check(ics.lines().filter(s->s.equals("END:VEVENT")).count()==1);
        check(ics.lines().noneMatch(s->s.startsWith("ATTENDEE:")||s.startsWith("METHOD:")));
        check(ics.lines().anyMatch(s->s.matches("UID:[0-9a-f-]{36}@xingjian\\.local")));
        check(ics.lines().anyMatch(s->s.matches("DTSTAMP:[0-9]{8}T[0-9]{6}Z")));
        check(ics.contains("\r\nDTSTART:20280228T230000Z\r\nDTEND:20280229T062800Z\r\n"));
        check(ics.contains("SUMMARY:🚄出发\\;A\\,B\r\n"));
        check(ics.replace("\r\n ","").contains("DESCRIPTION:周末\\,车站\\;B\\\\2\\nATTENDEE:fake\\nEND:VEVENT\\n"+
                "🌅南京行程".repeat(30)+"\r\n"));
        check(TravelAction.calendarFile("出发","2028-02-29","07:00","14:28","",zone)
                .lines().noneMatch(s->s.startsWith("DESCRIPTION:")));
        check(TravelAction.calendarFile("出发\nMETHOD:REQUEST","2028-02-29","07:00","14:28","",zone)==null);
        check(TravelAction.calendarFile("出发","2027-02-29","07:00","14:28","",zone)==null);
        check(TravelAction.calendarFile("出发","2028-02-29","07:00","14:28","bad\0",zone)==null);
        check(TravelAction.calendarFile("出发","2028-02-29","07:00","14:28","\ud800",zone)==null);
    }

    public static void main(String[] args) throws Exception {
        offlineErrors();
        searchAndPhoto();
        geoAddresses();
        routes();
        maps();
        weather();
        outbound();
        calendarFiles();
        System.out.println("AmapClient offline checks passed: " + checks);
    }
}
