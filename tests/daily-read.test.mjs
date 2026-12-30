import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {build, check} from '../daily/build.mjs';

const sample = () => ({date:'2026-01-01', category:'基礎知識', title:'標題', lead:'摘要', keyPoints:['一','二','三'], body:['甲','乙'],
 forRiders:['丙'], forParents:'丁', caution:'戊', sources:[{title:'T', publisher:'P', url:'https://example.com/a', published:'2026-01'}]});
test('valid report passes', () => { check(sample(), '2026-01-01.json'); });
for (const [name, change] of Object.entries({
 'html':r => { r.lead = '<img src=x>'; }, 'link in text':r => { r.body[0] = '看 https://x.com'; }, 'script url':r => { r.sources[0].url = 'javascript:alert(1)'; },
 'wrong date':r => { r.date = '2026-01-02'; }, 'extra field':r => { r.html = 'x'; }, 'no source':r => { r.sources = []; }, 'unknown category':r => { r.category = '其他'; }
})) test('rejects ' + name, () => { const r = sample(); change(r); assert.throws(() => check(r, '2026-01-01.json')); });
test('published index matches the reports', () => {
 const root = new URL('../daily/', import.meta.url).pathname;
 assert.deepEqual(JSON.parse(readFileSync(root + 'index.json', 'utf8')), build(root));
});
