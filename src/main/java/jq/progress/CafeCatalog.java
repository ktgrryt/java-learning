package jq.progress;

import jq.progress.ProgressStore.CafeAutomation;
import jq.progress.ProgressStore.CafeDecor;
import jq.progress.ProgressStore.CafeItem;
import jq.progress.ProgressStore.CafeItemEffect;
import jq.progress.ProgressStore.CafeUpgrade;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * カフェに「何が存在するか」の定義。
 *
 * <p>設備・スペシャルアイテム・自動営業設備・店の外の飾り・店のレベル・全系統覚醒・桁突破マイルストーン・
 * アイテム解放条件文をデータとして並べる置き場。<b>状態を持たず、規則も持たない。</b>
 * 売上計算や価格調整のつまみは {@link CafeEconomy} が持つ。</p>
 */
final class CafeCatalog {

    private CafeCatalog() {
    }

    private static CafeItemEffect fx(String type, int value) {
        return new CafeItemEffect(type, value);
    }

    /**
     * 店構えの1段。cupsPerOrder は問題1問で売れる杯数。
     * 1杯は、店の絵の中でお客さん1人が買うのと同じ1杯で、500杯刻みにしてある（{@code CafeEconomy.CUP_PRICE}）。
     */
    record CafeLevel(int level, String title, int threshold, int cupsPerOrder) {
    }

    /** 全5系統の最低ランクが一定に達したときの「系統バランス覚醒」倍率（basis points: 10,000 = ×1.0）。 */
    record SynergyTier(int minRank, int multiplierBasisPoints) {
    }

    /** 累計売上の桁突破マイルストーン。初めて超えた瞬間に通知でお祝いする。 */
    record CashMilestone(double threshold, String label) {
    }

    /** 全8編（672★〜）の最後まで段階的に進化する16段階の店構え。 */
    static final List<CafeLevel> LEVELS = List.of(
            new CafeLevel(1, "屋台カフェ", 0, 500),
            new CafeLevel(2, "街角のコーヒースタンド", 6, 1_000),
            new CafeLevel(3, "こだわりの小さな店", 18, 2_000),
            new CafeLevel(4, "人気カフェ", 40, 4_000),
            new CafeLevel(5, "大型ロースタリー", 75, 7_000),
            new CafeLevel(6, "Java Café チェーン", 120, 12_000),
            new CafeLevel(7, "世界的Javaカフェ", 175, 20_000),
            new CafeLevel(8, "テック街区ロースタリー", 235, 32_000),
            new CafeLevel(9, "全国Java Café連合", 295, 48_000),
            new CafeLevel(10, "アジア太平洋チェーン", 355, 70_000),
            new CafeLevel(11, "世界開発者ラウンジ", 415, 98_000),
            new CafeLevel(12, "軌道コーヒーベース", 470, 130_000),
            new CafeLevel(13, "惑星間ブリュー拠点", 520, 165_000),
            new CafeLevel(14, "銀河Javaロースタリー", 570, 200_000),
            new CafeLevel(15, "時空アーカイブカフェ", 620, 230_000),
            new CafeLevel(16, "Java Café 永遠の殿堂", 655, 256_000));

    /** 全5系統の最低Rankが揃うと発動するバランス覚醒。横並び育成のご褒美。 */
    static final List<SynergyTier> SYNERGY_TIERS = List.of(
            new SynergyTier(2, 11_500),
            new SynergyTier(4, 13_500),
            new SynergyTier(6, 16_500),
            new SynergyTier(8, 20_500),
            new SynergyTier(10, 26_000),
            new SynergyTier(12, 33_000),
            new SynergyTier(14, 42_000),
            new SynergyTier(16, 55_000));

    /** 初めて超えた瞬間に通知で祝う、累計売上の大台。 */
    static final List<CashMilestone> CASH_MILESTONES = List.of(
            new CashMilestone(100_000L, "10万コイン"),
            new CashMilestone(1_000_000L, "100万コイン"),
            new CashMilestone(10_000_000L, "1,000万コイン"),
            new CashMilestone(100_000_000L, "1億コイン"),
            new CashMilestone(10_000_000_000L, "100億コイン"),
            new CashMilestone(1_000_000_000_000L, "1兆コイン"),
            new CashMilestone(100_000_000_000_000L, "100兆コイン"),
            new CashMilestone(10_000_000_000_000_000L, "1京コイン"),
            new CashMilestone(100_000_000_000_000_000L, "10京コイン"),
            new CashMilestone(1_000_000_000_000_000_000L, "100京コイン"),
            new CashMilestone(1e20, "1垓コイン"),
            new CashMilestone(1e22, "100垓コイン"),
            new CashMilestone(1e24, "1秭コイン"),
            new CashMilestone(1e26, "100秭コイン"),
            new CashMilestone(1e28, "1穣コイン"));

