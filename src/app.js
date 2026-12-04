import * as XLSX from "@e965/xlsx";
import {
  CSV_COLUMNS, MAX_FILE_BYTES, isDuplicateFile, normalizeDate, parseCsv,
  toCsv, validateBulkRows, validateFile, validateForm
} from "./validation.js";
import { DemoRecordStore } from "./api.js";

const fileTypes = {
  photo: [{ extensions: ["jpg", "jpeg", "png"], mimes: ["image/jpeg", "image/png"] }],
  resume: [
    { extensions: ["pdf"], mimes: ["application/pdf"] },
    { extensions: ["doc"], mimes: ["application/msword"] },
    { extensions: ["docx"], mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"] }
  ],
  transcript: [{ extensions: ["pdf"], mimes: ["application/pdf"] }],
  additional: [
    { extensions: ["pdf"], mimes: ["application/pdf"] },
    { extensions: ["doc"], mimes: ["application/msword"] },
    { extensions: ["docx"], mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"] },
    { extensions: ["jpg", "jpeg"], mimes: ["image/jpeg"] },
    { extensions: ["png"], mimes: ["image/png"] }
  ],
  bulk: [
    { extensions: ["csv"], mimes: ["text/csv", "application/csv", "text/plain", "application/vnd.ms-excel"] },
    { extensions: ["xls"], mimes: ["application/vnd.ms-excel", "application/xls"] },
    { extensions: ["xlsx"], mimes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] }
  ]
};
const labels = {
  student_id: "Student ID", first_name: "First name", last_name: "Last name",
  email: "Email address", phone: "Phone number", date_of_birth: "Date of birth",
  gender: "Gender", address: "Address", university: "University / Institution",
  department: "Department", course: "Course / Program", enrollment_date: "Enrollment date",
  academic_year: "Academic year", status: "Student status"
};
const form = document.querySelector("#student-form");
const fileState = new Map(["photo", "resume", "transcript", "additional"].map((key) => [key, []]));
const reportRows = [];
let records = [];
let bulkFile = null;
let bulkResult = null;
let latestErrors = {};
let editingId = "";
let reportReady = false;
let noticeTimer;
let store;

function showNotice(message, kind = "info") {
  const notice = document.querySelector("#notice");
  notice.textContent = message;
  notice.className = `notice ${kind}`;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 7000);
}

try {
  store = new DemoRecordStore();
  records = store.list();
} catch (error) {
  records = [];
  store = null;
  showNotice(`Demo records could not be loaded from browser storage: ${error.message}`, "error");
}

function storeRecords(nextRecords) {
  if (!store) throw new Error("Browser storage is unavailable; records cannot be saved.");
  store.save(nextRecords);
  records = nextRecords;
  renderRecords();
}

function nextStudentId() {
  const year = new Date().getFullYear();
  let number = records.length + 1;
  let candidate = `DEMO-${year}-${String(number).padStart(3, "0")}`;
  const ids = new Set(records.map((record) => String(record.student_id).toLowerCase()));
  while (ids.has(candidate.toLowerCase())) {
    number += 1;
    candidate = `DEMO-${year}-${String(number).padStart(3, "0")}`;
  }
  return candidate;
}

function valuesFromForm() {
  return Object.fromEntries([...form.elements]
    .filter((element) => element.name)
    .map((element) => [element.name, element.value.trim()]));
}

function existingIds() {
  return records.filter((record) => record.student_id !== editingId).map((record) => record.student_id);
}

function selectedFileItems() {
  return [...fileState.values()].flat();
}

function fileErrors() {
  return selectedFileItems().filter((item) => !item.valid);
}

function runFieldValidation() {
  latestErrors = validateForm(valuesFromForm(), existingIds(), editingId);
  return latestErrors;
}

function syncSubmitState() {
  const errors = runFieldValidation();
  const invalidFile = fileErrors().length > 0;
  document.querySelector("#submit-button").disabled = Object.keys(errors).length > 0 || invalidFile;
  document.querySelector("#validate-button").disabled = false;
}

function showFieldErrors(errors, showValid = false) {
  for (const [field, label] of Object.entries(labels)) {
    const input = form.elements.namedItem(field);
    const wrapper = input.closest(".field");
    const error = errors[field] ?? "";
    wrapper.classList.toggle("invalid", Boolean(error));
    wrapper.classList.toggle("valid", !error && Boolean(valuesFromForm()[field]) && showValid);
    document.querySelector(`#error-${field}`).textContent = error || (showValid && valuesFromForm()[field] ? "Looks good." : "");
  }
}

