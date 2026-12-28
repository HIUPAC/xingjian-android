package cn.xingjian.local;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * One RGB JPEG per A4 page. Only the current page and byte offsets are resident.
 * Page contents never contain PDF operators derived from user text or file names.
 */
final class AlbumPdf {
    static final int WIDTH=1240, HEIGHT=1754, MAX_PAGES=121, MAX_JPEG=2*1024*1024;
    private final DataOutputStream out;
    private final int[] offsets;
    private final int pages;
    private int next;
    private boolean complete;
    AlbumPdf(OutputStream output,int count)throws IOException{
        if(count<2||count>MAX_PAGES)throw new IOException("page count");
        pages=count;
        offsets=new int[3+3*pages];
        out=new DataOutputStream(output);
        text("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
        object(1);text("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        object(2);text("<< /Type /Pages /Count "+pages+" /Kids [");
        for(int n=0;n<pages;n++)text((n*3+3)+" 0 R ");
        text("] >>\nendobj\n");
    }
    private void text(String s)throws IOException{out.write(s.getBytes(StandardCharsets.ISO_8859_1));}
    private void object(int n)throws IOException{
        offsets[n]=out.size();
        text(n+" 0 obj\n");
    }
    int expected(){return next;}
    void add(int n,byte[] jpeg)throws IOException{
        if(complete||n!=next||n>=pages||jpeg==null||jpeg.length>MAX_JPEG||jpeg.length<4||
                jpeg[0]!=(byte)255||jpeg[1]!=(byte)216||jpeg[jpeg.length-2]!=(byte)255||jpeg[jpeg.length-1]!=(byte)217)
            throw new IOException("page sequence or image");
        int id=3+3*n;
        object(id);text("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "+
                "/Resources << /XObject << /Im0 "+(id+1)+" 0 R >> >> /Contents "+(id+2)+" 0 R >>\nendobj\n");
        object(id+1);
        text("<< /Type /XObject /Subtype /Image /Width "+WIDTH+" /Height "+HEIGHT+
                " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n");
        out.write(jpeg);
        text("\nendstream\nendobj\n");
        String draw="q 595 0 0 842 0 0 cm /Im0 Do Q\n";
        object(id+2);text("<< /Length "+draw.length()+" >>\nstream\n"+draw+"endstream\nendobj\n");
        next++;
    }
    void finish()throws IOException{
        if(complete||next!=pages)throw new IOException("incomplete");
        int start=out.size();
        text("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
        for(int i=1;i<offsets.length;i++)text(String.format(Locale.ROOT,"%010d 00000 n \n",offsets[i]));
        text("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
        out.flush();
        complete=true;
    }
}
