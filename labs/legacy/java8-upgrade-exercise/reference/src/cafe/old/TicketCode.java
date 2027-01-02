package cafe.old;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** 予約番号を、メールに載せられる文字に変える。 */
public class TicketCode {
    /** UTF-8のバイト列にしてから、Base64の文字列にする。 */
    public static String encode(String ticket) {
        return Base64.getEncoder().encodeToString(ticket.getBytes(StandardCharsets.UTF_8));
    }
}
