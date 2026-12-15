// Offline verification for HydroScope task workflow (Node 18+).
'use strict';
const {strict:assert}=require('node:assert');
const HydroTasks=require('./tasks.js');

const store=HydroTasks.createStore(HydroTasks.createMemoryAdapter());
const poyangScenes=['S2A_50RMT_20200903_0_L2A','S2A_50RMT_20221013_0_L2A'];
const dongtingScenes=['S2A_49RFN_20200830_0_L2A','S2A_49RFN_20220929_0_L2A'];

// 1. Validation rejects missing required fields
const badCreate=store.createTask({
  regionId:'poyang',regionName:'鄱阳湖',sceneIds:poyangScenes,tileCode:'L05',
  assignee:'',dueAt:'',requirement:''
});
assert.equal(badCreate.ok,false);
assert.equal(badCreate.code,'VALIDATION_ERROR');

// 2. Create Poyang L05 task
const created=store.createTask({
  regionId:'poyang',regionName:'鄱阳湖',sceneIds:poyangScenes,dates:['2020.09.03','2022.10.13'],
  tileCode:'L05',tileIndex:158,epsg:32650,utmBox:[431331.43,3213728.57,439174.29,3205885.71],
  validPixels:2401,validRatio:1,changeKm2:61.48,lossKm2:61.48,gainKm2:0,
  assignee:'陈明轩',dueAt:'2026-12-20',requirement:'核实东岸浅滩退水边界及是否存在云影误判'
},{now:new Date('2026-12-14T10:00:00')});
assert.equal(created.ok,true);
const taskId=created.task.taskId;
assert.equal(created.task.status,'pending');

// 3. Duplicate active task on same region + sceneIds + tileCode must be blocked
const dup=store.createTask({
  regionId:'poyang',regionName:'鄱阳湖',sceneIds:poyangScenes,tileCode:'L05',
  assignee:'周婉宁',dueAt:'2026-12-22',requirement:'重复建单测试'
});
assert.equal(dup.ok,false);
assert.equal(dup.code,'DUPLICATE_ACTIVE');
assert.equal(dup.existing.taskId,taskId);

// 4. Same tileCode L05 in Dongting Lake must NOT collide with Poyang L05
const dongting=store.createTask({
  regionId:'dongting',regionName:'洞庭湖',sceneIds:dongtingScenes,dates:['2020.08.30','2022.09.29'],
  tileCode:'L05',tileIndex:158,epsg:32649,utmBox:[631371.43,3213728.57,639214.29,3205885.71],
  validPixels:2200,validRatio:0.916,changeKm2:12.4,lossKm2:10.2,gainKm2:2.2,
  assignee:'周婉宁',dueAt:'2026-12-21',requirement:'核对洞庭湖同名网格独立性'
},{now:new Date('2026-12-14T10:05:00')});
assert.equal(dongting.ok,true);
assert.notEqual(dongting.task.taskId,taskId);
assert.equal(store.findByTarget('poyang',poyangScenes,'L05').length,1);
assert.equal(store.findByTarget('dongting',dongtingScenes,'L05').length,1);

// 5. Simulate page reload persistence
store.reload();
assert.equal(store.getById(taskId).status,'pending');

// 6. Start -> empty conclusion/note blocked -> first submit -> return without reason blocked -> return with reason
assert.equal(store.startTask(taskId,{actor:'陈明轩'}).code,'ROLE');
store.setPersona('insp_zhou');
assert.equal(store.startTask(taskId,{actor:'周婉宁'}).code,'ROLE');
store.setPersona('insp_chen');
assert.equal(store.startTask(taskId,{actor:'陈明轩'},{now:new Date('2026-12-14T11:00:00')}).ok,true);
const emptySub=store.submitFeedback(taskId,{actor:'陈明轩',conclusion:'',note:'有说明无结论'});
assert.equal(emptySub.ok,false);
assert.equal(emptySub.code,'VALIDATION_ERROR');
const emptyNote=store.submitFeedback(taskId,{actor:'陈明轩',conclusion:'需补充影像',note:'   '});
assert.equal(emptyNote.ok,false);