    /**
     * 設備5系統 × 16段（全80種）。同じ系統は合算されず、一番上のRankへ置き換わる。
     *
     * <p>序盤から「買った瞬間に数字が跳ねる」手応えを持たせるため、販売戦略もRank 1で+20%から始め、
     * 終盤Rank 16（+2,400%＝25倍）まで段ごとにしっかり伸びる。
     * 復習手当系統だけは初クリアを超えない構造上限（50% × 1.88 = 94% ≤ 96%）を守る。</p>
     *
     * <p>買うと店内のその系統の場所に、前の品に代わってその物が立つ。名前は「置いてある姿が浮かぶ物」にする
     * （全Rankが {@code web/cafe-scene.js} の {@code TRACKS} と1対1で対応している）。</p>
     */
    static final List<CafeUpgrade> UPGRADES = List.of(
            // Rank 1
            new CafeUpgrade("welcome_mat", "ウェルカムマット", "🟫",
                    "来店率を上げる · 注文売上 +20%", 6_000L, 1, "sales", 20),
            new CafeUpgrade("extra_mugs", "追加マグセット", "🥤",
                    "一度に出せる数を増やす · 毎注文 +500杯", 12_000L, 1, "cups", 500),
            new CafeUpgrade("stamp_card", "スタンプ台", "🎫",
                    "常連客を増やす · 章ボーナス +25%", 4_000L, 1, "chapter", 25),
            new CafeUpgrade("tip_jar", "小さなチップ瓶", "🫙",
                    "クイズを楽しむお客さんが増える · 正解チップ +50%", 1_800L, 1, "tips", 50),
            new CafeUpgrade("morning_playlist", "おかわりポット台", "☕",
                    "もう一杯を気軽に頼める · 復習報酬 +10%", 3_000L, 1, "review", 10),

            // Rank 2
            new CafeUpgrade("signboard", "手書きのおすすめボード", "🪧",
                    "店を見つけてもらいやすくする · 注文売上 +45%", 35_000L, 2, "sales", 45),
            new CafeUpgrade("hand_grinder", "手挽きミル", "🫘",
                    "抽出を並行できる · 毎注文 +1,000杯", 70_000L, 2, "cups", 1_000),
            new CafeUpgrade("dripper", "ドリップスタンド", "🫗",
                    "繁忙時の抽出を安定させる · 章ボーナス +60%", 24_000L, 2, "chapter", 60),
            new CafeUpgrade("cookie_plate", "試食クッキープレート", "🍪",
                    "正解を祝うひと口サービス · 正解チップ +110%", 12_000L, 2, "tips", 110),
            new CafeUpgrade("window_seat", "読み返しの黒板", "📝",
                    "前の一杯を思い出す · 復習報酬 +18%", 18_000L, 2, "review", 18),

            // Rank 3
            new CafeUpgrade("grinder", "セラミックグラインダー", "⚙️",
                    "豆の品質で客単価アップ · 注文売上 +80%", 220_000L, 3, "sales", 80),
            new CafeUpgrade("brew_station", "第2抽出ステーション", "🫖",
                    "二つの注文を同時に作る · 毎注文 +2,000杯", 440_000L, 3, "cups", 2_000),
            new CafeUpgrade("showcase", "焼き菓子ケース", "🧁",
                    "章末のまとめ買いを増やす · 章ボーナス +110%", 150_000L, 3, "chapter", 110),
            new CafeUpgrade("latte_art", "ラテアート練習台", "🎨",
                    "正解祝いの一杯を特別に · 正解チップ +190%", 75_000L, 3, "tips", 190),
            new CafeUpgrade("study_table", "復習席のブックシェルフ", "📚",
                    "読み返す時間をつくる · 復習報酬 +26%", 115_000L, 3, "review", 26),

            // Rank 4
            new CafeUpgrade("espresso", "エスプレッソマシン", "☕",
                    "高単価メニューを提供 · 注文売上 +125%", 1_500_000L, 4, "sales", 125),
            new CafeUpgrade("seats", "カウンター席", "🪑",
                    "同時に迎えられる客を増やす · 毎注文 +4,000杯", 3_000_000L, 4, "cups", 4_000),
            new CafeUpgrade("weekend_event", "週末ライブの小ステージ", "🎸",
                    "章末にお客さんを集める · 章ボーナス +175%", 1_050_000L, 4, "chapter", 175),
            new CafeUpgrade("dessert_pairing", "デザートスタンド", "🍰",
                    "知識と味の組み合わせを祝う · 正解チップ +290%", 520_000L, 4, "tips", 290),
            new CafeUpgrade("loyalty_board", "香りのハーブ棚", "🌿",
                    "香りで記憶を呼び戻す · 復習報酬 +34%", 800_000L, 4, "review", 34),

            // Rank 5
            new CafeUpgrade("roaster", "小型ロースター", "🔥",
                    "自家焙煎でブランド化 · 注文売上 +185%", 11_000_000L, 5, "sales", 185),
            new CafeUpgrade("kitchen", "増設キッチン", "🍳",
                    "大量の注文へ対応 · 毎注文 +8,000杯", 22_000_000L, 5, "cups", 8_000),
            new CafeUpgrade("terrace", "団体席のロングテーブル", "🍽️",
                    "章末に団体客を呼ぶ · 章ボーナス +260%", 7_600_000L, 5, "chapter", 260),
            new CafeUpgrade("tasting_flight", "飲み比べの樽カウンター", "🥃",
                    "正解後の体験価値を上げる · 正解チップ +420%", 3_800_000L, 5, "tips", 420),
            new CafeUpgrade("daily_roast_log", "二杯目のサイフォン台", "⚗️",
                    "二杯目こそ深く味わう · 復習報酬 +41%", 6_000_000L, 5, "review", 41),

            // Rank 6
            new CafeUpgrade("pos", "POSレジ", "🖥️",
                    "販売データで価格を最適化 · 注文売上 +260%", 93_000_000L, 6, "sales", 260),
            new CafeUpgrade("mobile", "モバイルオーダー端末", "📱",
                    "店外からの注文も受ける · 毎注文 +15,000杯", 200_000_000L, 6, "cups", 15_000),
            new CafeUpgrade("subscription", "豆の定期便", "📦",
                    "章末に定期購入が入る · 章ボーナス +370%", 62_000_000L, 6, "chapter", 370),
            new CafeUpgrade("barista_school", "バリスタ講座の教卓", "🎓",
                    "正解の価値を伝える接客 · 正解チップ +580%", 29_000_000L, 6, "tips", 580),
            new CafeUpgrade("commuter_pass", "リピーター手帳の書見台", "📔",
                    "通うほど厚くなる記録 · 復習報酬 +48%", 50_000_000L, 6, "review", 48),

            // Rank 7
            new CafeUpgrade("second_store", "フランチャイズ記念カップ", "☕",
                    "全店の販売戦略を統一する · 注文売上 +355%", 930_000_000L, 7, "sales", 355),
            new CafeUpgrade("delivery", "デリバリーの受け渡し棚", "🛍️",
                    "広い地域の注文へ対応 · 毎注文 +26,000杯", 2_000_000_000L, 7, "cups", 26_000),
            new CafeUpgrade("factory", "焙煎パッキングライン", "🏭",
                    "章末に全店へ豆を出荷 · 章ボーナス +510%", 620_000_000L, 7, "chapter", 510),
            new CafeUpgrade("vip_counter", "VIPの一人掛けソファ", "💎",
                    "クイズ好きの特別席 · 正解チップ +780%", 290_000_000L, 7, "tips", 780),
            new CafeUpgrade("daily_newsletter", "復習ラウンジのベル", "🛎️",
                    "読み返す客を呼び戻す · 復習報酬 +54%", 510_000_000L, 7, "review", 54),

            // Rank 8
            new CafeUpgrade("flagship_store", "フラッグシップ・ロースター", "🏅",
                    "街の名所になり客単価上昇 · 注文売上 +470%", 9_700_000_000L, 8, "sales", 470),
            new CafeUpgrade("robot_barista", "ロボットバリスタ", "🤖",
                    "大量注文を正確に抽出 · 毎注文 +42,000杯", 21_000_000_000L, 8, "cups", 42_000),
            new CafeUpgrade("catering", "ケータリングのビュッフェ台", "🍽️",
                    "章末に大型注文を獲得 · 章ボーナス +680%", 6_600_000_000L, 8, "chapter", 680),
            new CafeUpgrade("concierge", "コンシェルジュデスク", "🤵",
                    "知識に合わせて一杯を提案 · 正解チップ +1,020%", 3_100_000_000L, 8, "tips", 1_020),
            new CafeUpgrade("habit_app", "記憶のアーカイブ棚", "🗂️",
                    "学びをいつでも取り出せる · 復習報酬 +60%", 5_900_000_000L, 8, "review", 60),

            // Rank 9
            new CafeUpgrade("airport_store", "空港ラウンジの案内板", "✈️",
                    "世界の旅行客へ販売 · 注文売上 +610%", 110_000_000_000L, 9, "sales", 610),
            new CafeUpgrade("smart_kitchen", "スマートキッチン", "🦾",
                    "全工程を自動連携 · 毎注文 +65,000杯", 230_000_000_000L, 9, "cups", 65_000),
            new CafeUpgrade("coffee_festival", "コーヒーフェスの試飲カウンター", "🎆",
                    "章末に街じゅうを集客 · 章ボーナス +890%", 72_000_000_000L, 9, "chapter", 890),
            new CafeUpgrade("members_lounge", "会員制ラウンジのソファ", "🛋️",
                    "正解を語り合う上質な席 · 正解チップ +1,320%", 34_000_000_000L, 9, "tips", 1_320),
            new CafeUpgrade("mentor_club", "記憶を寝かせる大時計", "🕰️",
                    "時間をかけて記憶を寝かせる · 復習報酬 +65%", 76_000_000_000L, 9, "review", 65),

            // Rank 10
            new CafeUpgrade("global_brand", "世界ブランドの地球儀", "🌍",
                    "世界共通の一杯へ · 注文売上 +770%", 1_200_000_000_000L, 10, "sales", 770),
            new CafeUpgrade("coffee_lab", "全自動コーヒーラボ", "🧪",
                    "研究設備で超大量抽出 · 毎注文 +97,500杯", 2_600_000_000_000L, 10, "cups", 97_500),
            new CafeUpgrade("world_expo", "EXPOの観覧車ディスプレイ", "🎡",
                    "章末に世界規模の注文 · 章ボーナス +1,150%", 810_000_000_000L, 10, "chapter", 1_150),
            new CafeUpgrade("founders_club", "創業者クラブのグラスタワー", "🥂",
                    "最高の学びへ最大級の祝福 · 正解チップ +1,700%", 380_000_000_000L, 10, "tips", 1_700),
            new CafeUpgrade("learning_retreat", "復習ライブラリー", "📕",
                    "読み返しを店の看板にする · 復習報酬 +70%", 940_000_000_000L, 10, "review", 70),

            // Rank 11
            new CafeUpgrade("quantum_campaign", "量子ホログラム看板", "🪐",
                    "開発者コミュニティ全体へ届ける · 注文売上 +960%", 13_000_000_000_000L, 11, "sales", 960),
            new CafeUpgrade("orbital_roastery", "軌道ロースタリー", "🛰️",
                    "軌道上の巨大設備で抽出 · 毎注文 +142,500杯", 28_000_000_000_000L, 11, "cups", 142_500),
            new CafeUpgrade("developer_summit", "開発者サミットのステージ", "🧑‍🚀",
                    "章末に世界の学習者が集う · 章ボーナス +1,480%", 8_800_000_000_000L, 11, "chapter", 1_480),
            new CafeUpgrade("knowledge_vault", "知識の宝箱", "💰",
                    "正解の知識を価値ある体験へ · 正解チップ +2,200%", 4_100_000_000_000L, 11, "tips", 2_200),
            new CafeUpgrade("learning_guild", "世界リピーター大全集", "📚",
                    "思い出す文化を世界へ · 復習報酬 +74%", 12_000_000_000_000L, 11, "review", 74),

            // Rank 12
            new CafeUpgrade("java_legacy", "Javaレガシーの黄金カップ像", "🏛️",
                    "積み重ねた学びを永続するブランドへ · 注文売上 +1,180%", 140_000_000_000_000L, 12, "sales", 1_180),
            new CafeUpgrade("planetary_brew", "惑星間ブリューシステム", "🚀",
                    "惑星規模の注文を同時抽出 · 毎注文 +200,000杯", 300_000_000_000_000L, 12, "cups", 200_000),
            new CafeUpgrade("mastery_congress", "マスタリー会議の円卓", "🎓",
                    "全章の学びを祝う大型イベント · 章ボーナス +1,900%", 96_000_000_000_000L, 12, "chapter", 1_900),
            new CafeUpgrade("hall_of_fame_counter", "殿堂の大トロフィー", "🏆",
                    "最高難度の正解を盛大に祝う · 正解チップ +2,800%", 45_000_000_000_000L, 12, "tips", 2_800),
            new CafeUpgrade("lifelong_academy", "長期記憶ロースタリー", "♾️",
                    "忘れない学びを完成させる · 復習報酬 +78%", 140_000_000_000_000L, 12, "review", 78),

            // Rank 13
            new CafeUpgrade("cloud_brand_mesh", "クラウドメッシュ塔", "☁️",
                    "世界中の店舗へリアルタイム展開 · 注文売上 +1,440%", 1_400_000_000_000_000L, 13, "sales", 1_440),
            new CafeUpgrade("hyper_extractor", "ハイパー抽出クラスター", "⚡",
                    "分散ノードで超高速抽出 · 毎注文 +270,000杯", 2_900_000_000_000_000L, 13, "cups", 270_000),
            new CafeUpgrade("galactic_tasting", "銀河テイスティングバー", "🌌",
                    "星系規模の章制覇フェス · 章ボーナス +2,450%", 910_000_000_000_000L, 13, "chapter", 2_450),
            new CafeUpgrade("oracle_salon", "オラクルの水晶玉", "🔮",
                    "閃きの一杯を星々へ届ける · 正解チップ +3,600%", 430_000_000_000_000L, 13, "tips", 3_600),
            new CafeUpgrade("neural_recall_bar", "ニューラル記憶バー", "🧠",
                    "復習の閃きを定着させる · 復習報酬 +81%", 1_500_000_000_000_000L, 13, "review", 81),

            // Rank 14
            new CafeUpgrade("stellar_franchise", "星間フランチャイズの天球儀", "🌟",
                    "銀河標準のコーヒーブランドへ · 注文売上 +1,740%", 11_000_000_000_000_000L, 14, "sales", 1_740),
            new CafeUpgrade("dyson_roaster", "ダイソン球ロースター", "☀️",
                    "恒星エネルギーで一括焙煎 · 毎注文 +350,000杯", 24_000_000_000_000_000L, 14, "cups", 350_000),
            new CafeUpgrade("nebula_carnival", "星雲のカップオルゴール", "🎠",
                    "銀河じゅうから客が集まる祭典 · 章ボーナス +3,150%", 7_700_000_000_000_000L, 14, "chapter", 3_150),
            new CafeUpgrade("celestial_bar", "星天バーカウンター", "🌠",
                    "宇宙一のクイズ接待席 · 正解チップ +4,600%", 3_600_000_000_000_000L, 14, "tips", 4_600),
            new CafeUpgrade("eternal_study_hall", "永遠の復習回廊", "🏛️",
                    "過去すべての学びを輝かせる · 復習報酬 +84%", 13_000_000_000_000_000L, 14, "review", 84),

            // Rank 15
            new CafeUpgrade("chrono_brand", "時空の大砂時計", "⏳",
                    "時代を超えて愛される一杯 · 注文売上 +2,060%", 71_000_000_000_000_000L, 15, "sales", 2_060),
            new CafeUpgrade("singularity_brewer", "特異点ブリュワー", "🌀",
                    "物理限界を超える同時抽出 · 毎注文 +430,000杯", 150_000_000_000_000_000L, 15, "cups", 430_000),
            new CafeUpgrade("multiverse_expo", "マルチバースの門", "🪐",
                    "並行世界から注文が殺到 · 章ボーナス +4,000%", 48_000_000_000_000_000L, 15, "chapter", 4_000),
            new CafeUpgrade("transcendent_counter", "超越の知恵の樹", "🌳",
                    "極まった知識へ至高のチップ · 正解チップ +6,000%", 23_000_000_000_000_000L, 15, "tips", 6_000),
            new CafeUpgrade("akashic_roast", "アカシック記憶の結晶", "🔷",
                    "すべての知識を香りへ刻む · 復習報酬 +86%", 91_000_000_000_000_000L, 15, "review", 86),

            // Rank 16
            new CafeUpgrade("infinite_java_brand", "無限Javaの祭壇", "👑",
                    "宇宙で最も有名なコーヒー伝説 · 注文売上 +2,400%", 270_000_000_000_000_000L, 16, "sales", 2_400),
            new CafeUpgrade("omega_brew_engine", "オメガ抽出エンジン", "🌌",
                    "全宇宙の注文を一瞬で満たす · 毎注文 +512,000杯", 560_000_000_000_000_000L, 16, "cups", 512_000),
            new CafeUpgrade("grand_genesis_fest", "創世の灯火台", "🎇",
                    "すべての章制覇を祝う究極の宴 · 章ボーナス +5,200%", 250_000_000_000_000_000L, 16, "chapter", 5_200),
            new CafeUpgrade("zenith_quiz_throne", "至高の閃き玉座", "👑",
                    "全知の正解へ究極の祝福 · 正解チップ +8,000%", 120_000_000_000_000_000L, 16, "tips", 8_000),
            new CafeUpgrade("immortal_memory_vault", "不滅の記憶ロースタリー", "♾️",
                    "決して忘れない学びの頂点 · 復習報酬 +88%", 340_000_000_000_000_000L, 16, "review", 88));

