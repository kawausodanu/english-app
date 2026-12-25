# Visual English

Visual English は、英単語や短い英語表現を日本語で調べる個人用PWAです。代表的な意味・品詞・ニュアンス、最大6枚の関連画像、3つの例文と日本語訳、最大4件の関連表現を1画面で確認できます。英単語と例文は端末の英語音声で読み上げられます。

初回画面には同梱の `clutter` のサンプルを表示します。検索ボタンまたはEnterキーで検索すると、意味と画像が届いた方から表示されます。ローカルのモックモードでは `clutter` を検索できます。

## ソフトウェア構成

| 部分 | 技術と役割 |
| --- | --- |
| 画面 | HTML、CSS、標準JavaScript。検索、結果表示、Web Speech APIによる読み上げ |
| 配信とAPI | TypeScript、Cloudflare Workers、Static Assets。画面とAPIを同じオリジンで配信 |
| 辞書 | OpenAI Responses APIのStructured Outputs。既定モデルは `gpt-6-luna` |
| 画像 | Brave Search APIのImage Search。入力を前後の空白だけ除いて送信し、スペル補正を無効、SafeSearchを `strict` に設定 |
| アクセス制御 | Cloudflare Access。Workerは `jose` でAccessトークンの署名、発行元、対象、有効期限を確認 |
| PWA | Manifest、ホーム画面用アイコン、Service Workerによるアプリ本体のオフライン表示 |
| 開発・管理 | Windows、VS Code、Node.js、Wrangler、GitHub。テストはNode.jsとPlaywright |

`GET /api/definition?word=clutter` は見出し、意味、例文、関連表現を返します。`GET /api/images?word=clutter` はサムネイルURLと各画像の出典ページURLを返します。ブラウザが両方を並列に取得し、それぞれの成功・失敗を表示します。Workerの検索レスポンスには `Cache-Control: no-store` を付けています。