function setMetrics(fields, valid, invalid, accepted, uploaded, validRows, totalRows) {
  document.querySelector("#metric-fields").textContent = fields;
  document.querySelector("#metric-valid").textContent = valid;
  document.querySelector("#metric-invalid").textContent = invalid;
  document.querySelector("#metric-files").textContent = `${accepted} / ${uploaded}`;
  document.querySelector("#metric-records").textContent = `${validRows} / ${totalRows}`;
}

function bytesLabel(size) {
  return size < 1024 * 1024 ? `${(size / 1024).toFixed(0)} KB` : `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function renderFileLists() {
  for (const [slot, items] of fileState) {
    const list = document.querySelector(`#files-${slot}`);
    list.replaceChildren();
    items.forEach((item, index) => {
      const wrapper = document.createElement("div");
      wrapper.className = "file-item";
      if (item.file.type.startsWith("image/") && item.valid) {
        const image = document.createElement("img");
        image.className = "file-thumb";
        image.alt = `Preview of ${item.file.name}`;
        item.previewUrl ??= URL.createObjectURL(item.file);
        image.src = item.previewUrl;
        wrapper.append(image);
      } else {
        const type = document.createElement("span");
        type.className = "file-type";
        type.textContent = item.file.name.split(".").pop().toUpperCase();
        wrapper.append(type);
      }
      const description = document.createElement("span");
      description.className = `file-name${item.valid ? "" : " file-error"}`;
      description.textContent = item.valid ? item.file.name : `${item.file.name} — ${item.error}`;
      const meta = document.createElement("small");
      meta.className = "file-meta";
      meta.textContent = `${bytesLabel(item.file.size)}${item.valid ? ` · ${Math.round(item.progress)}% checked` : " · rejected"}`;
      description.append(meta);
      if (item.valid && slot !== "photo") {
        const link = document.createElement("a");
        item.openUrl ??= URL.createObjectURL(item.file);
        link.href = item.openUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "file-meta";
        link.textContent = "Preview / open";
        description.append(link);
      }
      const actions = document.createElement("span");
      actions.className = "file-actions";
      const replace = document.createElement("button");
      replace.type = "button";
      replace.textContent = "Replace";
      replace.setAttribute("aria-label", `Replace ${item.file.name}`);
      replace.addEventListener("click", () => {
        const input = document.querySelector(`#file-${slot}`);
        if (slot === "additional") input.dataset.replaceIndex = String(index);
        input.click();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${item.file.name}`);
      remove.addEventListener("click", () => removeFile(slot, index));
      actions.append(replace, remove);
      wrapper.append(description, actions);
      list.append(wrapper);
      if (item.valid && item.progress < 100) {
        const track = document.createElement("div");
        track.className = "progress-track";
        const bar = document.createElement("i");
        bar.style.width = `${item.progress}%`;
        track.append(bar);
        list.append(track);
      }
    });
  }
}

function removeFile(slot, index) {
  const items = fileState.get(slot);
  const [removed] = items.splice(index, 1);
  if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
  if (removed?.openUrl) URL.revokeObjectURL(removed.openUrl);
  fileState.set(slot, items);
  if (slot !== "additional") document.querySelector(`#file-${slot}`).value = "";
  renderFileLists();
  invalidateReport();
  syncSubmitState();
  updateDashboard(false);
}

function animateProgress(slot, item) {
  const timer = setInterval(() => {
    if (!fileState.get(slot).includes(item)) return clearInterval(timer);
    item.progress = Math.min(100, item.progress + 22 + Math.random() * 20);
    if (item.progress >= 100) {
      item.progress = 100;
      clearInterval(timer);
    }
    renderFileLists();
  }, 110);
}

function processFiles(slot, list, replaceIndex = -1) {
  const current = fileState.get(slot);
  if (slot !== "additional") {
    current.forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      if (item.openUrl) URL.revokeObjectURL(item.openUrl);
    });
    current.length = 0;
  } else if (replaceIndex >= 0) {
    const [removed] = current.splice(replaceIndex, 1);
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    if (removed?.openUrl) URL.revokeObjectURL(removed.openUrl);
  }
  for (const file of list) {
    const valid = validateFile(file, fileTypes[slot], MAX_FILE_BYTES);
    const duplicate = isDuplicateFile(file, selectedFileItems().map((entry) => entry.file));
    const item = {
      file,
      valid: valid.valid && !duplicate,
      error: duplicate ? "This file is already selected." : valid.error,
      progress: 0
    };
    current.push(item);
    if (item.valid) animateProgress(slot, item);
  }
  fileState.set(slot, current);
  renderFileLists();
  invalidateReport();
  syncSubmitState();
  updateDashboard(false);
  if (current.some((item) => !item.valid)) showNotice("One or more selected files were rejected. Remove or replace them to continue.", "error");
}

for (const input of document.querySelectorAll('input[type="file"][data-slot]')) {
  input.addEventListener("change", () => {
    if (input.dataset.slot !== "bulk" && input.files.length) {
      const replaceIndex = Number.isInteger(Number(input.dataset.replaceIndex)) && input.dataset.replaceIndex !== ""
        ? Number(input.dataset.replaceIndex) : -1;
      processFiles(input.dataset.slot, [...input.files], replaceIndex);
      delete input.dataset.replaceIndex;
    }
    input.value = "";
  });
}
for (const card of document.querySelectorAll(".upload-card")) {
  card.addEventListener("dragover", (event) => {
    event.preventDefault();
    card.classList.add("dragover");
  });
  card.addEventListener("dragleave", () => card.classList.remove("dragover"));
  card.addEventListener("drop", (event) => {
    event.preventDefault();
    card.classList.remove("dragover");
    if (event.dataTransfer?.files.length) processFiles(card.dataset.slot, [...event.dataTransfer.files]);
  });
}

function normalizeSpreadsheetRows(rows, isExcel) {
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map((value) => String(value ?? "").trim().toLowerCase());
  const dateIndex = headers.indexOf("enrollment_date");
  const data = rows.slice(1).map((row) => row.map((value, index) => {
    if (index !== dateIndex) return String(value ?? "").trim();
    if (value instanceof Date) return normalizeDate(value) ?? String(value);
    if (isExcel && typeof value === "number") {
      const date = XLSX.SSF.parse_date_code(value);
      return date ? `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}` : String(value);
    }
    return String(value ?? "").trim();
  }));
  return { headers, records: data };
}

function refreshBulkView() {
  const summary = document.querySelector("#bulk-summary");
  const preview = document.querySelector("#bulk-preview");
  const importButton = document.querySelector("#import-valid");
  const removeButton = document.querySelector("#remove-bulk");
  removeButton.hidden = !bulkFile;
  if (!bulkFile) {
    summary.hidden = true;
    preview.hidden = true;
    importButton.hidden = true;
    return;
  }
  summary.hidden = false;
  if (!bulkResult) {
    summary.textContent = `${bulkFile.name}: ${bulkFile.error ?? "Waiting for validation."}`;
    preview.hidden = true;
    importButton.hidden = true;
    return;
  }
  const { missingColumns, results, validRows } = bulkResult;
  const invalid = results.length - validRows.length;
  summary.replaceChildren();
  const fileLabel = document.createElement("strong");
  fileLabel.textContent = bulkFile.name;
  const resultLabel = document.createElement("span");
  resultLabel.textContent = ` · ${results.length} records · ${validRows.length} valid · ${invalid} invalid`;
  if (invalid) resultLabel.className = "error-text";
  summary.append(fileLabel, resultLabel);
  if (missingColumns.length) {
    const missingLabel = document.createElement("span");
    missingLabel.className = "error-text";
    missingLabel.textContent = `Missing columns: ${missingColumns.join(", ")}`;
    summary.append(document.createElement("br"), missingLabel);
  }
  preview.hidden = false;
  const shown = results.slice(0, 10);
  const table = document.createElement("table");
  table.innerHTML = "<thead><tr><th>Row</th><th>Student ID</th><th>Name</th><th>Email</th><th>Status</th><th>Validation</th></tr></thead>";
  const body = document.createElement("tbody");
  for (const row of shown) {
    const tr = document.createElement("tr");
    const cells = [
      row.rowNumber, row.record.student_id,
      `${row.record.first_name} ${row.record.last_name}`.trim(),
      row.record.email, row.record.status,
      row.valid ? "Valid" : row.errors.join(" ")
    ];
    cells.forEach((value, index) => {
      const td = document.createElement("td");
      td.textContent = value;
      if (index === 5 && !row.valid) td.className = "error-cell";
      tr.append(td);
    });
    body.append(tr);
  }
  table.append(body);
  preview.replaceChildren(table);
  importButton.hidden = validRows.length === 0;
}

async function handleBulkFile(file) {
  invalidateReport();
  bulkFile = file;
  bulkResult = null;
  const fileValidation = validateFile(file, fileTypes.bulk, MAX_FILE_BYTES);
  if (!fileValidation.valid) {
    bulkFile.error = fileValidation.error;
    refreshBulkView();
    showNotice(`${file.name}: ${fileValidation.error}`, "error");
    updateDashboard(false);
    return;
  }
  try {
    let rows;
    const extension = file.name.split(".").pop().toLowerCase();
    if (extension === "csv") rows = parseCsv(await file.text());
    else {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) throw new Error("The workbook does not contain a worksheet.");
      rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: true, defval: "" });
    }
    const normalized = normalizeSpreadsheetRows(rows, extension !== "csv");
    bulkResult = validateBulkRows(normalized.headers, normalized.records, existingIds());
    refreshBulkView();
    updateDashboard(false);
    showNotice(`Validated ${bulkResult.results.length} spreadsheet row(s); only valid rows can be imported.`, "success");
  } catch (error) {
    bulkFile.error = error.message;
    refreshBulkView();
    showNotice(`Could not read the spreadsheet: ${error.message}`, "error");
    updateDashboard(false);
  }
}
document.querySelector("#file-bulk").addEventListener("change", (event) => {
  if (event.target.files?.[0]) handleBulkFile(event.target.files[0]);
  event.target.value = "";
});
document.querySelector("#remove-bulk").addEventListener("click", () => {
  bulkFile = null;
  bulkResult = null;
  refreshBulkView();
  invalidateReport();
  updateDashboard(false);
});

