package cafe.old;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.List;

/** 古い販売システムが書き出した、メニューのファイルを読む。 */
public class MenuFile {
    public static List<String> read(File file) throws Exception {
        List<String> names = new ArrayList<>();
        Charset charset = Charset.forName("Windows-31J");   // 書いた側の文字コードに合わせる
        try (BufferedReader reader = new BufferedReader(new FileReader(file, charset))) {
            String line;
            while ((line = reader.readLine()) != null) {
                names.add(line);
            }
        }
        return names;
    }
}