    /**
     * スペシャルアイテム25種。序盤〜全8編制覇の最後まで空白なく登場し、
     * ラッシュ・VIP客・同時発動ボーナス・各編制覇レリックなど、学習行動と連動して爆発的な面白さを作る。
     */
    static final List<CafeItem> ITEMS = List.of(
            // ── 序盤〜基礎編（すぐ出会えて楽しいコア機構） ──
            new CafeItem("persistence_dripper", "粘りのドリッパー", "💧",
                    "一度失敗した問題を、別の日に失敗なしで解くと獲得コインが×2倍（1問につき1回）",
                    12_000L, 0, 0L, "persistent_clear",
                    List.of(fx("overcome_double", 2))),
            new CafeItem("first_try_tamper", "一発仕上げのタンパー", "🥄",
                    "ヒントなし・1回の提出でクリアした問題の獲得コインが+50%",
                    18_000L, 0, 0L, "chapter_no_hint",
                    List.of(fx("first_try_percent", 50))),
            new CafeItem("golden_bean", "コンボスタンプ帳", "🗒️",
                    "問題を5問クリアするたび、その問題の獲得コインが必ず×5倍！",
                    60_000L, 0, 0L, "same_day_15",
                    List.of(fx("task_combo", 5))),
            new CafeItem("lucky_coin", "ラッキーコイン", "🪙",
                    "問題・章・クイズ報酬で5%の確率で大当たり（獲得コイン×5倍！）",
                    77_777L, 0, 0L, "lucky_coin_draw",
                    List.of(fx("lucky_double", 5), fx("lucky_chance", 5))),
            new CafeItem("attendance_calendar", "思い出しのマドレーヌ", "🍮",
                    "復習で、その日に一度も失敗せず通した問題の獲得コインが×2倍",
                    150_000L, 0, 0L, "streak_7",
                    List.of(fx("review_recall_double", 2))),
            new CafeItem("quiz_crown", "ひらめきメガホン", "📣",
                    "確認クイズに1度目の回答で正解したときのチップが必ず×25倍！",
                    250_000L, 0, 0L, "quiz_streak_20",
                    List.of(fx("quiz_multiplier", 25))),
            new CafeItem("rush_bell", "満席ラッシュベル", "🔥",
                    "3問クリア（または章制覇）ごとに満席ラッシュ発動！次の3問が×2.5倍",
                    350_000L, 0, 0L, "rush_unlock",
                    List.of(fx("rush_multiplier", 250))),
            new CafeItem("review_chain_blend", "復習ブーストブレンド", "☕",
                    "復習に正解するとブースト点灯！次の初回クリア問題の獲得コインが×2倍",
                    800_000L, 0, 0L, "review_10",
                    List.of(fx("review_next_boost", 200))),
            new CafeItem("food_truck", "移動販売トラック", "🚚",
                    "店舗でもらえるコインの倍率が+15%（最低でも+2）",
                    1_200_000L, 0, 0L, "store_5",
                    List.of(fx("store_bonus_percent", 15))),
            new CafeItem("fortune_cat", "祝福のホールケーキ", "🎂",
                    "章を初めて制覇したときの獲得コインが必ず×5倍！",
                    3_000_000L, 0, 0L, "chapter_one_day",
                    List.of(fx("chapter_percent", 500))),

            // ── 中盤〜終盤（同時発動ボーナス・VIP・割引・やり込み） ──
            new CafeItem("fever_bell", "フランチャイズ地図", "🗺️",
                    "新店舗の出店費用がいつでも25%OFF",
                    25_000_000L, 140, 60_000_000L, "",
                    List.of(fx("expansion_discount", 25))),
            new CafeItem("vip_guest_card", "VIP招待状", "🎩",
                    "8回に1回ほど、学習報酬を受け取るときにVIP客が来店！獲得コインが×4倍（いつ来るかはお楽しみ）",
                    210_000_000L, 190, 400_000_000L, "",
                    List.of(fx("vip_guest", 400))),
            new CafeItem("java_relic", "マイスター工具箱", "🧰",
                    "すべての設備の費用がいつでも20%OFF",
                    1_700_000_000L, 240, 2_500_000_000L, "",
                    List.of(fx("equipment_discount", 20))),
            new CafeItem("espresso_synergy", "極上エスプレッソの雫", "⚡",
                    "コンボ・ラッキー・ラッシュ・VIPが2つ以上同時発動すると、さらに×2倍！",
                    32_000_000_000L, 310, 40_000_000_000L, "",
                    List.of(fx("combo_synergy", 2))),
            new CafeItem("golden_lucky_coin", "黄金のラッキーコイン", "👑",
                    "大当たりのたび、20%の確率で連鎖してさらに×3倍！連鎖は何回でも続く（2連鎖で×45倍、3連鎖で×135倍…）",
                    560_000_000_000L, 380, 600_000_000_000L, "",
                    List.of(fx("super_lucky", 3))),
            new CafeItem("quiz_festival_pass", "復習ノート", "📖",
                    "復習で上がるブランド倍率の伸びが×4倍",
                    8_500_000_000_000L, 0, 0L, "review_200",
                    List.of(fx("review_brand_multiplier", 4))),
            new CafeItem("lifelong_trophy", "生涯学習トロフィー", "🏆",
                    "所持しているスペシャルアイテム1個につき、すべての学習報酬が+6%",
                    140_000_000_000_000L, 0, 0L, "flawless_25",
                    List.of(fx("item_count_bonus", 6))),

            // ── 全8編制覇の伝説レリック（どの順番で編を終えても解放！） ──
            new CafeItem("part_java_se", "オブジェクト指向ロースター", "☕",
                    "基礎の極み · すべての学習報酬が+40%（×1.4倍）",
                    1_100_000_000L, 0, 0L, "part:java-se",
                    List.of(fx("part_reward_percent", 40))),
            new CafeItem("part_advanced_java", "ストリーム抽出パイプライン", "🧭",
                    "標準APIの極み · 毎注文の提供杯数が×2倍",
                    250_000_000_000L, 0, 0L, "part:advanced-java",
                    List.of(fx("cups_multiplier", 2))),
            new CafeItem("part_practical_java", "並列スレッド抽出炉", "⚡",
                    "並行処理の極み · ラッキー大当たりの発生率が+7%（合計12%）",
                    2_000_000_000_000L, 0, 0L, "part:practical-java",
                    List.of(fx("lucky_chance_bonus", 7))),
            new CafeItem("part_jakarta_ee", "エンタープライズ総本店の模型", "🏢",
                    "業務設計の極み · 店舗でもらえるコインの倍率が×1.4倍",
                    49_000_000_000_000L, 0, 0L, "part:jakarta-ee",
                    List.of(fx("store_multiplier_percent", 140))),
            new CafeItem("part_professional_java", "3大フレームワーク・ブレンド", "🚀",
                    "FW比較の極み · 「注文売上」の設備の効果が×1.5倍",
                    470_000_000_000_000L, 0, 0L, "part:professional-java",
                    List.of(fx("sales_track_multiplier", 150))),
            new CafeItem("part_production_java", "ゼロダウンタイム管制塔", "🛡️",
                    "本番運用の極み · 満席ラッシュの倍率が×2.5 → ×4.5倍へ進化！",
                    2_700_000_000_000_000L, 0, 0L, "part:production-java",
                    List.of(fx("rush_upgrade_multiplier", 450))),
            new CafeItem("part_sdlc", "グランドアーキテクト設計図", "📋",
                    "開発工程の極み · すべての学習報酬が+60%（×1.6倍）",
                    13_000_000_000_000_000L, 0, 0L, "part:sdlc",
                    List.of(fx("part_reward_percent_2", 60))),
            new CafeItem("part_business_capstone", "Javaマイスターの王冠", "👑",
                    "総合演習制覇の証 · すべての学習報酬が×2倍！",
                    58_000_000_000_000_000L, 0, 0L, "part:business-capstone",
                    List.of(fx("part_reward_percent_3", 100))));

