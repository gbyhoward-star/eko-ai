#!/usr/bin/env node
// 拿到一筆獲准使用的 /v1/generate 實際回應後執行：逐一核對報告會讀的欄位是否存在。
// 用法：node tests/check-response.mjs response.json
import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const get = (p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), j);
const ITEMS = [
  ['建議方向', ['assessment.main.result.decision', 'assessment.main.result.ranked', 'assessment.main.result.candidates']],
  ['依據', ['assessment.main.result.basis', 'assessment.main.result.reasons', 'assessment.main.result.decision.reasons', 'report.basis']],
  ['商模第一個行動', ['report.first_action', 'report.actions', 'assessment.main.result.next_steps']],
  ['與上一版差異', ['diff', 'diff.reasons', 'diff.changes']],
  ['引擎版本', ['version', 'engine_version', 'rules_version']],
];
console.log('回應頂層欄位：', Object.keys(j).join('、'));
for (const [name, paths] of ITEMS) { const hit = paths.filter((p) => get(p) != null); console.log((hit.length ? '有　' : '缺　') + name + '：' + (hit.length ? hit.join('、') : '找不到（報告將標示「待查證」或「前端補充」）')); }
