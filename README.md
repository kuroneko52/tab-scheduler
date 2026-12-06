# tab-scheduler

Edge と Firefox で動作する、一定時間経過後にタブを自動で閉じる Manifest V3 ブラウザー拡張機能です。

## 機能

- タブを開いてから指定した時間が経過するとタブを自動で閉じる
- 日・時間・分の組み合わせで設定可能（例：5分、3日）
- 一時的な例外と恒久的な例外を登録可能
- 一時的な例外はブラウザー終了時または手動解除で削除
- 恒久的な例外はブラウザー再起動後も保持

## Edge への読み込み

Edge はルートの `manifest.json`（Manifest V3、バックグラウンド service worker）を使用します。

1. `edge://extensions/` を開く
2. 「開発者モード」を有効にする
3. 「展開して読み込み」を選択し、このリポジトリのフォルダを指定する

## Firefox への読み込み

Firefox では `manifest.firefox.json`（Manifest V3、background scripts）を `manifest.json` として読み込む必要があります。ローカルで試す場合は、Firefox 用コピーのフォルダーを作成し、その中に `manifest.firefox.json` を `manifest.json` という名前で配置してください。

1. `about:debugging#/runtime/this-firefox` を開く
2. 「一時的なアドオンを読み込む」を選択する
3. Firefox 用コピー内の `manifest.json` を指定する

## 動作メモ

- タブを開いた時刻から経過時間を計算します
- URL を例外キーとして登録します
- アラームによるチェックのため、設定時間を過ぎてから実際に閉じるまで最大約1分の遅れが発生する場合があります
