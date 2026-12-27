# カフェの絵の作り方

カフェ画面の絵（`web/cafe/*.webp`）は、Blender を Python から動かして描いています。
**アプリを動かすだけなら、このフォルダは要りません。** 絵を直したいときだけ使います。

## 準備

Blender の本体は不要です。Python 用の `bpy`（Blender 5.3 相当、Python 3.13）を仮想環境に入れます。

```bash
python3.13 -m venv /tmp/cafe-venv
/tmp/cafe-venv/bin/pip install bpy pillow numpy
```

GPU は使いません（4コアのCPUで、全部描き直すと1〜2時間ほど）。

## 使い方

`tools/cafe-art/` で実行します。`$P` は `/tmp/cafe-venv/bin/python`。

```bash
# 下描き（数十秒）。まずこれで形と色を見る。/tmp/cafe-art へ書き出す
$P render.py shop 4 --scale .4 --samples 8 --out /tmp/cafe-art
$P render.py shop 4 --scale .8 --samples 12 --out /tmp/cafe-art --put roaster,longtable,sofa   # 小物を置いた様子
$P render.py shop 4 --crop .3 .3 .7 .7 --out /tmp/cafe-art                                     # 一部だけ

# 本番（web/cafe へ書き出す）
$P render.py shop 4 --samples 56          # 店（1〜16）
$P render.py room 4 --samples 56          # 店内（2〜16）。外観と同じ場所で、屋根と手前の壁を外した姿
$P render.py thumb 4 --samples 64         # 「お店の成長記録」用の小さな絵（1〜16）
$P render.py network 0 11 --samples 48    # 店舗網（0〜11 = 1, 2, 4, … 2048店）
$P render.py props day --samples 40       # 小物（day / dusk / night / space）
$P render.py decor day --samples 64       # コインで買う飾り。店内と店の外（同上）
$P render.py actors day --samples 24      # 人と車（同上）
$P render.py coin --samples 48
$P render.py icons --samples 64           # 買い物の画面に出す品の絵（props と同じ形を1つずつ）
$P render.py icons decor --samples 64     # 飾りの、買い物の画面に出す絵
$P render.py index                        # 最後に必ず。小物の位置と絵の版を web/cafe/art.js へ書く
```

`room` は、背景の絵と一緒に**家具だけを1つずつ切り出した `front-NN.webp`** も書き出します。
ランク1の屋台には店内の絵が無く、`shop 1` が `front-01.webp` まで書き出します。
画面はこれを設備・人と奥行き順に重ねます。`--put` を付けた下描きでは作りません。

`props`・`decor`・`room` の `front` は切り出し位置を `--work`（既定 `/tmp/cafe-art`）に置き、`index` がそれを読みます。
今回描いていない光やランクの位置は、いまの `art.js` から引き継ぎます。
**`index` を忘れると、小物の位置がずれたり、ブラウザが古い絵を使い続けたりします。**
小物を何種類かだけ直すときは `--only a,b,c` を付けます。その品だけを描き、残りはいまのシートから引き継ぎます
（`props` は4つの光すべてと `icons` で行ってください）。
`--keep` を付けると、`--work` に絵が残っている品は描かずに使い回します。直した品の
`prop-<光>-<名前>.png`（`icons` は `icon-<名前>.png`）だけ消してから付ければ、数分で済みます。
`--put a,b,c --work 同じ場所 --out 仮の場所` で品を分けて何本か同時に描き、最後に `--keep` だけで
まとめる使い方もできます（光ごとに100品ほどあるので、1本で描くと時間がかかります）。

描いたら `node tools/check-cafe-scene.js` で、素材の抜けと位置を確かめます。

## ファイル

| ファイル | 中身 |
|---|---|
| `kit.py` | 部品。素材（木目・漆喰・ガラス）、窓・扉・日よけ・屋根、植物、家具、人、車、街並み |
| `stage.py` | カメラ・光・道路・まわりの街・宇宙の足場と背景・仕上げ（にじみ・ぼけ・色） |
| `building.py` | 角を落とした建物の壁と階、看板、屋上の部品 |
| `shops.py` | ランク1〜16の店 |
| `interiors.py` | 間取り。壁と窓の仕立て（`SHELL`）、席と家具（`ROOMS`）、設備の置き場所のずらし（`SPOTS`） |
| `rooms.py` | 店内の壁・床・窓・カウンターを建て、`interiors.py` の間取りを並べる。ランク1の部屋は無い |
| `stall.py` | ランク1の屋台。荷車・席・飾りの板塀を並べた1枚で、画面はこれに近づくだけにする（外観と中を別の絵にすると、切り替えた途端に配置が変わって見える） |
| `furniture.py` | 店内のいす・テーブル・長いす・照明・敷物。ランク1の木箱からランク16の金の席まで、16段階 |
| `props.py` | 店内に立つ設備と、店の外の飾り |
| `decor.py` | コインで買って置く飾り。店内（壁・足もと・フロア）と店の外（看板・くつろぎ・庭） |
| `grand.py` | ランク6〜16の設備（`props.py` の続き） |
| `indoor.py` | 屋外の物や建物になりがちな設備を、室内の家具や什器として作ったもの |
| `specials.py` | コレクション棚に並ぶスペシャルアイテムの品（店内には置かない） |
| `network.py` | 店舗網の星 |
| `render.py` | 書き出しの入口 |
| `fonts/` | 看板の書体 Pacifico（SIL Open Font License、`OFL.txt`） |