function validationRows(errors, values) {
  const rows = [];
  for (const [field, label] of Object.entries(labels)) {
    rows.push({
      label,
      value: values[field] || "(empty)",
      valid: !errors[field],
      error: errors[field] ?? ""
    });
  }
  for (const [slot, items] of fileState) {
    items.forEach((item) => rows.push({
      label: `${slot} file`,
      value: `${item.file.name} (${bytesLabel(item.file.size)})`,
      valid: item.valid,
      error: item.error ?? ""
    }));
  }
  if (bulkFile) rows.push({
    label: "Bulk file",
    value: bulkFile.name,
    valid: !bulkFile.error,
    error: bulkFile.error ?? ""
  });
  if (bulkResult?.missingColumns.length) rows.push({
    label: "Bulk columns",
    value: "Required columns",
    valid: false,
    error: `Missing columns: ${bulkResult.missingColumns.join(", ")}`
  });
  for (const item of bulkResult?.results ?? []) {
    rows.push({
      label: `Bulk row ${item.rowNumber}`,
      value: `${item.record.student_id} · ${item.record.email}`,
      valid: item.valid,
      error: item.errors.join(" ")
    });
  }
  return rows;
}

function updateDashboard(showResults = true) {
  const values = valuesFromForm();
  const errors = runFieldValidation();
  showFieldErrors(errors, showResults);
  const rows = validationRows(errors, values);
  const fields = Object.keys(labels).length;
  const validFields = fields - Object.keys(errors).length;
  const items = selectedFileItems();
  const accepted = items.filter((item) => item.valid).length + (bulkFile && !bulkFile.error ? 1 : 0);
  const uploaded = items.length + (bulkFile ? 1 : 0);
  const bulkValid = bulkResult?.validRows.length ?? 0;
  const bulkTotal = bulkResult?.results.length ?? 0;
  setMetrics(fields, validFields, Object.keys(errors).length, accepted, uploaded, bulkValid, bulkTotal);
  const results = document.querySelector("#validation-results");
  results.hidden = !showResults;
  if (!showResults) return;
  const invalidFiles = fileErrors().length + (bulkFile?.error ? 1 : 0);
  const invalid = Object.keys(errors).length + invalidFiles +
    (bulkResult?.results.filter((row) => !row.valid).length ?? 0) +
    (bulkResult?.missingColumns.length ? 1 : 0);
  document.querySelector("#completion-status").textContent = invalid ? "Review required" : "Validation complete";
  document.querySelector("#completion-status").className = `status-pill ${invalid ? "invalid" : "valid"}`;
  const summary = [
    ["Fields checked", fields], ["Valid fields", validFields], ["Invalid fields", Object.keys(errors).length],
    ["Files uploaded", uploaded], ["Files accepted", accepted], ["Files rejected", invalidFiles],
    ["Records processed", bulkTotal], ["Valid / invalid rows", `${bulkValid} / ${bulkTotal - bulkValid}`]
  ];
  document.querySelector("#summary-grid").innerHTML = summary.map(([name, value]) => `<div class="summary-box"><small>${name}</small><strong>${value}</strong></div>`).join("");
  const body = document.querySelector("#validation-rows");
  body.replaceChildren();
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const value of [
      row.label, row.value, row.valid ? "Valid" : "Invalid", row.error || "—"
    ]) {
      const td = document.createElement("td");
      td.textContent = value;
      if (value === "Invalid" || (!row.valid && value === row.error)) td.className = "error-cell";
      tr.append(td);
    }
    body.append(tr);
  }
  reportRows.splice(0, reportRows.length, ...rows.map((row) => [
    row.label, row.value, row.valid ? "Valid" : "Invalid", row.error
  ]));
  reportReady = true;
  document.querySelector("#report-button").disabled = false;
}

