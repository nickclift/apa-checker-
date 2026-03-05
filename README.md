# APA 7 Reference Checker — Word Add-in

A Microsoft Word task pane add-in that checks your reference list against APA 7th edition rules, highlights errors, suggests corrections, and verifies source metadata via the [CrossRef API](https://www.crossref.org/).

---

## Features

| Feature | Details |
|---------|---------|
| **4 reference types** | Journal articles, books, book chapters, websites |
| **APA 7 rules** | Author format, year, sentence case, DOI format, en-dashes, publisher rules, and more |
| **CrossRef verification** | Looks up journal articles by DOI (or title+author) and flags metadata mismatches |
| **One-click fixes** | Auto-correctable issues (wrong DOI prefix, hyphen→en-dash, etc.) applied with a button |
| **Document highlighting** | Errors highlighted pink, warnings yellow, directly in your Word document |
| **Comments** | Add all issues as a Word comment on each reference |
| **No install required** | Pure HTML/JS — hosted on GitHub Pages, no Node.js needed |

---

## Setup (Two Steps)

### Step 1 — Host on GitHub Pages

1. Create a new GitHub repository (e.g., `apa-checker`)
2. Upload all files in this folder to the repository root
3. Go to **Settings → Pages → Source** → select `main` branch → Save
4. Note your Pages URL: `https://YOUR_USERNAME.github.io/apa-checker/`

### Step 2 — Update the manifest

Open `manifest.xml` and replace every occurrence of `YOUR_GITHUB_USERNAME` with your actual GitHub username.

---

## Installing in Word

### Word for Mac (Desktop)
1. Open Word
2. Insert → Add-ins → Manage My Add-ins → Upload My Add-in
3. Browse to `manifest.xml` → Upload
4. The "Check References" button appears in the **Home** ribbon tab

### Word Online
1. Open any document in Word Online
2. Insert → Office Add-ins → Upload My Add-in
3. Browse to `manifest.xml` → Upload

### Word for Windows (Desktop)
1. Open File Explorer → navigate to `%APPDATA%\Microsoft\Word\STARTUP`
   *(or create the folder if it doesn't exist)*
2. Copy `manifest.xml` there
3. Restart Word → Insert → My Add-ins → APA 7 Reference Checker

---

## Using the Add-in

1. Open a Word document containing a reference list
2. Make sure there is a heading **"References"** above your list (Word style or plain text)
3. Click **Check References** in the task pane
4. Results appear for each reference:
   - **❌ Red border** = formatting errors found
   - **⚠️ Yellow border** = warnings
   - **✅ Green border** = verified by CrossRef, no issues
5. Click a card to expand it and see individual issues
6. Click **Apply Fix** to automatically correct auto-fixable issues in your document
7. Click **Jump to ↗** to scroll to that reference in the document
8. Click **Add Comment** to add all issues as a Word comment on that reference
9. Click **Clear** to remove all highlights and reset

---

## APA 7 Rules Checked

### All reference types
- Author(s) in Last, F. M. format
- Use of `&` not `and` between multiple authors
- Year in parentheses followed by period: `(2023).`
- Sentence case for article/chapter titles
- DOI format: `https://doi.org/10.xxxx/xxxxx`

### Journal articles
- Journal name in Title Case
- Volume number (italicized in document)
- Issue in parentheses: `12(3)`
- Page range with en-dash: `145–167` (not hyphen)
- No `pp.` prefix for page numbers
- DOI recommended; warns if missing

### Books
- Book title in sentence case (italicized in document)
- Publisher name only — **no city/state** (APA 7 removed this)
- Edition format: `(2nd ed.)`

### Book chapters
- `In A. Editor (Ed.), *Book Title* (pp. x–x). Publisher.`
- `(Ed.)` or `(Eds.)` required after editor name(s)
- `pp.` prefix required for page numbers
- No city/state before publisher

### Websites
- Most specific date available: `(2023, March 4).`
- Site name before URL
- No period after URL

---

## CrossRef Verification

For journal articles, the add-in queries the free [CrossRef API](https://api.crossref.org/):

- **With DOI**: looks up exact record, compares author, year, title, journal, volume, issue, pages
- **Without DOI**: searches by title + first author, suggests the DOI if found
- **Books/websites**: CrossRef lookup skipped (CrossRef primarily covers journal articles)

CrossRef requests are rate-limited to one per 200ms to stay within their polite usage guidelines.

---

## File Structure

```
apa-checker/
├── manifest.xml          # Word add-in manifest — UPDATE username here
├── index.html            # Task pane HTML
├── css/
│   └── styles.css        # Fluent UI styles
├── js/
│   ├── app.js            # Main controller
│   ├── office-bridge.js  # Office.js API wrapper
│   ├── parser.js         # Reference parser & classifier
│   ├── apa-rules.js      # APA 7 rule engine
│   ├── crossref.js       # CrossRef API client
│   └── ui.js             # DOM rendering
└── assets/
    ├── icon-32.png
    └── icon-80.png
```

---

## Limitations & Known Issues

- **Italic detection**: Office.js can detect italic formatting, but the current version flags potential issues rather than doing real-time italic checking on every word.
- **Parser accuracy**: The reference parser uses heuristics. References with unusual formatting or non-standard characters may not parse perfectly.
- **21+ authors**: Flagged as a warning to review manually.
- **Proper nouns in titles**: Sentence case checking cannot automatically identify proper nouns (they are always allowed to be capitalized). Suspicious words are flagged as warnings only.
- **CrossRef coverage**: CrossRef has strong coverage of academic journals but limited coverage of books, grey literature, and some older sources.

---

## Troubleshooting

| Problem | Solution |
|---------|---------|
| "No references found" | Ensure document has a "References" heading before the list |
| CrossRef shows "not found" | The source may not be in CrossRef, or the title parse was imperfect |
| "Apply Fix" has no effect | The reference text may have unusual Unicode or formatting that prevents matching |
| Add-in not loading | Check that `manifest.xml` has the correct GitHub Pages URL |

---

## Based on
- [APA 7th Edition Publication Manual](https://apastyle.apa.org/products/publication-manual-7th-edition)
- [CrossRef REST API](https://api.crossref.org/swagger-ui/index.html)
- [Microsoft Office Add-ins documentation](https://docs.microsoft.com/en-us/office/dev/add-ins/)
