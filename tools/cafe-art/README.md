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
$P render.py shop 4 --scale .8 --samples 12 --out /tmp/cafe-art --put roaster,parasol1,sofa   # 小物を置いた様子
$P render.py shop 4 --crop .3 .3 .7 .7 --out /tmp/cafe-art                                     # 一部だけ

# 本番（web/cafe へ書き出す）
$P render.py shop 4 --samples 56          # 店（1〜16）
$P render.py thumb 4 --samples 64         # 「カフェの歩み」用の小さな絵（1〜16）
$P render.py network 0 11 --samples 48    # 店舗網（0〜11 = 1, 2, 4, … 2048店）
$P render.py props day --samples 40       # 小物（day / dusk / night / space）
$P render.py actors day --samples 24      # 人と車（同上）
$P render.py coin --samples 48
$P render.py icons --samples 64           # 買い物の画面に出す品の絵（props と同じ形を1つずつ）
$P render.py index                        # 最後に必ず。小物の位置と絵の版を web/cafe/art.js へ書く
```

`props` は切り出し位置を `--work`（既定 `/tmp/cafe-art`）に置き、`index` がそれを読みます。
**`index` を忘れると、小物の位置がずれたり、ブラウザが古い絵を使い続けたりします。**
小物を1種類だけ直すときも、シートは光ごとに1枚なので `props` をその光で丸ごと描き直してください。

描いたら `node tools/check-cafe-scene.js` で、素材の抜けと位置を確かめます。

## ファイル

| ファイル | 中身 |
|---|---|
| `kit.py` | 部品。素材（木目・漆喰・ガラス）、窓・扉・日よけ・屋根、植物、家具、人、車、街並み |
| `stage.py` | カメラ・光・道路・まわりの街・宇宙の足場と背景・仕上げ（にじみ・ぼけ・色） |
| `building.py` | 角を落とした建物の壁と階、看板、屋上の部品 |
| `shops.py` | ランク1〜16の店 |
| `props.py` | 設備を買うと店先に増える小物 |
| `specials.py` | スペシャルアイテムを手に入れると店の前に飾られる品 |
| `network.py` | 店舗網の星 |
| `render.py` | 書き出しの入口 |
| `fonts/` | 看板の書体 Pacifico（SIL Open Font License、`OFL.txt`） |

## 決めごと

- **カメラは1つ**（`stage.CAM`、等角の正投影）。店・小物・人・車・画面側の `cafe-scene.js` の
  `project()` がすべてこの値を共有します。変えるなら全部を描き直します。
- 敷地は一辺12（-6..6）で、店は奥へ寄せ、手前のL字を小物のために空けます。
  入口は全ランクで同じ位置（`shops.DOOR`）です。
- ランクと光の対応は `render.LIGHT` と `cafe-scene.js` の `lightOf()` の2か所にあります。
- 小物を足すときは `props.SETS` に加え、`cafe-scene.js` の `TRACKS` で
  「どの系統の何ランクで出すか」を決めます。スペシャルアイテムの品は `specials.py` と `ITEM_PROPS` です。
- 買い物の画面にも出すなら `render.ICONS` へ名前を足します（無い品は絵文字のまま出ます）。
- 置き場所は `props.py` の先頭にまとめてあります。背の高い物は、左上の奥にある物を隠すので注意します
  （高さ1の物が、奥へおよそ1.2ずれた所を隠します）。
- 水平な面に使う金は `props.gold()` です。鏡のような金（`metal=1`）は、上から見ると黒く沈みます。