function validBulkRecords() {
  return (bulkResult?.validRows ?? []).map((row) => {
    const enrollment = normalizeDate(row.enrollment_date);
    const year = enrollment?.slice(0, 4) ?? "";
    return {
      student_id: row.student_id, first_name: row.first_name, last_name: row.last_name,
      email: row.email, phone: row.phone, university: row.university,
      department: row.department, course: row.course, enrollment_date: enrollment,
      status: row.status[0].toUpperCase() + row.status.slice(1).toLowerCase(),
      academic_year: year, date_of_birth: "", gender: "", address: ""
    };
  });
}

document.querySelector("#import-valid").addEventListener("click", () => {
  const imported = validBulkRecords();
  if (!imported.length) return;
  try {
    storeRecords([...records, ...imported]);
    showNotice(`Imported ${imported.length} valid row(s). Invalid rows were not added.`, "success");
    document.querySelector("#import-valid").hidden = true;
    updateDashboard(true);
  } catch (error) {
    showNotice(`Could not import demo records: ${error.message}`, "error");
  }
});

function downloadReport() {
  if (!reportReady) updateDashboard(true);
  const csv = toCsv([["Field / File / Row Number", "Submitted Value", "Validation Status", "Error Description"], ...reportRows]);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = "student-validation-report.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}
function invalidateReport() {
  reportReady = false;
  document.querySelector("#report-button").disabled = true;
}
document.querySelector("#report-button").addEventListener("click", downloadReport);
document.querySelector("#validate-button").addEventListener("click", () => {
  updateDashboard(true);
  document.querySelector("#validation-results").scrollIntoView({ behavior: "smooth", block: "nearest" });
});

function renderRecords() {
  const search = document.querySelector("#record-search").value.trim().toLowerCase();
  const status = document.querySelector("#status-filter").value.toLowerCase();
  const sort = document.querySelector("#record-sort").value;
  const filtered = records.filter((record) => {
    const name = `${record.first_name} ${record.last_name}`.toLowerCase();
    return (!search || name.includes(search) || String(record.student_id).toLowerCase().includes(search)) &&
      (!status || record.status.toLowerCase() === status);
  }).sort((a, b) => sort === "date"
    ? String(a.enrollment_date).localeCompare(String(b.enrollment_date))
    : `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`));
  document.querySelector("#record-count").textContent = records.length;
  const body = document.querySelector("#record-rows");
  body.replaceChildren();
  document.querySelector("#empty-records").hidden = filtered.length > 0;
  document.querySelector(".records-table-wrap").hidden = filtered.length === 0;
  for (const record of filtered) {
    const row = document.createElement("tr");
    const cells = [
      `${record.first_name} ${record.last_name}`,
      record.student_id,
      `${record.university} · ${record.course}`,
      record.enrollment_date || "—",
      record.status
    ];
    cells.forEach((value, index) => {
      const td = document.createElement("td");
      td.textContent = value || "—";
      if (index === 0) td.className = "record-name";
      if (index === 4) {
        const badge = document.createElement("span");
        badge.className = `status-badge ${record.status.toLowerCase()}`;
        badge.textContent = record.status;
        td.replaceChildren(badge);
      }
      row.append(td);
    });
    const actions = document.createElement("td");
    actions.className = "action-buttons";
    for (const [text, action, className = ""] of [
      ["View", () => showDetails(record), ""],
      ["Edit", () => editRecord(record), ""],
      ["Delete", () => deleteRecord(record), "delete"]
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.className = className;
      button.addEventListener("click", action);
      actions.append(button);
    }
    row.append(actions);
    body.append(row);
  }
}
for (const selector of ["#record-search", "#status-filter", "#record-sort"]) {
  document.querySelector(selector).addEventListener("input", renderRecords);
  document.querySelector(selector).addEventListener("change", renderRecords);
}

function showDetails(record) {
  const content = document.querySelector("#details-content");
  content.replaceChildren();
  for (const [key, label] of Object.entries(labels)) {
    const item = document.createElement("div");
    item.className = "detail-item";
    const title = document.createElement("small");
    title.textContent = label;
    const value = document.createElement("strong");
    value.textContent = record[key] || "—";
    item.append(title, value);
    content.append(item);
  }
  document.querySelector("#student-details").showModal();
}
function editRecord(record) {
  editingId = record.student_id;
  for (const [key] of Object.entries(labels)) {
    const field = form.elements.namedItem(key);
    if (field) field.value = record[key] ?? "";
  }
  document.querySelector("#form-heading").textContent = `Edit ${record.first_name} ${record.last_name}`;
  document.querySelector("#submit-button").textContent = "Save changes";
  document.querySelector("#registration").scrollIntoView({ behavior: "smooth" });
  syncSubmitState();
}
function deleteRecord(record) {
  if (!window.confirm(`Delete the demo record for ${record.first_name} ${record.last_name} (${record.student_id})?`)) return;
  try {
    storeRecords(records.filter((item) => item.student_id !== record.student_id));
    showNotice("Demo student record deleted.", "success");
  } catch (error) {
    showNotice(`Could not delete the demo record: ${error.message}`, "error");
  }
}
document.querySelector("#close-details").addEventListener("click", () => document.querySelector("#student-details").close());

function resetForm(preserveResults = false) {
  form.reset();
  for (const [slot, items] of fileState) {
    items.forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      if (item.openUrl) URL.revokeObjectURL(item.openUrl);
    });
    fileState.set(slot, []);
  }
  bulkFile = null;
  bulkResult = null;
  editingId = "";
  latestErrors = {};
  if (!preserveResults) invalidateReport();
  renderFileLists();
  refreshBulkView();
  showFieldErrors({});
  document.querySelector("#form-heading").textContent = "Student information";
  document.querySelector("#submit-button").textContent = "Submit registration";
  if (!preserveResults) document.querySelector("#validation-results").hidden = true;
  document.querySelector("#student_id").value = nextStudentId();
  syncSubmitState();
  if (!preserveResults) setMetrics(0, 0, 0, 0, 0, 0, 0);
}
document.querySelector("#reset-button").addEventListener("click", resetForm);

