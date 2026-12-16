import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildScheduleInsights } from '../src/features/scheduler/smartPlanning.js';
import { journeyProgress } from '../src/features/journey/journeyProgress.js';

describe('Important Events planning insights', () => {
  it('flags event pressure across Spaces without changing tasks', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const tasks = [
      { id:'a',title:'Report',workspace_id:'space-a',status:'todo',estimated_minutes:120,priority:4,deadline:'2026-12-03T12:00:00Z' },
      { id:'b',title:'Prototype',workspace_id:'space-b',status:'in_progress',estimated_minutes:90,priority:2,deadline:'2026-12-04T12:00:00Z' },
      { id:'done',workspace_id:'space-a',status:'done',estimated_minutes:90,deadline:'2026-12-03T12:00:00Z' },
    ];
    const before=structuredClone(tasks);
    const result=buildScheduleInsights(tasks,[{id:'event',title:'Presentation',status:'scheduled',starts_at:'2026-12-02T12:00:00Z'}],now);
    assert.equal(result[0].tasks.length,2);
    assert.equal(result[0].tasks.some(t=>t.id==='done'),false);
    assert.deepEqual(tasks,before);
  });
  it('does not invent conflicts when there are no dated tasks or no scheduled event',()=>{
    assert.deepEqual(buildScheduleInsights([{id:'a',status:'todo',estimated_minutes:400}],[],new Date('2026-12-01')),[]);
    assert.deepEqual(buildScheduleInsights([{id:'a',status:'todo',estimated_minutes:400}], [{id:'e',status:'cancelled',starts_at:'2026-12-02'}],new Date('2026-12-01')),[]);
  });
  it('flags a dated overloaded day while clearly qualifying unknown availability',()=>{
    const tasks=[1,2].map(id=>({id:String(id),status:'todo',estimated_minutes:150,deadline:'2026-12-03T09:00:00Z'}));
    const result=buildScheduleInsights(tasks,[],new Date('2026-12-01'));
    assert.equal(result.length,1);
    assert.match(result[0].explanation,/available time.*unknown/i);
  });
});

describe('Journey task-based progress',()=>{
  // Progress comes from the tasks linked to each milestone (journey_milestone_tasks),
  // each milestone counting equally; 'weighted' mode weights tasks by estimated minutes.
  const done=(id,m)=>({id,status:'done',estimated_minutes:m});
  const open=(id,m)=>({id,status:'todo',estimated_minutes:m});

  it('equal mode: milestone share x completed linked tasks',()=>{
    const milestones=[
      {id:'m1',linkedTasks:[done('a',30),done('b',30)]},
      {id:'m2',linkedTasks:[done('c',10),open('d',50)]},
      {id:'m3',linkedTasks:[]},
    ];
    assert.equal(journeyProgress(milestones),50);
    assert.equal(journeyProgress([]),0);
  });

  it('a Completed milestone without tasks counts its full share; one with tasks follows its tasks',()=>{
    assert.equal(journeyProgress([{id:'m1',status:'completed',linkedTasks:[]},{id:'m2',status:'not_started',linkedTasks:[]},{id:'m3',linkedTasks:[]}]),33.3);
    assert.equal(journeyProgress([{id:'m1',status:'completed',linkedTasks:[]}],'weighted'),100);
    assert.equal(journeyProgress([{id:'m1',status:'completed',linkedTasks:[done('a',30),open('b',30)]}]),50);
  });

  it('weighted mode uses estimated minutes and refuses to guess missing estimates',()=>{
    assert.equal(journeyProgress([
      {id:'m1',linkedTasks:[done('a',60),open('b',30)]},
      {id:'m2',linkedTasks:[done('c',10)]},
    ],'weighted'),83.3);
    assert.equal(journeyProgress([{id:'m1',linkedTasks:[done('a',60),open('b',0)]}],'weighted'),null);
  });

  it('counts a task linked to two milestones only once (in the first milestone)',()=>{
    // m1: a done -> 100%. m2: a is already counted, only b (open) remains -> 0%.
    assert.equal(journeyProgress([
      {id:'m1',linkedTasks:[done('a',30)]},
      {id:'m2',linkedTasks:[done('a',30),open('b',30)]},
    ]),50);
  });
});
