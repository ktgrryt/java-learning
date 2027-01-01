# Java基礎編の複数ファイル演習

Java基礎編のproject問題が採点に使います。**どれもJDKだけで動きます**（Maven・Docker・ネットワークは不要）。

| lab | 使う章 | 編集するファイル |
|---|---|---|
| `name-tag-exercise` | クラスとインスタンス | `User` / `Main`（**基礎編で最初の複数ファイル**。バグを1つずつ直す） |
| `package-boundary-exercise` | カプセル化 | `Item` / `SeasonalItem`（パッケージの境界） |
| `shape-total-exercise` | ポリモーフィズムと抽象クラス | `Shapes` / `Main` |
| `training-role-exercise` | インターフェース | `Manager` / `Senior` |
| `relay-exception-exercise` | 例外処理 | `Checker` / `Main` |
| `module-first-exercise` | 総仕上げ | 2つの `module-info.java` |
| `score-summary-exercise` | 総仕上げ | `Summary` / `Main` |

## 手元で動かす

```bash
cd labs/basics/name-tag-exercise
./run-tests.sh              # いまの src/ を検査する（最初は失敗します）
./run-tests.sh reference    # 模範解答を重ねて検査する（すべて通ります）
```

## 新しく作るとき

学習者が初めて触れる形なので、小さく保ちます。

- 編集するのは2ファイルまで。ほかのファイルも、問題に関係するものだけにする
- 失敗の詳細を出すのは、最初の1件だけにする（全部出すと、どこから直せばよいか分からない）
- `src/` は最初からコンパイルできる形にしておく
- 各labにはREADMEを置かない（学習者のファイル一覧に並び、問題文と二重になるため）
