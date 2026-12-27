package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import org.xml.sax.Attributes;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import javax.xml.parsers.SAXParserFactory;

/** Read only user-picked exports. Project columns locally: never import transaction numbers,
 * account identifiers, card numbers, comments, URLs, scripts, formulas or external relations. */
final class BillTable {
    private static final int MAX_FILE=8*1024*1024, MAX_XML=24*1024*1024;
    private static final int LIMIT=5000,CELLS=64;
    static final class Problem extends Exception {
        Problem(String text){super(text);}
    }
    private static Problem tooBig(){return new Problem("账单较大。请按月份分段导出，每份不超过 8 MB、5000 行交易。");}
    private static byte[] limited(InputStream in,int cap) throws Exception{
        if(in==null)throw new Problem("无法读取该文件。");
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] buf=new byte[16384];
        for(int n;(n=in.read(buf))>=0;){
            if(Thread.currentThread().isInterrupted())throw new InterruptedException();
            if(out.size()+n>cap)throw tooBig();
            out.write(buf,0,n);
        }
        return out.toByteArray();
    }
    static JSONObject read(InputStream in) throws Exception {
        byte[] data=limited(in,MAX_FILE);
        if(data.length<6)throw new Problem("文件为空或不完整。");
        if((data[0]&255)==0xd0&&(data[1]&255)==0xcf)
            throw new Problem("请先自行解密或另存为不带密码的 XLSX / CSV 文件。");
        Rows rows=new Rows();
        if(data[0]=='P'&&data[1]=='K')xlsx(data,rows);
        else csv(decode(data),rows);
        if(rows.header==null)throw new Problem("找不到金额和商家列。请选择支付宝 / 微信账单明细或包含日期、用途、金额的表格。");
        if(rows.items.length()==0)throw new Problem("没有读取到交易明细。请确认文件中有明细，不是统计汇总。");
        return new JSONObject().put("rows",rows.items).put("skipped",rows.skipped);
    }
    private static String decode(byte[] data) throws Exception{
        if((data[0]&255)==255&&(data[1]&255)==254||(data[0]&255)==254&&(data[1]&255)==255)
            return new String(data,StandardCharsets.UTF_16);
        try{return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data)).toString();}
        catch(CharacterCodingException bad){return Charset.forName("GB18030").newDecoder().decode(ByteBuffer.wrap(data)).toString();}
    }
    private static final class Rows {
        private int[] header;
        private String source="custom";
        private final JSONArray items=new JSONArray();
        int skipped,seen,chars;
        private static int col(String[] h,String... aliases){
            for(String alias:aliases)for(int i=0;i<h.length;i++)if(alias.equals(h[i]))return i;
            return -1;
        }
        private static String filter(String raw,int limit){
            String s=raw.trim();
            if(s.isEmpty()||"null".equalsIgnoreCase(s)||"/".equals(s)||s.startsWith("="))return "";
            if(s.length()>240)s=s.substring(0,240);
            s=s.replaceAll("(?i)https?://\\S+|[\\w.+-]+@[\\w.-]+|[a-zA-Z0-9_.-]{16,}|(?:\\d[ ()-]*){7,}","").trim();
            return s.substring(0,Math.min(limit,s.length()));
        }
        private static String value(String[] line,int index){
            return index>=0&&index<line.length&&line[index]!=null?line[index].trim():"";
        }
        void row(String[] line)throws Exception{
            if(++seen>LIMIT+120)throw tooBig();
            if(header==null){
                String[] h=new String[line.length];
                for(int i=0;i<h.length;i++){
                    h[i]=value(line,i).replaceAll("[\\s\\uFEFF\\u3000]","").replaceAll("[（(](?:人民币|元|人民币元|CNY)[）)]","");
                    if(h[i].contains("支付宝"))source="alipay";
                    if(h[i].contains("微信支付"))source="wechat";
                }
                int amount=col(h,"金额","交易金额","实付金额","付款金额","支出金额","消费金额","支出","费用","实付","金额/元","金额￥","价格","总价","支出/元");
                int date=col(h,"付款时间","交易时间","支付时间","交易日期","消费日期","消费时间","记账日期","日期","时间","交易创建时间","交易成功时间");
                int who=col(h,"交易对方","对方名称","商户名称","商户","商家","商家名称","用途","店铺","名称","账目","说明","摘要","项目","事项");
                int product=col(h,"商品说明","商品名称","商品","内容","名称","项目名称","用途说明");
                if(amount<0||date<0||who<0&&product<0)return;
                int type=col(h,"交易分类","交易类型","消费类型","分类","类别","类型");
                int dir=col(h,"收/支","收／支","收支","收支类型","收支方向","收入/支出","资金方向");
                int status=col(h,"当前状态","交易状态","状态","支付状态");
                if(col(h,"交易订单号","交易号","商家订单号","对方账号","收/付款方式")>=0)source="alipay";
                else if(col(h,"交易单号","商户单号","当前状态")>=0)source="wechat";
                header=new int[]{date,who,product,type,dir,amount,status};
                return;
            }
            String value=value(line,header[5]);
            String date=value(line,header[0]);
            if(value.isEmpty()&&date.isEmpty())return;
            if(!value.matches(".*[0-9].*")||value.length()>32||date.isEmpty()||date.length()>40||value.startsWith("=")
                    ||date.startsWith("=")||!date.matches(".*\\d.*")){skipped++;return;}
            if(date.matches("[2-8]\\d{4}(?:\\.\\d+)?")){
                date=LocalDate.of(1899,12,30).plusDays((long)Double.parseDouble(date)).toString();
            }
            if(date.matches("(?:19|20|21)\\d{6}"))date=date.substring(0,4)+"-"+date.substring(4,6)+"-"+date.substring(6);
            String who=filter(value(line,header[1]),60),what=filter(value(line,header[2]),60);
            if(who.isEmpty()&&what.isEmpty()){skipped++;return;}
            String type=filter(value(line,header[3]),20),flow=value(line,header[4]),status=filter(value(line,header[6]),28);
            if(flow.length()>12||flow.startsWith("=")){skipped++;return;}
            if(header[4]<0&&!"custom".equals(source))flow="未知";
            JSONArray item=new JSONArray().put(source).put(date).put(who).put(what).put(type).put(flow).put(value).put(status);
            chars+=item.toString().length();
            if(items.length()>=LIMIT||chars>800000)throw tooBig();
            items.put(item);
        }
    }
    private static void csv(String src,Rows out) throws Exception {
        if(src.indexOf(0)>=0)throw new Problem("请选择 CSV 或 XLSX 的原始明细，不支持压缩包或旧版 XLS。");
        int tabs=0,commas=0;
        for(int i=0;i<Math.min(src.length(),64000);i++){
            if(src.charAt(i)=='\t')tabs++;
            else if(src.charAt(i)==',')commas++;
        }
        char sep=tabs>commas?'\t':',';
        List<String> line=new ArrayList<>();
        StringBuilder cell=new StringBuilder();
        boolean quoted=false;
        for(int i=0;i<=src.length();i++){
            char c=i==src.length()?'\n':src.charAt(i);
            if(c=='\uFEFF'&&i==0)continue;
            if(c=='"'){
                if(quoted&&i+1<src.length()&&src.charAt(i+1)=='"'){cell.append('"');i++;}
                else if(quoted||cell.length()==0)quoted=!quoted;
                else cell.append(c);
            }else if(!quoted&&(c==sep||c=='\n'||c=='\r')){
                if(line.size()>=CELLS)throw tooBig();
                line.add(cell.toString().trim());cell.setLength(0);
                if(c!=sep){
                    out.row(line.toArray(new String[0]));line.clear();
                    if(c=='\r'&&i+1<src.length()&&src.charAt(i+1)=='\n')i++;
                }
            }else cell.append(c);
            if(cell.length()>8192)throw tooBig();
        }
        if(quoted)throw new Problem("CSV 中有未结束的引号，请重新导出。");
    }

    // Stream the first worksheet with a recognized header. Never resolve relationships or formulas.
    private static void xlsx(byte[] data, Rows out)throws Exception{
        int total=0,count=0;
        Map<String,byte[]> entries=new TreeMap<>();
        try(ZipInputStream zin=new ZipInputStream(new ByteArrayInputStream(data))){
            for(ZipEntry e;(e=zin.getNextEntry())!=null;){
                if(++count>160)throw tooBig();
                byte[] value=limited(zin,MAX_XML-total);total+=value.length;
                if(e.getName().matches("xl/(?:sharedStrings|worksheets/sheet[1-9][0-9]?)\\.xml")){
                    if(entries.put(e.getName(),value)!=null)throw new IOException();
                }
            }
        }
        List<String> strings=new ArrayList<>();
        byte[] index=entries.remove("xl/sharedStrings.xml");
        if(index!=null)xml(index,new Sheet(strings,null));
        if(entries.isEmpty())throw new Problem("请先解压平台导出的文件，选择其中的 CSV 或 XLSX 明细。");
        for(byte[] sheet:entries.values()){
            xml(sheet,new Sheet(strings,out));
            if(out.items.length()>0)return;
            out.header=null;
        }
    }
    private static void xml(byte[] bytes,Sheet handler)throws Exception{
        String data=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
        if(data.indexOf('\0')>=0||data.contains("<!DOCTYPE")||data.contains("<!ENTITY"))
            throw new Problem("该文件不是标准的账单表格，请另存为 CSV 再试。");
        SAXParserFactory factory=SAXParserFactory.newInstance();
        factory.setNamespaceAware(true);
        try{factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl",true);}
        catch(javax.xml.parsers.ParserConfigurationException|SAXException ignored){/* Expat: prolog rejected above. */}
        try{
            factory.newSAXParser().parse(new InputSource(new StringReader(data)),handler);
        }catch(SAXException e){
            if(e.getException() instanceof Problem)throw e.getException();
            throw e;
        }
    }
    private static final class Sheet extends DefaultHandler{
        private final List<String> strings;
        private final Rows rows;
        private final StringBuilder text=new StringBuilder();
        private String[] line;
        private int column,depth;
        private String type;
        private boolean collecting,formula;
        Sheet(List<String> shared,Rows out){strings=shared;rows=out;}
        @Override public InputSource resolveEntity(String publicId,String systemId)throws SAXException{throw new SAXException();}
        @Override public void startElement(String uri,String name,String qualified,Attributes attrs)throws SAXException{
            if(++depth>64)throw new SAXException();
            if(rows==null){
                if("si".equals(name))text.setLength(0);
            }else if("row".equals(name)){
                line=new String[CELLS];column=-1;
            }else if("c".equals(name)){
                String a=attrs.getValue("r");
                if(a==null)column++;
                else {
                    int n=0;
                    for(int i=0;i<a.length()&&a.charAt(i)>='A'&&a.charAt(i)<='Z';i++){
                        n=n*26+a.charAt(i)-64;if(n>CELLS)break;
                    }
                    column=n-1;
                }
                text.setLength(0);type=attrs.getValue("t");formula=false;
            }else if("f".equals(name))formula=true;
            if("t".equals(name)||"v".equals(name))collecting=true;
        }
        @Override public void characters(char[] buf,int start,int len)throws SAXException{
            if(collecting)text.append(buf,start,len);
            if(text.length()>8192)throw new SAXException(new BillTable.Problem("单元格过大，请简化表格。"));
        }
        @Override public void endElement(String uri,String name,String q)throws SAXException{
            depth--;
            if("t".equals(name)||"v".equals(name))collecting=false;
            if(rows==null){
                if("si".equals(name)){
                    if(strings.size()>120000)throw new SAXException(tooBig());
                    strings.add(text.toString());
                }
            }else if("c".equals(name)&&line!=null&&column>=0&&column<line.length&&!formula){
                String value=text.toString();
                if("s".equals(type)){
                    if(!value.matches("[0-9]{1,6}")||Integer.parseInt(value)>=strings.size())throw new SAXException();
                    value=strings.get(Integer.parseInt(value));
                }else if((type==null||"n".equals(type))&&value.matches("-?\\d{1,8}\\.\\d{3,19}")){
                    // Spreadsheet floating-point tails, not arbitrary rounded customer-entered amounts.
                    java.math.BigDecimal v=new java.math.BigDecimal(value),rounded=v.setScale(2,java.math.RoundingMode.HALF_UP);
                    if(v.subtract(rounded).abs().compareTo(new java.math.BigDecimal("0.0000001"))<0)value=rounded.toPlainString();
                }
                line[column]=value;
            }else if("row".equals(name)&&line!=null){
                try{rows.row(line);}catch(Exception e){throw new SAXException(e);}
                line=null;
            }
        }
    }
}

