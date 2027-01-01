# 選曲ルーレット (Jazz Song Selection Roulette)

Google スプレッドシート版「選曲ルーレット」を、**サーバーサイド不要（HTML / CSS / JS のみ）**で GitHub Pages 上に公開できるように移植したウェブアプリです。

## 主な機能
- **全 3,797 曲・12 曲集**（黒本 / 黒本２ / 青本 / The Real Book 1〜5 / The New Real Book 1〜3 / ジャズスタンダード名曲557）をブラウザ上で高速フィルタリング＆重複なしランダム抽選
- **スプレッドシート版の絞り込み条件を完全再現**：
  - ① Song Book（複数選択可＋曲集検索リンク）
  - ② Composer（最大3名・オートコンプリート＋Wikipediaリンク）
  - ③ 年代（スタイル変遷プリセットからの自動入力＋Year範囲指定）
  - ④ 映画／舞台
  - ⑤ Jazz Standards Ranking（順位以内）
  - ⑥ タイトル文字列（曲名・邦題の部分一致）
  - 🎲 Option: Rhythm Feel（ランダム抽選＋個別引き直し）
- **楽譜検索（Google画像検索）・動画検索（YouTube）**・1曲だけ引き直し機能
- **🤝 遠隔地リアルタイム同期（WebRTC P2P）**：
  - 「同期ルーム作成」で発行された URL を共有するだけで、サーバーなしで同じ画面をリアルタイム同期（途中参加にも最新結果を自動同期）
- **📋 結果URLコピー & テキストコピー**：
  - P2P が使えない環境でも、結果 URL やテキストを共有して同じ候補曲を確認可能

## GitHub Pages への公開手順
1. このフォルダの中身を GitHub リポジトリに push します（ビルド不要）。
2. GitHub リポジトリの **Settings → Pages** を開きます。
3. **Source** で `Deploy from a branch`、Branch に `main`（`/ (root)`）を選択して保存します。
4. 数十秒後に発行される `https://<ユーザー名>.github.io/<リポジトリ名>/` を開けばそのまま利用できます。

## ローカルでの動作確認
ES Modules と `fetch('./data/dataset.json')` を使用しているため、ローカルで確認する際は簡易 HTTP サーバー経由で開いてください：

```bash
npx serve .
# または
python -m http.server 8000
```

