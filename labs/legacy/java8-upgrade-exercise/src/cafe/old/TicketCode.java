package cafe.old;

import sun.misc.BASE64Encoder;

/** 予約番号を、メールに載せられる文字に変える。 */
public class TicketCode {
    /** UTF-8のバイト列にしてから、Base64の文字列にする。 */
    public static String encode(String ticket) throws Exception {
        // TODO ①: sun.misc のクラスは、もうJDKに無い
        return new BASE64Encoder().encode(ticket.getBytes("UTF-8"));
    }
}
