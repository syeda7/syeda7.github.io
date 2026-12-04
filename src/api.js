export function createRegistrationApi(baseUrl) {
  const root = String(baseUrl ?? "").replace(/\/+$/, "");
  if (!root) throw new Error("Configure an authenticated API base URL before using production storage.");
  return {
    async submitStudent(student, files = []) {
      const body = new FormData();
      body.append("student", JSON.stringify(student));
      for (const file of files) body.append("documents", file, file.name);
      const response = await fetch(`${root}/students`, {
        method: "POST",
        credentials: "include",
        body
      });
      if (!response.ok) throw new Error(`Registration service rejected the request (${response.status}).`);
      return response.json();
    }
  };
}

export class DemoRecordStore {
  constructor(storage = globalThis.localStorage, key = "student-registration-demo-records") {
    this.storage = storage;
    this.key = key;
  }

  list() {
    const records = this.storage.getItem(this.key);
    if (!records) return [];
    const parsed = JSON.parse(records);
    if (!Array.isArray(parsed)) throw new Error("Saved demo records are not in the expected format.");
    return parsed;
  }

  save(records) {
    this.storage.setItem(this.key, JSON.stringify(records));
  }
}
