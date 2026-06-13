const { Plugin, Modal, Setting, Notice, requestUrl, PluginSettingTab, FuzzySuggestModal } = require("obsidian");

// ─── Default Settings ─────────────────────────────────────────────────────────

const DEFAULT_SETTINGS = {
    booksFolder:       "Books",
    mediaFolder:       "Books/media",
    authorsFolder:     "Authors",
    createAuthorPages: true,
    primaryApi:        "openlibrary",   // "openlibrary" | "googlebooks"
    bookTemplate:      "",              // vault path to .md template; empty = built-in
    authorTemplate:    "",              // vault path to .md template; empty = built-in
};

// Template variables:
//   Book:   {{title}} {{author}} {{authors_list}} {{publisher}} {{publishYear}}
//           {{pageCount}} {{isbn10}} {{isbn13}} {{coverPath}} {{coverEmbed}}
//           {{description}} {{created}}
//   Note: {{coverPath}} is the raw vault path (use in frontmatter, e.g. cover: {{coverPath}}).
//         {{coverEmbed}} is the ready-made embed "![[path]]" (use in the body) — empty if no
//         cover was found. Prefer {{coverEmbed}} in the body so the wikilink can't be mis-typed.
//   Author: {{name}} {{surname_forenames}} {{bio}} {{created}}

// ─── File Picker Modal ────────────────────────────────────────────────────────
// Fuzzy-searches all .md files in the vault, like Obsidian's own file pickers.

class FileSuggestModal extends FuzzySuggestModal {
    constructor(app, onChoose) {
        super(app);
        this.onChoose = onChoose;
        this.setPlaceholder("Type to search for a template file…");
    }

    getItems() {
        return this.app.vault.getMarkdownFiles();
    }

    getItemText(file) {
        return file.path;
    }

    onChooseItem(file) {
        this.onChoose(file.path);
    }
}

// ─── Settings Tab ─────────────────────────────────────────────────────────────

class BookCatalogSettingTab extends PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display() {
        const { containerEl } = this;
        containerEl.empty();

        containerEl.createEl("h2", { text: "ISBN Book Catalog" });

        // ── Folders ───────────────────────────────────────────────────────────

        containerEl.createEl("h3", { text: "Folders" });

