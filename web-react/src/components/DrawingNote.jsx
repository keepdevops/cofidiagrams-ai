// The line under a Graph / Designer bar: why the Editor's diagram isn't drawn,
// and the way back to a drawing the Editor replaced.

export default function DrawingNote({ drawing, lossy }) {
  if (!drawing.problem && !drawing.hasPrevious && !lossy) return null;
  return (
    <div className="view-note" role="status">
      {drawing.problem && <span className="view-note-warn">▲ {drawing.problem}. What you see is the earlier drawing, if any.</span>}
      {lossy && <span className="view-note-warn">▲ {lossy} (it asks first).</span>}
      {drawing.hasPrevious && (
        <>
          <span>This is the Editor’s diagram. The drawing you had edited here was kept.</span>
          <button type="button" onClick={drawing.bringBack}>Bring back my drawing</button>
        </>
      )}
    </div>
  );
}
