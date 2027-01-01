/** 検査例外（Exception を受け継ぐ）。 */
class TooBigException extends Exception {
    TooBigException(String message) {
        super(message);
    }
}
