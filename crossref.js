/* ============================================================
   crossref.js — CrossRef API client
   Free public API, no key required.
   https://api.crossref.org/
   ============================================================ */

const CrossRef = (() => {

  const BASE = 'https://api.crossref.org';
  const USER_AGENT_PARAM = 'mailto=apa7checker@dissertation.edu'; // polite pool
  const REQUEST_DELAY_MS = 200; // respect rate limits

  let lastRequestTime = 0;


  // ---- Rate-limited fetch helper ----

  async function throttledFetch(url) {
    const now = Date.now();
    const elapsed = now - lastRequestTime;
    if (elapsed < REQUEST_DELAY_MS) {
      await sleep(REQUEST_DELAY_MS - elapsed);
    }
    lastRequestTime = Date.now();

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'APA7Checker/1.0 (dissertation tool; ' + USER_AGENT_PARAM + ')'
      }
    });

    if (!response.ok) {
      throw new Error(`CrossRef API error: ${response.status} ${response.statusText}`);
    }

    return response.json();
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }


  // ---- DOI Lookup ----
  // Fetches full metadata for a known DOI.
  // Returns a normalized result object.

  async function lookupByDoi(doi) {
    // Strip leading https://doi.org/ if present
    const doiId = doi
      .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
      .replace(/\.$/, '');

    const url = `${BASE}/works/${encodeURIComponent(doiId)}?${USER_AGENT_PARAM}`;

    try {
      const data = await throttledFetch(url);
      if (data.status !== 'ok' || !data.message) {
        return { found: false };
      }
      return { found: true, work: normalizeWork(data.message) };
    } catch (err) {
      return { found: false, error: err.message };
    }
  }


  // ---- Title + Author Search ----
  // Used when no DOI is available.

  async function searchByTitleAuthor(title, firstAuthorLastName) {
    const q = [title, firstAuthorLastName].filter(Boolean).join(' ');
    const url = `${BASE}/works?query.bibliographic=${encodeURIComponent(q)}&rows=3&${USER_AGENT_PARAM}`;

    try {
      const data = await throttledFetch(url);
      if (data.status !== 'ok' || !data.message || !data.message.items) {
        return { found: false };
      }

      const items = data.message.items;
      if (!items.length) return { found: false };

      // Take best match by score if available, else first result
      const best = items.reduce((a, b) =>
        ((b.score || 0) > (a.score || 0)) ? b : a, items[0]);

      // Require a minimum confidence score
      if (best.score && best.score < 30) return { found: false, lowConfidence: true };

      return { found: true, work: normalizeWork(best) };
    } catch (err) {
      return { found: false, error: err.message };
    }
  }


  // ---- Normalize CrossRef work → standard fields ----

  function normalizeWork(msg) {
    const work = {};

    // Title
    if (msg.title && msg.title.length) {
      work.title = msg.title[0];
    }

    // Authors
    if (msg.author && msg.author.length) {
      work.authors = msg.author.map(a => {
        if (a.family && a.given) return `${a.family}, ${a.given.replace(/([A-Z])[a-z]*/g, '$1.')}`;
        return a.family || a.name || '';
      });
      work.firstAuthorLastName = msg.author[0].family || '';
    }

    // Year
    const dateField = msg.published || msg['published-print'] || msg['published-online'] || msg.issued;
    if (dateField && dateField['date-parts'] && dateField['date-parts'][0]) {
      work.year = String(dateField['date-parts'][0][0]);
    }

    // Journal
    if (msg['container-title'] && msg['container-title'].length) {
      work.journalName = msg['container-title'][0];
    }

    // Volume / Issue
    work.volume = msg.volume || null;
    work.issue  = msg.issue  || null;

    // Pages
    work.pages  = msg.page   || null;

    // DOI
    work.doi = msg.DOI ? `https://doi.org/${msg.DOI}` : null;

    // Type
    work.type = msg.type || null; // 'journal-article', 'book', etc.

    return work;
  }


  // ---- Compare parsed reference fields against CrossRef result ----

  function compareFields(localFields, crossrefWork) {
    const mismatches = [];

    // Year
    if (localFields.year && crossrefWork.year) {
      const localYear = localFields.year.match(/\d{4}/)?.[0];
      if (localYear && localYear !== crossrefWork.year) {
        mismatches.push({
          field: 'Year',
          found: localYear,
          expected: crossrefWork.year
        });
      }
    }

    // Title (loose match — normalize whitespace/case)
    if (localFields.title && crossrefWork.title) {
      const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
      const localNorm = normalize(localFields.title);
      const crNorm    = normalize(crossrefWork.title);

      // Check if local title is substantially different (>30% characters differ)
      if (localNorm.length > 10 && crNorm.length > 10) {
        const similarity = stringSimilarity(localNorm, crNorm);
        if (similarity < 0.7) {
          mismatches.push({
            field: 'Title',
            found: localFields.title.substring(0, 80) + (localFields.title.length > 80 ? '…' : ''),
            expected: crossrefWork.title.substring(0, 80) + (crossrefWork.title.length > 80 ? '…' : '')
          });
        }
      }
    }

    // Journal name
    if (localFields.journalName && crossrefWork.journalName) {
      const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normalize(localFields.journalName) !== normalize(crossrefWork.journalName)) {
        mismatches.push({
          field: 'Journal',
          found: localFields.journalName,
          expected: crossrefWork.journalName
        });
      }
    }

    // Volume
    if (localFields.volume && crossrefWork.volume) {
      if (String(localFields.volume) !== String(crossrefWork.volume)) {
        mismatches.push({
          field: 'Volume',
          found: localFields.volume,
          expected: crossrefWork.volume
        });
      }
    }

    // Issue
    if (localFields.issue && crossrefWork.issue) {
      if (String(localFields.issue) !== String(crossrefWork.issue)) {
        mismatches.push({
          field: 'Issue',
          found: localFields.issue,
          expected: crossrefWork.issue
        });
      }
    }

    // Pages (normalize dashes)
    if (localFields.pages && crossrefWork.pages) {
      const norm = (s) => s.replace(/[–—\-]/g, '-').trim();
      if (norm(localFields.pages) !== norm(crossrefWork.pages)) {
        mismatches.push({
          field: 'Pages',
          found: localFields.pages,
          expected: crossrefWork.pages
        });
      }
    }

    // Suggest DOI if missing locally
    if (!localFields.doi && crossrefWork.doi) {
      mismatches.push({
        field: 'DOI (missing)',
        found: '(none)',
        expected: crossrefWork.doi,
        isSuggestion: true
      });
    }

    return mismatches;
  }


  // ---- Levenshtein-based string similarity [0,1] ----

  function stringSimilarity(a, b) {
    if (a === b) return 1;
    if (!a.length || !b.length) return 0;

    const maxLen = Math.max(a.length, b.length);
    const dist = levenshtein(a.substring(0, 200), b.substring(0, 200));
    return 1 - dist / maxLen;
  }

  function levenshtein(a, b) {
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (a[i - 1] === b[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
        } else {
          dp[i][j] = 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
        }
      }
    }
    return dp[m][n];
  }


  // ---- Main verification entry point ----

  async function verify(parsedRef) {
    const result = { status: 'pending', mismatches: [], work: null };

    try {
      let lookup;

      if (parsedRef.doi) {
        lookup = await lookupByDoi(parsedRef.doi);
      } else if (parsedRef.title && parsedRef.type === 'journal') {
        // Try title search for journal articles even without DOI
        const firstAuthor = (parsedRef.authors || '').split(',')[0].trim();
        lookup = await searchByTitleAuthor(parsedRef.title, firstAuthor);
      } else {
        return { status: 'skipped', mismatches: [], work: null };
      }

      if (!lookup.found) {
        result.status = 'not_found';
        return result;
      }

      result.work = lookup.work;
      result.mismatches = compareFields(parsedRef, lookup.work);
      result.status = result.mismatches.length === 0 ? 'verified' : 'mismatch';

    } catch (err) {
      result.status = 'error';
      result.error = err.message;
    }

    return result;
  }


  return { verify, lookupByDoi, searchByTitleAuthor };

})();
