package cafe.old;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.util.ArrayList;
import java.util.List;

/** 古い販売システムが書き出した、メニューのファイルを読む。 */
public class MenuFile {
    public static List<String> read(File file) throws Exception {
        List<String> names = new ArrayList<>();
        // TODO ③: 文字コードを書いていない。このファイルは Windows-31J で書かれている
        try (BufferedReader reader = new BufferedReader(new FileReader(file))) {
            String line;
            while ((line = reader.readLine()) != null) {
                names.add(line);
            }
        }
        return names;
    }
}
