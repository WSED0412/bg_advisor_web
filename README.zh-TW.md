**[English](README.md)** | 繁體中文

# 英雄戰場復盤 Battleground Advisor（網頁版）

**網址：<https://wsed0412.github.io/bg_advisor_web/>**・[範例報告](https://wsed0412.github.io/bg_advisor_web/#/sample)（不用安裝）

讀取爐石戰記的 `Power.log`，用 [TavernGym](https://github.com/MCG-NJU/AutoTavern) 模擬器重建每回合的戰鬥，
替英雄戰場的決策打分數。搭配在你電腦上執行的小程式 BG Advisor Bridge（Windows、macOS）使用：所有分析都在你的瀏覽器裡進行，紀錄檔不會上傳，
紀錄檔和報告都會備份在你的電腦上。

- **站位**：試過所有排法，和你的排法比勝率（怎麼排都很難贏時改比受到的傷害）
- **指向性目標**：法術、英雄技能、戰吼指定友方隨從時，每個目標都試一次
- **磁力**：單獨下場 vs 吸附到每一隻機械
- **出牌順序**：連續打出 2～5 張牌時，試過所有順序
- **N 回合戰力**（參考）：買哪隻、發現哪張，換成其他選項後之後最多 3 場戰鬥的結果
- **這局輸在哪**：受傷最多的回合，以及原因（站位、陣容太弱、運氣）
- **升級節奏**：每回合你和對手的旅店星等、血量，和常見升級節奏對照
- **血量走勢**：每回合戰鬥後全場八位玩家的血量折線圖，以及你的血量在存活玩家中排第幾
- **運氣**（不計分）：戰鬥模擬勝率和實際結果的落差，以及每次發現給你的選項比平均好還是差
- **跨場趨勢**（滿 5 場才顯示）：最近 20 場最常讓你扣血的原因（站位、升級節奏、前中後期陣容太弱、運氣），以及站位有沒有進步

分數：91 以上接近最佳、70–90 還可以更好、70 以下明顯失誤。

結果怪怪的？按回合或報告下方的「回報問題」，會開啟 GitHub issue，並填好遊戲版本、英雄和回合（不含玩家名稱）。也可以下載這場的報告或紀錄檔，再拖進 issue：玩家名稱會先在你的瀏覽器裡換成代號，帳號編號也會拿掉（紀錄檔要連著 Bridge 才能附）。

## 使用方式

網頁透過 **BG Advisor Bridge** 讀取爐石的紀錄檔。它是在你電腦上執行的小程式，**Windows 和 macOS 都能用**，不需要 Hearthstone Deck Tracker；
也不需要選資料夾或上傳檔案。Chrome、Edge、Brave、Firefox 都可以。

> **HDT 從 2026-11-30 起不再載入外掛。** 原本的 HDT 外掛（`BgAdvisorBridge.dll`，到 0.4.4）由 BG Advisor Bridge 0.5.0 取代；
> 兩者的連線方式相同，「文件/BG Advisor」裡的備份和網頁的配對都會沿用。

1. 到 [Releases](https://github.com/WSED0412/bg_advisor_web/releases/latest) 下載：
   - Windows：`BgAdvisorBridge-windows.exe`
   - macOS（Apple 晶片）：`BgAdvisorBridge-macos.zip`（解壓縮後是 `BgAdvisorBridge-macos`）
   - 有 Python 3.9 以上的任何系統（Intel Mac 也是）：`bg_advisor_bridge.py`，用 `python3 bg_advisor_bridge.py` 執行
2. 執行它。執行檔沒有程式碼簽章：Windows 出現 SmartScreen 時按「其他資訊 › 仍要執行」。macOS 會說無法驗證開發者
   （macOS 15 起按右鍵 › 打開已經無法略過）：在終端機執行一次 `xattr -d com.apple.quarantine BgAdvisorBridge-macos`，再執行
   `./BgAdvisorBridge-macos`；或被擋下一次後，到 系統設定 › 隱私權與安全性 按「強制打開」。
3. 它會打開網頁，網址裡帶著連線密碼（配對）；瀏覽器問「存取本機網路上的裝置」時按允許。
   之後也可以直接打開 <https://wsed0412.github.io/bg_advisor_web/> 按「連線 BG Advisor Bridge」。

打英雄戰場時讓它的視窗開著：每局結束它會打開這局的報告（網頁開著的話會直接在那個分頁分析）。
它只在本機 `127.0.0.1` 提供 `Power.log` 給這個網站（其他網站、其他電腦都讀不到），不會上傳任何東西。

爐石要在 `log.config` 開啟 `[Power]` 紀錄才會寫 `Power.log`。Bridge 啟動時會自動開啟（原檔備份為 `log.config.bak`；
加 `--no-log-config` 可略過這一步和下一步）；爐石若正開著，請重開。

爐石的紀錄檔寫到約 10 MB 就會停，比一場英雄戰場還小。Bridge 會在安裝資料夾的 `client.config` 取消這個上限
（`[Log]` 的 `FileSizeLimit.Int=-1`，原檔備份為 `client.config.bak`）；沒有寫入權限時，會顯示要手動加的兩行。

| | log.config | 紀錄檔資料夾 |
|---|---|---|
| Windows | `%LOCALAPPDATA%\Blizzard\Hearthstone\log.config` | 爐石安裝資料夾下的 `Logs`（從登錄檔找，找不到用 Program Files） |
| macOS | `~/Library/Preferences/Blizzard/Hearthstone/log.config` | `/Applications/Hearthstone/Logs` |

選項：`--log-dir <Logs 資料夾>`（爐石裝在別處時）、`--backup-dir`、`--no-browser`（不要自己打開瀏覽器）、`--reset-token`。

### 備份

資料會備份在 **文件/BG Advisor**（和 HDT 外掛 0.3.0 起用的是同一個資料夾）：

| 資料夾 | 內容 |
|---|---|
| `logs/` | 每個有英雄戰場對局的 `Power.log`（gzip 壓縮）。Bridge 啟動時和每局結束後更新；爐石只保留最近幾次的紀錄檔，這裡會一直留著 |
| `reports/` | 網頁產生的每一份報告（JSON），分析完立刻存 |
| `reports/deleted/` | 在網頁上刪除的報告會移到這裡，不會真的刪掉 |

- 網頁連上 Bridge 時，兩邊缺的報告會互相補齊：清除瀏覽器資料、換瀏覽器或換電腦（把整個資料夾複製過去）後，重新連線就會還原。
- 網頁上的「分析備份裡所有對局」會分析備份裡還沒有報告的每一局（模擬器或評分更新後，可以先刪掉報告再重新分析）。
- 想要異地備份，把 `文件/BG Advisor` 放進 OneDrive、iCloud 雲碟或其他雲端硬碟同步即可。

### 匯入、匯出報告

- 報告列表上方的「匯出全部報告」把所有報告存成一個 JSON 檔；報告最下面的「匯出這份報告」只存那一份。
- 「匯入報告」讀回這種檔案（可以一次選多個），不需要 Bridge。用來分享給別人、搬到別的瀏覽器都可以。
- 已經有的報告不會被覆蓋；別人的報告在列表上會標「匯入（玩家名稱）」。有連線 Bridge 的話，匯入的報告也會存進備份。
- 匯出時會問要不要隱藏你的 BattleTag（例如 `Name#1234`），分享給別人時建議隱藏；對手的名稱不會被換掉。紀錄檔本身不會被匯出。
- 匯入的檔案會檢查格式，並把可能被當成 HTML 的字元轉義，所以別人給的檔案不能在網頁裡執行程式。

### 隱私與安全

以下依照目前的程式碼（BG Advisor Bridge 0.5.1，`bridge/bg_advisor_bridge.py`，只用 Python 標準函式庫）說明。

**Bridge 讀取的檔案**
- 爐石 `Logs` 資料夾（見上表，或 `--log-dir`）裡的 `Hearthstone_*/Power.log` 和 `Power.log`。網頁只讀得到這份清單裡的檔案，讀不到電腦上其他東西。
- Windows 上的登錄檔：爐石的安裝位置，以及瀏覽器的安裝路徑（`App Paths`），用來在網頁上次所在的瀏覽器打開報告（找不到時用預設瀏覽器）。
- 讀一次 HDT 外掛的 `%AppData%\HearthstoneDeckTracker\BgAdvisorToken.txt` 和 `BgAdvisor.txt`，讓和外掛配對過的網頁不用重新配對。

**Bridge 寫入的檔案**
- `文件/BG Advisor/logs/<工作階段>.Power.log.gz`：只備份含有英雄戰場對局的紀錄檔。
  沒有英雄戰場的紀錄檔會在那裡留一個空的 `<工作階段>.nobg`，紀錄檔沒變就不會再讀一次。
- `文件/BG Advisor/reports/<key>.json`：網頁產生的報告；在網頁上刪除的報告會移到 `reports/deleted`，不會真的刪掉。
  連到 Bridge 的其他瀏覽器也會跟著刪掉它們的那份，被刪掉的對局也不會再被自動分析。
- 爐石的 `log.config`（只改 `[Power]` 段落，其他段落和設定保留；第一次改之前的原檔存成 `log.config.bak`）。
- 爐石安裝資料夾的 `client.config`（只改 `[Log]` 的 `FileSizeLimit.Int`；第一次改之前的原檔存成 `client.config.bak`）。
- 設定資料夾（Windows `%AppData%\BG Advisor`、macOS `~/Library/Application Support/BG Advisor`）裡的 `token.txt`（連線密碼，見下方）、
  `browser.txt`（網頁上次所在的瀏覽器）和 `bridge.log`（執行紀錄）。

**網路**
- Bridge 只在本機 `127.0.0.1` 的 47613～47617 埠提供資料，其他電腦連不到。它唯一的對外連線是啟動時連本機 `127.0.0.1` 的這幾個埠，
  看是不是已經有一個 Bridge 在執行；不會連到任何網站。
- 網頁只向 GitHub Pages（`wsed0412.github.io`）下載檔案，再向本機的 Bridge 讀紀錄檔：這個網站本身的檔案（程式、模擬器、
  卡牌名稱、`plugin/version.json`），加上作者各個網頁共用的選單 `/nav.js`（放在作者的網站 repo，不在這個 repo）。
  沒有分析追蹤、廣告或其他來源的程式；和任何網站一樣，GitHub 看得到你的 IP。
- 瀏覽器依網站位址分開儲存空間，而 `wsed0412.github.io` 底下的每個頁面（同一位作者的其他專案）都算同一個網站：
  那些頁面和這個網頁共用儲存空間，包括 Bridge 的連線密碼。其他網站的頁面，或你電腦上的網頁，都讀不到。
- 分析在瀏覽器裡進行，紀錄檔和報告都不會上傳。報告存在瀏覽器的 IndexedDB（只有這個網站讀得到）和上面的備份資料夾。

**報告裡有什麼**：你的 BattleTag、紀錄檔裡的對手名稱、英雄、每回合的場面和分數。

**匯出**：會問要不要隱藏你的 BattleTag；選隱藏的話，你的名稱（含與不含 `#1234`）都換成 `Player`。對手名稱保留。
報告的 key（對局 id）只有對局的日期和開始時間（`20261020_021802_6826019`），沒有名稱；Python 版對同一局會產生同樣的 key。

**誰能存取 Bridge**
- **連線密碼（token）**：Bridge 第一次啟動時用密碼學安全的亂數產生 32 bytes（43 個字元），存在 `token.txt` 之後重複使用。
  Bridge 打開網頁時把它放在網址 `#/bridge/<埠>/<token>`；網頁把它存進瀏覽器（IndexedDB），並立刻從網址上拿掉。
- 讀紀錄檔、讀寫或刪除備份的報告，都要帶 `Authorization: Bearer <token>`，Bridge 用常數時間比較，不符回 401。
  沒有 token 時 `/status` 只回答 Bridge 的名稱和版本，不含任何路徑；網頁會請你從 Bridge 開啟一次。
  所以你電腦上其他程式提供的網頁（任何埠的 localhost），就算來源被允許，也讀不到紀錄檔、改不了備份。
- 另外只接受 `Host` 是 `127.0.0.1` 或 `localhost` 的請求（防 DNS rebinding），瀏覽器裡也只有這個網站和本機網頁能讀回應；其他網站的請求一律拒絕。
- **換密碼**：用 `--reset-token` 執行一次，再重新啟動；它會用新網址打開網頁，舊的網頁之後會被拒絕。也可以刪掉 `token.txt`。
- **限制**：token 也留在瀏覽器的網站資料和瀏覽紀錄裡（網址的 `#` 後面）；讀得到這些的本機程式，本來就能直接讀紀錄檔。
  `wsed0412.github.io` 和同一個 GitHub 帳號的其他 GitHub Pages 網站是同一個來源，它們的程式讀得到這個網站存的 token。
- HDT 外掛 0.4.0 以前沒有 token。HDT 已經不再載入任何外掛，請改用 Bridge。

**檢查下載的檔案**：每個 Release 的 `SHA256SUMS.txt` 列出檔案的 SHA-256，由從這個 repo 建置它們的 GitHub Actions（`.github/workflows/bridge.yml`）產生。
Windows：`(Get-FileHash .\BgAdvisorBridge-windows.exe -Algorithm SHA256).Hash`；macOS：`shasum -a 256 BgAdvisorBridge-macos.zip`。
執行檔沒有程式碼簽章，所以第一次執行時 SmartScreen、Gatekeeper 會詢問，防毒軟體也可能誤報。
完全不想執行編譯好的檔案的話，直接執行 `bridge/bg_advisor_bridge.py`：一個看得懂的檔案，只用標準函式庫。

### Bridge 更新與發布

Bridge 很少需要更新：卡牌資料、評分和介面都在網站上，網站更新後重新整理網頁就好。真的有新版時，
網頁連線時會和 `web/plugin/version.json` 比對版本；舊版會顯示更新提示，低於 `min` 的版本會暫停自動分析並請你更新。

發布方式：改 `bridge/bg_advisor_bridge.py` 的 `VERSION` 和 `web/plugin/version.json` 的 `latest`（CI 會檢查兩者一致；不相容的改動要調高 `min`），
合併後推送 tag `bridge-v<版本>`。`.github/workflows/bridge.yml` 會跑測試、用 PyInstaller 建出 Windows 和 macOS 版並發布到 Releases。
測試：`python -m unittest discover -s tests -p "test_*.py"`。

## 哪些東西會影響分數、哪些不會

報告上方的**站位平均**、**其他決策平均**和**明顯失誤**，只由下面兩類決策算出：

| 列入分數 | 怎麼評 |
|---|---|
| 站位 | 試過所有排法，和你的排法比勝率 |
| 目標、磁力、出牌順序 | 試過每個選項，和你的選擇比勝率 |

怎麼排都很難贏（最佳勝率低於 5%）的時候，改比「受到的傷害」。

### 會顯示，但不列入平均和明顯失誤

- **N 回合戰力（買哪隻、發現哪張）**：在這隻隨從之後最多 3 場戰鬥裡，把它換成其他選項（同樣位置、到那時為止同樣的加成），把幾場的結果加起來比較。同一隻隨從每回合的複本會依紀錄檔裡的連結追蹤。不含戰吼效果，對手也固定是你實際遇到的陣容，所以只供參考，報告上標示「參考，不列入平均」。
- **這局輸在哪**：輸掉的戰鬥依受到的傷害排序，列出前 3 場和原因：換個站位常常能贏（最佳排法勝率高 10 個百分點以上）、怎麼排都很難贏（最佳勝率低於 30%）、運氣不好（你的勝率 50% 以上）或勢均力敵。
- **升級節奏**：每回合你和對手的旅店星等、戰鬥前血量，對照常見節奏（第 2 回合 2 星、第 5 回合 3 星、第 7 回合 4 星、第 9 回合 5 星、第 11 回合 6 星）。這是經驗法則，低於節奏只會標紅提醒，不扣分。
- **血量走勢**：每回合戰鬥後，從紀錄檔裡每位玩家的排行榜英雄讀出全場八位玩家的血量（含護甲），畫成折線圖：粗線是你、灰線是其他玩家、× 是被淘汰的回合；每條線尾端標著英雄，和你對戰過的玩家附上名稱（Power.log 裡對手的名稱有時會沿用上一位對手的，所以只在整局前後一致時才標）；滑鼠移到圖上可以看那回合每個人的血量。「看數字」展開後有逐回合的血量表和「你的血量排名（存活者中）」。
- **運氣**（不計分）：和決策分開看，只回答「這局運氣好不好」。
  - 戰鬥：每場用你實際的陣容算模擬勝率，加總成「預期贏幾場、預期受到多少傷害」，和實際結果比較；模擬勝率 50% 以上卻輸掉（或 50% 以下卻贏）的回合會列出來。
  - 發現：用這局的種族和選項的星等推算這次發現可能出現哪些隨從，把每一種都放進你拿的那隻隨從的位置打它上場的第一場戰鬥，再看給你的三個選項在所有可能的三選一組合裡排第幾（50% 是平均）。只比戰力，不算戰吼、經濟效果和旅店加成；選什麼都不影響戰鬥的發現不列入。
- **不影響這場戰鬥的決策**：每個選項打出來的戰鬥結果都一樣（例如兩隻隨從誰先下都沒差），顯示「不影響這場戰鬥」，不給分。
- **只有一種排法的站位**：例如場上只有一隻隨從，或所有隨從都一樣。

### 會略過，列在「沒有評分的決策」

- 效果是拿牌的指向性牌（例如主廚精選：選的是之後拿到哪張牌，不影響這場戰鬥）。
- 只有一個合法選項的目標或磁力。
- 同一串連續出牌裡，打出了同一串剛拿到的牌（模擬器裡拿到的牌會和你的不一樣）。
- 超過 5 張的連續出牌（排列太多）、包含英雄技能的出牌順序。
- 買到或發現的隨從之後沒有上場戰鬥（賣掉或拿去合成）。
- 模擬器不認得的卡，或無法在模擬器重現你的選擇。

### 模擬裡重建了哪些東西

每場戰鬥都從紀錄檔重建，雙方都包含：

- **英雄和實際持有的英雄技能**（中途換過的技能也會換上）
- **飾品、任務獎勵**
- **隨從**：紀錄檔裡的實際數值和關鍵字（光環會校正，不重複計算）
- **在招募階段施放、等到戰鬥開始才生效的法術**（例如諾茲多姆的子嗣）
- **部分「本局累積」數值**：血寶石加成、亡靈攻擊加成、甲蟲加成、加速機兵加成、本局打出的元素數、本局施放的法術數
- **本局的隨從種族**：從這局出現過的隨從推算，戰鬥中「召喚隨機隨從」會從正確的種族裡抽

還沒有重建的：永恆騎士加成、屠殺給亡靈的生命等其他累積數值（紀錄檔裡的標籤還沒對應出來）、飾品和英雄技能自己的累積層數、本局神祇與黑暗悖論的形態（紀錄檔裡沒看到這些資料）。模擬器不認得的英雄技能、飾品、法術會在報告裡列出提醒。

### 隨機效果怎麼處理

- **戰鬥中的隨機**（亡語召喚、隨機目標…）：每個選項模擬數百到數千場，每場不同亂數。
- **招募階段的隨機**（「隨機一隻友方隨從 +2/+2」…）：目標、磁力、出牌順序會在模擬器重打一次招募動作，每個選項重打 20 次、每次不同亂數，每次再打 50 場戰鬥（快速模式次數較少）。所有選項共用同一組亂數。
- **模擬雜訊**：站位的每個候選模擬 4000 場（快速模式 500 場）。所有排法雖然從同一組亂數開始，但只要有一次攻擊不同，之後的亂數就對不上，所以抵消不了運氣。兩種勢均力敵的排法，勝率差大約有 ±1.1 個百分點的雜訊（一個標準差），換算成站位分數約 ±3 分（快速模式約 ±9 分）。最佳排法是從多個候選裡挑最高的，勝率會略為偏高，所以你的分數容易被略為低估。
- **站位初篩**：排法超過 200 種時（快速模式超過 1600 種），先每種模擬 200 場（快速模式 100 場），留下前 24 種和你的排法。用 15 個真實盤面實測，有 3 個盤面沒留到真正的最佳排法，但差距最多 0.39 個百分點。
- **發現**：模擬器的選項裡有你實際拿到的牌就選它；沒有的話，把你實際拿到的牌換進手牌。
- 站位和戰力評分用的是紀錄檔裡實際帶進戰鬥的陣容，招募階段的隨機已經是真實結果。

### 完全沒有評

刷新、凍結、賣隨從、英雄選擇、飾品選擇、發現法術或飾品，以及升級時機的精確好壞（只有上面的節奏對照）。這些需要預測之後好幾回合的局勢，目前的「模擬實際發生的戰鬥」方法量不到。

### 不改分數，但會提醒

- **實際結果在模擬中的機率**偏低（< 10%）時，代表那回合的模擬可能不準。
- 紀錄檔裡有**數值和模擬器不同的隨從**（改版或熱修）時，會列出來。
- **快速模式**的分數誤差比較大。

## 架構

| 位置 | 內容 |
|---|---|
| `engine/` | TavernGym 的 WebAssembly 介面（純 C ABI，不需 wasm-bindgen） |
| `web/js/powerlog.js`、`bglog.js` | 解析 Power.log、擷取戰鬥陣容與出牌 |
| `web/js/scene.js`、`simcore.js`、`sim.js` | 重建局面、平行模擬（每個 Web Worker 一份模擬器） |
| `web/js/scoring.js`、`positioning.js`、`decisions.js`、`luck.js`、`review.js` | 評分、運氣 |
| `web/js/losses.js`、`trends.js` | 每場戰鬥輸掉的原因、最近 20 場的趨勢 |
| `web/js/feedback.js`、`logshare.js` | 「回報問題」的內容，以及從紀錄檔切出單場並拿掉名稱 |
| `web/data/sample_report.json` | 範例報告（`#/sample`），由 `node tools/make_sample.mjs <匯出的報告.json>` 產生，玩家名稱全部換掉 |
| `web/js/app.js`、`report.js`、`store.js`、`share.js` | 介面（連線 Bridge、同步備份）、報告、IndexedDB、匯入匯出 |
| `bridge/` | BG Advisor Bridge（Python，Windows 和 macOS）：本機伺服器，把紀錄檔交給網頁、對局結束時打開網頁；備份紀錄檔和報告 |

推上 `main` 後，GitHub Actions 會編譯 WebAssembly 並部署到 GitHub Pages。

本機開發：

```sh
cd engine && cargo build --release          # 需要 rustup target add wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/taverngym_wasm.wasm ../web/engine/taverngym.wasm
python tools/test_server.py --port 8790     # http://127.0.0.1:8790/
```

評分邏輯移植自 Python 版 bg_advisor，兩者用同一個模擬器和同一組隨機種子，結果一致。

Hearthstone 與卡片資料、卡圖為 Blizzard Entertainment 所有；本專案與 Blizzard 無關。報告裡的卡圖取自 [HearthstoneJSON](https://hearthstonejson.com/)，放在網站的 `web/art/`（`python tools/gen_art.py` 更新）；滑過或點一下隨從時顯示的效果文字放在 `web/data/text_*.json`（`python tools/gen_text.py` 更新）。瀏覽時不會連到其他網站。
本專案以 MIT 授權發布（見 [LICENSE](LICENSE)）；TavernGym 也是 MIT 授權。
