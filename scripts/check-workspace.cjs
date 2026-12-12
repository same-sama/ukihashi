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
    UKIHASHI_USER_DATA_DIR: data,
    UKIHASHI_SCRATCH_DIR: path.join(data, 'scratch'),
    UKIHASHI_SYNC_GLOBAL_MCP: '0',
    SHELL: '/bin/sh',
    ZDOTDIR: data,
    UKIHASHI_PORT: '29379',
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
  await api('updateAppSettings', { ...old.appSettings, language: 'zh-CN' });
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
  const click = async (s) =>
    ui(
      "Array.from(document.querySelectorAll('button')).find(b=>b.offsetWidth && [b.title,b.getAttribute('aria-label'),b.textContent.trim()].includes(" +
        JSON.stringify(s) +
        ')).click()'
    );
  await shot('room');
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
  await click('原生 MCP');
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
  await call('Page.reload');
  await sleep(1050);
  await click('切换到浅色');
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
  await sleep(300);
  await test(
    "!document.querySelector('.diff-picker') && document.querySelector('.diff-wrapped')?.innerText.includes('nextIndex')"
  );
  await click('切换到深色');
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
  await sleep(850);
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
  const review = () =>
    ui(
      "Array.from(document.querySelectorAll('[role=button]')).find(b=>b.offsetWidth && b.textContent.trim()==='查看验收').click()"
    );
  await review();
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
  const wait = (m) => run('wait', room.id, m.me.name, '--session', m.sessionKey, '--timeout', '15');
  const firstWait = wait(a),
    secondWait = wait(b);
  await waitFor(
    async () =>
      (await api('selectRoom', room.id)).agents.filter((m) => m.status === 'listening').length === 2,
    'both listeners'
  );
  await ui('navigator.clipboard.writeText=async value=>{window.guiPrompt=value};void 0');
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
  assert.equal((await secondWait).reason, 'superseded');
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
}, 145000);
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
