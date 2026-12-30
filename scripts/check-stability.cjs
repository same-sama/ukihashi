const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');

// Use with check-workspace.cjs APP OUTPUT --stability. Only isolated, loopback services.
module.exports = async ({ api, ui, call, data, output, sleep, waitFor }) => {
  const requests = new Map();
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
    const {model} = JSON.parse(body);
    requests.set(model, res);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
  const shot = async name => fs.writeFileSync(path.join(output,name+'.png'),
    Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  const cases = [
    ['zh-CN','light',1080,'运行','添加协作 Agent','桌面端 / 外部窗口'],
    ['en-US','dark',1280,'Runs','Add agent','Desktop & Window'],
    ['ja-JP','light',1080,'実行','エージェントを追加','デスクトップ / 外部窓'],
  ];
  const report = [];
  const click = expr => ui('('+expr+').click()');
  const find = name => 'Array.from(document.querySelectorAll("button")).find(b=> b.offsetWidth && [b.title,b.innerText.trim(),b.ariaLabel].includes('+JSON.stringify(name)+'))';
  const dialog = 'document.querySelector(".ukihashi-modal > *,dialog[open]")';
  const esc = async () => {
    for(const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await sleep(240);
  };
  const probe = () => ui(`(() => {
    const rect = el => {
      if (!el) return null;
      const {x,y,width,height} = el.getBoundingClientRect();
      return [x,y,width,height].map(Math.round);
    };
    const all = q => [...document.querySelectorAll(q)].filter(el=>el.offsetWidth);
    const timeline = document.querySelector('.ukihashi-timeline');
    return {
      rows: all('aside [class~="group/member"]').map(rect),
      runs: all('[data-run-card-id]').map(rect),
      menu: rect(document.querySelector('[data-chat-header] .lucide-ellipsis')?.closest('button')),
      send: rect(document.querySelector('[data-drop-zone=composer] .group\\\\/send')),
      composer: rect(document.querySelector('[data-drop-zone=composer]')),
      timeline: rect(timeline), overflow: timeline && timeline.scrollWidth-timeline.clientWidth,
      actions: all('[data-live-agent] [data-stop-agent]').map(b=>[b.closest('[data-live-agent]').dataset.liveAgent, ...rect(b)]),
      approval: document.querySelector('[data-chat-composer-stack] [role=alert] span[title]')?.title,
      copy: rect(window.testCopy),
      scroll: timeline && [timeline.scrollTop,timeline.scrollHeight-timeline.clientHeight],
      modal: rect(${dialog}),
      panel: rect(document.querySelector('.ukihashi-inspector-in')),
    }
  })()`);
  try {
    for(const [language,theme,width,runs,add,mcp] of cases) {
      const settings = (await api('bootstrap')).appSettings;
      await api('updateAppSettings',{...settings, language,theme});
      if (process.argv.includes('--notices')) {
        const {room, agents} = (await api('createRoom', {
          name:'Notice '+language,mode:'peer',peerStrategy:'mention',
          agents:[{name:'Codex',provider:'openai_api',model:'notice-test',baseUrl,role:'peer'}],
        })).snapshot;
        await api('selectRoom',room.id);
        await call('Emulation.setDeviceMetricsOverride',{width,height:700,deviceScaleFactor:1,mobile:false});
        await call('Page.reload');
        await waitFor(()=>ui('Boolean(document.querySelector("[data-chat-header]"))'),'chat ready');
        const fail = async (message, count) => {
          requests.clear();
          await api('wakeAgent',room.id,agents[0].id);
          await waitFor(()=>requests.has('notice-test'),'request');
          const res = requests.get('notice-test');
          res.writeHead(400,{'content-type':'application/json'});
          res.end(JSON.stringify({error:{message}}));
          await waitFor(async()=> (await api('selectRoom',room.id)).messages.filter(m=>m.metadata?.errorCode).length===count,'failed run');
          await sleep(320);
        };
        const notice = 'document.querySelector("[data-run-notice]")';
        await fail('timeout /Applications/private-test-1',1);
        assert.equal(await ui(notice+'.dataset.runNotice'),'runTimeout');
        await fail('timeout /Applications/private-test-2',2);
        assert.equal(await ui('document.querySelectorAll("[data-run-notice]").length'),1);
        await fail("You've hit your usage limit. Upgrade to Pro or try again at 6:30 PM.",3);
        await sleep(320);
        const summary = await ui(notice+'.innerText');
        console.log(language,summary);
        assert.equal(await ui('document.querySelectorAll("[data-run-notice]").length'),1);
        assert.equal(await ui(notice+'.dataset.runNotice'),'runQuota');
        assert.ok(await ui('Boolean(document.querySelector("[data-chat-composer-stack] [data-run-notice]"))'));
        assert.match(summary,/6:30 PM/);
        assert.doesNotMatch(summary,/Applications|Upgrade|重试\s*$.*重试|执行失败/);
        await shot(language+'-quota');
        await click(notice+'.querySelector("button[aria-expanded]")');
        await sleep(150);
        const log = await ui(notice+'.querySelector("pre").innerText');
        for (const part of ['private-test-1','private-test-2','Upgrade','异常熔断']) assert.ok(log.includes(part),part);
        await shot(language+'-details');
        report.push({language,summary});
        continue;
      }
      const agents = ['Alpha','Beta','Gamma','LongAgentNameForLayoutRegressionWithNoBreaks'].map((name,i)=>({
        name, provider:'openai_api', model:'qa-'+i, baseUrl, role:'peer'
      }));
      const {room,agents:members} = (await api('createRoom',{name:'Layout '+language,mode:'peer',peerStrategy:'mention',
        agents:[...agents,...['Stream1','Stream2'].map(name=>({name,provider:'mock',role:'peer'}))]})).snapshot;
      const id = room.id;
      const config = await api('getMcpBundle',id);
      assert.match(config.serverUrl,/^http:\/\/127\.0\.0\.1:/);
      const rpc = async (name,args) => {
        const response = await fetch(config.serverUrl+'/mcp',{method:'POST',headers:{
          'Content-Type':'application/json',Authorization:'Bearer '+config.localToken
        },body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{roomId:id,...args}}})});
        const data = await response.json();
        if(!data.result || data.result.isError) throw Error(name+' rejected');
        return JSON.parse(data.result.content[0].text);
      };
      const external = await Promise.all(['WorkerX','WorkerY'].map(agentName=>rpc('ukihashi_join',{agentName})));
      await api('selectRoom',id);
      await call('Emulation.setDeviceMetricsOverride',{width,height:700,deviceScaleFactor:1,mobile:false});
      await call('Page.reload');
      await sleep(850);
      await ui("navigator.clipboard.writeText=async()=>{};void 0");
      assert.equal((await probe()).panel,null);
      await click('document.querySelector("[data-chat-header] .lucide-panel-right").closest("button")');
      await sleep(230);
      await click(find(runs));
      await sleep(500);
      const record = {language,theme,width};
      report.push(record);
      const sample = async name => { record[name] = await probe(); await shot(language+'-'+name); };
      await sample('start');
      requests.clear();
      const wake = list => Promise.all(list.map(a=>api('wakeAgent',id,a.id)));
      await wake(members.slice(0,4));
      await waitFor(()=>requests.size===4,'four local requests');
      await sleep(300);
      await sample('working');
      const ask = ({me,sessionKey})=>rpc('ukihashi_exec_guarded',{
        agentName:me.name,sessionKey,command:'echo layout-check && pwd'
      });
      const approve = [ask(external[0])];
      await waitFor(async()=> (await probe()).approval?.includes('WorkerX'),'first approval');
      await sleep(200);
      await sample('first');
      approve.push(ask(external[1]));
      await waitFor(async()=> (await api('selectRoom',id)).approvals.filter(a=>a.status==='pending').length===2,'two approvals');
      await sleep(350);
      await sample('approval');
      await wake(members.slice(4,6));
      await sleep(95);
      await sample('streams');
      await sleep(700);
      await sample('afterStreams');
      const toggle = 'document.querySelector("[data-approval-toggle]")';
      await click(toggle);
      await sleep(200);
      assert.ok(await ui('document.querySelector("[data-run-card-id] [aria-expanded=true]").closest("[data-run-card-id]").innerText.includes("echo layout-check")'));
      await click(toggle);
      for(const a of (await api('selectRoom',id)).approvals.filter(a=>a.status==='pending')) await api('resolveApproval',a.id,'rejected');
      await Promise.all(approve);
      await sleep(330);
      await sample('resolved');
      for(const i of [2,0,3,1]) {
        const res = requests.get('qa-'+i);
        res.writeHead(i===3 ? 400 : 200,{'content-type':'application/json'});
        res.end(JSON.stringify(i===3 ? {error:{message:'Layout test error'}} :
          {choices:[{message:{role:'assistant',content:'Result '+i+' [DONE]'}}]}));
        await sleep(260);
        record['finish'+i] = await probe();
      }
      await sleep(450);
      await sample('done');
      await click(find(add)); await sleep(320);
      await sample('cli');
      await click('Array.from(document.querySelectorAll("button")).find(b=>b.innerText.includes('+JSON.stringify(mcp)+'))');
      await sleep(250);
      await sample('mcp');
      const label = {'zh-CN':'复制指令','en-US':'Copy prompt','ja-JP':'指令をコピー'}[language];
      await ui('window.testCopy = '+find(label)+';navigator.clipboard.writeText=async()=>{throw Error("Denied")};void 0');
      record.copyStart = await probe();
      await click('window.testCopy'); await sleep(150);
      await sample('retry');
      await ui('navigator.clipboard.writeText=async()=>{};void 0');
      await click('window.testCopy'); await sleep(170);
      await sample('copied');
      await esc();
      await click('document.querySelector("[aria-keyshortcuts*=\\"Meta+K\\"]")'); await sleep(270);
      await sample('commands'); await esc();
      const title = {'zh-CN':'房间设置与共享规范','en-US':'Room settings & shared rules','ja-JP':'ルーム設定と共有ルール'}[language];
      const row = await ui('document.querySelector("aside [aria-current=page]").getBoundingClientRect().toJSON()');
      await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:row.x+10,y:row.y+row.height/2});
      await sleep(150);
      await click(find(title)); await sleep(300);
      await sample('settings'); await esc();
      for (const k of ['working','first','approval','streams','afterStreams','resolved','finish2','finish0','finish3','finish1','done']) {
        for(const field of ['rows','runs','menu','send','composer','panel','overflow']) {
          assert.deepEqual(record[k][field],record.start[field],language+' '+k+' '+field);
        }
        for (const action of record[k].actions) {
          const old = record.working.actions.find(a=>a[0]===action[0]);
          if(old) assert.deepEqual(action,old,k+' stop button');
        }
      }
      assert.equal(record.working.actions.length,4);
      assert.equal(record.streams.actions.length,6);
      assert.equal(record.afterStreams.actions.length,4);
      assert.equal(record.approval.approval,record.first.approval);
      assert.ok(record.cli.modal && record.copyStart.copy);
      assert.deepEqual(record.cli.modal,record.mcp.modal);
      assert.deepEqual(record.copyStart.copy,record.retry.copy);
      assert.deepEqual(record.copyStart.copy,record.copied.copy);
      assert.ok(record.commands.modal && record.settings.modal);
      if (language === 'zh-CN') {
        await call('Page.reload');
        await sleep(950);
        const pending = ask(external[0]);
        await waitFor(async()=> (await probe()).approval?.includes('WorkerX'),'closed approval');
        assert.equal((await probe()).panel,null);
        const approval = (await api('selectRoom',id)).approvals.find(a=>a.status==='pending');
        await api('resolveApproval',approval.id,'rejected');
        await pending;
        const image = await api('saveAttachment',{roomId:id,fileName:'layout.png',mimeType:'image/png',
          dataBase64:fs.readFileSync(path.join(output,language+'-working.png')).toString('base64')});
        await ui(`(() => {
          window.framesSeen = {};
          const timeline = document.querySelector('.ukihashi-timeline');
          const observer = new MutationObserver(()=>{
            for(const el of timeline.querySelectorAll('[aria-busy=true],[class~="group/img"]')) {
              window.framesSeen[el.ariaBusy ? 'loading' : 'ready'] = [el.offsetWidth,el.offsetHeight];
            }
          });
          observer.observe(timeline,{childList:true,subtree:true});
        })()`);
        await api('postMessage',{roomId:id,body:'Preview',attachments:[image]});
        await waitFor(()=>ui('window.framesSeen.ready'),'image preview');
        record.frames = await ui('window.framesSeen');
        assert.deepEqual(record.frames.loading,record.frames.ready);
        const history = await api('postMessage',{roomId:id,body:'Reading history.\n'.repeat(400)});
        await sleep(450);
        const anchor = 'document.getElementById("msg-'+history.id+'")';
        await ui(anchor+'.scrollIntoView({block:"start",behavior:"instant"});document.querySelector(".ukihashi-timeline").scrollTop -= 190');
        await sleep(350);
        const top = () => ui('Math.round('+anchor+'.getBoundingClientRect().top)');
        record.read = [await top()];
        requests.clear();
        await wake(members.slice(0,2));
        await waitFor(()=>requests.size===2,'concurrent history check');
        await sleep(320);
        record.read.push(await top());
        await api('postMessage',{roomId:id,body:'More history'});
        await sleep(250);
        record.read.push(await top());
        for(const res of requests.values()) {
          res.writeHead(200,{'content-type':'application/json'});
          res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'Finished [DONE]'}}]}));
        }
        await sleep(550);
        record.read.push(await top());
        console.log('history',record.read,'preview',record.frames);
        assert.equal(new Set(record.read).size,1);
      }
      console.log(language,'completed');
    }
  } catch(error) {
    await shot('failure');
    console.log('requests',requests.size);
    throw error;
  } finally {
    fs.writeFileSync(path.join(output,'bounds.json'),JSON.stringify(report,null,2));
    server.closeAllConnections();
    server.close();
  }
};