## 決めごと

- **カメラは1つ**（`stage.CAM`、等角の正投影）。店・小物・人・車・画面側の `cafe-scene.js` の
  `project()` がすべてこの値を共有します。変えるなら全部を描き直します。
- 敷地は一辺12（-6..6）で、店は奥へ寄せ、手前のL字を小物のために空けます。
  入口は全ランクで同じ位置（`shops.DOOR`）です。
- **品は実寸で作ります。** 人の身長がおよそ1.65、カウンターの天板が0.93です。小さな品は大きくせず、台ごと作ると目に入ります。
  少しだけ直したいときは `render.SCALE` に倍率を書きます。
- **品は壁と平行に置きます。** `render.FACE` に系統ごとの正面を書いてあり、`stand()` が `at()` に渡した角度を見て自動で回します。
  カメラの正面を向けると、斜めの部屋の中でそこだけ浮いて見えます（入口の敷物は、斜めに切った入口に合わせた例外）。
- **店内に置いて自然な物だけにします。** 旗・日よけ・車輪・建物は屋外に見えます。実物が店へ入らない物は、台に載せた卓上の飾りにします。
- **店内の絵は、街ごと大きくして描きます**（`render.nearer`）。部屋は外観の建物より広く作ってあるので、街をそのままにすると
  入った瞬間に建物だけが膨らんで見えます。倍率は「部屋の幅 ÷ 外観の建物の幅」で、建物の幅は `render.FOOT_` に書いてあります。
  `shops.py` の `Plan` を変えたら `FOOT_` も直し、その店の `room` を描き直して `index` を実行してください（画面が近づく倍率も変わります）。
- **飾り（`decor.py`）は場所ごとに1つだけ立ちます。** 外の場所（`SIGN`・`SEAT`・`YARD`）は、どのランクの店の前でも、
  自動で増える外の飾り（`render.INTERIOR`）が全部出ていても空いている所です。店内の場所（`WALL`・`RUG`・`FLOOR`）も
  全ランク共通なので、`interiors.py` で家具や窓を置くときに空けておきます。ランク1は壁の代わりに板塀へ掛け、敷物とフロアの飾りは `SPOTS[1]` の場所へ動かします。名前は `CafeCatalog.DECOR` の id と同じにします。
- ランクと光の対応は `render.LIGHT` と `cafe-scene.js` の `lightOf()` の2か所にあります。
- **設備は1系統1か所**です。`render.GEAR` に系統ごとのランク1〜16を並べ、`cafe-scene.js` の `TRACKS` と同じ内容にします。
  置き場所は `render.SPOTS` で、`stand()` が品の中心をそこへ移します。作る側は、品の座標を気にしなくて構いません
  （入口の敷物のように別の場所へ置く品だけ、`render.AWAY` に書きます）。店の外の飾り（`render.INTERIOR`）だけは `props.py` に書いた座標のまま置きます。
  間取りの都合で動かしたい系統だけ、`interiors.SPOTS` にランクごとの場所を書きます。正投影なので絵は描き直さずに済み、
  `index` が動かす量を `art.js` の `spots` へ書きます。家具はこれらの場所に重ねないでください。真上に照明を吊るのも避けます。
- **床に立つ家具は `with interiors.group(x, y)` の中で作ります。** その単位で切り出され、`(x, y)` が奥行きの基準になります。
  壁に付く物と吊るす物は入れません（背景の絵のままで、いつも一番奥に見えて構わないため）。
- **入口（1.45, -1.45 の手前）から注文台（1.6, 1.8）までは空けます。** 歩くお客さんの道筋は `cafe-scene.js` の `counterPath()` です。
- 品を足すときは `props.SETS`（ランク6以降は `grand.py` の末尾）に加えます。
  スペシャルアイテムの品は `specials.ITEMS` と `ITEM_PROPS` で、店内には置かず `icons` だけに描きます。
- 水平な面に使う金は `props.gold()` です。鏡のような金（`metal=1`）は、上から見ると黒く沈みます。
