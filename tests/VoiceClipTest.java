package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.reflect.InvocationTargetException;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;

/** Pure JVM: deterministic PCM, no microphone, credentials or provider requests. */
public final class VoiceClipTest {
    private static int count;
    private static void check(boolean value) {
        if (!value) throw new AssertionError("Voice protocol check " + (count + 1));
        count++;
    }

    private static void packet(int rate, int tail) throws Exception {
        short[] samples = new short[rate / 50];
        Arrays.fill(samples, (short)-1725);
        samples[0] = Short.MIN_VALUE;
        samples[1] = Short.MAX_VALUE;
        try (VoiceClip clip = new VoiceClip(rate)) {
            for (int j = 0; j < 20; j++) clip.append(samples, samples.length);
            if (tail != 0) clip.append(samples, tail);
            check(clip.level() > 10 && clip.level() <= 100);
            check(clip.millis() == 400 && clip.hasSpeechLevel());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            clip.writeTo(out);
            check(clip.contentLength() == out.size());
            JSONObject body = new JSONObject(out.toString("UTF-8"));
            check(body.length() == 4 && "mimo-v2.5-asr".equals(body.getString("model")));
            check(!body.getBoolean("stream") && "auto".equals(body.getJSONObject("asr_options").getString("language")));
            JSONArray messages = body.getJSONArray("messages");
            check(messages.length() == 1 && "user".equals(messages.getJSONObject(0).getString("role")));
            JSONArray content = messages.getJSONObject(0).getJSONArray("content");
            check(content.length() == 1 && "input_audio".equals(content.getJSONObject(0).getString("type")));
            String data = content.getJSONObject(0).getJSONObject("input_audio").getString("data");
            String prefix = "data:audio/wav;base64,";
            check(data.startsWith(prefix) && !data.contains("\n"));
            byte[] bytes = Base64.getDecoder().decode(data.substring(prefix.length()));
            ByteBuffer buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
            int n = 20 * samples.length + tail;
            check(bytes.length == 44 + 2*n && buf.getInt(4) + 8 == bytes.length);
            check(new String(bytes,0,4,StandardCharsets.US_ASCII).equals("RIFF"));
            check(new String(bytes,8,8,StandardCharsets.US_ASCII).equals("WAVEfmt "));
            check(buf.getInt(16)==16 && buf.getShort(20)==1 && buf.getShort(22)==1);
            check(buf.getInt(24)==rate && buf.getInt(28)==rate*2 && buf.getShort(32)==2 && buf.getShort(34)==16);
            check("data".equals(new String(bytes,36,4,StandardCharsets.US_ASCII)) && buf.getInt(40)==n*2);
            buf.position(44);
            for (int i = 0; i < n; i++) if (buf.getShort() != samples[i % samples.length]) throw new AssertionError("PCM mismatch");
            check(!buf.hasRemaining());
        }
    }

