const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
// node scripts/check-workspace.cjs /path/to/Ukihashi.app [screenshot-directory]
// Runs against an isolated packaged macOS profile with no live agent connections.
if (!process.argv[2]) throw Error('Pass the path of a packaged Ukihashi.app');
const data = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ukh-ui-')));
const output = process.argv[3] || data;
fs.mkdirSync(output, { recursive: true });
console.log('QA profile', data, 'screenshots', output);
const exe = path.join(process.argv[2], 'Contents/MacOS/Ukihashi');
const logs = fs.openSync(path.join(data, 'startup.log'), 'w');
const child = spawn(exe, ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], {
  env: {
    ...process.env,
    HOME: data, OPENAI_API_KEY: '',
    CODEX_HOME: path.join(data, '.codex'),
    UKIHASHI_USER_DATA_DIR: data,
    UKIHASHI_SCRATCH_DIR: path.join(data, 'scratch'),
    UKIHASHI_SYNC_GLOBAL_MCP: '0',
    SHELL: '/bin/sh',
    ZDOTDIR: data,
    UKIHASHI_PORT: process.argv.includes('--stability') ? '29380' : '29379',
  },
  stdio: ['ignore', logs, logs],
});
let ended = null,
  ws;
child.once('exit', (code, signal) => {
  ended = { code, signal };
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(check, description, ms = 12000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (ended) throw Error('Application exited ' + JSON.stringify(ended));
    try {
      const result = await check();
      if (result) return result;
    } catch {}
    await sleep(20);
  }
  throw Error('Timed out waiting for ' + description);
}
async function main() {
  const port = await waitFor(
    () => {
      const s = fs.readFileSync(path.join(data, 'DevToolsActivePort'), 'utf8');
      return Number(s.split('\n')[0]);
    },
    'packaged renderer',
    18000
  );
  const target = await waitFor(async () => {
    const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    return tabs.find((t) => t.type === 'page' && t.url.includes('app.asar/dist/index.html'));
  }, 'app archive page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  const pending = new Map();
  let id = 0;
  ws.addEventListener('message', (ev) => {
    const obj = JSON.parse(ev.data);
    if (pending.has(obj.id)) {
      const finish = pending.get(obj.id);
      pending.delete(obj.id);
      finish(obj);
    }
  });
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const index = ++id;
      pending.set(index, (r) => (r.error ? reject(Error(r.error.message)) : resolve(r.result)));
      ws.send(JSON.stringify({ id: index, method, params }));
    });
  const ui = async (expression) => {
    const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails)
      throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await waitFor(
    () => ui("Boolean(window.ukihashi && document.querySelector('button'))"),
    'first window'
  );
  const first = await ui(
    '(async()=>{const b=await window.ukihashi.bootstrap();return {data:b.storageInfo.userDataDir,rooms:b.rooms.length,title:document.title}})()'
  );
  if (first.data !== data || first.rooms !== 0) throw Error('Unexpected data profile');
  const assert = require('node:assert/strict');

  const api = (method, ...args) =>
    ui('window.ukihashi[' + JSON.stringify(method) + '](...' + JSON.stringify(args) + ')');
  const old = await api('bootstrap');
  assert.equal(old.storageInfo.userDataDir, data);
  assert.equal(old.rooms.length, 0);
  const stubCli = path.join(data, 'codex-test');
  fs.writeFileSync(stubCli, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  await api('updateAppSettings', {
    ...old.appSettings, language: 'zh-CN',
    cliOverrides: { ...old.appSettings.cliOverrides, codex: stubCli },
  });
  if (process.argv.includes('--composer')) {
    const {path:repoPath} = await api('createProjectDir',{parentDir:data,folderName:'Project',initGit:true});
    const {room,agents} = (await api('createRoom',{name:'Composer',repoPath,mode:'coordinator',agents:[
      {name:'Codex',role:'lead',provider:'codex_cli'},
      {name:'Reviewer',role:'worker',provider:'mcp_external'}
    ]})).snapshot;
    // The isolated stub never runs a model. Exercise the full-access label only.
    await api('setNativeAccess',room.id,agents[0].id,'codex_cli','danger-full-access');
    await api('createTask',room.id,{title:'检查输入框'});
    await api('selectRoom',room.id);
    await api('updateAppSettings',{...(await api('bootstrap')).appSettings,theme:'light'});
    await call('Emulation.setDeviceMetricsOverride',{width:1080,height:700,deviceScaleFactor:1,mobile:false});
    await call('Page.reload');
    const composer = 'document.querySelector("[data-drop-zone=composer]")';
    const input = composer+'.querySelector("textarea")';
    const add = composer+'.querySelector("button[aria-label=添加]")';
    const group = composer+'.querySelector("[role=group]")';
    const click = async expr => {
      const {x,y,width,height} = await ui(expr+'.getBoundingClientRect().toJSON()');
      for (const type of ['mousePressed','mouseReleased']) {
        await call('Input.dispatchMouseEvent',{type,x:x+width/2,y:y+height/2,button:'left',clickCount:1});
      }
      await sleep(190);
    };
    const shot = async name => fs.writeFileSync(path.join(output,name+'.png'),
      Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await waitFor(()=>ui('Boolean('+add+')'),'composer');
    await sleep(500);
    await shot('composer');
    assert.equal(await ui(composer+'.querySelectorAll(".lucide-paperclip,.lucide-at-sign,.lucide-hash,.lucide-search").length'),0);
    const color = await ui('getComputedStyle('+composer+'.querySelector("label:has(select)")).color');
    assert.equal(color,'rgb(102, 102, 102)');
    assert.ok(await ui(composer+'.innerText.includes("完全访问")'));
    const bounds = () => ui(add+'.getBoundingClientRect().toJSON()');
    const initial = await bounds();
    await click(add);
    await shot('add');
    assert.deepEqual(await bounds(),initial);
    assert.ok(await ui(group+'.getBoundingClientRect().bottom <= '+composer+'.getBoundingClientRect().top'));
    assert.ok(await ui(composer+'.nextElementSibling === null'));
    assert.equal(await ui(group+'.querySelectorAll("button").length'),4);
    await click(group+'.querySelectorAll("button")[3]');
    assert.match(await ui(group+'.innerText'),/配置模型与参数/);
    assert.match(await ui(group+'.innerText'),/交接到新房间/);
    await shot('agent-settings');
    await click(group+'.querySelector("button")');
    assert.deepEqual(await bounds(),initial);
    await click(group+'.querySelectorAll("button")[1]');
    await click(composer+'.querySelector("[role=option]")');
    assert.match(await ui(input+'.value'),/@/);
    await click(add);
    await click(group+'.querySelectorAll("button")[2]');
    await click(group+'.querySelector("button[title=检查输入框]")');
    assert.match(await ui(input+'.value'),/@.*#T-1「检查输入框」/);
    assert.ok(await ui('document.activeElement === '+input));
    await click(add);
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.ok(await ui('!'+group));
    await shot('insert');
    await click('document.querySelector("[data-chat-header] .lucide-panel-right").closest("button")');
    await sleep(400);
    await click('Array.from(document.querySelectorAll("button")).find(b=>b.offsetWidth && [b.title,b.innerText.trim(),b.ariaLabel].includes("运行"))');
    await waitFor(()=>ui('Boolean(document.querySelector("button[title^=默认基准分支]"))'),'branch selector');
    assert.ok(await ui(`Boolean(document.querySelector('button[title="派生新 Worktree 分支"]'))`));
    await shot('runs');
    console.log('Composer actions passed');
    return;
  }
  if (process.argv.includes('--stability')) {
    return require('./check-stability.cjs')({ api, ui, call, data, output, sleep, waitFor });
  }
  const project = (
    await api('createProjectDir', { parentDir: data, folderName: 'Ukihashi', initGit: true })
  ).path;
  const other = (await api('createRoom', { name: '独立验收', mode: 'peer', agents: [] })).snapshot;
  const [extra] = await api('createTask', other.room.id, { title: '检查另一个房间' });
  await api('updateTask', other.room.id, extra.id, { status: 'review' });
  const q = (
    await api('createRoom', {
      name: '搜索体验优化',
      repoPath: project,
      mode: 'peer',
      agents: ['Codex', 'Claude'].map((name) => ({ name, role: 'peer', provider: 'mcp_external' })),
    })
  ).snapshot;
  await api('postMessage', { roomId: q.room.id, body: '先修复中文输入法误触，再补上回归测试。' });
  const planned = [];
  for (const [i, title] of [
    '修复输入法误触',
    '补齐键盘导航',
    '优化空结果提示',
    '保存搜索历史',
    '添加清除按钮',
    '适配深色模式',
    '搜索框自动聚焦',
  ].entries()) {
    let t = (
      await api('createTask', q.room.id, {
        title,
        assignedAgentId: q.agents[i % 2].id,
        isolatedWorktree: i === 1,
      })
    ).find((t) => t.title === title);
    planned.push(t);
    if (i === 1 || i === 3) await api('dispatchTask', q.room.id, t.id, t.assignedAgentId);
    if (i < 2 || i > 3)
      await api('updateTask', q.room.id, t.id, {
        status: i === 0 ? 'in_progress' : i === 1 ? 'review' : 'done',
      });
  }
  const tr = (await api('refreshWorktrees', q.room.id)).find((w) => w.id === planned[1].worktreeId);
  assert.ok(tr?.worktreePath?.startsWith(project + '/'));
  fs.writeFileSync(
    path.join(tr.worktreePath, 'KeyboardNav.tsx'),
    'export function nextIndex(index: number, count: number) {\n  if (!count) return -1;\n  return (index + 1) % count;\n}\n'
  );
  const docs = path.join(tr.worktreePath, 'round2-test');
  fs.mkdirSync(docs);
  fs.writeFileSync(
    path.join(docs, 'characters.md'),
    [
      '# 《海雾来信》人物小传',
      '',
      '> 第一幕围绕一封寄往旧灯塔的信展开。',
      '',
      '## 一、林若',
      '',
      '- **姓名**：林若，二十七岁，灯塔维护员。',
      '- **动机**：她想找回最后一班渡轮的航行日志，弄清楚那天晚上是谁把废弃多年的灯塔重新点亮，又是谁在天亮前擦掉了值班表上的名字。',
      '- **习惯**：收集搁浅在礁石旁的漂流瓶。',
      '',
      '## 二、沈屿',
      '',
      '- **姓名**：沈屿，三十四岁，海事档案员。',
      '- **动机**：在港口重建前，他必须找出旧图纸中消失的第三条航道。他知道那条航道确实存在，因为他小时候跟着父亲走过一次。',
      '',
      '## 两人的关系',
      '',
      '林若保管着钥匙，沈屿知道门在哪里。',
      '',
      '## 备注',
      '',
      '第一次见面时，两人都没有提起那封信。',
      '',
    ].join('\n')
  );
  fs.writeFileSync(path.join(docs, 'outline.md'), '## 大纲\n第一幕\n第二幕\n');
  fs.writeFileSync(path.join(docs, 'notes.md'), '## 备忘\n');
  await ui("localStorage.setItem('ukihashi:inspectorWidth', '550')");
  await api('refreshWorktrees', q.room.id);
  await call('Page.reload');
  await sleep(1050);
  const shot = async (n, w = 1280) => {
    await call('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: w === 1080 ? 700 : 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(500);
    fs.writeFileSync(
      path.join(output, n + '.png'),
      Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64')
    );
  };
  const click = async (s) => {
    const target = `Array.from(document.querySelectorAll('button')).find(b=>b.offsetWidth && !b.disabled &&
      [b.title,b.getAttribute('aria-label'),b.textContent.trim()].includes(${JSON.stringify(s)}))`;
    await waitFor(() => ui('Boolean(' + target + ')'), 'button ' + s);
    await ui(target + '.click()');
  };
  const openRightPanel = () => click('展开右侧工作台（文件 / 终端 / 变更 / 任务 / 运行）');
  const checkClosed = async () => assert.equal(await ui("document.querySelector('.ukihashi-inspector-in') === null"), true);
  await checkClosed();
  await shot('room');
  await openRightPanel();
  await waitFor(() => ui("Boolean(document.querySelector('.ukihashi-inspector-in'))"), 'open inspector');
  await ui("localStorage.setItem('ukihashi:inspectorOpen', 'true')");
  const test = async (expr) => assert.ok(await ui('Boolean(' + expr + ')'), expr);
  await test(
    "!document.querySelector('.room-overview,button[aria-label=待处理],button[aria-label=概览]')"
  );
  await test(`Array.from(document.querySelectorAll('article .prose-ukihashi')).some(el =>
    el.innerText.includes('请认领并推进任务「保存搜索历史」') && el.innerText.includes('ukihashi_update_task'))`);
  await test(
    "!document.querySelector('article details') && !document.body.innerText.includes('已派发任务')"
  );
  // Inspect both local GUI prompt paths without changing the clipboard or clients.
  await ui('navigator.clipboard.writeText=async value=>{window.guiPrompt=value};void 0');
  await click('添加协作 Agent');
  await sleep(300);
  // CLI mode stays usable even with no local history. Keep the real clipboard untouched.
  await test("document.querySelector('button[aria-pressed=true]') && document.body.innerText.includes('新建会话')");
  await shot('cli-new', 1080);
  await ui(`document.querySelector('select[aria-label="OpenAI Codex"]').closest('[role=button]').click()`);
  await waitFor(() => ui("!document.body.innerText.includes('恢复历史对话')"), 'new CLI member');
  const withFresh = (await api('selectRoom', q.room.id)).agents;
  const fresh = withFresh.find(a => a.name === 'Codex-2');
  assert.ok(fresh && fresh.sessionId === null && fresh.provider !== 'mcp_external');
  assert.equal(withFresh.find(a => a.id === q.agents[0].id).provider, 'mcp_external');
  await api('deleteAgent', q.room.id, fresh.id);
  await click('添加协作 Agent');
  await click('接入当前会话');
  await test("document.querySelector('#cli-member') && !document.querySelector('button[title*=rollout]')");
  await click('Gemini');
  await waitFor(() => ui("!document.body.innerText.includes('已将 Codex-2 加入房间')"), 'previous toast to close');
  await shot('cli-running', 1080);
  await click('复制接入指令');
  await test("window.guiPrompt.includes(" + JSON.stringify('join-existing "' + q.room.id + '" "Gemini"') +
    ") && !window.guiPrompt.includes('--progress')");
  await ui("Array.from(document.querySelectorAll('label')).find(el=>el.innerText.includes('分享一次简短进度')).querySelector('input').click()");
  await click('复制接入指令');
  await test("window.guiPrompt.includes('--progress')");
  assert.equal((await api('selectRoom', q.room.id)).agents.length, 2);
  await click('恢复历史对话');
  await waitFor(() => ui("document.body.innerText.includes('未找到本机历史对话')"), 'empty CLI history');
  const saved = 'e41d8975-1b88-4a5b-a42b-0df6ef292eba';
  const codexDir = path.join(data, '.codex', 'sessions');
  fs.mkdirSync(codexDir, { recursive: true });
  fs.writeFileSync(path.join(codexDir, 'rollout-' + saved + '.jsonl'), [
    { type: 'session_meta', payload: { id: saved, cwd: project, git: { branch: 'main' } } },
    { type: 'event_msg', payload: { type: 'user_message', message: '优化搜索框的键盘导航' } },
  ].map(row => JSON.stringify(row)).join('\n'));
  const claudeDir = path.join(data, '.claude', 'projects', 'demo');
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(path.join(claudeDir, 'demo.jsonl'), JSON.stringify({
    sessionId: 'claude-saved', cwd: project, type: 'user', message: { content: '补齐深色模式测试' }
  }));
  await ui("Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='刷新' && b.closest('.ukihashi-floating')).click()");
  const historyRow = "Array.from(document.querySelectorAll('button')).find(b=>b.title.includes(" + JSON.stringify(saved) + "))";
  await waitFor(() => ui("Boolean(" + historyRow + ") && document.body.innerText.includes('补齐深色模式测试')"), 'two CLI histories');
  await ui(historyRow + '.click()');
  await shot('cli-history', 1080);
  assert.equal((await api('selectRoom', q.room.id)).agents.length, 2);
  await click('原会话已关闭，加入房间');
  await waitFor(() => ui("!document.body.innerText.includes('恢复历史对话')"), 'history confirmation');
  const afterImport = (await api('selectRoom', q.room.id)).agents;
  const linked = afterImport.find(a => a.sessionId === saved);
  assert.equal(linked.provider, 'codex_app_server');
  assert.equal(linked.name, 'Codex-2');
  assert.equal(afterImport.find(a => a.id === q.agents[0].id).provider, 'mcp_external');
  await assert.rejects(api('upsertAgent', {
    roomId: other.room.id, name: 'Duplicate', provider: 'codex_cli', sessionId: saved,
  }), /已绑定/);
  await click('添加协作 Agent');
  await click('恢复历史对话');
  await waitFor(() => ui(historyRow + '?.disabled'), 'already linked history');
  await api('deleteAgent', q.room.id, linked.id);
  console.log('Packaged CLI new, active terminal, history, confirmation and duplicate binding checks passed');
  await ui(
    `Array.from(document.querySelectorAll('button')).find(el=>el.textContent.includes('桌面端 / 外部窗口')).click()`
  );
  await waitFor(() => ui("document.body.innerText.includes('终端指令（免配置）')"), 'local GUI picker');
  await shot('gui-terminal');
  await test("!document.querySelector('[role=tooltip]')");
  const clientCard =
    "Array.from(document.querySelectorAll('[role=button][aria-pressed]')).find(el=>el.querySelector('button') && el.offsetWidth)";
  await test(clientCard);
  await test(
    "!['已在线监听','MCP 已就绪','粘贴指令接入','原生状态探针','重测'].some(text=>document.body.innerText.includes(text))"
  );
  await ui(clientCard + ".querySelector('button').click()");
  await sleep(120);
  await test(
    "window.guiPrompt.includes('ukihashi-cli.cjs join') && window.guiPrompt.includes(" +
      JSON.stringify(q.room.id) +
      ')'
  );
  await test("!window.guiPrompt.includes('join-existing')");
  await click('已有会话');
  await ui("document.querySelector('button[aria-label=已有会话]').focus()");
  await shot('gui-existing');
  await ui(clientCard + ".querySelector('button').click()");
  await test("window.guiPrompt.includes('join-existing') && !window.guiPrompt.includes('--progress')");
  await ui(
    "Array.from(document.querySelectorAll('label')).find(el=>el.innerText.includes('分享一次简短进度')).click()"
  );
  await click('复制指令');
  await test("window.guiPrompt.includes('join-existing') && window.guiPrompt.includes('--progress')");
  await click('原生 MCP');
  await ui(clientCard + ".querySelector('button').click()");
  await test(
    "window.guiPrompt.includes('sessionMode') && window.guiPrompt.includes('existing') && window.guiPrompt.includes('isProgress: true') && !window.guiPrompt.includes('ukihashi-cli')"
  );
  await click('新会话');
  await click('已有会话');
  await shot('gui-existing-mcp', 1080);
  await test(
    "Array.from(document.querySelectorAll('[role=dialog] pre')).every(el=>el.scrollWidth<=el.clientWidth+1)"
  );
  await test("document.body.innerText.includes('排队发送')");
  await click('复制指令');
  await test("window.guiPrompt.includes('sessionMode') && !window.guiPrompt.includes('isProgress')");
  await click('新会话');
  await shot('gui-native');
  await ui(clientCard + ".querySelector('button').click()");
  await test(
    "window.guiPrompt.includes('ukihashi_join(') && !window.guiPrompt.includes('ukihashi-cli') && window.guiPrompt.includes(" +
      JSON.stringify(q.room.id) +
      ')'
  );
  await ui("window.guiPrompt=''");
  await click('复制指令');
  await test(
    "window.guiPrompt.includes('ukihashi_wait_for_turn') && !window.guiPrompt.includes('ukihashi-cli')"
  );
  await click('MCP 与 Hook 设置');
  await waitFor(
    () =>
      ui(
        "document.body.innerText.includes('本机客户端 MCP 配置') && document.body.innerText.includes('重测')"
      ),
    'advanced connection settings'
  );
  await test("document.body.innerText.includes('原生状态探针')");
  await api('updateAppSettings', { ...(await api('bootstrap')).appSettings, theme:'light' });
  await call('Page.reload');
  await sleep(1050);
  await checkClosed();
  await waitFor(()=>ui('Boolean(document.querySelector("button[title=切换到深色]"))'), 'light theme');
  await shot('light-start');
  const roomWidth = () => ui('document.querySelector("nav [aria-current=page]").getBoundingClientRect().width');
  const beforeHover = await roomWidth();
  await ui('document.querySelector("nav [aria-current=page]").focus()');
  assert.equal(await roomWidth(), beforeHover);
  await ui('document.activeElement.blur()');
  await openRightPanel();
  await click('工作区变更');
  await shot('changes');
  await click('round2-test/characters.md');
  await shot('compact-window');
  await test("document.querySelector('.diff-wrapped')?.innerText.includes('灯塔')");
  const capturePanel = async (name) => {
    const clip = await ui(`(()=>{
      const r=document.querySelector('.diff-toolbar').parentElement.getBoundingClientRect();
      return {x:r.left,y:r.top,width:r.width,height:r.height,scale:2};
    })()`);
    fs.writeFileSync(
      path.join(output, name + '.png'),
      Buffer.from((await call('Page.captureScreenshot', { format: 'png', clip })).data, 'base64')
    );
  };
  const fits = `Array.from(document.querySelectorAll('.diff-toolbar,.diff-wrapped, .diff-wrapped > div')).every(el => el.scrollWidth <= el.clientWidth+1)`;
  await test(fits);
  await capturePanel('compact');
  // Exercise path copying without overwriting the user's system clipboard.
  await ui('navigator.clipboard.writeText=async path=>{window.copiedPath=path};void 0');
  await click('复制文件路径');
  await test("window.copiedPath==='round2-test/characters.md'");
  await click('自动换行');
  await sleep(100);
  await test("!document.querySelector('.diff-wrapped')");
  await click('自动换行');
  await click('选择变更文件');
  await sleep(150);
  await test("document.querySelectorAll('.diff-picker [data-diff-file]').length===4");
  await capturePanel('files');
  await call('Input.insertText', { text: 'KeyboardNav' });
  await sleep(150);
  await test("document.querySelectorAll('.diff-picker [data-diff-file]').length===1");
  await click('KeyboardNav.tsx');
  await waitFor(() => ui(
    "!document.querySelector('.diff-picker') && document.querySelector('.diff-wrapped')?.innerText.includes('nextIndex')"
  ), 'selected diff content');
  await click('切换到深色');
  await waitFor(()=>ui('Boolean(document.querySelector("button[title=切换到浅色]"))'), 'dark theme');
  await shot('compact-dark');
  await click('在此行添加批注');
  await sleep(150);
  await call('Input.insertText', { text: '窄面板批注' });
  await click('添加批注');
  await sleep(150);
  await test("document.querySelector('.diff-toolbar').innerText.includes('发回 1')");
  await ui("document.querySelector('.diff-toolbar').parentElement.style.maxWidth='280px'");
  await sleep(120);
  await test(fits);
  await test("document.querySelector('.diff-toolbar [aria-expanded]').offsetWidth > 24");
  await click('选择变更文件');
  await sleep(120);
  await call('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
  });
  await call('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
  });
  await sleep(100);
  await test(
    "!document.querySelector('.diff-picker') && document.activeElement.getAttribute('aria-label')==='选择变更文件'"
  );
  await test(fits);
  await call('Page.reload');
  await waitFor(()=>ui('Boolean(document.querySelector("[data-chat-header]"))'), 'reloaded chat header');
  await checkClosed();
  await openRightPanel();
  await click('任务');
  await shot('ui-list', 1080);
  await click('新建任务');
  await sleep(250);
  await ui("document.querySelector('input[placeholder=输入任务标题…]').focus()");
  await call('Input.insertText', { text: '测试输入' });
  await ui(
    "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))"
  );
  await sleep(200);
  await test("document.querySelector('input[placeholder=输入任务标题…]').value==='测试输入'");
  await click('新建任务');
  await click('放大展开右侧栏');
  await shot('list-expanded');
  await test(
    "!document.querySelector('.task-columns,.board-switch') && document.querySelector('input[placeholder=筛选任务…]')"
  );
  const review = () => click('查看验收');
  await review();
  await waitFor(()=>ui("document.querySelector('dialog[open]')?.innerText.includes('nextIndex')"), 'review diff');
  await shot('ui-review', 1280);
  await test("document.querySelector('dialog[open]').innerText.includes('nextIndex')");
  await click('在此行添加批注');
  await sleep(200);
  await test("Array.from(document.querySelectorAll('dialog footer button')).every(n=>n.disabled)");
  await call('Input.insertText', { text: '请补上空列表的回归测试。' });
  await sleep(120);
  await click('添加批注');
  await shot('ui-notes', 1080);
  await test("document.querySelector('dialog').innerText.includes('请补上空列表')");
  await ui(
    "Array.from(document.querySelectorAll('dialog header button')).find(b=>b.textContent.includes('发回')).click()"
  );
  await sleep(350);
  await test("document.querySelector('dialog').innerText.includes('已发送批注')");
  await click('退回待办');
  await sleep(350);
  const state = await api('selectRoom', q.room.id);
  assert.equal(state.tasks.find((t) => t.id === planned[1].id).status, 'todo');
  assert.ok(state.messages.some((m) => m.body.includes('请补上空列表')));
  await api('updateTask', q.room.id, planned[1].id, { status: 'review' });
  await sleep(300);
  await review();
  await sleep(500);
  await click('通过验收');
  await sleep(450);
  assert.equal(
    (await api('selectRoom', q.room.id)).tasks.find((t) => t.id === planned[1].id).status,
    'done'
  );
  await api('updateTask', q.room.id, planned[2].id, { status: 'review' });
  await sleep(300);
  await review();
  await sleep(250);
  await test(
    "document.querySelector('dialog').innerText.includes('未关联独立工作区') && !document.querySelector('dialog .review-diff')"
  );
  await click('退回待办');
  await sleep(300);
  await click('切换到浅色');
  await waitFor(()=>ui('Boolean(document.querySelector("button[title=切换到深色]"))'), 'light theme');
  await shot('ui-light', 1080);
  await api('emergencyStop', q.room.id);
  await assert.rejects(api('wakeAgent', q.room.id, q.agents[0].id), /急停/);
  await assert.rejects(api('dispatchTask', q.room.id, planned[2].id, q.agents[0].id), /急停/);
  await api('togglePause', q.room.id);
  assert.equal((await api('selectRoom', q.room.id)).room.status, 'stopped');
  await api('postMessage', { roomId: q.room.id, body: '@Codex 保留备注' });
  for (const lang of ['en-US', 'ja-JP']) {
    await api('updateAppSettings', { ...old.appSettings, language: lang });
    await call('Page.reload');
    await sleep(1000);
    const latest = await api('selectRoom', q.room.id);
    assert.equal(latest.room.status, 'stopped');
    assert.ok(latest.agents.every((agent) => agent.status === 'idle'));
    assert.equal(latest.tasks.length, planned.length);
    assert.equal(latest.messages.at(-1).body, '@Codex 保留备注');
  }
  await api('updateAppSettings', { ...old.appSettings, language: 'zh-CN' });
  await call('Page.reload');
  await sleep(1000);
  const sessionProject = (
    await api('createProjectDir', {
      parentDir: data,
      folderName: 'Sessions',
      initGit: true,
    })
  ).path;
  const { room } = (
    await api('createRoom', {
      name: '会话隔离验收',
      repoPath: sessionProject,
      mode: 'peer',
      agents: [],
      autoWorktree: true,
    })
  ).snapshot;
  await api('selectRoom', room.id);
  const config = await api('getMcpBundle', room.id);
  assert.equal(config.serverUrl, old.serverUrl);
  const cli = path.join(data, 'ukihashi-cli.cjs');
  fs.writeFileSync(
    cli,
    require('@electron/asar').extractFile(
      path.join(process.argv[2], 'Contents/Resources/app.asar'),
      'dist-electron/ukihashi-cli.cjs'
    )
  );
  const run = (...args) =>
    new Promise((resolve, reject) => {
      require('node:child_process').execFile(
        process.execPath,
        [cli, ...args],
        {
          cwd: sessionProject,
          env: { ...process.env, UKIHASHI_URL: config.serverUrl, UKIHASHI_TOKEN: config.localToken },
          timeout: 20000,
        },
        (error, stdout, stderr) => {
          if (error) return reject(Error(stderr.replace(/uk[st]_[a-f0-9]{64}/g, '[redacted]')));
          try {
            resolve(JSON.parse(stdout));
          } catch {
            reject(Error('Invalid CLI output'));
          }
        }
      );
    });
  const git = (...args) =>
    require('node:child_process').execFileSync('git', args, {
      cwd: sessionProject,
      encoding: 'utf8',
    });
  git('switch', '-qc', 'unfinished');
  fs.writeFileSync(path.join(sessionProject, 'draft.txt'), 'part one');
  git('add', 'draft.txt');
  fs.appendFileSync(path.join(sessionProject, 'draft.txt'), ' and part two');
  fs.writeFileSync(path.join(sessionProject, 'private.txt'), 'local only');
  const stateOfProject = () => [
    git('worktree', 'list', '--porcelain'),
    git('status', '--porcelain'),
    git('diff'),
    git('diff', '--cached'),
    git('branch', '--show-current'),
  ];
  const before = stateOfProject();
  // Hold a real command open across both joins. It must stay in the same
  // directory and be able to finish using the original, uncommitted files.
  const running = spawn(
    process.execPath,
    [
      '-e',
      `
    process.stdout.write('ready');
    process.stdin.once('data', () => {
      process.stdout.write(require('node:fs').readFileSync('draft.txt', 'utf8'));
      process.exit(0);
    });
  `,
    ],
    { cwd: sessionProject, stdio: ['pipe', 'pipe', 'inherit'] }
  );
  const started = require('node:events').once(running.stdout, 'data');
  const endedCommand = require('node:events').once(running, 'close');
  assert.equal(String((await started)[0]), 'ready');
  try {
    const original = await run('join-existing', room.id, 'Cursor');
    assert.equal(original.sessionMode, 'existing');
    assert.equal(original.workspace.preserveCurrent, true);
    assert.equal(original.workspace.yourWorkDir, null);
    const mcpResponse = await fetch(config.mcpHttpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.localToken },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'ukihashi_join',
          arguments: { roomId: room.id, agentName: 'Cursor', sessionMode: 'existing' },
        },
      }),
    });
    const native = JSON.parse((await mcpResponse.json()).result.content[0].text);
    assert.equal(native.me.name, 'Cursor 2');
    assert.equal(native.workspace.preserveCurrent, true);
    await api('refreshWorktrees', room.id);
    const initial = await api('selectRoom', room.id);
    assert.ok(initial.agents.every((a) => a.existingSession && !a.worktreePath && a.status === 'idle'));
    assert.deepEqual(initial.messages, []);
    await api('postMessage', { roomId: room.id, body: '@Cursor 空闲时再看' });
    assert.equal(
      (await api('selectRoom', room.id)).agents.find((a) => a.id === original.me.id).lastReadMessageId,
      0
    );
    const polled = await run(
      'wait',
      room.id,
      'Cursor',
      '--session',
      original.sessionKey,
      '--timeout',
      '3'
    );
    assert.ok(polled.woken);
    assert.equal(polled.worktreePath, null);
    assert.deepEqual(stateOfProject(), before);
    assert.equal(fs.readFileSync(path.join(sessionProject, 'private.txt'), 'utf8'), 'local only');
    assert.equal(running.exitCode, null);
    assert.equal(running.signalCode, null);
    const outputFromTask = require('node:events').once(running.stdout, 'data');
    running.stdin.end('finish');
    assert.equal(String((await outputFromTask)[0]), 'part one and part two');
    assert.deepEqual(await endedCommand, [0, null]);
  } finally {
    if (running.exitCode === null && running.signalCode === null) running.kill();
  }
  console.log(
    'Existing GUI sessions passed on terminal and native MCP. Dirty branch unchanged, original command completed.'
  );
  const joined = await Promise.all([run('join', room.id, 'Codex'), run('join', room.id, 'Codex')]);
  const [a, b] = joined.sort((x, y) => x.me.name.length - y.me.name.length);
  assert.deepEqual(
    joined.map((m) => m.me.name),
    ['Codex', 'Codex 2']
  );
  for (const m of joined) {
    assert.ok(m.me.branchName && m.me.worktreePath && m.me.worktreePath !== sessionProject);
    assert.ok(fs.existsSync(m.me.worktreePath));
  }
  assert.notEqual(a.me.worktreePath, b.me.worktreePath);
  assert.notEqual(a.me.branchName, b.me.branchName);
  await call('Page.reload');
  await sleep(1000);
  await shot('sessions');
  // Restore native coordinates before the baseline and keep them for every comparison.
  await call('Emulation.clearDeviceMetricsOverride');
  await sleep(200);
  await openRightPanel();
  await click('运行');
  const runBounds = () => ui(`Array.from(document.querySelectorAll('[data-run-card-id]'), el => {
    const r = el.getBoundingClientRect();
    return [el.dataset.runCardId, r.x, r.y, r.width, r.height];
  })`);
  await waitFor(async () => (await runBounds()).length >= 2, 'run cards');
  await sleep(400);
  const originalCards = await runBounds();
  assert.equal(new Set(originalCards.map(row => row[3])).size, 1, 'uniform run card width');
  const wait = (m) => run('wait', room.id, m.me.name, '--session', m.sessionKey, '--timeout', '45');
  const firstWait = wait(a),
    secondWait = wait(b);
  await waitFor(
    async () =>
      (await api('selectRoom', room.id)).agents.filter((m) => m.status === 'listening').length === 2,
    'both listeners'
  );
  await ui('navigator.clipboard.writeText=async value=>{window.guiPrompt=value};void 0');
  // Exercise the hover controls in a real packaged renderer, without touching a user's clipboard.
  const unplug = '断开 Codex 2 的连接';
  const resume = '复制 Codex 2 的续听指令';
  const button = label => 'document.querySelector(' + JSON.stringify('button[aria-label="' + label + '"]') + ')';
  const move = (x, y) => call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  const point = label => ui(`(() => {
    const r = ${button(label)}.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  const memberShot = async name => {
    await sleep(260);
    const clip = await ui(`(() => {
      const r = ${button('Codex 2 更多操作')}.getBoundingClientRect();
      return {x:0,y:Math.floor(r.y)-184,width:Math.ceil(r.right)+12,height:236,scale:3};
    })()`);
    fs.writeFileSync(path.join(output, name + '.png'),
      Buffer.from((await call('Page.captureScreenshot', { format: 'png', clip })).data, 'base64'));
  };
  const press = async label => {
    const pos = await point(label);
    await hoverMember(label);
    await move(pos.x, pos.y);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { type, ...pos, button: 'left', clickCount: 1 });
    }
  };
  const visible = label => ui('getComputedStyle(' + button(label) + ').opacity');
  await waitFor(() => ui('Boolean(' + button(unplug) + ')'), 'disconnect icon');
  await call('Page.bringToFront');
  await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await ui(button(unplug) + ".scrollIntoView({block:'nearest'})");
  await sleep(350);
  await move(550, 310);
  await memberShot('member-rest');
  assert.equal(await visible(unplug), '0');
  const more = await point('Codex 2 更多操作');
  // Capture can reset Chromium's emulated pointer. Check hover before taking the screenshot.
  const hoverMember = async label => {
    await waitFor(async () => {
      const row = await point('Codex 2 更多操作');
      await move(row.x - 95, row.y);
      await sleep(180);
      return (await visible(label)) === '1' && (await visible('Codex 2 更多操作')) === '1';
    }, 'member hover transition', 4000);
  };
  await hoverMember(unplug);
  assert.deepEqual(await runBounds(), originalCards, 'listeners must preserve run card geometry');
  assert.equal(await visible(unplug), '1');
  assert.equal(await visible('断开 Codex 的连接'), '0');
  assert.equal(await visible('Codex 2 更多操作'), '1');
  assert.equal(await ui(button(unplug) + '.textContent'), '');
  const unplugPoint = await point(unplug);
  assert.equal(more.y, unplugPoint.y);
  assert.equal(more.x - unplugPoint.x, 26);
  await memberShot('member-hover');
  await press(unplug);
  assert.equal((await secondWait).reason, 'stopped');
  await waitFor(() => ui('Boolean(' + button(resume) + ')'), 'resume icon');
  await hoverMember(resume);
  assert.deepEqual(await point(resume), unplugPoint);
  assert.equal(await ui(button(resume) + '.textContent'), '');
  assert.equal(await visible(resume), '1');
  assert.deepEqual(await runBounds(), originalCards, 'listening and disconnect must preserve card order and bounds');
  console.log('Stable run card bounds', JSON.stringify(originalCards.map(row => row.slice(1))));
  await test(`!document.querySelector('[data-run-card-id] button[title*="续听"], [data-run-card-id] button[aria-label*="续听"]')`);
  await memberShot('member-resume');
  const clipRuns = await ui(`(() => {
    const r = document.querySelector('.ukihashi-inspector-in').getBoundingClientRect();
    return {x:r.x,y:r.y,width:r.width,height:Math.min(590, r.height),scale:1};
  })()`);
  fs.writeFileSync(path.join(output, 'stable-runs.png'),
    Buffer.from((await call('Page.captureScreenshot', {format:'png', clip:clipRuns})).data, 'base64'));
  const unplugged = (await api('selectRoom', room.id)).agents;
  assert.equal(unplugged.find(m => m.id === b.me.id).memberBinding, 'disconnected');
  assert.equal(unplugged.find(m => m.id === a.me.id).status, 'listening');
  await assert.rejects(run('wait', room.id, b.me.name, '--session', b.sessionKey, '--timeout', '1'), /凭证|接管/);
  await press(resume);
  await waitFor(() => ui("Boolean(window.guiPrompt?.includes('--ticket ukt_'))"), 'resume clipboard');
  await test("window.guiPrompt.includes('wait --timeout 0 --max-reconnect 0')");
  const resumeTicket = await ui('window.guiPrompt.match(/ukt_[a-f0-9]{64}/)[0]');
  await ui("window.guiPrompt=''");
  await move(550, 310);
  await sleep(300);
  assert.equal(await visible(resume), '0');
  const rejoined = await run('join', room.id, b.me.name, '--ticket', resumeTicket);
  assert.equal(rejoined.me.id, b.me.id);
  assert.equal(rejoined.me.worktreePath, b.me.worktreePath);
  const resumedWait = wait(rejoined);
  await waitFor(() => ui('Boolean(' + button(unplug) + ')'), 'listener restored');
  assert.deepEqual(await runBounds(), originalCards, 'rejoining must preserve run card bounds');
  console.log('Member icons passed: hidden, hover, disconnect, revoke, resume and same worktree');
  await click('Codex 2 更多操作');
  await sleep(250);
  await test("document.querySelector('[role=menu]').innerText.includes('复制接管指令')");
  await shot('takeover', 1080);
  await click('复制接管指令');
  await waitFor(() => ui("Boolean(window.guiPrompt?.includes('--ticket ukt_'))"), 'takeover clipboard');
  const ticket = await ui('window.guiPrompt.match(/ukt_[a-f0-9]{64}/)[0]');
  assert.equal(
    (await api('selectRoom', room.id)).agents.filter((m) => m.status === 'listening').length,
    2
  );
  const replacement = await run('join', room.id, b.me.name, '--ticket', ticket);
  assert.equal((await resumedWait).reason, 'superseded');
  assert.equal(replacement.me.id, b.me.id);
  assert.equal(replacement.me.worktreePath, b.me.worktreePath);
  await assert.rejects(run('post', room.id, b.me.name, 'stale', '--session', b.sessionKey), /凭证|接管/);
  const snapshot = await api('selectRoom', room.id);
  assert.equal(snapshot.agents.find((m) => m.id === a.me.id)?.status, 'listening');
  assert.ok(!/uk[st]_[a-f0-9]{64}/.test(JSON.stringify(snapshot)));
  await api('emergencyStop', room.id);
  assert.equal((await firstWait).reason, 'stopped');
  await assert.rejects(api('issueSessionTicket', room.id, a.me.id, true), /急停/);
  console.log('Packaged CLI, worktrees, two listeners, takeover and emergency stop passed');
  console.log('Packaged workspace passed');
}
const timeout = setTimeout(() => {
  console.error('Packaged QA timed out');
  child.kill('SIGTERM');
  process.exit(2);
}, 300000);
main()
  .catch((e) => {
    console.error('QA packaged error', e.stack);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) ws.close();
    if (!ended) child.kill('SIGTERM');
    clearTimeout(timeout);
    fs.closeSync(logs);
  });