    /** 達成型アイテムの解放条件。画面のカードや未発見図鑑のヒントにそのまま出す。 */
    static final Map<String, String> ACHIEVEMENT_NOTES = Map.ofEntries(
            Map.entry("lucky_coin_draw", "問題または復習問題へ正解するたび3%抽選（30回で必ず解放）"),
            Map.entry("same_day_15", "累計20問クリア、または同じ日に異なる5問を初クリア／復習で正解"),
            Map.entry("streak_7", "3日連続で学習、または復習で異なる15問に正解"),
            Map.entry("quiz_streak_20",
                    "確認クイズの8問へ1度目の回答で連続正解、または復習で異なる8問に連続正解"),
            Map.entry("chapter_no_hint", "1つの章をヒントなしで初制覇、または復習で全問に再正解"),
            Map.entry("chapter_one_day", "1つの章を同じ日に初制覇、または同じ日に全問復習"),
            Map.entry("store_5", "店舗を5店まで広げる"),
            Map.entry("persistent_clear", "一度失敗した問題を、別の日に失敗なしで正解する（異なる3問。クリア済みの問題は復習で）"),
            Map.entry("rush_unlock", "★45に到達する"),
            Map.entry("review_10", "復習で異なる10問に正解する"),
            Map.entry("review_200", "復習で異なる120問に正解する"),
            Map.entry("flawless_25",
                    "ヒントなし・1回の提出で20問連続クリア、または復習で異なる20問に連続正解"),
            Map.entry("part:java-se", "「Java基礎編」を全章制覇する"),
            Map.entry("part:advanced-java", "「Java実践・開発基盤編」を全章制覇する"),
            Map.entry("part:practical-java", "「JVM・並行処理・性能編」を全章制覇する"),
            Map.entry("part:jakarta-ee", "「Web・Jakarta EE編」を全章制覇する"),
            Map.entry("part:professional-java", "「業務フレームワーク編」を全章制覇する"),
            Map.entry("part:production-java", "「本番運用・セキュリティ編」を全章制覇する"),
            Map.entry("part:sdlc", "「システム開発ライフサイクル編」を全章制覇する"),
            Map.entry("part:business-capstone", "「業務アプリ総合演習編」を全章制覇する"));

