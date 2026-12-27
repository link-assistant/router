import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { observeStartup } from '../src/managed-startup.mjs';

test('aborted startup retains the owned handle until confirmed exit even after IPC loss', {timeout:1000}, async()=> {
  const child = Object.assign(new EventEmitter(),{pid:42,connected:false,exitCode:null,signalCode:null});
  const events = [];
  child.unref = ()=>events.push('unref');
  child.kill = signal=>events.push(signal);
  const startup = observeStartup(child);
  const abort = startup.abort().then(()=>events.push('complete'));
  await Promise.resolve();
  assert.deepEqual(events,['SIGTERM']);
  child.emit('exit');
  await abort;
  assert.deepEqual(events,['SIGTERM','complete']);
  assert.equal(child.listenerCount('close'),0);
  assert.equal(child.listenerCount('error'),0);
});

test('failed spawn or an early exit cannot lose completion before abort installs its wait', {timeout:1000}, async()=> {
  for (const event of ['close','exit']) {
    const child = new EventEmitter();
    const startup = observeStartup(child);
    child.emit(event);
    await startup.abort();
    assert.equal(child.listenerCount('exit') + child.listenerCount('close'),0);
  }
});
