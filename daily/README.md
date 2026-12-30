# 每日一讀

每天一篇運動訓練研究、新知或自由車消息，整理成一頁，顯示在工作站與家長頁。

- `reports/YYYY-MM-DD.json`：每日內容，一天一篇。
- `index.json`：文章清單，由 `node daily/build.mjs` 產生，不要手動修改。
- `EDITORIAL.md`：選題、查證與寫作規則。每日排程依此執行，要調整方向就改這份。
- `../daily-read.js`：顯示程式。家長頁 repo 有一份相同的檔案，修改時兩邊要一致。

下架文章：刪除當天的 JSON，執行 `node daily/build.mjs`，再提交。

這裡的內容公開，不可寫入隊員姓名、成績、差勤或其他隊內資料。
