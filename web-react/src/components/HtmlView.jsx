// A web page opened from a folder, in the preview pane. The empty `sandbox` is
// the safety boundary: no scripts, and no access to the editor or its storage.
// Never inject this HTML into the app's own document.

export default function HtmlView({ html, name }) {
  return (
    <section className="preview-pane">
      <iframe className="page-frame" sandbox="" srcDoc={html} title={name || 'Opened web page'} />
    </section>
  );
}
