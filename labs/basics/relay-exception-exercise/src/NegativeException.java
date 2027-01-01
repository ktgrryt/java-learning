/** 非検査例外（RuntimeException を受け継ぐ）。 */
class NegativeException extends RuntimeException {
    NegativeException(String message) {
        super(message);
    }
}