        new Setting(containerEl)
            .setName("Books folder")
            .setDesc("Where book notes are created.")
            .addText(t => t
                .setPlaceholder("Books")
                .setValue(this.plugin.settings.booksFolder)
                .onChange(async v => {
                    this.plugin.settings.booksFolder = v.trim() || "Books";
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName("Media folder")
            .setDesc("Where cover images are saved.")
            .addText(t => t
                .setPlaceholder("Books/media")
                .setValue(this.plugin.settings.mediaFolder)
                .onChange(async v => {
                    this.plugin.settings.mediaFolder = v.trim() || "Books/media";
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName("Authors folder")
            .setDesc("Where author notes are created.")
            .addText(t => t
                .setPlaceholder("Authors")
                .setValue(this.plugin.settings.authorsFolder)
                .onChange(async v => {
                    this.plugin.settings.authorsFolder = v.trim() || "Authors";
                    await this.plugin.saveSettings();
                }));

        // ── Author pages ──────────────────────────────────────────────────────

        containerEl.createEl("h3", { text: "Author Pages" });

        new Setting(containerEl)
            .setName("Create author pages")
            .setDesc("Create a note for each author. The biography is filled in when Open Library has one, otherwise left blank.")
            .addToggle(t => t
                .setValue(this.plugin.settings.createAuthorPages)
                .onChange(async v => {
                    this.plugin.settings.createAuthorPages = v;
                    await this.plugin.saveSettings();
                }));

        // ── API ───────────────────────────────────────────────────────────────

        containerEl.createEl("h3", { text: "Book Lookup API" });

        new Setting(containerEl)
            .setName("Primary API")
            .setDesc("Which API to try first. The other is used as fallback automatically.")
            .addDropdown(d => d
                .addOption("openlibrary", "Open Library (primary) → Google Books (fallback)")
                .addOption("googlebooks", "Google Books (primary) → Open Library (fallback)")
                .setValue(this.plugin.settings.primaryApi)
                .onChange(async v => {
                    this.plugin.settings.primaryApi = v;
                    await this.plugin.saveSettings();
                }));

        // ── Templates ─────────────────────────────────────────────────────────

        containerEl.createEl("h3", { text: "Templates" });

        // Book template picker
        this.addTemplateSetting(
            containerEl,
            "Book template",
            "Template for book notes. Click Browse to pick a file from your vault, or leave empty to use the built-in template. " +
            "Variables: {{title}} {{author}} {{authors_list}} {{publisher}} {{publishYear}} " +
            "{{pageCount}} {{isbn10}} {{isbn13}} {{coverPath}} {{coverEmbed}} {{description}} {{created}}. " +
            "Use {{coverPath}} in frontmatter and {{coverEmbed}} (renders ![[path]]) in the body.",
            "bookTemplate"
        );

        // Author template picker
        this.addTemplateSetting(
            containerEl,
            "Author template",
            "Template for author notes. Click Browse to pick a file from your vault, or leave empty to use the built-in template. " +
            "Variables: {{name}} {{surname_forenames}} {{bio}} {{created}}",
            "authorTemplate"
        );
    }

    addTemplateSetting(containerEl, name, desc, settingKey) {
        let textComponent;

        new Setting(containerEl)
            .setName(name)
            .setDesc(desc)
            .addText(t => {
                textComponent = t;
                t.setPlaceholder("(none — using built-in)")
                    .setValue(this.plugin.settings[settingKey])
                    .onChange(async v => {
                        this.plugin.settings[settingKey] = v.trim();
                        await this.plugin.saveSettings();
                    });
                t.inputEl.style.width = "250px";
            })
            .addButton(btn => {
                btn.setButtonText("Browse")
                    .onClick(() => {
                        new FileSuggestModal(this.app, async (path) => {
                            this.plugin.settings[settingKey] = path;
                            await this.plugin.saveSettings();
                            textComponent.setValue(path);
                        }).open();
                    });
            })
            .addButton(btn => {
                btn.setButtonText("Clear")
                    .onClick(async () => {
                        this.plugin.settings[settingKey] = "";
                        await this.plugin.saveSettings();
                        textComponent.setValue("");
                    });
            });
    }
}

// ─── ISBN Modal ───────────────────────────────────────────────────────────────

class ISBNModal extends Modal {
    constructor(app, plugin) {
        super(app);
        this.plugin = plugin;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.createEl("h2", { text: "Add Book by ISBN" });

        let textComponent;

        // Read the field's live value at submit time (not a cached onChange
        // variable). A barcode scanner types the digits then sends Enter, so
        // this processes the book on that single Enter — no need to Tab first.
        const submit = async () => {
            const isbn = textComponent.getValue().trim().replace(/-/g, "");
            if (!isbn) {
                new Notice("Please enter an ISBN");
                return;
            }
            this.close();
            await this.plugin.createBook(isbn);
        };

        new Setting(contentEl)
            .setName("ISBN")
            .setDesc("ISBN-10 or ISBN-13 (hyphens stripped automatically). Scanning a barcode adds the book automatically.")
            .addText(t => {
                textComponent = t;
                t.setPlaceholder("9780141036144");
                t.inputEl.addEventListener("keydown", e => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        submit();
                    }
                });
            });

        new Setting(contentEl).addButton(btn =>
            btn.setButtonText("Create Book Note")
                .setCta()
                .onClick(() => submit())
        );

        // Focus the field on open so a scanner's input lands here immediately.
        window.setTimeout(() => textComponent.inputEl.focus(), 0);
    }

    onClose() {
        this.contentEl.empty();
    }
}

// ─── Continuous Scan Modal ──────────────────────────────────────────────────
// Stays open and re-prompts after each book, for scanning a stack of barcodes.
// Does NOT open each note (that would steal focus from the ISBN field).

class ScanBooksModal extends Modal {
    constructor(app, plugin) {
        super(app);
        this.plugin = plugin;
        this.count  = 0;
        this.busy   = false;   // guard so a too-fast next scan is ignored mid-lookup
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.createEl("h2", { text: "Add Books — continuous scan" });
        contentEl.createEl("p", {
            cls: "setting-item-description",
            text: "Scan a barcode to add each book. The field clears automatically for "
                + "the next scan. Click Stop (or press Esc) when you're finished.",
        });

        const status = contentEl.createEl("div", { cls: "setting-item-description" });
        status.style.margin = "0.75em 0";
        const setStatus = (extra) =>
            status.setText(`Added this session: ${this.count}${extra ? "  —  " + extra : ""}`);
        setStatus("");

        let textComponent;

        const submit = async () => {
            if (this.busy) return;   // still processing the previous scan
            const isbn = textComponent.getValue().trim().replace(/-/g, "");
            if (!isbn) return;

            this.busy = true;
            textComponent.setValue("");          // ready for the next scan immediately
            textComponent.setDisabled(true);
            setStatus("processing…");
            try {
                const result = await this.plugin.createBook(isbn, { openNote: false });
                if (result) this.count++;
                setStatus(result ? `last: ${result.title}` : "not added (see notice)");
            } finally {
                this.busy = false;
                textComponent.setDisabled(false);
                textComponent.inputEl.focus();   // refocus so the next scan lands here
            }
        };

        new Setting(contentEl)
            .setName("ISBN")
            .setDesc("ISBN-10 or ISBN-13 (hyphens stripped automatically)")
            .addText(t => {
                textComponent = t;
                t.setPlaceholder("9780141036144");
                t.inputEl.addEventListener("keydown", e => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        submit();
                    }
                });
            });

        new Setting(contentEl)
            .addButton(btn => btn
                .setButtonText("Add")
                .setCta()
                .onClick(() => submit()))
            .addButton(btn => btn
                .setButtonText("Stop")
                .setWarning()
                .onClick(() => this.close()));

        window.setTimeout(() => textComponent.inputEl.focus(), 0);
    }

    onClose() {
        if (this.count > 0) {
            new Notice(`Finished — added ${this.count} book${this.count === 1 ? "" : "s"}.`);
        }
        this.contentEl.empty();
    }
}

// ─── Main Plugin ──────────────────────────────────────────────────────────────

module.exports = class BookCatalogPlugin extends Plugin {

    async onload() {
        await this.loadSettings();
        this.addSettingTab(new BookCatalogSettingTab(this.app, this));
        this.addCommand({
            id: "add-book-isbn",
            name: "Add Book from ISBN",
            callback: () => new ISBNModal(this.app, this).open()
        });
        this.addCommand({
            id: "add-books-scan",
            name: "Add Books (continuous scan)",
            callback: () => new ScanBooksModal(this.app, this).open()
        });

        // Clickable buttons on a page. Add a fenced block to any note:
        //
        //   ```book-catalog
        //   ```
        //
        // Shows both buttons by default. Put "single" or "scan" inside the
        // block to show only one of them.
        this.registerMarkdownCodeBlockProcessor("book-catalog", (source, el) => {
            const s         = source.toLowerCase();
            const onlySingle = s.includes("single");
            const onlyScan   = s.includes("scan");
            const showSingle = onlySingle || (!onlySingle && !onlyScan);
            const showScan   = onlyScan   || (!onlySingle && !onlyScan);

            const wrap = el.createDiv({ cls: "book-catalog-buttons" });
            wrap.style.display  = "flex";
            wrap.style.gap      = "0.5em";
            wrap.style.flexWrap = "wrap";

            if (showSingle) {
                wrap.createEl("button", { text: "📖 Add a book", cls: "mod-cta" })
                    .addEventListener("click", () => new ISBNModal(this.app, this).open());
            }
            if (showScan) {
                wrap.createEl("button", { text: "📚 Add books (scan)" })
                    .addEventListener("click", () => new ScanBooksModal(this.app, this).open());
            }
        });
    }

    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    safeFilename(name) {
        return String(name).replace(/[\\/:*?"<>|#^[\]]/g, "-").trim();
    }

    async ensureFolder(path) {
        if (path && !this.app.vault.getAbstractFileByPath(path)) {
            await this.app.vault.createFolder(path);
        }
    }

    // Write binary data without throwing if the file already exists.
    // createBinary() rejects on an existing path, so modify in place instead.
    async writeBinary(path, data) {
        const existing = this.app.vault.getAbstractFileByPath(path);
        if (existing) {
            await this.app.vault.modifyBinary(existing, data);
        } else {
            await this.app.vault.createBinary(path, data);
        }
    }

    renderTemplate(template, data) {
        return template.replace(/\{\{(.*?)\}\}/g, (_, k) => {
            const val = data[k.trim()];
            return (val !== undefined && val !== null) ? String(val) : "";
        });
    }

    async getVaultTemplate(vaultPath) {
        if (!vaultPath) return null;
        const file = this.app.vault.getAbstractFileByPath(vaultPath);
        if (!file) {
            new Notice(`Template not found: ${vaultPath}`);
            return null;
        }
        return await this.app.vault.read(file);
    }

    // ── API: Open Library ─────────────────────────────────────────────────────
    //
    // Uses /isbn/{isbn}.json (edition) then follows the works key for canonical
    // title and authors. Avoids the search endpoint which can return 1000+ ISBNs.

    async fetchFromOpenLibrary(isbn) {
        try {
            const editionRes = await requestUrl({
                url: `https://openlibrary.org/isbn/${isbn}.json`
            });
            const edition = editionRes.json;

            let isbn10 = "";
            let isbn13 = isbn;
            for (const i of (edition.isbn_10 || [])) { isbn10 = i; }
            for (const i of (edition.isbn_13 || [])) { isbn13 = i; }

            const pageCount   = edition.number_of_pages || "";
            const publisher   = (edition.publishers || []).join(", ");
            const publishYear = edition.publish_date
                ? (edition.publish_date.match(/\d{4}/) || [])[0] || ""
                : "";

            // Numeric cover IDs — used with covers.openlibrary.org/b/id/{id}-L.jpg
            const coverId = (edition.covers || [])[0] || null;

            let title   = edition.title || "Unknown";
            let authors = [];
            // description may be a plain string or an object { type, value } on either record.
            const readDescription = (d) =>
                typeof d === "string" ? d : (d && d.value) || "";
            let description = readDescription(edition.description);

            // Follow the work for canonical title + author keys
            const workKey = ((edition.works || [])[0] || {}).key;
            if (workKey) {
                try {
                    const workRes = await requestUrl({
                        url: `https://openlibrary.org${workKey}.json`
                    });
                    const work = workRes.json;
                    if (work.title) title = work.title;
                    // Work description is usually richer than the edition's; prefer it.
                    if (!description && work.description) {
                        description = readDescription(work.description);
                    }

                    // work.authors: [{ author: { key: "/authors/OL23919A" }, type: {...} }]
                    for (const entry of (work.authors || [])) {
                        const authorKey = (entry.author || {}).key;
                        if (!authorKey) continue;
                        try {
                            const aRes = await requestUrl({
                                url: `https://openlibrary.org${authorKey}.json`
                            });
                            const aData = aRes.json;
                            if (aData.name) authors.push(aData.name);
                        } catch { /* skip individual author */ }
                    }
                } catch { /* fall back to edition data */ }
            }

            if (!authors.length && edition.by_statement) {
                authors = [edition.by_statement.replace(/^by\s+/i, "").trim()];
            }

            // Use the OL Books API to get a direct thumbnail_url — more reliable
            // than constructing cover URLs ourselves.
            let thumbnail_url = null;
            try {
                const booksRes = await requestUrl({
                    url: `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13 || isbn}&format=json&jscmd=data`
                });
                const booksData = booksRes.json;
                const key = `ISBN:${isbn13 || isbn}`;
                if (booksData[key] && booksData[key].cover) {
                    thumbnail_url = booksData[key].cover.large
                        || booksData[key].cover.medium
                        || booksData[key].cover.small
                        || null;
                }
            } catch { /* not critical */ }

            return { title, authors, publisher, publishYear, pageCount,
                     isbn10, isbn13, coverId, coverUrl: thumbnail_url,
                     description: description.trim(), source: "openlibrary" };
        } catch {
            return null;
        }
    }

    // ── API: Google Books ─────────────────────────────────────────────────────

    async fetchFromGoogleBooks(isbn) {
        try {
            const res = await requestUrl({
                url: `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`
            });
            const data = res.json;
            if (!data.items || !data.items.length) return null;

            const info = data.items[0].volumeInfo || {};

            let isbn10 = "";
            let isbn13 = isbn;
            for (const id of (info.industryIdentifiers || [])) {
                if (id.type === "ISBN_10") isbn10 = id.identifier;
                if (id.type === "ISBN_13") isbn13 = id.identifier;
            }

            // Use the thumbnail URL exactly as returned, only upgrading http to https.
            // Do NOT modify the zoom parameter — zoom=0 is invalid and breaks the URL.
            const rawCover =
                info.imageLinks?.extraLarge ||
                info.imageLinks?.large      ||
                info.imageLinks?.medium     ||
                info.imageLinks?.thumbnail  ||
                null;

            const coverUrl = rawCover
                ? rawCover.replace(/^http:\/\//, "https://")
                : null;

            return {
                title:       info.title || "Unknown",
                authors:     info.authors || [],
                publisher:   info.publisher || "",
                publishYear: info.publishedDate ? info.publishedDate.slice(0, 4) : "",
                pageCount:   info.pageCount || "",
                isbn10, isbn13,
                description: info.description || "",
                coverId:     null,
                coverUrl,
                source: "googlebooks",
            };
        } catch {
            return null;
        }
    }

    // ── Fetch with fallback + Google Books cover enrichment ───────────────────
    //
    // When Open Library is the source, it may have a coverId but not a coverUrl.
    // We always try Google Books as a cover source too, since GB imageLinks are
    // more reliably populated than OL's cover IDs.

    async fetchBook(isbn) {
        const useOLFirst = this.settings.primaryApi === "openlibrary";
        const primary    = useOLFirst
            ? this.fetchFromOpenLibrary.bind(this)
            : this.fetchFromGoogleBooks.bind(this);
        const secondary  = useOLFirst
            ? this.fetchFromGoogleBooks.bind(this)
            : this.fetchFromOpenLibrary.bind(this);

        let book = await primary(isbn);

        if (!book) {
            new Notice("Primary API returned no results, trying fallback…");
            book = await secondary(isbn);
        }

        if (!book) return null;

        // Open Library often lacks a cover URL and/or description. Google Books
        // imageLinks and descriptions are more reliably populated, so enrich from
        // there when either is missing — a single GB fetch covers both.
        if (book.source !== "googlebooks" && (!book.coverUrl || !book.description)) {
            try {
                const gbData = await this.fetchFromGoogleBooks(isbn);
                if (gbData) {
                    if (!book.coverUrl && gbData.coverUrl)       book.coverUrl = gbData.coverUrl;
                    if (!book.description && gbData.description) book.description = gbData.description;
                }
            } catch { /* not critical */ }
        }

        return book;
    }

    // ── Cover download ────────────────────────────────────────────────────────
    //
    // Tries up to three sources in order:
    //   1. OL cover by numeric ID  (direct image, no redirect)
    //   2. OL cover by ISBN        (may redirect or return placeholder GIF)
    //   3. Google Books imageLinks URL
    //
    // OL placeholder GIF is detected by content-type: image/gif.
    // requestUrl throws on network errors; non-throwing HTTP errors (like a
    // redirect to a missing image) return a tiny body caught by the size check.

    async downloadBestCover(book, isbn, destPath) {
        // Reuse a cover already on disk — avoids a redundant download (and the
        // misleading "no cover found" path) when re-running for the same ISBN.
        if (this.app.vault.getAbstractFileByPath(destPath)) return true;

        const cleanIsbn = isbn.replace(/-/g, "");
        const candidates = [];

        // 1. Direct cover URL from OL Books API (covers.openlibrary.org/b/id/...) 
        //    or Google Books imageLinks — these are the most reliable as they are
        //    pre-resolved IDs with no redirect chain.
        if (book.coverUrl) {
            candidates.push(book.coverUrl);
        }

        // 2. OL cover by numeric cover ID — direct, no redirect
        if (book.coverId) {
            candidates.push(`https://covers.openlibrary.org/b/id/${book.coverId}-L.jpg`);
        }

        // 3. OL cover by ISBN — may redirect but requestUrl handles it
        candidates.push(`https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg`);

        // Try each candidate. Obsidian's requestUrl behaviour on non-2xx varies
        // by version — it may throw OR return the response with a small/empty body.
        // We accept anything over 1kb as a real image. The OL blank GIF is 807 bytes.
        for (const url of candidates) {
            try {
                const res = await requestUrl({ url });
                if (res.arrayBuffer && res.arrayBuffer.byteLength > 1000) {
                    await this.writeBinary(destPath, res.arrayBuffer);
                    return true;
                }
            } catch { /* try next */ }
        }

        // Last resort: Google Books covers via open thumbnail URL pattern
        // GB image URLs use books.google.com and don't require an API key
        try {
            const gbRes = await requestUrl({
                url: `https://books.google.com/books/content?vid=ISBN${cleanIsbn}&printsec=frontcover&img=1&zoom=1&source=gbs_api`
            });
            if (gbRes.arrayBuffer && gbRes.arrayBuffer.byteLength > 1000) {
                await this.writeBinary(destPath, gbRes.arrayBuffer);
                return true;
            }
        } catch { /* give up */ }

        new Notice("No cover image found — note created without cover");
        return false;
    }

    // ── Author biography via Open Library ────────────────────────────────────
    //
    // Author search returns key as a bare ID ("OL23919A"), not a path.
    // We normalise it to "/authors/OL23919A" before fetching the detail record.

    async fetchAuthorBio(authorName) {
        try {
            const searchRes = await requestUrl({
                url: `https://openlibrary.org/search/authors.json?q=${encodeURIComponent(authorName)}&limit=1`
            });
            const docs = (searchRes.json.docs || []);
            if (!docs.length) return null;

            const rawKey    = docs[0].key || "";
            const authorKey = rawKey.startsWith("/") ? rawKey : `/authors/${rawKey}`;

            const detailRes = await requestUrl({
                url: `https://openlibrary.org${authorKey}.json`
            });
            const detail = detailRes.json;

            const bio = typeof detail.bio === "string"
                ? detail.bio
                : (detail.bio && detail.bio.value) || "";

            return bio.trim() || null;
        } catch {
            return null;
        }
    }

    // ── Create author page ────────────────────────────────────────────────────

    async createAuthorPage(authorName) {
        const { authorsFolder, authorTemplate } = this.settings;
        const notePath = `${authorsFolder}/${this.safeFilename(authorName)}.md`;

        if (this.app.vault.getAbstractFileByPath(notePath)) return;

        // Always create the page; the biography is added when Open Library has
        // one, otherwise a placeholder is shown so the body is never empty.
        const bio     = (await this.fetchAuthorBio(authorName)) || "";
        const bioBody = bio || "_No biography found._";

        await this.ensureFolder(authorsFolder);

        const created      = window.moment().format("YYYY-MM-DD HH:mm:ss");

        // "Surname, Forenames" for sorting — last word is treated as the
        // surname. Single-word names (and orgs) are left unchanged.
        const parts = authorName.trim().split(/\s+/);
        const surname_forenames = parts.length > 1
            ? `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(" ")}`
            : authorName;

        // {{bio}} carries the placeholder when none was found, so a custom
        // template's body still shows something for bio-less authors.
        const templateVars = { name: authorName, bio: bioBody, created, surname_forenames };

        let content;
        const customTpl = await this.getVaultTemplate(authorTemplate);
        if (customTpl) {
            content = this.renderTemplate(customTpl, templateVars);
        } else {
            content = `---
tag: 👤Author
name: "${authorName}"
created: ${created}
---
## Biography

${bioBody}
`;
        }

        await this.app.vault.create(notePath, content);
    }

    // ── Create book note ──────────────────────────────────────────────────────

    async createBook(isbn, options = {}) {
        // openNote: open the finished note in the editor (default true). The
        // continuous-scan modal passes false so focus stays on the ISBN field.
        const { openNote = true } = options;

        if (!isbn) {
            new Notice("Please enter an ISBN");
            return null;
        }

        isbn = isbn.replace(/-/g, "");

        // Immediate feedback — the lookup + cover download can take a few
        // seconds, so confirm the scan was received right away.
        new Notice(`Looking up ISBN ${isbn}…`);

        try {
            const book = await this.fetchBook(isbn);

            if (!book) {
                new Notice("Book not found — checked both Open Library and Google Books");
                return null;
            }

            const { booksFolder, mediaFolder, createAuthorPages, bookTemplate } = this.settings;
            const { title, authors, publisher, publishYear, pageCount,
                    isbn10, isbn13, description } = book;

            const created = window.moment().format("YYYY-MM-DD HH:mm:ss");

            // Bail out before downloading covers or creating author pages if the
            // note already exists — avoids redundant work and a misleading
            // "no cover found" notice on re-runs.
            const notePath = `${booksFolder}/${this.safeFilename(title)}.md`;
            if (this.app.vault.getAbstractFileByPath(notePath)) {
                new Notice(`Note already exists: ${title}`);
                return null;
            }

            await this.ensureFolder(booksFolder);
            await this.ensureFolder(mediaFolder);

            const coverIsbn  = isbn13 || isbn10 || isbn;
            const coverPath  = `${mediaFolder}/${this.safeFilename(coverIsbn)}.jpg`;
            const coverFound = await this.downloadBestCover(book, coverIsbn, coverPath);

            if (createAuthorPages) {
                for (const authorName of authors) {
                    await this.createAuthorPage(authorName);
                }
            }

            // YAML list of wikilinks for frontmatter
            const authorsFrontmatter = authors.length
                ? authors.map(a =>
                    `  - "[[${this.settings.authorsFolder}/${this.safeFilename(a)}|${a}]]"`
                  ).join("\n")
                : '  - ""';

            // Wikilinked list for body
            const authorsList = authors.map(a =>
                `- [[${this.settings.authorsFolder}/${this.safeFilename(a)}|${a}]]`
            ).join("\n");

            const authorPlain = authors.join(", ");

            const templateVars = {
                title, author: authorPlain, authors_list: authorsList,
                publisher, publishYear, pageCount, isbn10, isbn13,
                coverPath: coverFound ? coverPath : "",
                // Ready-made body embed — empty when no cover, so the wikilink
                // syntax can't be mis-typed in a custom template.
                coverEmbed: coverFound ? `![[${coverPath}]]` : "",
                description, created,
            };

            let content;
            const customTpl = await this.getVaultTemplate(bookTemplate);
            if (customTpl) {
                content = this.renderTemplate(customTpl, templateVars);
            } else {
                const coverEmbed  = coverFound ? `![[${coverPath}]]` : "_No cover found_";
                const descSection = description ? `## Description\n\n${description}\n\n` : "";
                content = `---
tag: 📚Book
title: "${title}"
author:
${authorsFrontmatter}
published: ${publishYear}
total: ${pageCount}
isbn10: ${isbn10}
isbn13: ${isbn13}
cover: "${coverFound ? coverPath : ""}"
status: unread
created: ${created}
updated: ${created}
read_date:
---
${descSection}## Cover

${coverEmbed}

## Authors

${authorsList}
`;
            }

            const newFile = await this.app.vault.create(notePath, content);
            new Notice(`Created: ${title}`);

            // Open the finished note in the current pane (skipped in scan mode).
            if (openNote) {
                await this.app.workspace.getLeaf(false).openFile(newFile);
            }

            return { file: newFile, title };

        } catch (e) {
            console.error("[BookCatalog]", e);
            new Notice("Failed to create book note — see the developer console for details");
            return null;
        }
    }
};