package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.*;
import java.util.*;
import java.util.zip.*;

public final class BillTableTest {
    static int count;
    static void check(boolean v){if(!v)throw new AssertionError("Bill test "+count);count++;}
    static JSONObject read(byte[] data)throws Exception{return BillTable.read(new ByteArrayInputStream(data));}
    static void rejects(byte[] data)throws Exception{
        try{read(data);}catch(Exception ok){count++;return;}
        throw new AssertionError("Unexpectedly accepted an invalid bill");
    }
    static byte[] zip(String xml,String strings)throws Exception{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try(ZipOutputStream z=new ZipOutputStream(out)){
            for(String key:new String[]{"xl/worksheets/sheet1.xml","xl/sharedStrings.xml"}){
                z.putNextEntry(new ZipEntry(key));
                z.write((key.contains("shared")?strings:xml).getBytes(StandardCharsets.UTF_8));z.closeEntry();
            }
        }
        return out.toByteArray();
    }
    public static void main(String[] args)throws Exception{
        String ali="支付宝交易记录明细\r\n交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,\r\n"+
             "2027-02-28 12:30:44,餐饮,茶馆,ACCOUNT_NOT_SPLIT,\"红茶,\"\"甜\"\"点\",支出,\"1,204.95\",CARDNOTALLOWED,交易成功,TRANSACTIONID,MERCHANTID,PRIVATENOTE,\r\n"+
             "2027-02-28 13:00,购物,便利店,,茶叶,收入,32.00,,退款成功,,,,\r\n";
        for(String cs:new String[]{"UTF-8","GB18030","UTF-16"}){
            JSONObject result=read(ali.getBytes(Charset.forName(cs)));
            JSONArray entries=result.getJSONArray("rows"),first=entries.getJSONArray(0);
            check(entries.length()==2&&first.length()==8);
            check("alipay".equals(first.getString(0)));
            check("红茶,\"甜\"点".equals(first.getString(3)));
            check("1,204.95".equals(first.getString(6)));
            check("退款成功".equals(entries.getJSONArray(1).getString(7)));
            for(String key:new String[]{"ACCOUNT","CARD","TRANSACTION","MERCHANT","PRIVATE"})check(!result.toString().contains(key));
        }
        String custom="\uFEFF日期\t用途\t支出\n20270209\t拼车\t28.68\n";
        JSONArray own=read(custom.getBytes(StandardCharsets.UTF_8)).getJSONArray("rows").getJSONArray(0);
        check("custom".equals(own.getString(0))&&own.getString(1).equals("2027-02-09"));
        String[] titles={"微信支付账单明细","交易时间","交易类型","交易对方","商品","收/支","金额(元)","支付方式","当前状态","交易单号","商户单号","备注"};
        StringBuilder s=new StringBuilder("<sst>"),row=new StringBuilder("<worksheet><sheetData><row><c r=\"A1\" t=\"s\"><v>0</v></c></row><row>");
        for(int i=0;i<titles.length;i++){
            s.append("<si><t>").append(titles[i]).append("</t></si>");
            if(i>0)row.append("<c t=\"s\" r=\"").append((char)('A'+i-1)).append("3\"><v>").append(i).append("</v></c>");
        }
        String xml=row+"</row><row><c r=\"A4\"><v>46023.5625</v></c><c r=\"C4\" t=\"inlineStr\"><is><t>出行</t><t>小店</t></is></c>"+
            "<c r=\"E4\" t=\"str\"><v>支出</v></c><c r=\"F4\"><v>25.1200000000001</v></c><c r=\"G4\" t=\"inlineStr\"><is><t>NOT_INCLUDED</t></is></c>"+
            "<c r=\"H4\" t=\"str\"><v>支付成功</v></c><c r=\"I4\" t=\"str\"><v>HIDDEN</v></c></row></sheetData></worksheet>";
        String shared=s+"</sst>";
        JSONObject we=read(zip(xml,shared));
        JSONArray f=we.getJSONArray("rows").getJSONArray(0);
        check(f.getString(0).equals("wechat")&&f.getString(1).equals("2026-01-01"));
        check(f.getString(2).equals("出行小店"));
        check(f.getString(6).equals("25.12")&&f.getString(7).equals("支付成功"));
        check(!we.toString().contains("NOT_INCLUDED")&&!we.toString().contains("HIDDEN"));
        rejects(zip(xml.replace("25.1200000000001</v>","25.12</v><f>A1</f>"),shared));
        rejects(zip("<!DOCTYPE data>"+xml,shared));
        rejects(zip(xml,shared.replace("<sst>","<sst><!ENTITY fake 'x'>")));
        rejects("no recognizable columns".getBytes(StandardCharsets.UTF_8));
        rejects("日期,用途,金额\n2027-01-01,张三,\"3.23".getBytes(StandardCharsets.UTF_8));
        rejects(new byte[8388609]);
        // Offline construction only; no key, image data from users or network.
        byte[] raw={1,7,9,17,33};
        JSONObject vision=SecureMiMo.body("mimo-v2.6-flash","[JSON]文字",raw);
        JSONArray parts=vision.getJSONArray("messages").getJSONObject(1).getJSONArray("content");
        check(parts.length()==2&&"文字".equals(parts.getJSONObject(0).getString("text")));
        check(parts.getJSONObject(1).getJSONObject("image_url").getString("url").equals("data:image/jpeg;base64,"+Base64.getEncoder().encodeToString(raw)));
        check(!vision.toString().contains("api-key")&&!vision.toString().contains("http"));
        check(!SecureMiMo.body("mimo-v2.6-pro","正文",null).toString().contains("image_url"));
        System.out.println("BillTable: "+count+" checks passed");
    }
}