アプリの公開先にはCloudflare Workersを使用します。GitHubはソース管理と任意のWorkers Builds連携に使います。GitHub Pagesは静的サイトを配信するサービスで、TypeScriptのWorker APIはCloudflare側で実行されます。[Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/) · [GitHub Pagesの概要](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

## ディレクトリ構成

```text
english-app/
├── public/
│   ├── index.html、style.css、app.js、speech.js
│   ├── manifest.webmanifest、sw.js、_headers
│   ├── demo/        同梱のclutterデータと生成サンプル画像
│   ├── fonts/       Instrument SerifとOFLライセンス
│   └── icons/       PWAとApple Touch Icon
├── src/
│   ├── worker.ts    静的配信とAPIのルーティング
│   ├── access.ts    Cloudflare Accessトークンの検証
│   ├── openai.ts    辞書のJSON Schemaと応答検証
│   ├── brave.ts     画像検索と応答の整形
│   ├── http.ts      外部API通信とエラー処理
│   └── types.ts     API、環境変数、応答の型
├── tests/           Workerとブラウザのテスト
├── wrangler.jsonc
├── package.json、package-lock.json、tsconfig.json
└── .dev.vars.example、.gitignore
```

## Windowsでの準備とローカル起動

1. Git、VS Code、Node.js 24 LTSをインストールします。Node.jsの最低要件は22.19です。[Node.js公式ダウンロード](https://nodejs.org/en/download)
2. リポジトリをクローンし、実装を含むブランチをVS Codeで開きます。統合ターミナルのPowerShellで、リポジトリのルートから以下を実行します。

   ```powershell
   npm ci
   npm run dev:mock
   ```

3. ブラウザで [http://localhost:8787/](http://localhost:8787/) を開き、`clutter` を検索します。モックは同梱データを返します。米国英語・英国英語のボタンまたは例文のスピーカーを押すと、選択した速度で再生します。例文には直近に選んだ発音の地域が適用され、初期値は米国英語です。

### OpenAIとBraveのAPIキー

1. OpenAI APIのプロジェクトで課金を有効にし、プロジェクト用のAPIキーを作成します。キーは `OPENAI_API_KEY` として使用します。[OpenAI API keys](https://platform.openai.com/api-keys) · [キーの取得・管理](https://help.openai.com/en/articles/4936850-where-do-i-find-my-openai-api-key)
2. Brave Search APIダッシュボードでアカウントを作成し、画像検索を利用できる **Search** プランを有効にします。**API Keys** → **Add API Key** で画像検索へのアクセスを持つキーを作成し、`BRAVE_SEARCH_API_KEY` として使用します。[Brave Search APIのクイックスタート](https://api-dashboard.search.brave.com/documentation/quickstart) · [Image Search](https://api-dashboard.search.brave.com/documentation/services/image-search)
3. ローカルで実APIを使う場合は以下を実行し、`.dev.vars` に2つの値を設定します。ファイルはGitの管理対象外です。起動前に保存し、変更した場合はWorkerを再起動します。

   ```powershell
   Copy-Item .dev.vars.example .dev.vars
   npm run dev
   ```

`npm run dev` は実APIを使用するループバック専用の開発サーバーです。OSの設定で `localhost` がIPv6だけに解決される場合は [http://127.0.0.1:8787/](http://127.0.0.1:8787/) を開きます。モデルは `wrangler.jsonc` の `vars.OPENAI_MODEL` で変更でき、ローカルでは `.dev.vars` から上書きできます。変更先はResponses APIとJSON SchemaによるStructured Outputsに対応したモデルを指定します。[モデルの仕様](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [WranglerのローカルSecrets](https://developers.cloudflare.com/workers/configuration/secrets/#local-development-with-secrets)

## テストとビルド

```powershell
npm test
npx playwright install chromium
npm run test:browser
npm run build
```

- `npm test` は外部APIのモックで、入力検証、JSONの検証、Brave検索パラメーター、Accessトークンの検証を確認します。
- `npm run test:browser` はモックWorkerを起動し、空欄、読み込み中表示、部分失敗、連続検索、リンク、読み上げの呼び出し、iPhone相当の幅、Manifest、Service Workerを確認します。読み上げのテストはブラウザの音声APIをスタブに置き換えます。
- `npm run build` はTypeScriptの型チェックとWranglerのdry-runを実行します。ビルド出力は `.wrangler/build/` に生成されます。

## Cloudflare WorkersへのデプロイとAccess設定

### 1. URLを閉じた状態でWorkerを用意する

`wrangler.jsonc` は `workers_dev: false` と `preview_urls: false` が初期値です。公開ルートやCustom Domainを追加する前に、同一Cloudflareアカウントで次を実行します。Workers Buildsの自動デプロイを後から使う場合も、最初にこの手順で同名のWorkerを用意します。

```powershell
npm ci
npm run build
npx wrangler login
npm run deploy
```

Worker名の既定値は `visual-english` です。同名の別アプリを既に運用している場合は、初回デプロイ前に `wrangler.jsonc` の `name` を変更してください。[Wranglerコマンド](https://developers.cloudflare.com/workers/wrangler/commands/general/) · [workers.devの設定](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [Version URLsの設定](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)

### 2. Worker全体にCloudflare Accessを適用する

1. Cloudflareダッシュボードで **Zero Trust** を有効にします。メールでコードを受け取る場合は **Integrations → Identity providers** で **One-time PIN** を追加します。[Zero Trustの初期設定](https://developers.cloudflare.com/cloudflare-one/setup/) · [One-time PINの設定](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
2. **Zero Trust → Access controls → Policies** で **Allow** ポリシーを作り、**Include → Emails** に許可するメールアドレスだけを指定します。**Everyone** や **Bypass** は使わない設定にします。[Accessポリシー](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/policy-management/)
3. **Workers & Pages → 対象Worker → Access → Protect this Worker behind Access** で **All traffic** を選び、先ほどのポリシーを適用します。この設定で、Workerに届く本番、Custom Domain、プレビューの全パスを保護します。対象には `/api/definition`、`/api/images`、ManifestとService Workerも含まれます。[WorkersのCloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#protect-one-worker)
4. **Zero Trust → Access controls → Applications** で作成されたAccessアプリを開き、**Application Audience (AUD)** を確認します。Workerの **Settings → Variables and Secrets** に、次の2つをテキスト変数として追加します。`keep_vars` により、ダッシュボードで設定した変数はWranglerからの再デプロイ時にも引き継ぎます。[Access JWTの検証とAUD](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) · [Wranglerの変数管理](https://developers.cloudflare.com/workers/wrangler/configuration/#source-of-truth)

   | 変数 | 値 |
   | --- | --- |
   | `CF_ACCESS_TEAM_DOMAIN` | チームドメインのオリジン。例 `https://my-team.cloudflareaccess.com` |
   | `CF_ACCESS_AUDIENCE` | このWorkerを保護するAccessアプリのAUD |

### 3. 本番URLを有効にしてからSecretsを設定する

1. `workers.dev` を利用する場合は、アカウントのサブドメインを設定し、`wrangler.jsonc` の `workers_dev` を `true` にして `npm run deploy` を実行します。独自ドメインを使う場合は `workers_dev: false` のまま、Workerの **Settings → Domains & Routes** でCloudflare管理下の **Custom Domain** を追加します。どちらの場合も初期運用では `preview_urls: false` を維持します。[workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
2. 未ログインのプライベートウインドウで本番URLと両方の `/api/…?word=clutter` を直接開き、Accessのログイン要求または拒否を確認します。許可したアカウントでログインすると画面が表示され、キー登録前のAPIは未設定を示すHTTP 503を返します。
3. この確認が済んでから、以下のコマンドに各キーを入力します。**Settings → Variables and Secrets** から **Secret** として登録する方法もあります。これらはWorkerのランタイム用です。GitHubやWorkers Buildsのビルド変数への登録は不要です。[Cloudflare WorkersのSecrets](https://developers.cloudflare.com/workers/configuration/secrets/)

   ```powershell
   npx wrangler secret put OPENAI_API_KEY
   npx wrangler secret put BRAVE_SEARCH_API_KEY
   ```

4. 本番URLで `clutter` を検索して、OpenAIの例文、Brave Searchの画像、出典リンクを確認します。別のブラウザセッションで、画面と両APIが引き続き未認証アクセスを拒否することも確認します。

### プレビューのアクセス制御

初期設定では、バージョンごとの **Version URLs** は `preview_urls: false` で無効です。また、Workers Buildsの **Enable Preview Builds** をオフにして、ブランチごとの **Previews** の作成も止めます。この2つは別の設定です。

将来プレビューを有効にする場合は、先に **All traffic** のAccess保護を確認し、プレビューの固定URLとデプロイごとのURLの双方で、未認証の画面・静的ファイル・両APIへのアクセスが拒否されることを確認します。ブランチのPreviewsでは本番のランタイム変数やSecretsが自動継承されないため、プレビュー用に同じAccessアプリのチームドメインとAUDを設定します。プレビューには本番APIキーを登録せず、別途必要になった場合はアクセス制限を確認したうえで専用キーを設定します。[Workers Previews](https://developers.cloudflare.com/workers/previews/#access-control) · [Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/) · [ブランチのビルド設定](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/)

## GitHubとCloudflareの連携

Access設定と手動での動作確認が終わったら、Cloudflareの **Workers & Pages → 対象Worker → Settings → Build** からGitHubリポジトリを接続します。GitHubで **Cloudflare Workers & Pages** アプリを認可し、対象リポジトリだけを選択します。次を設定します。

| 設定 | 値 |
| --- | --- |
| Production branch | `main`。実装を取り込むブランチ |
| Root directory | リポジトリのルート |
| Build command | `npm run build` |
| Deploy command | `npm run deploy` |
| Enable Preview Builds | 初期運用ではオフ |

以降、`main` へのpushでデプロイが行われます。Worker名とNode.jsのバージョン要件を満たすように設定し、APIキーはWorkerのランタイムSecretsで管理します。[GitHub連携](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/) · [Workers Buildsの設定](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)

## iPhoneのホーム画面に追加する

1. iPhoneのSafariでCloudflare WorkersのHTTPS URLを開き、Cloudflare Accessにログインします。
2. Safariの共有メニューから **ホーム画面に追加** を選択します。
3. **Webアプリとして開く** が表示される場合はオンにし、**追加** を押します。
4. ホーム画面の **Visual English** から起動します。初回起動やセッション期限切れのときは、Accessに再ログインします。[AppleのiPhoneユーザガイド](https://support.apple.com/ja-jp/guide/iphone/iphea86e5236/ios)

## 想定される運用コスト

| サービス | 個人利用の目安 |
| --- | --- |
| Cloudflare Workers | 無料プランはWorkerリクエスト1日10万件まで。Access検証のため静的ファイルの配信にもWorkerを実行します。[Workers料金](https://developers.cloudflare.com/workers/platform/pricing/) |
| Cloudflare Access | 個人利用ではZero Trustの無料プランが候補です。独自ドメインの取得費は別途かかります。[Zero Trust料金](https://www.cloudflare.com/plans/zero-trust-services/) |
| OpenAI | `gpt-6-luna` の標準短文単価は入力100万トークンあたり$0.10、出力100万トークンあたり$0.50。1検索を入力600・出力700トークンと仮定すると、1,000検索で約$0.41です。[モデルと単価](https://developers.openai.com/api/docs/models/gpt-6-luna) |
| Brave | Searchプランは1,000リクエストあたり$5、毎月$5のクレジットがあります。アカウントの契約条件と最新価格をご確認ください。[Brave Search API料金](https://api-dashboard.search.brave.com/documentation/pricing) |
| 読み上げ | Web Speech APIで端末の音声を利用します。このアプリから従量課金の音声APIを呼び出すことはありません。 |

検索1回につき、辞書と画像の各APIを原則1回ずつ呼びます。実際の費用は、トークン数、リクエスト数、契約内容で変わります。

## 既知の制限事項

- 検索にはインターネット接続が必要です。Service Workerの保存対象は画面のHTML、JavaScript、CSS、フォント、Manifest、アイコンです。検索レスポンスと関連画像は保存対象外です。静的ファイルの更新時は `public/sw.js` のキャッシュ名のバージョンを更新してください。
- AIによる意味・例文には誤りがあり得ます。画像は検索語の多義性や出典サイトの状態により、内容や読み込み可否が変わります。
- 利用できる英語の音声はブラウザと端末の音声設定に依存します。指定の地域の音声が見つからない場合は、ブラウザに音声選択を任せます。
- ローカルのテストはモックで実施できます。実際のAPI応答、Cloudflare Access経由の認証、iPhoneでの音声とホーム画面追加は、各サービスの設定後に実機で確認してください。
