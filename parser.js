/* ============================================================
   parser.js — Reference parser & classifier
   Extracts individual references from document text and
   classifies each as: journal | book | chapter | website
   ============================================================ */

const Parser = (() => {

  // ---- Split document text into individual reference strings ----

  function extractReferences(docText) {
    // Normalize line endings
    const text = docText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Try to find the References section
    const refSectionPattern = /\n\s*References?\s*\n/i;
    const match = refSectionPattern.exec(text);

    let refBlock = '';
    if (match) {
      refBlock = text.slice(match.index + match[0].length).trim();
      // Stop at next major heading (all-caps line, or line ending with ":")
      const nextHeading = refBlock.search(/\n[A-Z][^\n]{0,60}\n\s*\n/);
      if (nextHeading > 500) {
        refBlock = refBlock.slice(0, nextHeading);
      }
    } else {
      // Fall back: try to use the whole document
      refBlock = text;
    }

    // Split into individual references
    // APA refs start at left margin with hanging indent continuation
    // Strategy: split on lines that start with a capital letter / digit and
    // are NOT continuation lines (which start with spaces/tabs in .docx export)
    const lines = refBlock.split('\n');
    const refs = [];
    let current = '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        // Blank line — save current ref if any
        if (current.trim()) {
          refs.push(current.trim());
          current = '';
        }
        continue;
      }

      // Continuation line heuristic: original line starts with whitespace
      // OR current accumulation is non-empty and line doesn't look like a new ref
      const isContinuation = line.startsWith('  ') || line.startsWith('\t');
      const looksLikeNewRef = /^[A-Z\u00C0-\u024F]/.test(trimmed) && !isContinuation;

      if (looksLikeNewRef && current.trim()) {
        refs.push(current.trim());
        current = trimmed;
      } else {
        current = current ? current + ' ' + trimmed : trimmed;
      }
    }

    if (current.trim()) refs.push(current.trim());

    // Filter out very short strings (headings, etc.)
    return refs.filter(r => r.length > 30 && /\(/.test(r));
  }


  // ---- Classify reference type ----

  function classify(refString) {
    const s = refString;

    // Website: has a bare URL (http/https) that isn't in a doi.org pattern
    const hasUrl = /https?:\/\/(?!doi\.org)[^\s]+/.test(s);
    const hasDoi = /https?:\/\/doi\.org\/|doi\.org\//i.test(s);

    // Book chapter: "In " + editor pattern + book title
    const hasInEditor = /\bIn\s+[A-Z][\w\-]+[,.]/i.test(s) ||
                        /\bIn\s+[A-Z]\.\s*[A-Z][\w\-]+/i.test(s);

    // Journal: volume(issue) pattern like ", 12(3), " or ", 12, "
    const hasVolIssue = /,\s*\d{1,3}\s*\(\d{1,3}\)\s*,/.test(s);
    const hasVolumeOnly = /,\s*\d{1,3}\s*,\s*\d{1,4}[–\-]\d{1,4}/.test(s);
    const hasPageRange = /\d{1,4}[–\-]\d{1,4}/.test(s);

    // Publisher pattern: ends with "Publisher." or has known publisher words
    const hasPublisher = /\b(Press|Publishers?|Publications?|Academic|Wiley|Sage|Springer|Routledge|Elsevier|Guilford|APA|Pearson|McGraw|Norton|Oxford|Cambridge|Harvard|MIT|University Press)\b/i.test(s);

    if (hasUrl && !hasDoi) return 'website';
    if (hasInEditor) return 'chapter';
    if (hasVolIssue || (hasVolumeOnly && !hasInEditor)) return 'journal';
    if (hasPublisher && !hasVolIssue) return 'book';

    // Fallback: if has DOI and no vol/issue, lean toward journal
    if (hasDoi) return 'journal';

    return 'unknown';
  }


  // ---- Extract structured fields from reference string ----

  function extractFields(refString, type) {
    const s = refString;
    const fields = { raw: s, type };

    // --- Author(s) ---
    // Match everything before the first (year) parenthetical
    const authorYearMatch = s.match(/^(.*?)\((\d{4}(?:,\s*[A-Za-z]+\s*\d{1,2})?|n\.d\.)\)/);
    if (authorYearMatch) {
      fields.authors = authorYearMatch[1].trim().replace(/\.$/, '').trim();
      fields.year = authorYearMatch[2].trim();
    }

    // --- DOI ---
    const doiMatch = s.match(/https?:\/\/doi\.org\/([^\s]+)/i) ||
                     s.match(/doi\.org\/([^\s]+)/i) ||
                     s.match(/\bdoi:\s*([^\s]+)/i);
    if (doiMatch) {
      fields.doi = doiMatch[0].trim().replace(/\.$/, '');
      fields.doiId = doiMatch[1].replace(/\.$/, '');
    }

    // --- URL (non-DOI) ---
    const urlMatch = s.match(/https?:\/\/(?!doi\.org)[^\s]+/i);
    if (urlMatch) {
      fields.url = urlMatch[0].replace(/[.,)]+$/, '');
    }

    // --- Title extraction (after year, before journal/publisher) ---
    // Everything between "(year)." and the journal name / "In " / publisher
    if (authorYearMatch) {
      const afterYear = s.slice(s.indexOf(authorYearMatch[0]) + authorYearMatch[0].length).trim();
      // Strip leading period
      const bodyText = afterYear.replace(/^\.\s*/, '');

      if (type === 'journal') {
        fields.title = extractJournalTitle(bodyText, fields);
        extractJournalMeta(bodyText, fields);
      } else if (type === 'chapter') {
        fields.title = extractChapterTitle(bodyText, fields);
        extractChapterMeta(bodyText, fields);
      } else if (type === 'book') {
        fields.bookTitle = extractBookTitle(bodyText, fields);
        extractBookMeta(bodyText, fields);
      } else if (type === 'website') {
        fields.title = extractWebsiteTitle(bodyText, fields);
        extractWebsiteMeta(bodyText, fields);
      }
    }

    return fields;
  }

  function extractJournalTitle(body, fields) {
    // Title ends before journal name (italicized, title case word)
    // Heuristic: title is everything before the first italics-indicator or
    // before a comma-separated Title Case sequence
    // In plain text: title ends at the period before the journal name
    const parts = body.split(/\.\s+/);
    if (parts.length > 0) {
      const t = parts[0].trim();
      fields._titleSection = t;
      return t;
    }
    return '';
  }

  function extractJournalMeta(body, fields) {
    // After title: "Journal Name, vol(issue), pages. DOI"
    const parts = body.split(/\.\s+/);
    if (parts.length < 2) return;
    const meta = parts.slice(1).join('. ');

    // Volume(issue) pattern
    const volIssueMatch = meta.match(/,\s*(\d{1,4})\s*\((\d{1,4})\)\s*,\s*([\d\u2013\-–]+)/);
    if (volIssueMatch) {
      // journal name is everything before the volume
      const volIdx = meta.indexOf(volIssueMatch[0]);
      fields.journalName = meta.slice(0, volIdx).replace(/^[,\s]+/, '').trim();
      fields.volume = volIssueMatch[1];
      fields.issue = volIssueMatch[2];
      fields.pages = volIssueMatch[3];
    } else {
      // Volume only
      const volOnlyMatch = meta.match(/,\s*(\d{1,4})\s*,\s*([\d\u2013\-–]+)/);
      if (volOnlyMatch) {
        const volIdx = meta.indexOf(volOnlyMatch[0]);
        fields.journalName = meta.slice(0, volIdx).replace(/^[,\s]+/, '').trim();
        fields.volume = volOnlyMatch[1];
        fields.pages = volOnlyMatch[2];
      }
    }
  }

  function extractChapterTitle(body, fields) {
    // Chapter title: before "In "
    const inMatch = body.match(/\bIn\s+/i);
    if (inMatch) {
      return body.slice(0, inMatch.index).replace(/\.\s*$/, '').trim();
    }
    return body.split(/\.\s+/)[0] || '';
  }

  function extractChapterMeta(body, fields) {
    // "In A. Editor (Ed.), Book Title (pp. x-x). Publisher."
    const inMatch = body.match(/\bIn\s+(.*?)\((?:Ed|Eds)\.\),?\s*(.*?)\s*\(pp\.\s*([\d\u2013\-–]+)\)\.\s*(.+)/i);
    if (inMatch) {
      fields.editor = inMatch[1].trim();
      fields.bookTitle = inMatch[2].trim();
      fields.pages = inMatch[3];
      fields.publisher = inMatch[4].replace(/\.$/, '').trim();
    }
  }

  function extractBookTitle(body, fields) {
    // Book title: before publisher (often ends with ". Publisher.")
    const parts = body.split(/\.\s+/);
    return parts[0] ? parts[0].trim() : '';
  }

  function extractBookMeta(body, fields) {
    // Last sentence-like segment is publisher
    const parts = body.split(/\.\s+/);
    if (parts.length >= 2) {
      fields.publisher = parts[parts.length - 1].replace(/\.$/, '').trim();
    }
    // Edition
    const edMatch = body.match(/\((\d+(?:st|nd|rd|th)\s+ed\.?)\)/i);
    if (edMatch) fields.edition = edMatch[1];
  }

  function extractWebsiteTitle(body, fields) {
    const parts = body.split(/\.\s+/);
    return parts[0] ? parts[0].trim() : '';
  }

  function extractWebsiteMeta(body, fields) {
    // Try to find site name (before URL)
    if (fields.url) {
      const beforeUrl = body.slice(0, body.indexOf(fields.url)).trim();
      const parts = beforeUrl.split(/\.\s+/);
      if (parts.length >= 2) {
        fields.siteName = parts[parts.length - 1].replace(/\.$/, '').trim();
      }
    }
  }


  // ---- Public API ----

  return {
    extractReferences,
    classify,
    extractFields,

    // Convenience: parse a single string end-to-end
    parse(refString) {
      const type = classify(refString);
      return extractFields(refString, type);
    },

    // Parse all refs from a document text
    parseAll(docText) {
      const strings = extractReferences(docText);
      return strings.map(s => this.parse(s));
    }
  };

})();
