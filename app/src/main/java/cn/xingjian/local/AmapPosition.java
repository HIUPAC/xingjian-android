
package cn.xingjian.local;

import org.json.JSONObject;
import java.util.Locale;

/** Android supplies WGS-84. The MCP server receives a GCJ-02 point, not permission to read a sensor. */
final class AmapPosition {
    private AmapPosition() {}

    static JSONObject convert(String key,double x,double y)throws Exception{
        if(!Double.isFinite(x)||!Double.isFinite(y)||Math.abs(x)>180||Math.abs(y)>90||(x==0&&y==0))
            throw new McpWire.Problem("没有可用的定位结果。");
        return AmapClient.call(key,McpWire.obj("op","gps","lng",x,"lat",y));
    }

    static JSONObject reverse(String key,JSONObject point)throws Exception{
        String location=String.format(Locale.ROOT,"%.6f,%.6f",point.getDouble("lng"),point.getDouble("lat"));
        JSONObject area=AmapClient.address(McpWire.amap(key).call("maps_regeocode",McpWire.obj("location",location)));
        if(area.toString().contains(key))throw new McpWire.Problem("高德未返回有效地址。");
        return area.put("source","高德 MCP");
    }

    static JSONObject webAddress(String key,JSONObject point)throws Exception{
        JSONObject data=AmapClient.call(key,McpWire.obj("op","address","lng",point.getDouble("lng"),"lat",point.getDouble("lat")));
        if(data.toString().contains(key))throw new McpWire.Problem("高德未返回有效地址。");
        return data.put("source","高德 Web");
    }
}