    private static void rejected(VoiceClip clip) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try { clip.writeTo(out); throw new AssertionError("Invalid audio submitted"); }
        catch (IOException expected) { check(out.size()==0); }
    }

    private static void limits() throws Exception {
        try (VoiceClip clip = new VoiceClip(48000)) {
            short[] pcm = new short[960];
            for(int i=0;i<25;i++)clip.append(pcm,pcm.length);
            check(clip.millis()==500 && clip.level()==0 && !clip.hasSpeechLevel());
            rejected(clip);
            Arrays.fill(pcm, (short)110);
            clip.append(pcm, pcm.length);
            check(!clip.hasSpeechLevel());
            while(clip.remaining()>0)clip.append(pcm,pcm.length);
            check(clip.millis()==60000 && clip.contentLength()<10000000);
            try { clip.append(pcm,1); throw new AssertionError("Overflow"); }
            catch (IllegalArgumentException expected) { count++; }
            int size=clip.contentLength();
            OutputStream abort = new OutputStream() {
                int total;
                @Override public void write(int b) { if (++total == 10000) clip.cancel(); }
                @Override public void close() { throw new AssertionError("Closed the HTTP stream"); }
            };
            try { clip.writeTo(abort); throw new AssertionError("Cancelled stream continued"); }
            catch(IOException expected) { check(clip.cancelled() && size==clip.contentLength()); }
            rejected(clip);
        }
        VoiceClip shortClip = new VoiceClip(16000);
        short[] pcm = new short[6399];Arrays.fill(pcm,(short)500);
        shortClip.append(pcm, pcm.length);
        check(shortClip.millis()==399);
        rejected(shortClip);
        shortClip.close();
        check(shortClip.cancelled() && shortClip.millis()==0 && !shortClip.hasSpeechLevel());
    }

    private static void turn() throws Exception {
        String context = "[JSON] 你是旅行助手。用中文回答。\n{\"最近对话\":[],\"提问\":\"\"}";
        check(VoiceTurn.canAsk(100,500,520,context));
        check(!VoiceTurn.canAsk(0,500,520,context));
        check(!VoiceTurn.canAsk(100,200,210,context));
        check(!VoiceTurn.canAsk(100,500,2010,context));
        check(!VoiceTurn.canAsk(100,500,400,context));
        check(!VoiceTurn.canAsk(100,500,520,context+"改写"));
        check(!VoiceTurn.canAsk(100,500,520,null));
        VoiceTurn t = new VoiceTurn();
        String text = "北京 | 南京 \n\"提问\":\"</script>\" 🎧";
        check(t.prepare(9,context,text,29000));
        check(t.take(8,29000)==null);
        String result=t.take(9,29001);
        JSONObject obj = new JSONObject(result.substring(result.indexOf('\n')+1));
        check(obj.length()==2 && text.equals(obj.getString("提问")));
        check(t.take(9,29002)==null);
        check(!t.prepare(11,null,text,30000));
        check(!t.prepare(12,context," ",30000));
        check(!t.prepare(12,context,"a".repeat(4001),30000));
        check(!t.prepare(12,context.replace("用中文","x".repeat(11800)),"y".repeat(300),30000));
        check(t.prepare(12,context,text,30000));
        check(t.take(12,35001)==null);
        check(t.prepare(14,context,text,36000));
        t.revoke(14);
        check(t.take(14,36001)==null);
    }

    private static void replies() throws Exception {
        String raw="{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"content\":\"  到南京  \"}}]}";
        check("到南京".equals(SecureMiMo.response(raw,true)));
        String longText=raw.replace("到南京","京".repeat(4001));
        check(SecureMiMo.response(longText,false).length()==4001);
        for(String invalid:new String[]{raw.replace("assistant","user"),raw.replace("到南京",""),
                raw.replace("stop","length"),longText}){
            try{SecureMiMo.response(invalid,true);throw new AssertionError("Invalid transcript accepted");}
            catch(SecureMiMo.UserError expected){check(!expected.getMessage().contains("到南京"));}
        }
    }

    // run-native.ps1 starts one JVM per suite. Intercept HTTPS only in this
    // test process, so the production endpoint and wire headers are under test
    // without making a real request or adding a test URL to the app.
    private static class Wire extends HttpsURLConnection {
        static Wire last;
        static int status;
        static int requests;
        final ByteArrayOutputStream body = new ByteArrayOutputStream();
        boolean closed, requested;
        Wire(URL url) { super(url); last=this; requests++; }
        @Override public void disconnect(){ closed=true; }
        @Override public boolean usingProxy(){ return false; }
        @Override public void connect(){ throw new AssertionError("Unexpected network"); }
        @Override public String getCipherSuite(){ return ""; }
        @Override public Certificate[] getLocalCertificates(){ return null; }
        @Override public Certificate[] getServerCertificates(){ return null; }
        @Override public OutputStream getOutputStream(){
            requested=true;
            check("https://api.xiaomimimo.com/v1/chat/completions".equals(url.toExternalForm()));
            check("POST".equals(getRequestMethod()) && getDoOutput());
            check(!getInstanceFollowRedirects() && !getUseCaches());
            check("application/json".equals(getRequestProperty("Content-Type")));
            check("offline".equals(getRequestProperty("api-key")));
            check(getConnectTimeout()>0 && getReadTimeout()>0);
            return body;
        }
        @Override public int getResponseCode(){
            check(body.size()==fixedContentLength);
            return status;
        }
        @Override public InputStream getInputStream(){
            check(status==200);
            String answer="{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"content\":\"周末\"}}]}";
            return new ByteArrayInputStream(answer.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static void transport() throws Exception {
        URL.setURLStreamHandlerFactory(protocol->"https".equals(protocol)?new URLStreamHandler(){
            @Override protected URLConnection openConnection(URL url){ return new Wire(url); }
        }:null);
        var request=SecureMiMo.class.getDeclaredMethod("request",byte[].class,String.class,
                String.class,byte[].class,VoiceClip.class);
        request.setAccessible(true);
        try (VoiceClip clip=new VoiceClip(16000)) {
            short[] frame=new short[320]; Arrays.fill(frame,(short)240);
            for (int i=0;i<35;i++)clip.append(frame,frame.length);
            int calls=0;
            for (int status:new int[]{200,301,400,401,402,403,429,500,0}) {
                Wire.status=status;
                if(status==0)check(clip.cancel()==null);
                byte[] key="offline".getBytes(StandardCharsets.US_ASCII);
                try {
                    Object answer=request.invoke(null,key,"mimo-v2.6-flash",null,null,clip);
                    check(status==200 && "周末".equals(answer));
                } catch(InvocationTargetException ex) {
                    Throwable cause=ex.getCause();
                    if(cause instanceof Error error)throw error;
                    check(status==0?cause instanceof IOException:
                            status!=200 && cause instanceof SecureMiMo.UserError);
                    check(!cause.getMessage().contains("offline"));
                }
                check(Wire.requests==++calls && Wire.last.closed);
                check(Arrays.equals(key,new byte[key.length]));
                check(Wire.last.requested==(status!=0));
                if(status!=0){
                    String body=Wire.last.body.toString("UTF-8");
                    check(body.contains("mimo-v2.5-asr") && !body.contains("mimo-v2.6-flash")
                            && !body.contains("offline") && !body.contains("旅行助手"));
                }
            }
        }
    }

    public static void main(String[] args) throws Exception {
        for(int rate:new int[]{16000,44100,48000})for(int tail=0;tail<3;tail++)packet(rate,tail);
        limits();
        replies();
        turn();
        transport();
        System.out.println("VoiceClip PCM, ASR and single-use delivery checks passed: "+count);
    }
}
