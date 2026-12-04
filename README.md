# Student Registration and Document Validation Demo

This project adds a responsive student-registration and records dashboard to the existing portfolio. The existing homepage remains available at `index.html`; use its **Student Registration** navigation link or open `registration.html`.

## Run locally

Requirements: Node.js 20 or newer and npm.

```sh
npm ci
npm test
npm run lint
npm run build
python3 -m http.server 8000 --directory dist
```

Open <http://localhost:8000/>. The build copies the original portfolio into `dist/` and bundles the registration app and its spreadsheet parser. `npm test` uses Node's built-in test runner; it does not need a database or network service.

## Features

- Student registration with generated demo IDs, field-level validation, duplicate-ID checks, and a submit action disabled until required values and selected documents pass validation.
- Browser-side file type, MIME, size (configurable `MAX_FILE_BYTES`, 5 MB by default), and empty-file checks; drag-and-drop, replace/remove, previews, and a simulated progress indicator.
- CSV, XLS, and XLSX parsing, required-column checks, row-level email/phone/date/status and duplicate-ID validation, a first-10-row preview, valid/invalid counts, valid-row-only import, and downloadable CSV validation report.
- Searchable, filterable, sortable local demo records with view, edit, and confirmed delete actions.
- Responsive layouts and accessible labels, statuses, and feedback.

Expected bulk-import columns (header spelling is case-insensitive):

```text
student_id,first_name,last_name,email,phone,university,department,course,enrollment_date,status
```

## Demo-only storage and security

GitHub Pages serves static files only. Registration records are saved in this browser's `localStorage` solely for demonstration; they are not synchronized to a server. Selected documents and spreadsheets remain in browser memory and are not uploaded or saved. The progress animation is not an upload. Do not enter real student information or documents.

Client-side checks are for user feedback, not a security boundary. A production service must repeat validation on the server, authenticate and authorize users, enforce request and file limits, inspect actual file content (not just reported MIME types), scan uploads, protect against CSRF, and use private encrypted object storage with access controls and retention rules. Never place database credentials or private API keys in this static frontend.

`src/api.js` contains a small `createRegistrationApi(baseUrl)` service adapter for a future authenticated API; the demo app deliberately uses `DemoRecordStore` instead. To connect a Node.js/Express and MySQL backend:

1. Implement authenticated endpoints such as `POST /students` and `POST /students/:id/documents`, with server-side schema validation, authorization, duplicate constraints, and parameterized SQL queries.
2. Accept uploads as multipart data only after server-side extension, MIME and file-signature checks; scan them, then save them to private object storage. Store opaque object keys and metadata in MySQL, never public file paths.
3. Configure the API base URL at deployment time and use `createRegistrationApi()` from the frontend. Add secure session/CSRF handling and restrict CORS to the production site.
4. Return explicit validation errors from the API; do not treat a client-side pass or local demo record as a persisted production registration.

## GitHub Pages deployment

The `Build and deploy GitHub Pages` workflow runs tests, lint checks, and the static build before deployment on pushes to `main` and manual dispatch. Pull requests run verification without deployment. For the first deployment, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The generated site uses relative asset paths and can serve the repository's root Pages URL (`https://syeda7.github.io/`).

## Project layout

- `index.html` — existing portfolio, with a registration navigation link.
- `registration.html`, `styles/registration.css` — registration UI and responsive styles.
- `src/app.js` — browser interactions, file handling, dashboard, and records management.
- `src/validation.js` — reusable validation and CSV/report helpers.
- `src/api.js` — future API adapter and local demo record store.
- `tests/validation.test.js` — automated validation tests.
- `scripts/build.mjs` — static-site build.
- `.github/workflows/pages.yml` — verification and Pages deployment.
