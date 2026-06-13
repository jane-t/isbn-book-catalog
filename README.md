# ISBN Book Catalog

An [Obsidian](https://obsidian.md) plugin that creates richly‑populated book
notes from an ISBN. It looks up metadata from the **Open Library** and **Google
Books** APIs, downloads the cover into your vault, optionally creates an author
page per author, and writes the note from a customisable template.

- **Version:** 2.0.0
- **Author:** Jane Taubman
- **License:** MIT

---

## Features

- **Add a book by ISBN** — type or scan an ISBN‑10/ISBN‑13 to create a fully
  populated note (metadata, cover, author links).
- **Continuous scan mode** — keep a dialog open and scan a stack of barcodes one
  after another, with a running count and a *Stop* button.
- **On‑page buttons** — a ` ```book-catalog ``` ` code block renders clickable
  buttons in any note (no extra plugin needed).
- **Two data sources, automatic fallback** — Open Library and Google Books;
  whichever you choose as primary is tried first, the other is the fallback.
- **Cover download** — tries several sources and saves the first valid image
  (blank placeholders are rejected); reuses an existing cover for the same ISBN.
- **Author pages** — optionally one note per author, with an Open Library
  biography when available and a `surname_forenames` ("Surname, Forenames")
  sort key.
- **Customisable templates** — built‑in layouts, or point the plugin at your own
  Markdown template files for books and authors.

---

## Installation

### Manual

1. Download `main.js`, `manifest.json` and `versions.json` from a
   [release](../../releases).
2. Copy them into your vault at
   `<vault>/.obsidian/plugins/isbn-book-catalog/`.
3. Enable **ISBN Book Catalog** under **Settings → Community plugins**.

### From source

This plugin is a single hand‑written `main.js` (CommonJS, no build step) plus
`manifest.json`. Clone the repo into your plugins folder and enable it.

---

## Commands

| Command | Description |
|---------|-------------|
| **Add Book from ISBN** | Single‑book dialog; creates the note and opens it. |
| **Add Books (continuous scan)** | Stays open; each scan adds a book, the field clears and refocuses for the next. *Stop* / *Esc* to finish. |

Both dialogs auto‑focus the ISBN field and process on a barcode scanner's
trailing *Enter*.

## On‑page buttons

````markdown
```book-catalog
```
````

Renders **📖 Add a book** and **📚 Add books (scan)**. Put `single` or `scan`
inside the block to show only one.

---

## Settings

| Setting | Description | Default |
|---------|-------------|---------|
| Books folder | Where book notes are created | `Books` |
| Media folder | Where cover images are saved | `Books/media` |
| Authors folder | Where author notes are created | `Authors` |
| Create author pages | One note per author (bio when available) | On |
| Primary API | Which service to try first | Open Library |
| Book template | Vault path to a custom book template (optional) | built‑in |
| Author template | Vault path to a custom author template (optional) | built‑in |

---

## Template variables

**Book:** `{{title}}` `{{author}}` `{{authors_list}}` `{{publisher}}`
`{{publishYear}}` `{{pageCount}}` `{{isbn10}}` `{{isbn13}}` `{{coverPath}}`
`{{coverEmbed}}` `{{description}}` `{{created}}`

**Author:** `{{name}}` `{{surname_forenames}}` `{{bio}}` `{{created}}`

> In template **frontmatter**, quote placeholders — `title: "{{title}}"`.
> Unquoted `{{…}}` is invalid YAML and Obsidian's Properties editor will corrupt
> it. The plugin's substitution still works inside quotes.

`{{coverEmbed}}` is a ready‑made `![[path]]` embed (empty when there's no cover)
— prefer it in the note body so the wikilink can't be mis‑typed.

---

## How it works

- Looks up the ISBN against the primary API, then the fallback.
- Fills the description from Google Books if the primary source lacks one.
- Downloads the cover from the first working source
  (OL Books API / OL by cover‑ID / OL by ISBN / Google Books content endpoint),
  saving to `{mediaFolder}/{isbn}.jpg`.
- Creates author pages (when enabled) using an Open Library author search.

All network requests use Obsidian's `requestUrl` (desktop + mobile, no CORS
issues). Errors surface as a `Notice`; details are logged to the console under
`[BookCatalog]`.

---

## Notes & limitations

- Obscure titles may have no description or cover in either API — the note is
  still created.
- Author bios use the top Open Library author‑search hit, which can occasionally
  be the wrong person for very common names.
- Existing notes are never overwritten.

---

## License

[MIT](LICENSE) © 2026 Jane Taubman