form.addEventListener("input", () => {
  invalidateReport();
  syncSubmitState();
  updateDashboard(false);
});
form.addEventListener("change", () => {
  invalidateReport();
  syncSubmitState();
  updateDashboard(false);
});
form.addEventListener("blur", (event) => {
  if (!event.target.name) return;
  const errors = runFieldValidation();
  showFieldErrors(errors, true);
}, true);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = valuesFromForm();
  const errors = validateForm(values, existingIds(), editingId);
  showFieldErrors(errors, true);
  if (Object.keys(errors).length || fileErrors().length) {
    updateDashboard(true);
    showNotice("Fix the highlighted fields and remove or replace rejected files before submitting.", "error");
    return;
  }
  const record = { ...values, enrollment_date: normalizeDate(values.enrollment_date), date_of_birth: normalizeDate(values.date_of_birth) };
  const next = editingId
    ? records.map((item) => item.student_id === editingId ? record : item)
    : [...records, record];
  try {
    updateDashboard(true);
    storeRecords(next);
    showNotice(editingId ? "Student record updated in demo storage." : "Registration validated and added to demo records.", "success");
    resetForm(true);
  } catch (error) {
    showNotice(`Registration was validated but could not be saved: ${error.message}`, "error");
  }
});

document.querySelector("#student_id").value = nextStudentId();
document.querySelector("#date_of_birth").max = new Date().toISOString().slice(0, 10);
renderRecords();
renderFileLists();
syncSubmitState();
setMetrics(0, 0, 0, 0, 0, 0, 0);
