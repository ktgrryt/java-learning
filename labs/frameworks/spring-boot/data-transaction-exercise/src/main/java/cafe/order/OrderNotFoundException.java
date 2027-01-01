package cafe.order;

/** 注文が無い。非検査例外（RuntimeException の仲間）。 */
public class OrderNotFoundException extends RuntimeException {
    public OrderNotFoundException(Long id) {
        super("注文 " + id + " がありません");
    }
}
