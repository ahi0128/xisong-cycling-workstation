# xisong-cycling-workstation
西松高中自由車隊後援會工作站


### 我的週報

登入後，隊員可從「我的週報」查看教練發布的個人週報。報告僅由工作站後端在驗證登入與本人綁定後提供。教練從私有週報專案的 GitHub Actions 下載 `individual-weekly-drafts`，選擇單一隊員的 JSON，在「發布選手週報」輸入通訊錄的 Google 帳號及姓名，確認草稿身份後發布。可填寫已確認的下週重點。相同選手與週次再次發布會更新資料。

第一次發布會在 Apps Script 執行帳號下建立獨立的私人試算表。請將該試算表維持私人權限。隊員更名或帳號異動時，先停止該綁定並核對私人試算表中的身份紀錄。兩帳號不得共用一個 Intervals 選手 ID。工作站 Apps Script 必須在原有部署更新為新版本。

本機權限測試可執行 `node --test tests/weekly-reports.test.cjs`。
