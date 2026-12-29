const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../apps-script/WorkstationAccess.gs'),'utf8');
function setup(today='2026-12-29', attendance=[], leaves=[]) {
 const sheets={
  '學生差勤':[['日期','時段','姓名','差勤','登錄時間'],...attendance],
  '隊員差勤申請':[['申請編號','姓名','日期','時段','類型','原因','狀態'],...leaves]
 };
 const context=vm.createContext({
  Utilities:{formatDate:()=>today},
  SpreadsheetApp:{openById:()=>({getSheetByName:n=>sheets[n]?{
   getRange:()=>({getDisplayValues:()=>[sheets[n][0]]}),
   getDataRange:()=>({getDisplayValues:()=>sheets[n]})
  }:null})}
 });
 vm.runInContext(source,context);
 return {read:name=>context.workstationAttendanceSelf_({name},{getProperty:()=> 'main'}),context};
}
test('own latest records, no peers or future records, approved leave wins, pending flagged',()=>{
 const {read}=setup('2026-12-29',[
 ['2026-09-02','晨操','甲','缺課'],['2026-09-02','晨操','甲','到課'],
 ['2026-12-28','晨操','甲','缺課'],['2026-12-29','晨操','甲','遲到及早退'],
 ['2026-12-29','下午訓練','甲','缺課'],['2026-12-30','晨操','甲','缺課'],
 ['2026-08-31','晨操','甲','缺課'],['2026-12-29','晨操','乙','缺課']
 ],[
 ['a','甲','2026-12-28','晨操','請假','核准原因','已確認'],
 ['b','甲','2026-12-29','下午訓練','請假','待審原因','待確認'],
 ['c','乙','2026-12-29','晨操','請假','他人機密','已確認']
 ]);
 const result=read('甲');
 assert.equal(result.start,'2026-09-01');assert.equal(result.termEnd,'2027-01-31');
 assert.equal(result.rows.length,4);assert.equal(result.summary.deduction,4);
 assert.equal(result.summary.counts['請假'],1);assert.equal(result.summary.counts['到課'],1);
 assert.equal(result.rows[1].status,'請假');assert.equal(result.rows[1].reason,'核准原因');
 assert.equal(result.pending.length,1);assert.equal(result.rows.at(-1).pending,true);
 assert.equal(JSON.stringify(result).includes('他人機密'),false);
 assert.equal(result.weekly.deduction,4);
});
test('semester boundary and no data do not imply perfect attendance',()=>{
 const {read}=setup('2027-02-01');
 const result=read('甲');assert.equal(result.start,'2027-02-01');assert.equal(result.termEnd,'2027-08-31');
 assert.equal(result.summary.recordCount,0);assert.throws(()=>read(''));
});
test('closed personal view clears content and null scores are not converted to zero',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const block=html.slice(html.indexOf("const dialog=$id('examSelfDialog')"),html.indexOf('</script>',html.indexOf("const dialog=$id('examSelfDialog')")));
 assert.match(block,/content.replaceChildren\(\)/);
 assert.match(block,/value===null\|\|value===undefined/);
 assert.match(block,/目前不以 0 分代替/);
});
