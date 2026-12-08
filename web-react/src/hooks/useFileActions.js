// File ▾ actions for the Editor: New / Open / Save / Save As (+ ⌘S, ⌘⇧S, ⌘O).
// Owns the document's name, handle, save format and last-saved text. Save As ▸
// Lean is an export: it writes a .lean file and leaves the document (its name,
// format and ⌘S target) alone, so ⌘S never silently writes Lean instead of the
// diagram.

import { useCallback, useEffect, useState } from 'react';
import { openFile, saveFileAs, saveTextAs, saveToHandle, supportsFS } from '../lib/data/fileAccess.js';
import { leanFromDiagram } from '../lib/data/leanSave.js';
import { siteFromDiagram } from '../lib/data/siteSave.js';
import { renderSvg } from '../lib/data/fileFormats.js';
import { openWebPage } from '../lib/data/htmlFolder.js';
import { printDiagram } from '../lib/data/print.js';

function pageStatus({ name, external, missing, empty }) {
  const notes = [
    external && `${external} outside file${external === 1 ? '' : 's'} blocked`,
    missing && `${missing} missing`,
  ].filter(Boolean).join(', ');
  const message = [
    `Showing ${name} (scripts off).`,
    empty && 'The page is empty without its scripts.',
    notes && `${notes}.`,
  ].filter(Boolean).join(' ');
  return { message, kind: empty || notes ? 'warn' : 'ok' };
}

