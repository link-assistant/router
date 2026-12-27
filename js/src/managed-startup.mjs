// Only the ChildProcess returned by this start attempt is eligible for cleanup.
// Never signal a PID read from the registry.
export function observeStartup(child) {
  const started = performance.now();
  function trace(phase) {
    if (process.env.ROUTER_MANAGED_TRACE !== '1') return;
    try {
      process.stderr.write(JSON.stringify({
        event:'router-managed-startup', phase, pid:child.pid, connected:child.connected,
        elapsedMs:Math.round(performance.now()-started), exitCode:child.exitCode, signal:child.signalCode,
      })+'\n');
    } catch { /* Optional tracing cannot interrupt lifecycle management. */ }
  }

  // A spawn error can produce close without exit. Observe both from the
  // beginning, including the gap between readiness and commit.
  let ended = false;
  const closed = new Promise(resolve => {
    function finish() {
      ended = true;
      child.off('exit',finish);
      child.off('close',finish);
      trace('ended');
      resolve();
    }
    child.once('exit',finish);
    child.once('close',finish);
  });
  trace('spawn');

  async function abort() {
    if (ended) return;
    trace('abort');
    let force, timer;
    const signal = name => {
      if (ended || !child.pid || child.exitCode != null || child.signalCode != null) return;
      trace(name);
      try { child.kill(name); } catch { trace('signal-failed'); }
    };
    // Keep the handle referenced until termination. A lost IPC channel or
    // a commit whose acknowledgement was lost must not strand the daemon.
    const onError = () => trace('abort-error');
    child.on('error',onError);
    try {
      signal('SIGTERM');
      force = setTimeout(()=>signal('SIGKILL'),3000);
      await Promise.race([closed,new Promise((_,reject)=> {
        timer = setTimeout(()=>reject(new Error('Aborted managed daemon did not exit within 4 seconds')),4000);
      })]);
    } finally {
      clearTimeout(force);
      clearTimeout(timer);
      child.off('error',onError);
      if (!ended) child.unref();
    }
  }
  return {abort,trace};
}
