export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const CSV_COLUMNS = [
  "student_id", "first_name", "last_name", "email", "phone",
  "university", "department", "course", "enrollment_date", "status"
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^\+?[\d\s().-]{7,20}$/;

export function isValidEmail(value) {
  return EMAIL_PATTERN.test(String(value ?? "").trim());
}

export function isValidPhone(value) {
  const phone = String(value ?? "").trim();
  const digits = phone.replace(/\D/g, "");
  return PHONE_PATTERN.test(phone) && digits.length >= 7 && digits.length <= 15;
}

export function normalizeDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()))
      .toISOString().slice(0, 10);
  }
  const text = String(value ?? "").trim();
  let year;
  let month;
  let day;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) [, year, month, day] = match;
  else {
    match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (!match) return null;
    [, month, day, year] = match;
  }
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== Number(year) ||
      date.getUTCMonth() !== Number(month) - 1 ||
      date.getUTCDate() !== Number(day)) return null;
  return date.toISOString().slice(0, 10);
}

export function validateForm(values, existingIds = [], editingId = "") {
  const errors = {};
  const required = [
    "student_id", "first_name", "last_name", "email", "phone", "date_of_birth",
    "gender", "address", "university", "department", "course", "enrollment_date",
    "academic_year", "status"
  ];
  for (const field of required) {
    if (!String(values[field] ?? "").trim()) errors[field] = "This field is required.";
  }
  if (values.email && !isValidEmail(values.email)) errors.email = "Enter a valid email address.";
  if (values.phone && !isValidPhone(values.phone)) errors.phone = "Enter a valid phone number (7–15 digits).";
  if (values.date_of_birth) {
    const dob = normalizeDate(values.date_of_birth);
    if (!dob) errors.date_of_birth = "Enter a valid date.";
    else if (dob > new Date().toISOString().slice(0, 10)) errors.date_of_birth = "Date of birth cannot be in the future.";
  }
  if (values.enrollment_date && !normalizeDate(values.enrollment_date)) {
    errors.enrollment_date = "Enter a valid enrollment date.";
  }
  const id = String(values.student_id ?? "").trim().toLowerCase();
  if (id && id !== String(editingId).toLowerCase() &&
      existingIds.some((existing) => String(existing).trim().toLowerCase() === id)) {
    errors.student_id = "This student ID is already in use.";
  }
  return errors;
}

export function validateFile(file, acceptedTypes, maxBytes = MAX_FILE_BYTES) {
  if (!file || !file.name) return { valid: false, error: "Select a file." };
  if (file.size === 0) return { valid: false, error: "Empty files are not allowed." };
  if (file.size > maxBytes) return { valid: false, error: "File exceeds the 5 MB limit." };
  const extension = file.name.split(".").pop()?.toLowerCase();
  const allowed = acceptedTypes.find((type) => type.extensions.includes(extension));
  if (!allowed) return { valid: false, error: "Unsupported file extension." };
  if (!file.type || !allowed.mimes.includes(file.type.toLowerCase())) {
    return { valid: false, error: "File MIME type does not match an accepted format." };
  }
  return { valid: true, error: "" };
}

export function isDuplicateFile(file, selectedFiles) {
  return selectedFiles.some((selected) => selected &&
    selected.name === file.name && selected.size === file.size &&
    selected.lastModified === file.lastModified);
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const input = String(text ?? "").replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

export function validateBulkRows(headers, rows, existingIds = []) {
  const normalizedHeaders = headers.map((header) => String(header ?? "").trim().toLowerCase());
  const missingColumns = CSV_COLUMNS.filter((column) => !normalizedHeaders.includes(column));
  const headerIndexes = Object.fromEntries(normalizedHeaders.map((name, index) => [name, index]));
  const seen = new Set(existingIds.map((id) => String(id).trim().toLowerCase()));
  const results = [];
  const validRows = [];
  rows.forEach((cells, index) => {
    const record = Object.fromEntries(CSV_COLUMNS.map((column) => [
      column, String(cells[headerIndexes[column]] ?? "").trim()
    ]));
    const errors = [];
    if (missingColumns.length) errors.push(`Missing required columns: ${missingColumns.join(", ")}.`);
    for (const column of CSV_COLUMNS) {
      if (!missingColumns.includes(column) && !record[column]) errors.push(`${column} is required.`);
    }
    if (record.email && !isValidEmail(record.email)) errors.push("email is invalid.");
    if (record.phone && !isValidPhone(record.phone)) errors.push("phone is invalid.");
    if (record.enrollment_date && !normalizeDate(record.enrollment_date)) errors.push("enrollment_date is invalid.");
    if (record.status && !["active", "pending", "graduated"].includes(record.status.toLowerCase())) {
      errors.push("status must be Active, Pending, or Graduated.");
    }
    const id = record.student_id.toLowerCase();
    if (id && seen.has(id)) errors.push("student_id is a duplicate.");
    if (id) seen.add(id);
    const result = { rowNumber: index + 2, record, errors, valid: errors.length === 0 };
    results.push(result);
    if (result.valid) validRows.push(record);
  });
  return { missingColumns, results, validRows };
}

export function toCsv(rows) {
  const quote = (value) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map((row) => row.map(quote).join(",")).join("\r\n");
}
