/* ============================================================
   office-bridge.js — All Office.js / Word API calls
   Isolates Office API interaction from business logic.
   ============================================================ */

const OfficeBridge = (() => {

  // ---- Initialization ----

  function init() {
    return new Promise((resolve, reject) => {
      Office.onReady((info) => {
        if (info.host === Office.HostType.Word) {
          resolve(info);
        } else {
          reject(new Error('This add-in requires Microsoft Word.'));
        }
      });
    });
  }


  // ---- Read document text ----
  // Returns the full plain-text body of the document.

  async function getDocumentText() {
    return Word.run(async (context) => {
      const body = context.document.body;
      body.load('text');
      await context.sync();
      return body.text;
    });
  }


  // ---- Highlight a reference in the document ----
  // searchText: first ~60 chars of the reference
  // color: 'Yellow' | 'Pink' | 'Green' | 'Turquoise' | 'None'

  async function highlightReference(searchText, color) {
    const snippet = sanitizeSearch(searchText);
    if (!snippet) return;

    return Word.run(async (context) => {
      const results = context.document.body.search(snippet, {
        matchCase: false,
        matchWholeWord: false
      });
      results.load('items');
      await context.sync();

      if (results.items.length > 0) {
        results.items[0].font.highlightColor = color;
        await context.sync();
      }
    }).catch(() => { /* silently ignore if text not found */ });
  }


  // ---- Remove all highlights from a reference ----

  async function clearHighlight(searchText) {
    return highlightReference(searchText, 'None');
  }


  // ---- Scroll to and select a reference ----

  async function scrollToReference(searchText) {
    const snippet = sanitizeSearch(searchText);
    if (!snippet) return;

    return Word.run(async (context) => {
      const results = context.document.body.search(snippet, {
        matchCase: false,
        matchWholeWord: false
      });
      results.load('items');
      await context.sync();

      if (results.items.length > 0) {
        results.items[0].select();
        await context.sync();
      }
    }).catch(() => {});
  }


  // ---- Add a comment to a reference ----

  async function addComment(searchText, commentText) {
    const snippet = sanitizeSearch(searchText);
    if (!snippet) return;

    return Word.run(async (context) => {
      const results = context.document.body.search(snippet, {
        matchCase: false,
        matchWholeWord: false
      });
      results.load('items');
      await context.sync();

      if (results.items.length > 0) {
        // Office.js comments API (available in newer Word builds)
        if (context.document.comments && typeof results.items[0].insertComment === 'function') {
          results.items[0].insertComment(commentText);
          await context.sync();
        }
      }
    }).catch(() => {});
  }


  // ---- Replace text in document ----
  // Finds the exact oldText and replaces with newText (first occurrence).

  async function replaceText(oldText, newText) {
    return Word.run(async (context) => {
      const results = context.document.body.search(sanitizeSearch(oldText), {
        matchCase: true,
        matchWholeWord: false
      });
      results.load('items');
      await context.sync();

      if (results.items.length > 0) {
        results.items[0].insertText(newText, Word.InsertLocation.replace);
        await context.sync();
        return true;
      }
      return false;
    }).catch(() => false);
  }


  // ---- Check if a text range is italic ----
  // Returns true/false or null if not found.

  async function isItalic(searchText) {
    const snippet = sanitizeSearch(searchText);
    if (!snippet) return null;

    return Word.run(async (context) => {
      const results = context.document.body.search(snippet, {
        matchCase: false,
        matchWholeWord: false
      });
      results.load('items');
      await context.sync();

      if (results.items.length > 0) {
        const range = results.items[0];
        range.font.load('italic');
        await context.sync();
        return range.font.italic;
      }
      return null;
    }).catch(() => null);
  }


  // ---- Make a text range italic ----

  async function makeItalic(searchText) {
    const snippet = sanitizeSearch(searchText);
    if (!snippet) return;

    return Word.run(async (context) => {
      const results = context.document.body.search(snippet, {
        matchCase: false,
        matchWholeWord: false
      });
      results.load('items');
      await context.sync();

      if (results.items.length > 0) {
        results.items[0].font.italic = true;
        await context.sync();
      }
    }).catch(() => {});
  }


  // ---- Apply an autofix to the document ----
  // The autofix function receives the current reference string and
  // returns a corrected string. We find/replace in document.

  async function applyAutofix(originalRef, autofixFn) {
    const corrected = autofixFn(originalRef);
    if (!corrected || corrected === originalRef) return false;

    // Find the longest common prefix to use as search anchor
    const searchSnippet = sanitizeSearch(originalRef.substring(0, 60));

    return Word.run(async (context) => {
      const results = context.document.body.search(searchSnippet, {
        matchCase: false,
        matchWholeWord: false
      });
      results.load('items');
      await context.sync();

      if (results.items.length > 0) {
        // Expand selection to cover whole reference line
        // (simplified: just replace the found range text with the corrected substring)
        const range = results.items[0];
        range.load('text');
        await context.sync();

        // For full-line replacement, try to find exact match in body
        const bodySearch = context.document.body.search(sanitizeSearch(originalRef.substring(0, 100)), {
          matchCase: false
        });
        bodySearch.load('items');
        await context.sync();

        if (bodySearch.items.length > 0) {
          // Get the paragraph containing this range
          const para = bodySearch.items[0].paragraphs.getFirst();
          para.load('text');
          await context.sync();

          const paraText = para.text;
          const fixedText = autofixFn(paraText);
          if (fixedText !== paraText) {
            para.insertText(fixedText, Word.InsertLocation.replace);
            await context.sync();
            return true;
          }
        }
      }
      return false;
    }).catch(() => false);
  }


  // ---- Highlight all references with errors/warnings ----

  async function highlightAllIssues(checkedRefs) {
    for (const ref of checkedRefs) {
      if (!ref.issues || ref.issues.length === 0) continue;
      const hasErrors = ref.issues.some(i => i.severity === 'error');
      const color = hasErrors ? 'Pink' : 'Yellow';
      await highlightReference(ref.fields.raw.substring(0, 60), color);
    }
  }

  async function clearAllHighlights(checkedRefs) {
    for (const ref of checkedRefs) {
      await clearHighlight(ref.fields.raw.substring(0, 60));
    }
  }


  // ---- Helper: truncate & sanitize search text ----
  // Office.js search has limits on string length and special chars.

  function sanitizeSearch(text) {
    if (!text) return '';
    return text
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 255);
  }


  return {
    init,
    getDocumentText,
    highlightReference,
    clearHighlight,
    scrollToReference,
    addComment,
    replaceText,
    isItalic,
    makeItalic,
    applyAutofix,
    highlightAllIssues,
    clearAllHighlights
  };

})();