    /**
     * アプリ画面を表示している間だけ動く自動営業設備（全16段）。
     * 最上位でも学習1回分の5%/分・上限5問分という「学習が主役」の原則を維持する。
     */
    static final List<CafeAutomation> AUTOMATION = List.of(
            new CafeAutomation("warming_pot", "保温ポット", "🫖",
                    "作り置きを少しずつ販売 · 学習1回分の0.5%/分", 16_000L, 1, 50),
            new CafeAutomation("self_service", "セルフサービス台", "🥤",
                    "会計を待たずに販売 · 学習1回分の0.8%/分", 90_000L, 2, 80),
            new CafeAutomation("order_kiosk", "注文キオスク", "🖥️",
                    "注文と決済を自動化 · 学習1回分の1.1%/分", 550_000L, 3, 110),
            new CafeAutomation("auto_brew_line", "自動抽出ライン", "⚙️",
                    "抽出工程を自動連携 · 学習1回分の1.4%/分", 3_800_000L, 4, 140),
            new CafeAutomation("unmanned_cafe", "自動会計レジ", "💳",
                    "提供後の会計まで自動化 · 学習1回分の1.7%/分", 28_000_000L, 5, 170),
            new CafeAutomation("serving_robot", "配膳ロボット", "🤖",
                    "客席への提供も自動化 · 学習1回分の2.0%/分", 250_000_000L, 6, 200),
            new CafeAutomation("demand_ai", "AI需要予測モニター", "📈",
                    "来店予測で作り置きを最適化 · 学習1回分の2.3%/分", 2_400_000_000L, 7, 230),
            new CafeAutomation("smart_store_control", "スマート店舗の管制デスク", "🛰️",
                    "全設備を一括制御 · 学習1回分の2.6%/分", 26_000_000_000L, 8, 260),
            new CafeAutomation("round_clock_cafe", "24時間コーヒー自販機", "🌙",
                    "表示中の店舗運営を完全無人化 · 学習1回分の2.9%/分", 280_000_000_000L, 9, 290),
            new CafeAutomation("autonomous_cafe", "自律カフェブース", "🦾",
                    "注文から提供まで自律運転 · 学習1回分の3.2%/分", 3_100_000_000_000L, 10, 320),
            new CafeAutomation("learning_grid", "学習グリッドの管制盤", "🌐",
                    "世界の店舗を共同制御 · 学習1回分の3.5%/分", 35_000_000_000_000L, 11, 350),
            new CafeAutomation("mastery_ai", "マスタリーAIの頭脳", "🧠",
                    "全店舗の注文を最適化 · 学習1回分の3.8%/分", 370_000_000_000_000L, 12, 380),
            new CafeAutomation("cloud_ops_core", "クラウド自律管制コア", "☁️",
                    "複数リージョンを自動運用 · 学習1回分の4.1%/分", 3_500_000_000_000_000L, 13, 410),
            new CafeAutomation("orbital_dispatch", "軌道配送ドローンの充電ドック", "🛰️",
                    "星間オーダーを即時配車 · 学習1回分の4.4%/分", 29_000_000_000_000_000L, 14, 440),
            new CafeAutomation("quantum_autopilot", "量子オートパイロット", "🌀",
                    "需要を先読みして瞬時提供 · 学習1回分の4.7%/分", 180_000_000_000_000_000L, 15, 470),
            new CafeAutomation("eternal_mastery_ai", "永遠のマスタリーAI", "🌌",
                    "宇宙規模の全店舗を完全自律運営 · 学習1回分の5%/分", 960_000_000_000_000_000L, 16, 500));