export default function useFileActions({ text, setText, savedInitial, serverBase, showImage, setStatus }) {
  const [fileName, setFileName] = useState('untitled');
  const [fileHandle, setFileHandle] = useState(null);
  const [fileFormat, setFileFormat] = useState('source');
  const [found, setFound] = useState(null); // diagrams of an opened page, awaiting a pick
  const [savedText, setSavedText] = useState(savedInitial);
  const [fileBusy, setFileBusy] = useState(false);
  const dirty = text !== savedText;

  const saveLean = useCallback(async (name) => {
    setFileBusy(true);
    try {
      const { lean, warnings } = await leanFromDiagram(text);
      const saved = await saveTextAs(lean, name, 'lean');
      if (!saved) { setStatus('Save cancelled', 'warn'); return; }
      const where = saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`;
      const note = warnings.length ? ` (${warnings.length} warning(s): see Fix / Convert → State → Lean 4)` : '';
      setStatus(`${where}${note}. The diagram itself was not saved; use Save for that.`, warnings.length ? 'warn' : 'ok');
    } catch (err) {
      console.error('save as Lean failed:', err);
      setStatus(`Save as Lean failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [text, setStatus]);

  // An export like Lean: the diagram stays the document.
  const saveSite = useCallback(async (name) => {
    setFileBusy(true);
    setStatus('Building the website…', 'info');
    try {
      const { bytes, pages, warnings } = await siteFromDiagram(text);
      const saved = await saveTextAs(bytes, name, 'zip', 'application/zip');
      if (!saved) { setStatus('Save cancelled', 'warn'); return; }
      const where = saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`;
      const note = warnings.length ? ` Note: ${warnings.join('; ')}` : '';
      setStatus(`${where}: ${pages} page(s). The diagram itself was not saved; use Save for that.${note}`, warnings.length ? 'warn' : 'ok');
    } catch (err) {
      console.error('save as website failed:', err);
      setStatus(`Save as website failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [text, setStatus]);

  const resetDoc = useCallback(() => {
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    setText('');
    setSavedText('');
    setFileName('untitled');
    setFileHandle(null);
    showImage(null);
    setStatus('New document', 'info');
  }, [dirty, showImage, setStatus]);

  const onFileOpen = useCallback(async () => {
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    setFileBusy(true);
    try {
      const opened = await openFile();
      if (!opened) return; // cancelled
      // Several diagrams in a page: nothing changes until one is picked.
      if (opened.choices) { setFound({ name: opened.name, diagrams: opened.choices, note: opened.note }); return; }
      setFileName(opened.name);
      // Web pages and pictures are exports: ⌘S must not write diagram text over them.
      setFileHandle(/\.(html?|svg|png)$/i.test(opened.name) ? null : opened.handle);
      if (opened.image) {
        // Image with no embedded source: display it, leave the editor empty.
        setText('');
        setSavedText('');
        showImage(opened.image);
        setStatus(`Opened ${opened.name} (image — ${opened.why || 'no editable source'})`, opened.why ? 'warn' : 'ok');
        return;
      }
      showImage(null);
      setText(opened.source);
      setSavedText(opened.source);
      const { message, kind } = opened.status || { message: `Opened ${opened.name}`, kind: 'ok' };
      setStatus(message, kind);
    } catch (err) {
      console.error('open failed:', err);
      setStatus(`Open failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [dirty, setStatus]);

  const onPickDiagram = useCallback((diagram) => {
    setFound(null);
    setFileName(found.name);
    setFileHandle(null); // ⌘S must not write over the page
    showImage(null);
    setText(diagram.source);
    setSavedText(diagram.source);
    setStatus(`Opened a diagram from ${found.name}: ${diagram.how}`, 'ok');
  }, [found, setText, showImage, setStatus]);
  const onCancelPick = useCallback(() => setFound(null), []);

  // Show a folder's index.html in the preview. No file handle is kept, so Save
  // can never write over the page.
  const onOpenPage = useCallback(async () => {
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    setFileBusy(true);
    try {
      const opened = await openWebPage();
      if (!opened) return; // cancelled
      setFileName(opened.folder);
      setFileHandle(null);
      setText('');
      setSavedText('');
      showImage({ html: opened.srcdoc, name: opened.name, navigation: opened.navigation });
      const { message, kind } = pageStatus(opened);
      setStatus(message, kind);
    } catch (err) {
      console.error('open web page failed:', err);
      setStatus(`Open web page failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [dirty, showImage, setStatus]);

  // Replace the shown page with a state diagram of which page leads where.
  const onDrawNavigation = useCallback(async (page) => {
    setFileBusy(true);
    setStatus('Reading the links…', 'info');
    try {
      setText(await page.navigation());
      showImage(null);
    } catch (err) {
      console.error('navigation diagram failed:', err);
      setStatus(`Navigation diagram failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [setText, showImage, setStatus]);

  const onFileSaveAs = useCallback(async (fmt, name = fileName) => {
    if (!text.trim()) { setStatus('Nothing to save', 'warn'); return; }
    if (fmt === 'lean') { saveLean(name); return; }
    if (fmt === 'site') { saveSite(name); return; }
    setFileBusy(true);
    try {
      const saved = await saveFileAs(fmt, text, serverBase, name);
      if (!saved) { setStatus('Save cancelled', 'warn'); return; }
      const where = saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`;
      if (fmt === 'html') { // an export: the document keeps its name and ⌘S format
        setStatus(`${where}. The diagram itself was not saved; use Save for that.`, 'ok');
        return;
      }
      setFileHandle(saved.handle);
      setFileName(saved.name);
      setFileFormat(saved.format);
      setSavedText(text);
      setStatus(where, 'ok');
    } catch (err) {
      console.error('save-as failed:', err);
      setStatus(`Save failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [text, serverBase, fileName, saveLean, saveSite, setStatus]);

  const onFileSave = useCallback(async () => {
    if (!text.trim()) { setStatus('Nothing to save', 'warn'); return; }
    if (!(fileHandle && supportsFS)) { onFileSaveAs(fileFormat); return; }
    setFileBusy(true);
    try {
      await saveToHandle(fileHandle, fileFormat, text, serverBase);
      setSavedText(text);
      setStatus(`Saved ${fileName}`, 'ok');
    } catch (err) {
      console.error('save failed:', err);
      setStatus(`Save failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [text, fileHandle, fileFormat, serverBase, fileName, onFileSaveAs, setStatus]);

  // Print only the rendered diagram (light theme for Mermaid), titled with the file name.
  const onFilePrint = useCallback(async () => {
    if (!text.trim()) { setStatus('Nothing to print', 'warn'); return; }
    setFileBusy(true);
    setStatus('Preparing the diagram for printing…', 'info');
    try {
      const svg = await renderSvg(text, serverBase, { paper: true });
      await printDiagram(svg, fileName.replace(/\.[^.]+$/, ''));
      setStatus('Opened the print dialog for the diagram', 'ok');
    } catch (err) {
      console.error('print failed:', err);
      setStatus(`Print failed: ${err.message}`, 'error');
    } finally {
      setFileBusy(false);
    }
  }, [text, serverBase, fileName, setStatus]);

  // Keyboard shortcuts: ⌘/Ctrl+S save, ⌘/Ctrl+⇧S save as, ⌘/Ctrl+O open, ⌘/Ctrl+P print the diagram.
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); e.shiftKey ? onFileSaveAs(fileFormat) : onFileSave(); }
      else if (k === 'o') { e.preventDefault(); onFileOpen(); }
      else if (k === 'p') { e.preventDefault(); onFilePrint(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFileSave, onFileSaveAs, onFileOpen, onFilePrint, fileFormat]);

  return {
    found, onPickDiagram, onCancelPick,
    fileName, fileFormat, setFileFormat, fileBusy, dirty,
    resetDoc, onFileOpen, onOpenPage, onDrawNavigation, onFileSave, onFileSaveAs, onFilePrint,
  };
}
