// 檢查所有每日一讀並重建 index.json。任何一篇不合格就停止，不更新清單。
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const CATEGORIES = ['基礎知識','訓練新知','賽事消息','選手車壇','裝備安全'];
const KEYS = ['date','category','title','lead','keyPoints','body','forRiders','forParents','caution','sources'];
export function check(report, name) {
 const fail = message => { throw new Error(name + '：' + message); };
 const text = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(label + ' 須為 1 到 ' + max + ' 字');
  if (/<[a-z/!]|\]\(|\*\*|https?:\/\//i.test(value)) fail(label + ' 不可含 HTML、Markdown 或網址');
 };
 const list = (value, min, max, size, label) => {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail(label + ' 須有 ' + min + ' 到 ' + max + ' 項');
  value.forEach(item => text(item, size, label));
 };
 if (Object.keys(report).some(key => !KEYS.includes(key))) fail('有未定義的欄位');
 if (!/^\d{4}-\d{2}-\d{2}$/.test(report.date) || report.date + '.json' !== name) fail('日期須與檔名相同');
 if (!CATEGORIES.includes(report.category)) fail('分類不正確');
 text(report.title, 40, '標題'); text(report.lead, 120, '摘要');
 list(report.keyPoints, 3, 5, 90, '重點'); list(report.body, 2, 3, 260, '內文'); list(report.forRiders, 1, 3, 100, '給選手');
 text(report.forParents, 120, '給家長'); text(report.caution, 160, '提醒');
 if (!Array.isArray(report.sources) || !report.sources.length || report.sources.length > 4) fail('來源須有 1 到 4 筆');
 for (const source of report.sources) {
  text(source.title, 300, '來源標題'); text(source.publisher, 100, '來源出處');
  if (!/^https:\/\/[^\s"'<>]+$/.test(source.url)) fail('來源網址須為 https');
  if (!/^\d{4}(-\d{2}){0,2}$/.test(source.published)) fail('來源日期格式不正確');
 }
 return report;
}
export function build(directory) {
 const names = readdirSync(directory + 'reports').filter(name => name.endsWith('.json')).sort().reverse();
 const reports = names.map(name => check(JSON.parse(readFileSync(directory + 'reports/' + name, 'utf8')), name));
 const used = new Map();
 for (const report of reports) {
  const url = report.sources[0].url;
  if (used.has(url)) throw new Error(report.date + ' 與 ' + used.get(url) + ' 使用相同的主要來源');
  used.set(url, report.date);
 }
 return {reports:reports.map(({date, category, title, lead}) => ({date, category, title, lead}))};
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
 const directory = fileURLToPath(new URL('./', import.meta.url));
 const index = build(directory);
 writeFileSync(directory + 'index.json', JSON.stringify(index, null, 1) + '\n');
 console.log('通過，共 ' + index.reports.length + ' 篇。');
}