    /** 飾りを置ける場所。inside なら店内。 */
    record DecorSlot(String name, boolean inside) {
    }

    /** 飾りを置ける場所。1か所に1つだけ置ける。 */
    static final Map<String, DecorSlot> DECOR_SLOTS = new LinkedHashMap<>();
    static {
        DECOR_SLOTS.put("wall", new DecorSlot("壁", true));
        DECOR_SLOTS.put("rug", new DecorSlot("足もと", true));
        DECOR_SLOTS.put("floor", new DecorSlot("フロア", true));
        DECOR_SLOTS.put("sign", new DecorSlot("看板", false));
        DECOR_SLOTS.put("seat", new DecorSlot("くつろぎ", false));
        DECOR_SLOTS.put("yard", new DecorSlot("庭", false));
    }

    /** 見た目を選べる場所。店の建物と、店内に立つ設備の6か所（5系統と自動営業）。 */
    static final String SHOP_LOOK = "shop";
    static final String AUTO_LOOK = "auto";
    static final List<String> LOOK_SLOTS =
            List.of(SHOP_LOOK, "sales", "cups", "chapter", "tips", "review", AUTO_LOOK);

    /** 飾り1つで上がる居心地（%）。入るコインすべてに、持っている数だけ足して掛かる。 */
    static final int COMFORT_PERCENT_PER_DECOR = 2;

