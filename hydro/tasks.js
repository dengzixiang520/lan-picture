'use strict';
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.HydroTasks=api;
})(typeof window!=='undefined'?window:globalThis,function(){
  const STORAGE_KEY='hydroscope-v1-tasks';
  const ROLE_KEY='hydroscope-v1-demo-role';
  const CONCLUSIONS=['确认变化','需补充影像','疑似误判'];
  const STATUS={
    pending:{code:'pending',label:'待处理',order:1},
    in_progress:{code:'in_progress',label:'处理中',order:2},
    submitted:{code:'submitted',label:'待验收',order:3},
    completed:{code:'completed',label:'已完成',order:4}
  };
  const ASSIGNEES=['陈明轩','周婉宁','赵承宇'];
  const PERSONAS=[
    {id:'admin_lin',name:'林致远',role:'admin',roleLabel:'管理员',label:'管理员 · 林致远'},
    {id:'insp_chen',name:'陈明轩',role:'inspector',roleLabel:'巡查员',label:'巡查员 · 陈明轩'},
    {id:'insp_zhou',name:'周婉宁',role:'inspector',roleLabel:'巡查员',label:'巡查员 · 周婉宁'},
    {id:'insp_zhao',name:'赵承宇',role:'inspector',roleLabel:'巡查员',label:'巡查员 · 赵承宇'},
    {id:'demo_all',name:'全流程演示',role:'all',roleLabel:'全权限',label:'演示全权限'}
  ];

  function pad(n,len=2){return String(n).padStart(len,'0');}
  function nowIso(dateObj){
    const d=dateObj instanceof Date?dateObj:new Date();
    return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+
      pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
  }
  function todayDate(offsetDays=0){
    const d=new Date();
    d.setDate(d.getDate()+offsetDays);
    return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  }
  function clone(v){return JSON.parse(JSON.stringify(v));}
  function cleanText(v){return String(v==null?'':v).trim();}
  function isValidDateString(s){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
    const [y,m,d]=s.split('-').map(Number);
    const dt=new Date(y,m-1,d);
    return dt.getFullYear()===y&&dt.getMonth()===m-1&&dt.getDate()===d;
  }

  /**
   * Stable composite key decoupling tasks from array indexes.
   * Identical tile codes across different lakes (e.g. Poyang L05 vs Dongting L05)
   * or different scene pairs never collide.
   */
  function makeTargetKey(regionId,sceneIds,tileCode){
    const s=Array.isArray(sceneIds)?sceneIds:[];
    return [cleanText(regionId),cleanText(s[0]),cleanText(s[1]),cleanText(tileCode).toUpperCase()].join('|');
  }

  // Local synchronous adapter. Real account checks and transactions belong on the server.
  function createLocalStorageAdapter(storage){
    return {
      mode:'local-demo',
      label:'本机演示',
      read(key){
        try{
          if(!storage)return {ok:false,data:null};
          const raw=storage.getItem(key);
          return {ok:true,data:raw?JSON.parse(raw):null};
        }catch{return {ok:false,data:null};}
      },
      write(key,value){
        try{
          if(!storage)return {ok:false};
          storage.setItem(key,JSON.stringify(value));
          return {ok:true};
        }catch{return {ok:false};}
      }
    };
  }

  function createMemoryAdapter(){
    const bag=new Map();
    return {
      mode:'memory-test',
      label:'内存测试',
      read(key){return {ok:true,data:bag.has(key)?clone(bag.get(key)):null};},
      write(key,value){bag.set(key,clone(value));return {ok:true};}
    };
  }

  function sanitizeHistory(items){
    if(!Array.isArray(items))return [];
    return items.filter(h=>h&&typeof h==='object').map(h=>({
      actor:cleanText(h.actor)||'系统',
      role:cleanText(h.role)||'',
      time:cleanText(h.time)||'',
      action:cleanText(h.action)||'',
      conclusion:CONCLUSIONS.includes(h.conclusion)?h.conclusion:'',
      note:cleanText(h.note)
    }));
  }

  function sanitizeTask(raw){
    if(!raw||typeof raw!=='object')return null;
    const regionId=cleanText(raw.regionId);
    const sceneIds=Array.isArray(raw.sceneIds)&&raw.sceneIds.length>=2
      ?[cleanText(raw.sceneIds[0]),cleanText(raw.sceneIds[1])]:[];
    const tileCode=cleanText(raw.tileCode).toUpperCase();
    if(!raw.taskId||!regionId||sceneIds.length<2||!tileCode)return null;
    const status=STATUS[raw.status]?raw.status:'pending';
    return {
      taskId:cleanText(raw.taskId),
      targetKey:makeTargetKey(regionId,sceneIds,tileCode),
      regionId,
      regionName:cleanText(raw.regionName)||regionId,
      sceneIds,
      dates:Array.isArray(raw.dates)?raw.dates.slice(0,2).map(cleanText):[],
      tileCode,
      tileIndex:Number.isInteger(raw.tileIndex)?raw.tileIndex:-1,
      epsg:Number(raw.epsg)||0,
      utmBox:Array.isArray(raw.utmBox)?raw.utmBox.slice(0,4).map(Number):[],
      evidence:cleanText(raw.evidence),
      validPixels:Number(raw.validPixels)||0,
      validRatio:Number(raw.validRatio)||0,
      changeKm2:Number(raw.changeKm2)||0,
      lossKm2:Number(raw.lossKm2)||0,
      gainKm2:Number(raw.gainKm2)||0,
      assignee:cleanText(raw.assignee),
      dueAt:cleanText(raw.dueAt),
      requirement:cleanText(raw.requirement),
      status,
      conclusion:CONCLUSIONS.includes(raw.conclusion)?raw.conclusion:'',
      note:cleanText(raw.note),
      returnedCount:Math.max(0,Number(raw.returnedCount)||0),
      lastReturnReason:cleanText(raw.lastReturnReason),
      createdBy:cleanText(raw.createdBy)||'林致远',
      createdAt:cleanText(raw.createdAt),
      updatedAt:cleanText(raw.updatedAt)||cleanText(raw.createdAt),
      completedAt:cleanText(raw.completedAt),
      history:sanitizeHistory(raw.history)
    };
  }

  function createStore(customAdapter){
    let adapter=customAdapter;
    if(!adapter){
      try{adapter=typeof window==='undefined'?createMemoryAdapter():createLocalStorageAdapter(localStorage)}
      catch{adapter=createLocalStorageAdapter(null)}
    }
    let tasks=[];
    let storeOK=true;
    let currentPersonaId=PERSONAS[0].id;

    function sync(){
      const res=adapter.read(STORAGE_KEY);
      storeOK=res.ok&&(res.data==null||Array.isArray(res.data));
      if(!storeOK)return false;
      const fresh=(res.data||[]).map(sanitizeTask);
      if(fresh.some(t=>!t)){storeOK=false;return false}
      tasks=fresh;
      return true;
    }
    function load(){
      sync();
      const roleRes=adapter.read(ROLE_KEY);
      if(roleRes.ok&&PERSONAS.some(p=>p.id===roleRes.data))currentPersonaId=roleRes.data;
      return clone(tasks);
    }

    function persist(){
      storeOK=adapter.write(STORAGE_KEY,tasks).ok;
      return storeOK;
    }
    // Reload inside the browser write lock and reject actions on an outdated round.
    function guarded(fn,admin,create=false){
      return (...args)=>{
        const storageError={ok:false,saved:false,code:'STORAGE',error:'本机读写失败，未保存。请检查存储空间和浏览器权限后重试。'};
        const conflict={ok:false,code:'STALE',error:'任务已变更，请重新打开任务并核对最新状态。'};
        if(!sync())return storageError;
        const payload=args[create?0:1]||{};
        const target=create?null:getById(args[0]);
        if(!create&&!target)return {ok:false,code:'NOT_FOUND',error:'任务不存在，请刷新清单。'};
        if(target&&payload.version!=null&&payload.version!==target.history.length)return conflict;
        const persona=getPersona(),expected=admin?'林致远':target.assignee;
        if(!(admin?canAdmin(persona):canInspect(target,persona))||
           (payload.actor&&payload.actor!==expected)){
          return {ok:false,code:'ROLE',error:'当前身份无权执行此操作，请核对负责人和演示身份。'};
        }
        const before=clone(tasks);
        const result=fn(...args);
        if(result.ok&&!result.saved){tasks=before;return storageError}
        return result;
      };
    }

    function nextTaskId(dateObj){
      const d=dateObj instanceof Date?dateObj:new Date();
      const stamp=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate());
      const prefix='HS-'+stamp+'-';
      let maxSeq=0;
      for(const t of tasks){
        if(t.taskId.startsWith(prefix)){
          const num=parseInt(t.taskId.slice(prefix.length),10);
          if(Number.isFinite(num)&&num>maxSeq)maxSeq=num;
        }
      }
      return prefix+pad(maxSeq+1,3);
    }

    function getPersona(){
      return PERSONAS.find(p=>p.id===currentPersonaId)||PERSONAS[0];
    }

    function setPersona(id){
      const found=PERSONAS.find(p=>p.id===id);
      if(!found)return getPersona();
      currentPersonaId=found.id;
      adapter.write(ROLE_KEY,found.id);
      return found;
    }

    function canAdmin(persona=getPersona()){
      return persona.role==='admin'||persona.role==='all';
    }

    function canInspect(task,persona=getPersona()){
      if(persona.role==='all')return true;
      return persona.role==='inspector'&&(!task||persona.name===task.assignee);
    }

    function list(filters={}){
      const assignee=cleanText(filters.assignee);
      const status=cleanText(filters.status);
      const regionId=cleanText(filters.regionId);
      const returnedOnly=Boolean(filters.returnedOnly);
      return tasks.filter(t=>{
        if(assignee&&assignee!=='all'&&t.assignee!==assignee)return false;
        if(status&&status!=='all'){
          if(status==='returned'){
            if(!(t.status==='in_progress'&&t.returnedCount>0))return false;
          }else if(t.status!==status)return false;
        }
        if(regionId&&regionId!=='all'&&t.regionId!==regionId)return false;
        if(returnedOnly&&!(t.status==='in_progress'&&t.returnedCount>0))return false;
        return true;
      }).sort((a,b)=>{
        const sa=STATUS[a.status].order,sb=STATUS[b.status].order;
        if(sa!==sb)return sa-sb;
        return b.updatedAt.localeCompare(a.updatedAt);
      }).map(clone);
    }

    function getById(taskId){
      const found=tasks.find(t=>t.taskId===taskId);
      return found?clone(found):null;
    }

    function findByTarget(regionId,sceneIds,tileCode){
      const key=makeTargetKey(regionId,sceneIds,tileCode);
      return tasks.filter(t=>t.targetKey===key).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(clone);
    }

    function findActiveByTarget(regionId,sceneIds,tileCode){
      const key=makeTargetKey(regionId,sceneIds,tileCode);
      const found=tasks.find(t=>t.targetKey===key&&t.status!=='completed');
      return found?clone(found):null;
    }

    function findByRegion(regionId,sceneIds){
      const s=Array.isArray(sceneIds)?sceneIds:[];
      return tasks.filter(t=>
        t.regionId===cleanText(regionId)&&
        (!s.length||(t.sceneIds[0]===cleanText(s[0])&&t.sceneIds[1]===cleanText(s[1])))
      ).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(clone);
    }

    function summary(){
      const today=todayDate(0);
      const counts={total:tasks.length,pending:0,in_progress:0,submitted:0,completed:0,active:0,returned:0,overdue:0};
      for(const t of tasks){
        counts[t.status]++;
        if(t.status!=='completed'){
          counts.active++;
          if(t.dueAt&&t.dueAt<today)counts.overdue++;
        }
        if(t.status==='in_progress'&&t.returnedCount>0)counts.returned++;
      }
      return counts;
    }

    function createTask(payload,opts={}){
      const regionId=cleanText(payload?.regionId);
      const regionName=cleanText(payload?.regionName)||regionId;
      const sceneIds=Array.isArray(payload?.sceneIds)?payload.sceneIds.map(cleanText):[];
      const tileCode=cleanText(payload?.tileCode).toUpperCase();
      const assignee=cleanText(payload?.assignee);
      const dueAt=cleanText(payload?.dueAt);
      const requirement=cleanText(payload?.requirement);
      const actor=cleanText(payload?.actor)||'林致远';
      const errors={};

      if(!regionId||sceneIds.length<2||!sceneIds[0]||!sceneIds[1]||!tileCode){
        return {ok:false,code:'INVALID_TARGET',error:'研究区、两景影像编号或网格编码不完整，无法建单。',errors};
      }
      if(!ASSIGNEES.includes(assignee))errors.assignee='请选择或填写负责人。';
      if(!dueAt)errors.dueAt='请选择截止日期。';
      else if(!isValidDateString(dueAt))errors.dueAt='截止日期格式须为 YYYY-MM-DD。';
      if(!requirement)errors.requirement='请填写具体核查要求。';
      if(Object.keys(errors).length){
        return {ok:false,code:'VALIDATION_ERROR',error:Object.values(errors)[0],errors};
      }

      const targetKey=makeTargetKey(regionId,sceneIds,tileCode);
      const dup=tasks.find(t=>t.targetKey===targetKey&&t.status!=='completed');
      if(dup){
        return {
          ok:false,
          code:'DUPLICATE_ACTIVE',
          error:'该研究区网格已存在未完结任务（'+dup.taskId+'），请勿重复建单。',
          existing:clone(dup)
        };
      }

      const stamp=nowIso(opts.now);
      const task=sanitizeTask({
        taskId:nextTaskId(opts.now),
        regionId,
        regionName,
        sceneIds,
        dates:payload.dates||[],
        tileCode,
        tileIndex:payload.tileIndex,
        epsg:payload.epsg,
        utmBox:payload.utmBox,
        evidence:payload.evidence,validPixels:payload.validPixels,
        validRatio:payload.validRatio,
        changeKm2:payload.changeKm2,
        lossKm2:payload.lossKm2,
        gainKm2:payload.gainKm2,
        assignee,
        dueAt,
        requirement,
        status:'pending',
        conclusion:'',
        note:'',
        returnedCount:0,
        lastReturnReason:'',
        createdBy:actor,
        createdAt:stamp,
        updatedAt:stamp,
        completedAt:'',
        history:[{
          actor,
          role:'管理员',
          time:stamp,
          action:'创建任务',
          conclusion:'',
          note:'指派给 '+assignee+'，截止 '+dueAt+'；核查要求：'+requirement
        }]
      });
      tasks.unshift(task);
      const saved=persist();
      return {ok:true,task:clone(task),saved};
    }

    function startTask(taskId,payload={},opts={}){
      const task=tasks.find(t=>t.taskId===taskId);
      if(!task)return {ok:false,code:'NOT_FOUND',error:'未找到对应巡查任务。'};
      if(task.status!=='pending'){
        return {ok:false,code:'INVALID_STATUS',error:'仅「待处理」状态的任务可开始处理。'};
      }
      const actor=cleanText(payload.actor)||task.assignee;
      const note=cleanText(payload.note)||'已接单，开始核对影像与像元波段。';
      const stamp=nowIso(opts.now);
      task.status='in_progress';
      task.updatedAt=stamp;
      task.history.push({actor,role:'巡查员',time:stamp,action:'开始处理',conclusion:'',note});
      const saved=persist();
      return {ok:true,task:clone(task),saved};
    }

    function submitFeedback(taskId,payload={},opts={}){
      const task=tasks.find(t=>t.taskId===taskId);
      if(!task)return {ok:false,code:'NOT_FOUND',error:'未找到对应巡查任务。'};
      if(task.status!=='in_progress'){
        return {ok:false,code:'INVALID_STATUS',error:'请先将任务置为「处理中」再提交核查反馈。'};
      }
      const conclusion=cleanText(payload.conclusion);
      const note=cleanText(payload.note);
      const actor=cleanText(payload.actor)||task.assignee;
      const errors={};
      if(!CONCLUSIONS.includes(conclusion))errors.conclusion='请选择核查结论后再提交。';
      if(!note)errors.note='请填写文字核查说明（如现场判读依据或影像问题）。';
      if(Object.keys(errors).length){
        return {ok:false,code:'VALIDATION_ERROR',error:Object.values(errors)[0],errors};
      }
      const stamp=nowIso(opts.now);
      const isResubmit=task.returnedCount>0;
      task.status='submitted';
      task.conclusion=conclusion;
      task.note=note;
      task.updatedAt=stamp;
      task.history.push({
        actor,
        role:'巡查员',
        time:stamp,
        action:isResubmit?'补充提交验收':'提交核查结果',
        conclusion,
        note
      });
      const saved=persist();
      return {ok:true,task:clone(task),saved};
    }

    function returnTask(taskId,payload={},opts={}){
      const task=tasks.find(t=>t.taskId===taskId);
      if(!task)return {ok:false,code:'NOT_FOUND',error:'未找到对应巡查任务。'};
      if(task.status!=='submitted'){
        return {ok:false,code:'INVALID_STATUS',error:'仅「待验收」状态的任务可退回重查。'};
      }
      const reason=cleanText(payload.reason);
      if(!reason){
        return {ok:false,code:'VALIDATION_ERROR',error:'退回任务必须填写具体退回原因。',errors:{reason:'退回任务必须填写具体退回原因。'}};
      }
      const actor=cleanText(payload.actor)||'林致远';
      const stamp=nowIso(opts.now);
      task.status='in_progress';
      task.returnedCount+=1;
      task.lastReturnReason=reason;
      task.updatedAt=stamp;
      task.history.push({
        actor,
        role:'管理员',
        time:stamp,
        action:'退回处理中',
        conclusion:'',
        note:reason
      });
      const saved=persist();
      return {ok:true,task:clone(task),saved};
    }

    function approveTask(taskId,payload={},opts={}){
      const task=tasks.find(t=>t.taskId===taskId);
      if(!task)return {ok:false,code:'NOT_FOUND',error:'未找到对应巡查任务。'};
      if(task.status!=='submitted'){
        return {ok:false,code:'INVALID_STATUS',error:'仅「待验收」状态的任务可执行验收完成。'};
      }
      const actor=cleanText(payload.actor)||'林致远';
      const note=cleanText(payload.note)||'未填写验收意见';
      const stamp=nowIso(opts.now);
      task.status='completed';
      task.completedAt=stamp;
      task.updatedAt=stamp;
      task.history.push({
        actor,
        role:'管理员',
        time:stamp,
        action:'验收完成',
        conclusion:task.conclusion,
        note
      });
      const saved=persist();
      return {ok:true,task:clone(task),saved};
    }

    function csvCell(v){
      const raw=String(v==null?'':v);
      const s=typeof v==='string'&&/^\s*[=+@-]/.test(raw)&&!Number.isFinite(Number(raw))?"'"+raw:raw;
      return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
    }

    function toTasksCsv(listItems=list()){
      const header=[
        '任务编号','研究区ID','研究区','网格','早期影像','晚期影像','UTM_EPSG',
        '左界米','上界米','右界米','下界米','有效像元比例_%','水转陆_km2','陆转水_km2','总变化_km2',
        '负责人','截止日期','任务状态','核查结论','最新反馈说明','核查要求','退回次数','流转记录条数','最近动作','创建时间','更新时间','验收完成时间','数据模式','建单时判读依据'
      ];
      const rows=[header.map(csvCell).join(',')];
      for(const t of listItems){
        const last=t.history[t.history.length-1];
        const box=t.utmBox.length===4?t.utmBox.map(n=>Number(n).toFixed(2)):['','','',''];
        rows.push([
          t.taskId,t.regionId,t.regionName,t.tileCode,t.sceneIds[0]||'',t.sceneIds[1]||'',t.epsg||'',
          ...box,(t.validRatio*100).toFixed(1),t.lossKm2.toFixed(3),t.gainKm2.toFixed(3),t.changeKm2.toFixed(3),
          t.assignee,t.dueAt,STATUS[t.status]?.label||t.status,t.conclusion||'未提交',t.note,t.requirement,
          t.returnedCount,t.history.length,last?last.action:'',t.createdAt,t.updatedAt,t.completedAt,adapter.label,t.evidence
        ].map(csvCell).join(','));
      }
      return '\ufeff'+rows.join('\r\n');
    }

    function toHistoryCsv(items=list()){
      const rows=[['任务编号','研究区','网格','早期影像','晚期影像','序号','操作时间','操作者','身份','动作','核查结论','意见/原因']];
      for(const t of items)t.history.forEach((h,i)=>rows.push([t.taskId,t.regionName,t.tileCode,...t.sceneIds,i+1,h.time,h.actor,h.role,h.action,h.conclusion,h.note]));
      return '\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
    }

    load();
    return {
      STORAGE_KEY,ROLE_KEY,CONCLUSIONS,STATUS,ASSIGNEES,PERSONAS,
      get storeOK(){return storeOK;},
      get modeLabel(){return adapter.label;},
      setAdapter(next){adapter=next;return load();},
      reload:load,
      getPersona,setPersona,canAdmin,canInspect,
      list,getById,findByTarget,findActiveByTarget,findByRegion,summary,
      createTask:guarded(createTask,true,true),startTask:guarded(startTask,false),
      submitFeedback:guarded(submitFeedback,false),returnTask:guarded(returnTask,true),
      approveTask:guarded(approveTask,true),toTasksCsv,toHistoryCsv,sync,
      makeTargetKey,todayDate,nowIso
    };
  }

  const defaultStore=createStore();
  return Object.assign(defaultStore,{
    createStore,
    createLocalStorageAdapter,
    createMemoryAdapter
  });
});
