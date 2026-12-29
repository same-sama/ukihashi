import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import os from 'node:os';
import { runCli } from '../src/mcp/cli-client';
import { type AdapterContext, buildAgentPrompt, runAgentAdapter } from '../src/main/a2a/adapters';
import { deferredReports } from '../src/main/a2a/delegation';
import { parseAntigravityJsonLine } from '../src/main/a2a/cli-drivers';
import { A2AOrchestrator } from '../src/main/a2a/orchestrator';
import { UkihashiStore } from '../src/main/db/store';
import { WorktreeManager } from '../src/main/git/worktree';
import { ApprovalManager } from '../src/main/policy/guardrail';
import type { AgentProfile, Room } from '../src/shared/types';

describe('coordinator delegation', () => {
  let db: UkihashiStore, orch: A2AOrchestrator, room: Room, lead: AgentProfile, worker: AgentProfile;
  let ctx: AdapterContext;
  const report = (body: string) => db.createMessage({roomId:room.id, author:'AGY', authorType:'agent', body});
  beforeEach(async () => {
    db = await UkihashiStore.create(null);
    const emit = () => {};
    const approvalManager = new ApprovalManager(db, emit);
    orch = new A2AOrchestrator(db, new WorktreeManager(db, emit), approvalManager, emit);
    room = db.createRoom({name:'Trial', description:'ROOM RULE', mode:'coordinator', autoWorktree:false});
    lead = db.createAgent({roomId:room.id,name:'Lead',role:'lead',provider:'mcp_external'});
    worker = db.createAgent({roomId:room.id,name:'AGY',role:'worker',provider:'mcp_external'});
    room = db.updateRoom(room.id, {leadAgentId:lead.id})!;
    ctx = {room, agent:lead, allAgents:[lead,worker], approvalManager, unreadMessages:[],recentMessages:[],
      onChunk:vi.fn(), registerProcess:vi.fn(), worktreePath:os.tmpdir()};
  });
  afterEach(() => { orch.dispose(); db.close(); });

  it('deduplicates by ID, preserving distinct identical bodies and explicit context', () => {
    const a = report('same body'), b = report('same body');
    const prompt = buildAgentPrompt({...ctx, recentMessages:[a,b],unreadMessages:[b],handoffPrelude:'handoff note'});
    expect(prompt.match(/same body/g)).toHaveLength(2);
    expect(prompt.split('[最新未读消息')[0]).not.toContain('[#'+b.id+' ');
    expect(prompt).toContain('handoff note');
    expect(prompt).toContain('ROOM RULE');
  });

  it('uses a shared UTF-8 budget, counts headers and prioritizes unread results', () => {
    const first = report('字'.repeat(5000)), second = report('y'.repeat(1000)), third = report('z');
    expect([...deferredReports(lead,[first,second,third],m=>m.body).keys()]).toEqual([third.id]);
    expect([...deferredReports(lead,[first,second,third],m=>'#'+m.body).keys()]).toEqual([second.id]);
    const prompt = buildAgentPrompt({...ctx,unreadMessages:[first],recentMessages:[second,first]});
    expect(prompt).toContain(first.body);
    expect(prompt).not.toContain(second.body);
    expect(prompt).toContain('READ_REPORT');
    const user = {...first,authorType:'user' as const,body:'INPUT'.repeat(4000)};
    expect(buildAgentPrompt({...ctx,unreadMessages:[user]})).toContain(user.body);
    expect(buildAgentPrompt({...ctx,room:{...room,mode:'peer'},unreadMessages:[first,second]})).toContain(second.body);
  });

  it('resolves only requested reports inside the managed turn and rejects unknown IDs', async () => {
    const first = report('ONLY_A'.repeat(3000)), second = report('ONLY_B'.repeat(3000));
    const run = (id:number) => runAgentAdapter({...ctx, unreadMessages:[first,second],
      agent:{...lead,provider:'codex_cli',command:process.execPath,args:['-e',
        "const p=require('fs').readFileSync(0,'utf8');console.log(p.includes('ONLY_A')?'wrong':p.includes('ONLY_B')?'[DONE]':'[READ_REPORT: "+id+"]')"]}});
    await expect(run(second.id)).resolves.toBe('[DONE]');
    expect(ctx.onChunk).toHaveBeenCalledWith('[DONE]\n');
    expect(ctx.onChunk).toHaveBeenCalledTimes(1);
    await expect(run(123456)).rejects.toThrow('回报编号');
    expect(db.listMessages(room.id,0)).toHaveLength(2);
  });

  it('delivers only the task brief, explicit dependencies, attachments and follow-up instructions', async () => {
    const user = (body:string,metadata = {}) => db.createMessage({roomId:room.id,author:'U',authorType:'user',body,metadata});
    user('unrelated room history');
    const source = user('linked input');
    const file = user('uploaded file',{attachments:[{path:'/sample'}]});
    const task = db.createTask({roomId:room.id,assignedAgentId:worker.id,title:'Test',createdBy:'Lead'});
    db.updateTask(task.id,{status:'queued'});
    const brief = db.createMessage({roomId:room.id,author:'Lead',authorType:'agent',body:'@AGY task',mentions:['AGY'],
      replyTo:source.id,metadata:{dispatchedTaskIds:[task.id]}});
    const correction = user('correction');
    const payload = await orch.waitForTurn(room.id,worker.name,1);
    expect(payload.unreadMessages.map(m=>m.id)).toEqual([source.id,file.id,brief.id,correction.id]);
    expect(db.getAgent(worker.id)?.lastReadMessageId).toBe(correction.id);
    expect(db.listTasks(room.id)[0].status).toBe('in_progress');
  });

  it('defers a large MCP wake without changing the stored report or the next cursor', async () => {
    const big = report('大'.repeat(6000));
    const payload = await orch.waitForTurn(room.id,lead.name,1);
    expect(payload.unreadMessages[0].metadata.deferredReport).toBe(true);
    expect(payload.unreadMessages[0].body).toContain('messageId: '+big.id);
    expect(db.getMessage(big.id)?.body).toBe(big.body);
    expect(db.getAgent(lead.id)?.lastReadMessageId).toBe(big.id);
  });

  it('passes the exact ID through the CLI without broadening invalid reads', async () => {
    const callTool = vi.fn().mockResolvedValue({messages:[]});
    const options = {callTool, log:vi.fn()};
    await runCli(['read', room.id, '--message-id', '42', '--session', 'test'], options);
    expect(callTool.mock.calls[0][1]).toEqual({roomId:room.id, messageId:42, sessionKey:'test'});
    await expect(runCli(['read',room.id,'--message-id','bad'],options)).rejects.toThrow('正整数');
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it('keeps a task session for rework but separates a different assignment', () => {
    const a = db.createTask({roomId:room.id,assignedAgentId:worker.id,title:'a',createdBy:'Lead'});
    const b = db.createTask({roomId:room.id,assignedAgentId:worker.id,title:'b',createdBy:'Lead'});
    const dispatch = (id:string) => db.createMessage({roomId:room.id, author:'Lead', authorType:'agent',
      body:'task', metadata:{dispatchedTaskId:id}});
    const old = dispatch(a.id);
    const managed = {...worker, provider:'codex_cli' as const,sessionId:'worker-session',lastReadMessageId:old.id};
    const batch = (id:string) => orch['dispatchBatch'](room, managed, [old,dispatch(id)]);
    expect(batch(a.id).freshTask).toBe(false);
    expect(batch(b.id).freshTask).toBe(true);
  });

  it('accepts AGY nested stream and authoritative final response without leaking internal steps', () => {
    const parse = (frame:object) => parseAntigravityJsonLine(JSON.stringify(frame));
    expect(parse({event:'step_update',step_update:{step_type:'agent_response',text_delta:'text'}})?.textDelta).toBe('text');
    expect(parse({event:'step_update',step_update:{step_type:'thinking',text_delta:'hidden'}})).toBeNull();
    expect(parse({event:'result',result:{response:'ok',conversation_id:'conv',usage:{
      input_tokens:50, output_tokens:12, thinking_tokens:5, cache_read_tokens:3,total_tokens:62}}}))
      .toMatchObject({sessionId:'conv',finalText:'ok',usageIsFinal:true,usage:{totalTokens:62,reasoningTokens:5,cachedInputTokens:3}});
  });
});