    /**
     * 店の飾り。1つ持つごとに店の「居心地」が上がり、入るコインが少し増える。
     *
     * <p>効くのは持っている数だけで、どれも同じ効き目にする。品ごとに差を付けたり、置いてある物だけに
     * 効かせたりすると「強い飾り」を選ぶことになり、好みで選べなくなるため。
     * 値段は、設備の合間に1つずつ手が届くよう序盤から終盤まで散らしてある。</p>
     *
     * <p>同じ場所の品は安い順に並べる。1つ買うごとに次の1つの正体が見えるため、この並びがそのまま順番になる。</p>
     *
     * <p>id は絵の名前（tools/cafe-art/decor.py の ITEMS）と同じにする。</p>
     */
    static final List<CafeDecor> DECOR = List.of(
            new CafeDecor("painting", "夕暮れの港の絵", "🖼️", "眺めていると、旅に出たくなります。", 30_000L, "wall"),
            new CafeDecor("cuckoo", "からくり時計", "🕰️", "毎正時に、小鳥が顔を出します。", 510_000_000L, "wall"),
            new CafeDecor("stainedglass", "カップのステンドグラス", "🪟", "差しこむ光まで、コーヒー色に。", 67_000_000_000_000L, "wall"),
            new CafeDecor("striperug", "しましまの敷物", "🧶", "足もとから明るい気分に。", 4_500L, "rug"),
            new CafeDecor("persian", "手織りの絨毯", "🟥", "何年もかけて織り上げた一枚。", 2_900_000_000L, "rug"),
            new CafeDecor("starrug", "星空の敷物", "🌙", "夜空の上を歩いているみたい。", 22_000_000_000_000_000L, "rug"),
            new CafeDecor("gramophone", "ラッパの蓄音機", "📯", "少しかすれた音が、店になじみます。", 120_000L, "floor"),
            new CafeDecor("aquarium", "熱帯魚の水そう", "🐠", "待ち時間も、あっという間。", 320_000_000_000L, "floor"),
            new CafeDecor("grandpiano", "グランドピアノ", "🎹", "週末は、生演奏の夜。", 1.0e19, "floor"),
            new CafeDecor("boardsign", "黒板の立て看板", "🪧", "今日のおすすめを手書きで。", 8_000L, "sign"),
            new CafeDecor("cupsign", "カップの看板", "☕", "遠くからでも見つかる大きなカップ。", 700_000L, "sign"),
            new CafeDecor("neonsign", "ネオンの看板", "💡", "暗くなるほどよく光ります。", 26_000_000_000L, "sign"),
            new CafeDecor("woodbench", "木のベンチ", "🪑", "焼き上がりを待つ人の特等席。", 3_000L, "seat"),
            new CafeDecor("terrace", "パラソルのテラス席", "⛱️", "晴れた日は外で一杯。", 8_000_000L, "seat"),
            new CafeDecor("swing", "ブランコのベンチ", "🎠", "ゆらゆら揺れて、つい長居。", 5_400_000_000_000L, "seat"),
            new CafeDecor("flowerbed", "れんがの花壇", "🌷", "季節の花でお出迎え。", 14_000L, "yard"),
            new CafeDecor("doghouse", "看板犬の小屋", "🐕", "おすわりして、お客さんを待っています。", 87_000_000L, "yard"),
            new CafeDecor("fountain", "小さな噴水", "⛲", "水音の聞こえる店先に。", 820_000_000_000_000L, "yard"));

    /** 隠しレシピの効果の種類。cash はすべてのコイン、ほかは運（%の足し算）。 */
    static final String RECIPE_CASH = "cash";
    static final String RECIPE_LUCKY = "lucky";
    static final String RECIPE_VIP = "vip";
    static final String RECIPE_CHAIN = "chain";

    /**
     * 店の隠しレシピ。決まった品がそろうと効果が付き、レシピどうしは掛け算になる。
     *
     * <p>材料は {@code 種類:id}（gear=設備・auto=自動営業・decor=飾り・item=アイテム）。見るのは持っているかどうかだけ。
     * 効果は<b>どの報酬にも同じだけ</b>掛ける。「章だけ」「クイズだけ」に効かせると、そろえてから章やクイズを
     * 終えるほうが得になり、学習の順番をカフェに合わせることになるため。</p>
     *
     * <p>材料の値段をそろえ、序盤から最後まで順に見つかるように並べる。飾りを使うレシピは効果を小さくしてある。
     * 大きくすると、好みで選ぶはずの飾りが必須になる（{@code tools/simulate-cafe.sh} が差を見ている）。</p>
     */
    record CafeRecipe(String id, String name, String emoji, List<String> parts, String effectType, int value) {
    }

