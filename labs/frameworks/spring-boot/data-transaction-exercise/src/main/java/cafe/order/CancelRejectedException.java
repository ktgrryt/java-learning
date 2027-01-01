package cafe.order;

/** 発送済みなので取り消せない。検査例外（RuntimeException ではない Exception）。 */
public class CancelRejectedException extends Exception {
    public CancelRejectedException(Long id) {
        super("注文 " + id + " は発送済みです");
    }
}