const firstSub=store.submitFeedback(taskId,{
  actor:'陈明轩',conclusion:'需补充影像',note:'首次核查：水体边界较模糊，建议补充枯水期对照影像。'
},{now:new Date('2026-12-14T13:30:00')});
assert.equal(firstSub.ok,true);
assert.equal(firstSub.task.status,'submitted');

assert.equal(store.approveTask(taskId).code,'ROLE');
store.setPersona('admin_lin');
const badRet=store.returnTask(taskId,{actor:'林致远',reason:''});
assert.equal(badRet.ok,false);

const ret=store.returnTask(taskId,{
  actor:'林致远',reason:'请补充像元波段 B08/B11 反射率核对及南侧堤岸位置说明。'
},{now:new Date('2026-12-14T14:20:00')});
assert.equal(ret.ok,true);
assert.equal(ret.task.status,'in_progress');
assert.equal(ret.task.returnedCount,1);

// 7. Second submit after return -> approve -> verify BOTH feedbacks preserved in history
store.setPersona('insp_chen');
assert.equal(store.submitFeedback(taskId,{version:2}).code,'STALE');
const secondSub=store.submitFeedback(taskId,{
  actor:'陈明轩',conclusion:'确认变化',note:'补充核查：复核南侧像元 B08 由 0.041 升至 0.218，确认水体退缩为洲滩。'
},{now:new Date('2026-12-14T16:10:00')});
assert.equal(secondSub.ok,true);
assert.equal(secondSub.task.status,'submitted');

store.setPersona('admin_lin');
const done=store.approveTask(taskId,{
  actor:'林致远',note:'二次核查证据充分，验收归档。'
},{now:new Date('2026-12-14T17:00:00')});
assert.equal(done.ok,true);
assert.equal(done.task.status,'completed');

store.reload();
const finalTask=store.getById(taskId);
assert.equal(finalTask.history.length,6);
const feedbacks=finalTask.history.filter(h=>h.conclusion&&h.role==='巡查员');
assert.equal(feedbacks.length,2);
assert.match(feedbacks[0].note,/首次核查/);
assert.match(feedbacks[1].note,/补充核查/);
assert.equal(finalTask.history[3].action,'退回处理中');
assert.match(finalTask.history[3].note,/B08\/B11/);

// 8. After completion, a new follow-up task for the same grid is allowed
const followUp=store.createTask({
  regionId:'poyang',regionName:'鄱阳湖',sceneIds:poyangScenes,tileCode:'L05',
  assignee:'赵承宇',dueAt:'2026-12-28',requirement:'复查已完成后的新一轮巡检'
});
assert.equal(followUp.ok,true);

// 9. Independent task CSV export check
const csv=store.toTasksCsv();
assert(csv.startsWith('\ufeff任务编号,研究区ID,'));
assert.equal(csv.split('\r\n').length,4); // header + 3 tasks

const history=store.toHistoryCsv([finalTask]);
assert.match(history,/首次核查/);
assert.match(history,/补充核查/);
assert.match(history,/B08\/B11/);
assert.equal(history.split('\r\n').length,7);
const shared=HydroTasks.createMemoryAdapter();
const a=HydroTasks.createStore(shared),b=HydroTasks.createStore(shared);
const job={regionId:'poyang',sceneIds:poyangScenes,tileCode:'L05',assignee:'陈明轩',dueAt:'2026-12-28',requirement:'测试'};
const id=a.createTask(job).task.taskId;
assert.equal(b.createTask(job).code,'DUPLICATE_ACTIVE');
assert.notEqual(b.createTask({...job,tileCode:'K07'}).task.taskId,id);
assert.equal(a.reload().length,2);
a.setPersona('insp_chen');
assert.equal(a.startTask(id).ok,true);
assert.equal(a.submitFeedback(id,{conclusion:'需补充影像',note:'测试'}).ok,true);
assert.equal(b.approveTask(id).task.history.at(-1).note,'未填写验收意见');
const broken=HydroTasks.createStore({read(){return {ok:true,data:[]}},write(){return {ok:false}}});
assert.equal(broken.createTask(job).code,'STORAGE');
assert.equal(broken.list().length,0);
console.log('PASS tasks workflow verification:',{
  totalTasks:store.list().length,
  poyangL05History:finalTask.history.length,
  preservedFeedbacks:feedbacks.length,
  dongtingIsolated:store.findByTarget('dongting',dongtingScenes,'L05').length
});