    static final List<CafeRecipe> RECIPES = List.of(
            new CafeRecipe("warm_welcome", "足もとのおもてなし", "🧶",
                    List.of("decor:striperug", "gear:welcome_mat"), RECIPE_CASH, 3),
            new CafeRecipe("handwritten", "手書きの店", "🪧",
                    List.of("decor:boardsign", "gear:signboard"), RECIPE_CASH, 3),
            new CafeRecipe("study_room", "放課後の自習室", "📚",
                    List.of("gear:window_seat", "gear:study_table"), RECIPE_CASH, 5),
            new CafeRecipe("herb_garden", "花とハーブの庭", "🌿",
                    List.of("decor:flowerbed", "gear:loyalty_board"), RECIPE_CASH, 3),
            new CafeRecipe("sweets_time", "お菓子の時間", "🧁",
                    List.of("gear:cookie_plate", "gear:showcase", "gear:dessert_pairing"), RECIPE_CASH, 8),
            new CafeRecipe("jazz_cafe", "週末のジャズ喫茶", "🎷",
                    List.of("decor:gramophone", "gear:weekend_event"), RECIPE_CASH, 4),
            new CafeRecipe("endless_refill", "おかわり自由の大宴会", "🫖",
                    List.of("gear:morning_playlist", "gear:terrace"), RECIPE_CASH, 6),
            new CafeRecipe("harbor_roastery", "港町の焙煎所", "⚓",
                    List.of("decor:painting", "gear:roaster"), RECIPE_CASH, 3),
            new CafeRecipe("dog_delivery", "看板犬のお届け便", "🐕",
                    List.of("decor:doghouse", "gear:subscription"), RECIPE_CASH, 3),
            new CafeRecipe("no_waiting", "行列のできない人気店", "📱",
                    List.of("auto:order_kiosk", "gear:mobile"), RECIPE_CASH, 8),
            new CafeRecipe("vip_room", "秘密のVIPルーム", "💎",
                    List.of("gear:vip_counter", "item:vip_guest_card"), RECIPE_VIP, 5),
            new CafeRecipe("robot_team", "ロボットだけの厨房", "🤖",
                    List.of("auto:serving_robot", "gear:robot_barista", "gear:smart_kitchen"), RECIPE_CASH, 15),
            new CafeRecipe("sleepless", "眠らない街角", "🌃",
                    List.of("auto:self_service", "auto:round_clock_cafe"), RECIPE_LUCKY, 3),
            new CafeRecipe("sky_aquarium", "空の上の水族館", "🐠",
                    List.of("decor:aquarium", "gear:airport_store"), RECIPE_CASH, 3),
            new CafeRecipe("world_map", "世界地図を広げる店", "🗺️",
                    List.of("item:fever_bell", "gear:global_brand"), RECIPE_CASH, 10),
            new CafeRecipe("festival", "観覧車のお祭り広場", "🎡",
                    List.of("gear:coffee_festival", "gear:world_expo"), RECIPE_CASH, 10),
            new CafeRecipe("memory_library", "記憶の図書館", "🗝️",
                    List.of("gear:habit_app", "gear:learning_retreat", "gear:learning_guild"), RECIPE_CASH, 15),
            new CafeRecipe("light_hall", "光さす殿堂", "🏆",
                    List.of("decor:stainedglass", "gear:hall_of_fame_counter"), RECIPE_CASH, 3),
            new CafeRecipe("fortune_telling", "水晶玉のお告げ", "🔮",
                    List.of("item:golden_lucky_coin", "gear:oracle_salon"), RECIPE_CHAIN, 5),
            new CafeRecipe("star_crossing", "星を渡る店", "🌠",
                    List.of("decor:starrug", "gear:stellar_franchise"), RECIPE_CASH, 3),
            new CafeRecipe("launch_site", "コーヒー宇宙局", "🚀",
                    List.of("gear:quantum_campaign", "gear:planetary_brew", "auto:orbital_dispatch"), RECIPE_CASH, 20),
            new CafeRecipe("last_concert", "世界でいちばん小さな演奏会", "🎼",
                    List.of("decor:gramophone", "decor:grandpiano", "gear:nebula_carnival"), RECIPE_CASH, 8),
            new CafeRecipe("first_and_last", "はじめの一杯、永遠の一杯", "♾️",
                    List.of("gear:welcome_mat", "gear:infinite_java_brand"), RECIPE_CASH, 30));

    static final Map<String, CafeUpgrade> UPGRADE_BY_ID = UPGRADES.stream()
            .collect(java.util.stream.Collectors.toUnmodifiableMap(CafeUpgrade::id, each -> each));
    static final Map<String, CafeAutomation> AUTOMATION_BY_ID = AUTOMATION.stream()
            .collect(java.util.stream.Collectors.toUnmodifiableMap(CafeAutomation::id, each -> each));

    /** レシピの材料の名前。無い id なら止める（書き間違いに気づくため）。 */
    static String recipePartName(String part) {
        String id = part.substring(part.indexOf(':') + 1);
        return switch (part.substring(0, part.indexOf(':'))) {
            case "gear" -> UPGRADE_BY_ID.get(id).name();
            case "auto" -> AUTOMATION_BY_ID.get(id).name();
            case "decor" -> DECOR.stream().filter(each -> each.id().equals(id)).findFirst().orElseThrow().name();
            case "item" -> ITEMS.stream().filter(each -> each.id().equals(id)).findFirst().orElseThrow().name();
            default -> throw new IllegalStateException("レシピの材料の種類が不正です: " + part);
        };
    }

    /** 手がかりに出す、材料の種類の名前。 */
    static String recipePartKind(String part) {
        return switch (part.substring(0, part.indexOf(':'))) {
            case "gear", "auto" -> "設備";
            case "decor" -> "飾り";
            default -> "アイテム";
        };
    }

    static CafeDecor decorOf(String id) {
        for (CafeDecor decor : DECOR) {
            if (decor.id().equals(id)) {
                return decor;
            }
        }
        return null;
    }

    /** その系統の指定ランクの設備。無ければ null。 */
    static CafeUpgrade upgradeAt(String effectType, int tier) {
        for (CafeUpgrade upgrade : UPGRADES) {
            if (upgrade.effectType().equals(effectType) && upgrade.tier() == tier) {
                return upgrade;
            }
        }
        return null;
    }

    /** 指定ランクの自動営業設備。無ければ null。 */
    static CafeAutomation automationAt(int tier) {
        for (CafeAutomation automation : AUTOMATION) {
            if (automation.tier() == tier) {
                return automation;
            }
        }
        return null;
    }

    /** ★の数に見合う店のレベル。最初のレベルは★0から。 */
    static CafeLevel levelFor(int stars) {
        CafeLevel current = LEVELS.get(0);
        for (CafeLevel level : LEVELS) {
            if (stars >= level.threshold()) {
                current = level;
            }
        }
        return current;
    }

    /** 全5系統の最低ランクに対応する覚醒段。まだ未覚醒なら null。 */
    static SynergyTier synergyForMinRank(int minRank) {
        SynergyTier current = null;
        for (SynergyTier tier : SYNERGY_TIERS) {
            if (minRank >= tier.minRank()) {
                current = tier;
            }
        }
        return current;
    }

    /** 次に狙える覚醒段。すでに最上位なら null。 */
    static SynergyTier nextSynergyForMinRank(int minRank) {
        for (SynergyTier tier : SYNERGY_TIERS) {
            if (tier.minRank() > minRank) {
                return tier;
            }
        }
        return null;
    }

    static boolean isKnownUpgrade(String id) {
        return UPGRADES.stream().anyMatch(u -> u.id().equals(id));
    }

    static boolean isKnownItem(String id) {
        return ITEMS.stream().anyMatch(item -> item.id().equals(id));
    }

    static boolean isKnownAutomation(String id) {
        return AUTOMATION.stream().anyMatch(item -> item.id().equals(id));
    }
}
