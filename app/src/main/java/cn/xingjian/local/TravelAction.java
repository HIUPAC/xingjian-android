package cn.xingjian.local;

import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.UUID;

/** Validates the small set of outbound trip actions before Android sees user data. */
final class TravelAction {
    private static final DateTimeFormatter UTC = DateTimeFormatter
            .ofPattern("uuuuMMdd'T'HHmmss'Z'",Locale.ROOT).withZone(ZoneOffset.UTC);

    private TravelAction() {}

    // Only a link the user explicitly pastes into this screen. No payment SDK, cookies or URL storage.
    static String checkout(String raw) {
        if(raw==null||raw.length()>2048||raw.isEmpty())return null;
        try{
            java.net.URI u=new java.net.URI(raw);
            String host=u.getHost(), path=u.getPath().toLowerCase(Locale.ROOT);
            if(!"https".equalsIgnoreCase(u.getScheme())||host==null||!host.equalsIgnoreCase(u.getRawAuthority())
                    ||u.getUserInfo()!=null||u.getPort()!=-1||path.contains("..")||path.contains("\\")||path.startsWith("//")
                    ||!path.matches(".*(order|cashier|pay|checkout|booking).*"))return null;
            String lower=raw.toLowerCase(Locale.ROOT);
            if(lower.contains("%0a")||lower.contains("%0d")||lower.contains("%00")||lower.contains("%5c")
                    ||lower.matches(".*[?&#](redirect[a-z_]*|jump[a-z_]*|url|next|target|returnurl|backurl|goto)=.*"))return null;
            return switch(host.toLowerCase(Locale.ROOT)){
                case "kyfw.12306.cn","www.12306.cn","m.ctrip.com","my.ctrip.com","flights.ctrip.com",
                     "hotels.ctrip.com","piao.ctrip.com","cashier.ctrip.com","pay.ctrip.com" -> u.toASCIIString();
                default -> null;
            };
        }catch(java.net.URISyntaxException|RuntimeException ex){return null;}
    }
    static String site(String code) {
        if (code == null) return null;
        return switch (code) {
            case "tnRail" -> "https://m.tuniu.com/train";
            case "tnFlight" -> "https://m.tuniu.com/flight/";
            case "tnHotel" -> "https://m.tuniu.com/hotel";
            case "tnTicket" -> "https://m.tuniu.com/m2015/mpChannel/index";
            case "tnKeys" -> "https://open.tuniu.com/mcp/apikeys";
            case "tnHelp" -> "https://open.tuniu.com/mcp/docs/guide/ratelimit.html";
            case "railOrders" -> "https://kyfw.12306.cn/otn/view/train_order.html?isLC=N&payFlag=N";
            case "ctripOrders" -> "https://my.ctrip.com/myinfo/order/myOrderInfo.aspx";
            case "rail" -> "https://www.12306.cn/index/";
            case "ticket" -> "https://piao.ctrip.com/";
            case "hotel" -> "https://hotels.ctrip.com/";
            case "flight" -> "https://flights.ctrip.com/";
            default -> null;
        };
    }

    // Same local calendar day, not an offset from UTC midnight. Reject DST gaps and overlaps
    // to avoid silently changing the times that the traveller reviewed.
    static long[] times(String title, String day, String start, String end, String description, ZoneId zone) {
        if (title == null || title.length() > 120 || title.trim().isEmpty() ||
                title.matches("(?s).*\\p{Cntrl}.*") || description == null ||
                description.length() > 4000 || description.matches("(?s).*[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f].*") ||
                !StandardCharsets.UTF_8.newEncoder().canEncode(title) ||
                !StandardCharsets.UTF_8.newEncoder().canEncode(description) ||
                day == null || !day.matches("(?:19[0-9]{2}|20[0-9]{2}|2100)-[0-9]{2}-[0-9]{2}") ||
                start == null || !start.matches("[0-9]{2}:[0-9]{2}") ||
                end == null || !end.matches("[0-9]{2}:[0-9]{2}") || start.compareTo(end) >= 0) return null;
        try {
            LocalDate date = LocalDate.parse(day);
            LocalDateTime begin = date.atTime(LocalTime.parse(start));
            LocalDateTime finish = date.atTime(LocalTime.parse(end));
            if (zone.getRules().getValidOffsets(begin).size() != 1 ||
                    zone.getRules().getValidOffsets(finish).size() != 1) return null;
            return new long[]{begin.atZone(zone).toInstant().toEpochMilli(),
                    finish.atZone(zone).toInstant().toEpochMilli()};
        } catch (DateTimeException invalid) {return null;}
    }

    // RFC 5545 §3.3.11 TEXT escaping. User text cannot introduce extra properties.
    private static String escapeText(String text) {
        return text.replace("\\","\\\\").replace(",","\\,").replace(";","\\;")
                .replace("\r\n","\n").replace('\r','\n').replace("\n","\\n");
    }

    // RFC 5545 §3.1: 75 UTF-8 octets including the continuation space, never split a scalar.
    private static void line(StringBuilder out, String text) {
        int occupied = 0;
        for (int i=0; i<text.length();) {
            int point = text.codePointAt(i);
            int bytes = point<=0x7f ? 1 : point<=0x7ff ? 2 : point<=0xffff ? 3 : 4;
            if (occupied + bytes > 75) {
                out.append("\r\n ");
                occupied = 1;
            }
            out.appendCodePoint(point);
            occupied += bytes;
            i += Character.charCount(point);
        }
        out.append("\r\n");
    }

    static String calendarFile(String title, String day, String start, String end, String description, ZoneId zone) {
        long[] span = times(title,day,start,end,description,zone);
        if (span == null) return null;
        StringBuilder out = new StringBuilder();
        line(out,"BEGIN:VCALENDAR");
        line(out,"VERSION:2.0");
        line(out,"PRODID:-//Xingjian//Android//ZH");
        line(out,"BEGIN:VEVENT");
        line(out,"UID:"+UUID.randomUUID()+"@xingjian.local");
        line(out,"DTSTAMP:"+UTC.format(Instant.now()));
        line(out,"DTSTART:"+UTC.format(Instant.ofEpochMilli(span[0])));
        line(out,"DTEND:"+UTC.format(Instant.ofEpochMilli(span[1])));
        line(out,"SUMMARY:"+escapeText(title));
        if (!description.isEmpty()) line(out,"DESCRIPTION:"+escapeText(description));
        line(out,"END:VEVENT");
        line(out,"END:VCALENDAR");
        return out.toString();
    }
}
