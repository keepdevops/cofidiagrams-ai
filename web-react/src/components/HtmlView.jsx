// A web page opened from a folder, in the preview pane. The empty `sandbox` is
// the safety boundary: no scripts, and no access to the editor or its storage.
// Never inject this HTML into the app's own document.

export default function HtmlView({ page, busy, onDrawNavigation }) {
  return (
    <section className="preview-pane">
      <button type="button" className="preview-view" disabled={busy} onClick={() => onDrawNavigation(page)}
        title="Draw which page of this folder leads where, as a state diagram">
        Navigation → diagram
      </button>
      <iframe className="page-frame" sandbox="" srcDoc={page.html} title={page.name || 'Opened web page'} />
    </section>
  );
}
