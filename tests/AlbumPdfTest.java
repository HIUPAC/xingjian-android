package cn.xingjian.local;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Arrays;

/** Structural checks independent of Android; integration tests render real RGB JPEGs. */
public final class AlbumPdfTest {
    private static int checks;
    private static void verify(boolean yes){checks++;if(!yes)throw new AssertionError("pdf "+checks);}
    @FunctionalInterface interface Failure { void run() throws IOException; }
    private static void reject(Failure fn){
        try{fn.run();throw new AssertionError("expected rejection");}catch(IOException expected){checks++;}
    }
    public static void main(String[] args)throws Exception{
        Locale.setDefault(Locale.forLanguageTag("ar"));
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        reject(()->new AlbumPdf(out,1));
        reject(()->new AlbumPdf(out,122));
        AlbumPdf doc=new AlbumPdf(out,AlbumPdf.MAX_PAGES);
        byte[] page=new byte[]{-1,-40,0,11,12,13,(byte)0xe7,0,-1,-39};
        reject(doc::finish);reject(()->doc.add(0,null));
        reject(()->doc.add(0,Arrays.copyOf(page,page.length-1)));
        reject(()->doc.add(1,page));
        reject(()->doc.add(0,new byte[AlbumPdf.MAX_JPEG+1]));
        for(int i=0;i<AlbumPdf.MAX_PAGES;i++){verify(doc.expected()==i);doc.add(i,page);}
        doc.finish();reject(doc::finish);reject(()->doc.add(121,page));
        String whole=out.toString(StandardCharsets.ISO_8859_1);
        verify(whole.startsWith("%PDF-1.4\n"));verify(whole.endsWith("%%EOF\n"));
        verify(whole.contains("/Count 121 /Kids [3 0 R 6 0 R "));
        int start=Integer.parseInt(whole.split("startxref\n")[1].split("\n")[0]);
        String[] table=whole.substring(start).split("\n");
        verify("xref".equals(table[0]));verify("0 366".equals(table[1]));
        for(int i=1;i<366;i++){
            String row=table[i+2];
            verify(row.matches("\\d{10} 00000 n "));
            verify(whole.startsWith(i+" 0 obj\n",Integer.parseInt(row.substring(0,10))));
        }
        verify(whole.split("/Filter /DCTDecode",-1).length==122);
        verify(whole.split("/Type /Page ",-1).length==122);
        reject(()->new AlbumPdf(new OutputStream(){@Override public void write(int b)throws IOException{throw new IOException();}},5));
        System.out.println("AlbumPdf: "+checks+" checks passed");
    }
}
