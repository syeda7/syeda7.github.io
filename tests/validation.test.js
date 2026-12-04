import test from "node:test";
import assert from "node:assert/strict";
import {
  CSV_COLUMNS, MAX_FILE_BYTES, isDuplicateFile, isValidEmail, isValidPhone, normalizeDate,
  parseCsv, toCsv, validateBulkRows, validateFile, validateForm
} from "../src/validation.js";

const validStudent = {
  student_id: "DEMO-2026-001", first_name: "Ava", last_name: "Student",
  email: "ava@example.edu", phone: "+1 (555) 123-4567", date_of_birth: "2002-04-03",
  gender: "Female", address: "100 Campus Way", university: "Example University",
  department: "Science", course: "Biology", enrollment_date: "2026-08-20",
  academic_year: "2026-2027", status: "Active"
};
const csv = (records) => [CSV_COLUMNS.join(","), ...records].join("\n");
const row = (id = "S-1", email = "student@example.edu", phone = "5551234567", date = "2026-01-01") =>
  [id, "Ava", "Student", email, phone, "University", "Science", "Biology", date, "Active"].join(",");

test("accepts a valid registration submission", () => {
  assert.deepEqual(validateForm(validStudent), {});
});

test("rejects missing required fields", () => {
  const errors = validateForm({ ...validStudent, first_name: "", address: "" });
  assert.match(errors.first_name, /required/i);
  assert.match(errors.address, /required/i);
});

test("rejects invalid email and phone values", () => {
  assert.match(validateForm({ ...validStudent, email: "not-an-email" }).email, /valid email/i);
  assert.match(validateForm({ ...validStudent, phone: "abc" }).phone, /valid phone/i);
  assert.equal(isValidEmail("a@example.edu"), true);
  assert.equal(isValidPhone("+1 555 123 4567"), true);
});

test("rejects invalid, impossible, and future birth dates", () => {
  assert.equal(normalizeDate("2024-02-31"), null);
  assert.match(validateForm({ ...validStudent, date_of_birth: "not-a-date" }).date_of_birth, /valid date/i);
  assert.match(validateForm({ ...validStudent, date_of_birth: "2999-01-01" }).date_of_birth, /future/i);
  assert.match(validateForm({ ...validStudent, enrollment_date: "2026-13-01" }).enrollment_date, /valid/i);
});

test("rejects duplicate student IDs but permits the record being edited", () => {
  assert.match(validateForm(validStudent, ["demo-2026-001"]).student_id, /already in use/i);
  assert.deepEqual(validateForm(validStudent, ["DEMO-2026-001"], "DEMO-2026-001"), {});
});

test("rejects unsupported, mismatched, empty, and oversized files", () => {
  const pdf = [{ extensions: ["pdf"], mimes: ["application/pdf"] }];
  assert.equal(validateFile({ name: "notes.pdf", type: "application/pdf", size: 12 }, pdf).valid, true);
  assert.equal(validateFile({ name: "notes.txt", type: "text/plain", size: 12 }, pdf).valid, false);
  assert.equal(validateFile({ name: "notes.pdf", type: "text/plain", size: 12 }, pdf).valid, false);
  assert.equal(validateFile({ name: "empty.pdf", type: "application/pdf", size: 0 }, pdf).valid, false);
  assert.equal(validateFile({ name: "large.pdf", type: "application/pdf", size: MAX_FILE_BYTES + 1 }, pdf).valid, false);
});

test("detects selecting the same file more than once", () => {
  const file = { name: "resume.pdf", size: 12, lastModified: 1 };
  assert.equal(isDuplicateFile(file, [file]), true);
  assert.equal(isDuplicateFile(file, [{ ...file, lastModified: 2 }]), false);
});

test("parses valid CSV records and detects missing columns", () => {
  const parsed = parseCsv(csv([row()]));
  const result = validateBulkRows(parsed[0], parsed.slice(1));
  assert.equal(result.results.length, 1);
  assert.equal(result.validRows.length, 1);
  const incomplete = validateBulkRows(["student_id", "email"], [["S-1", "x@example.edu"]]);
  assert.ok(incomplete.missingColumns.includes("first_name"));
  assert.match(incomplete.results[0].errors.join(" "), /Missing required columns/);
  const headersOnly = validateBulkRows(["student_id", "email"], []);
  assert.ok(headersOnly.missingColumns.includes("first_name"));
  assert.equal(headersOnly.results.length, 0);
});

test("reports invalid CSV rows, duplicate IDs, and missing values", () => {
  const parsed = parseCsv(csv([row("S-1", "bad-email", "bad", "2026-02-30"), row("S-1")]));
  const result = validateBulkRows(parsed[0], parsed.slice(1));
  assert.equal(result.validRows.length, 0);
  assert.match(result.results[0].errors.join(" "), /email is invalid/);
  assert.match(result.results[0].errors.join(" "), /enrollment_date is invalid/);
  assert.match(result.results[1].errors.join(" "), /duplicate/);
  const missing = validateBulkRows(CSV_COLUMNS, [[...row().split(",").slice(0, 3), "", ...row().split(",").slice(4)]]);
  assert.match(missing.results[0].errors.join(" "), /email is required/);
});

test("round-trips CSV quoting for downloadable validation reports", () => {
  const output = toCsv([["value", "message"], ["Ava, Student", 'Said "hello"\nagain']]);
  assert.deepEqual(parseCsv(output), [["value", "message"], ["Ava, Student", 'Said "hello"\nagain']]);
});
