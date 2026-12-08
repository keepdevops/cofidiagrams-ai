// The Try it rows of the Editor's bar: where you are, the events that do
// something there, and the way the last one went.

export default function TryIt({ tryIt }) {
  const { state, events, trail, actions, asking, problem, pending, send, answer, restart } = tryIt;
  if (state === null && !asking && !problem) return null;
  return (
    <>
      <div className="dock-row dock-try">
        <span>Try</span>
        {state !== null && <strong className="dock-here">▶ {state === '[*]' ? 'end' : state}</strong>}
        {!asking && events.map((e) => (
          <button key={e} type="button" className="dock-event" disabled={pending} onClick={() => send(e)}>{e}</button>
        ))}
        {asking && (
          <span className="dock-ask">
            {asking.condition}?
            <button type="button" disabled={pending} onClick={() => answer(true)}>Yes</button>
            <button type="button" disabled={pending} onClick={() => answer(false)}>No</button>
          </span>
        )}
        <button type="button" title="Start again" aria-label="Start again" onClick={restart}>↺</button>
      </div>
      {problem && <div className="dock-row" data-kind="warn"><span>▲ {problem}</span></div>}
      {trail.length > 0 && (
        <div className="dock-trail" aria-live="polite">
          {trail.map((t) => (t === '[*]' ? 'end' : t)).join(' → ')}
          {actions.length > 0 && ` · did: ${actions.join(', ')}`}
        </div>
      )}
    </>
  );
}
