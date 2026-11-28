// End-to-end test: real use cases + real Supabase adapters + real HTTP server, against a mock Supabase loaded with your data.
import { createProgramUseCases } from "../src/application/programUseCases.ts";
import { createSupabaseRepositories } from "../src/infrastructure/supabaseRepositories.ts";
import { createSupabaseAuth } from "../src/infrastructure/supabaseAuth.ts";
import { createHttpServer } from "../src/interface/http.ts";
import { startMock } from "./mockSupabase.ts";

const mock = await startMock(
  process.argv[2] ?? "../data",
  4010,
  {
    "admin@choir.test": "secret",
    "other@choir.test": "pass",
    "manager@choir.test": "pass",
    "toggle@choir.test": "pass",
  },
  {
    "admin@choir.test": "admin",
    "other@choir.test": "editor",
    "manager@choir.test": "manager",
    "toggle@choir.test": "editor",
  },
);
const uc = createProgramUseCases({
  ...createSupabaseRepositories("http://localhost:4010", "service"),
  auth: createSupabaseAuth("http://localhost:4010", "anon"),
  editors: ["admin@choir.test"], community: "TEST",
  renderer: { status: async () => ({ ok: true }), render: async () => new Uint8Array([1]), renderWord: async () => new Uint8Array([2]) },
});
const server = createHttpServer(uc);
await new Promise<void>((ok) => server.listen(4011, ok));

const B = "http://localhost:4011";
let failed = 0, passed = 0;
const call = async (method: string, path: string, body?: unknown, token?: string) => {
  const res = await fetch(B + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
};
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) passed++; else { failed++; console.log("  FAIL:", name, detail !== undefined ? JSON.stringify(detail).slice(0, 200) : ""); }
};

// ---------- reads
const sections = await call("GET", "/api/sections");
check("13 sections", sections.json.length === 13, sections.status);
const stats = await call("GET", "/api/stats");
check("stats counts", stats.json.songs > 600 && stats.json.masses > 70 && !!stats.json.lastMassDate, stats.json);

// ---------- accounts
check("bad password -> 401", (await call("POST", "/api/login", { email: "admin@choir.test", password: "nope" })).status === 401);
const admin = (await call("POST", "/api/login", { email: "admin@choir.test", password: "secret" })).json;
const other = await call("POST", "/api/login", { email: "other@choir.test", password: "pass" });
check("admin can edit and delete", admin.editor === true && admin.admin === true && !!admin.token, admin);
check("editor can edit but not administer", other.status === 200 && other.json.editor === true && other.json.admin === false, other.json);
const manager = await call("POST", "/api/login", { email: "manager@choir.test", password: "pass" });
check(
  "manager can edit and delete songs but is not admin",
  manager.status === 200 && manager.json.editor && manager.json.canDeleteSongs && !manager.json.admin,
  manager.json,
);
const toggleUser = mock.db.app_users.find((user) => user.email === "toggle@choir.test")!;
const toggleToManager = await call(
  "PUT",
  `/api/admin/users/${toggleUser.id}`,
  { role: "manager" },
  admin.token,
);
const toggledLogin = await call("POST", "/api/login", { email: "toggle@choir.test", password: "pass" });
check(
  "admin can change an editor to manager and permissions update",
  toggleToManager.status === 200 && toggleToManager.json.role === "manager" &&
    toggledLogin.status === 200 && toggledLogin.json.canDeleteSongs === true && toggledLogin.json.admin === false,
  { updated: toggleToManager, login: toggledLogin },
);
const toggleBack = await call("PUT", `/api/admin/users/${toggleUser.id}`, { role: "editor" }, admin.token);
check("admin can change manager back to editor", toggleBack.status === 200 && toggleBack.json.role === "editor", toggleBack);
check(
  "/api/me reports admin permissions",
  (await call("GET", "/api/me", undefined, admin.token)).json.email === "admin@choir.test" &&
    (await call("GET", "/api/me", undefined, admin.token)).json.canDeleteSongs === true,
);
check(
  "/api/me anonymous",
  (await call("GET", "/api/me")).json.email === null &&
    (await call("GET", "/api/me")).json.canDeleteSongs === false,
);
check("editor cannot delete users", (await call("DELETE", "/api/admin/users/test-user-1", undefined, other.json.token)).status === 403);
check("manager cannot delete users", (await call("DELETE", "/api/admin/users/test-user-1", undefined, manager.json.token)).status === 403);
check(
  "editor cannot invite users",
  (await call("POST", "/api/admin/users", { email: "new-editor@choir.test", role: "editor" }, other.json.token)).status === 403,
);
check(
  "manager cannot invite users",
  (await call("POST", "/api/admin/users", { email: "new-editor@choir.test", role: "editor" }, manager.json.token)).status === 403,
);
const invite = await call(
  "POST",
  "/api/admin/users",
  { email: "new-editor@choir.test", role: "editor" },
  admin.token,
);
check("admin creates invitation with activation code", invite.status === 201 && invite.json.role === "editor" && !!invite.json.activationCode, invite);
const inviteRow = mock.db.editor_invites.find((row) => row.email === "new-editor@choir.test");
check(
  "invitation table stores a code hash, not the activation code",
  !!inviteRow && inviteRow.code_hash.length === 64 && !JSON.stringify(inviteRow).includes(invite.json.activationCode.replace(/-/g, "")),
  inviteRow,
);
check(
  "invitation lookup finds invited address",
  (await call("POST", "/api/invitations/check", { email: "NEW-EDITOR@choir.test" })).json.invited === true,
);
check(
  "invitation lookup rejects uninvited address",
  (await call("POST", "/api/invitations/check", { email: "unknown@choir.test" })).json.invited === false,
);
check(
  "invitation claim rejects a short password",
  (await call("POST", "/api/invitations/claim", {
    email: "new-editor@choir.test", code: invite.json.activationCode, password: "short",
  })).status === 400,
);
check(
  "invitation claim rejects an invalid code",
  (await call("POST", "/api/invitations/claim", {
    email: "new-editor@choir.test", code: "invalid-code", password: "choir-password-123",
  })).status === 401,
);
check(
  "invitee can claim invitation with activation code",
  (await call("POST", "/api/invitations/claim", {
    email: "NEW-EDITOR@choir.test", code: invite.json.activationCode.toLowerCase(), password: "choir-password-123",
  })).status === 201,
);
check("activation code is consumed once", mock.db.editor_invites.every((row) => row.email !== "new-editor@choir.test"));
check(
  "consumed activation code cannot be reused",
  (await call("POST", "/api/invitations/claim", {
    email: "new-editor@choir.test", code: invite.json.activationCode, password: "another-password-123",
  })).status === 401,
);
const invitedLogin = await call("POST", "/api/login", { email: "new-editor@choir.test", password: "choir-password-123" });
check("invited editor can log in with their chosen password", invitedLogin.status === 200 && invitedLogin.json.editor && !invitedLogin.json.admin, invitedLogin.json);
const expiredInvite = await call(
  "POST",
  "/api/admin/users",
  { email: "expired-editor@choir.test", role: "editor" },
  admin.token,
);
const expiredRow = mock.db.editor_invites.find((row) => row.email === "expired-editor@choir.test");
if (expiredRow) expiredRow.expires_at = "2000-01-01T00:00:00.000Z";
check(
  "expired invitation is not considered valid",
  expiredInvite.status === 201 &&
    (await call("POST", "/api/invitations/check", { email: "expired-editor@choir.test" })).json.invited === false,
);
check(
  "expired activation code cannot be claimed",
  (await call("POST", "/api/invitations/claim", {
    email: "expired-editor@choir.test", code: expiredInvite.json.activationCode, password: "choir-password-123",
  })).status === 401,
);
const managerInvite = await call(
  "POST",
  "/api/admin/users",
  { email: "invited-manager@choir.test", role: "manager" },
  admin.token,
);
check(
  "admin can invite a manager",
  managerInvite.status === 201 && managerInvite.json.role === "manager" &&
    mock.db.editor_invites.some((row) => row.email === "invited-manager@choir.test" && row.role === "manager"),
  managerInvite,
);
check(
  "invited manager keeps song-deletion permissions after activation",
  (await call("POST", "/api/invitations/claim", {
    email: "invited-manager@choir.test",
    code: managerInvite.json.activationCode,
    password: "choir-password-123",
  })).status === 201 &&
    (await call("POST", "/api/login", {
      email: "invited-manager@choir.test",
      password: "choir-password-123",
    })).json.canDeleteSongs === true,
);
const newSong = { sectionId: 1, title: "Chant de test", melody: "Mélodie", refrain: "Refrain un", verses: ["1. Un", "2- Deux"] };
check("write without login -> 401", (await call("POST", "/api/songs", newSong)).status === 401);
const editorCreated = await call("POST", "/api/songs", { ...newSong, title: `Chant éditeur ${Date.now()}` }, other.json.token);
check("editor can create songs", editorCreated.status === 201, editorCreated);
const managerCreated = await call("POST", "/api/songs", { ...newSong, title: `Chant manager ${Date.now()}` }, manager.json.token);
check("manager can create songs", managerCreated.status === 201, managerCreated);
check(
  "manager can delete an unused song",
  (await call("DELETE", `/api/songs/${managerCreated.json.id}`, undefined, manager.json.token)).status === 200,
);
check("fake token -> 401", (await call("POST", "/api/songs", newSong, "bogus")).status === 401);

// ---------- songs
const byTitle = await call("GET", "/api/songs?q=sanctus&sectionId=8");
check("search by title", byTitle.json.length > 0 && byTitle.json.every((s: any) => s.sectionTypeId === 8), byTitle.json.length);
const sample = mock.db.verses.find((v) => v.kind === "verse" && /\w{8,}/.test(v.text))!;
const word = sample.text.match(/[A-Za-zÀ-ÿ]{8,}/)![0];
const songRow = mock.db.songs.find((s) => s.id === sample.song_id)!;
const languageSongs = [songRow, ...mock.db.songs.filter((s) => s.id !== songRow.id).slice(0, 3)];
languageSongs.forEach((s, i) => { s.language = ["en", "la", "fr", "tr"][i]; });
const inLyrics = await call("GET", `/api/songs?q=${encodeURIComponent(word)}&lyrics=1`);
check("search inside lyrics finds the song", inLyrics.json.some((s: any) => s.id === songRow.id), { word, n: inLyrics.json.length });
const english = await call("GET", "/api/songs?language=en");
check("English language filter", english.json.length === 1 && english.json[0].id === languageSongs[0].id, english.json.length);
const latin = await call("GET", "/api/songs?language=la");
check("Latin language filter", latin.json.length === 1 && latin.json[0].id === languageSongs[1].id, latin.json.length);
const otherLanguages = await call("GET", "/api/songs?language=other");
check("other languages exclude English, Latin, and French", otherLanguages.json.length === 1 && otherLanguages.json[0].id === languageSongs[3].id, otherLanguages.json.length);
const englishLyrics = await call("GET", `/api/songs?q=${encodeURIComponent(word)}&lyrics=1&language=en`);
check("language filter applies to lyric matches", englishLyrics.json.length === 1 && englishLyrics.json[0].id === songRow.id, englishLyrics.json);
check("unknown language filter -> 400", (await call("GET", "/api/songs?language=fr")).status === 400);
const created = await call("POST", "/api/songs", newSong, admin.token);
check("create -> 201", created.status === 201 && created.json.id > 0, created);
const id = created.json.id;
const dup = await call("POST", "/api/songs", { ...newSong, title: "CHANT DE TEST " }, admin.token);
check("duplicate -> 409 with existingId", dup.status === 409 && dup.json.existingId === id, dup);
check("invalid -> 400", (await call("POST", "/api/songs", { sectionId: 1, title: "x" }, admin.token)).status === 400);
const detail = await call("GET", `/api/songs/${id}`);
check("detail has numbered verses, no usage", detail.json.verses.length === 3 && detail.json.verses[0].kind === "refrain" && detail.json.verses[1].text === "Un" && detail.json.usedOn.length === 0, detail.json);
const upd = await call("PUT", `/api/songs/${id}`, { sectionId: 2, title: "Chant modifié", refrain: "Nouveau refrain", verses: ["Seul couplet"] }, other.json.token);
check("editor can update songs", upd.status === 200 && upd.json.title === "Chant modifié", upd);
const after = (await call("GET", `/api/songs/${id}`)).json;
check("update replaced lyrics and section", after.sectionTypeId === 2 && after.verses.length === 2 && after.verses[1].text === "Seul couplet", after);
check("no orphan verses after update", mock.db.verses.filter((v) => v.song_id === id).length === 2);
const other2 = await call("POST", "/api/songs", { sectionId: 2, title: "Autre", refrain: "x" }, admin.token);
check("rename to an existing title -> 409", (await call("PUT", `/api/songs/${other2.json.id}`, { sectionId: 2, title: "chant modifié", refrain: "x" }, admin.token)).status === 409);

// ---------- masses
const masses = await call("GET", "/api/masses?limit=5");
check("masses newest first", masses.json.length === 5 && masses.json[0].date >= masses.json[1].date && masses.json[0].entries[0].title, masses.json[0]);
const older = await call("GET", `/api/masses?limit=5&before=${masses.json[4].date}`);
check("paging with before", older.json.length === 5 && older.json.every((m: any) => m.date < masses.json[4].date));
const src = mock.db.masses.find((m) => m.mass_date === "2025-04-27")!;
const srcCount = mock.db.mass_songs.filter((l) => l.mass_id === src.id).length;
const copied = await call("POST", "/api/masses/2030-01-06/copy", { fromDate: "2025-04-27" }, admin.token);
check("copy a complete Mass", copied.status === 200 && copied.json.entries.length === srcCount && srcCount > 5, { n: copied.json.entries?.length, srcCount });
check("copy needs login", (await call("POST", "/api/masses/2030-01-06/copy", { fromDate: "2025-04-27" })).status === 401);
check("copy from unknown date -> 404", (await call("POST", "/api/masses/2030-01-06/copy", { fromDate: "1999-01-01" }, admin.token)).status === 404);
const tgt = mock.db.masses.find((m) => m.mass_date === "2030-01-06")!;
const again = await call("POST", "/api/masses/2030-01-06/copy", { fromDate: "2025-04-27" }, admin.token);
check("copy twice does not duplicate", mock.db.mass_songs.filter((l) => l.mass_id === tgt.id).length === srcCount && again.status === 200);

// ---------- program editing + usage + delete rules
const set = await call("PUT", "/api/masses/2030-01-06/sections/2", { songId: id }, other.json.token);
check("set a section", set.status === 200 && set.json.entries.some((e: any) => e.song.id === id), set.status);
check("usage shows the date", (await call("GET", `/api/songs/${id}`)).json.usedOn.includes("2030-01-06"));
check("cannot delete a used song -> 409", (await call("DELETE", `/api/songs/${id}`, undefined, admin.token)).status === 409);
check("editor cannot clear program section", (await call("DELETE", "/api/masses/2030-01-06/sections/2?position=1", undefined, other.json.token)).status === 403);
const managerDeleteUsed = await call("DELETE", `/api/songs/${id}`, undefined, manager.json.token);
check("manager cannot delete a song used in a mass", managerDeleteUsed.status === 409, managerDeleteUsed);
await call("DELETE", "/api/masses/2030-01-06/sections/2?position=1", undefined, admin.token);
check("editor cannot delete song", (await call("DELETE", `/api/songs/${id}`, undefined, other.json.token)).status === 403);
check("manager cannot clear program section", (await call("DELETE", "/api/masses/2030-01-06/sections/2?position=1", undefined, manager.json.token)).status === 403);
const del = await call("DELETE", `/api/songs/${id}`, undefined, admin.token);
check("delete an unused song", del.status === 200 && !mock.db.songs.some((s) => s.id === id) && !mock.db.verses.some((v) => v.song_id === id), del);
check("editor can create and use songs without delete access", (await call("GET", `/api/songs/${editorCreated.json.id}`)).status === 200);

const massSongId = other2.json.id;
const massToDelete = await call("PUT", "/api/masses/2030-02-01/sections/2", { songId: massSongId }, admin.token);
check("create mass for deletion test", massToDelete.status === 200 && massToDelete.json.massExists, massToDelete.status);
const massIdToDelete = mock.db.masses.find((m) => m.mass_date === "2030-02-01")?.id;
check("editor cannot delete a mass", (await call("DELETE", "/api/masses/2030-02-01", undefined, other.json.token)).status === 403);
check("manager cannot delete a mass", (await call("DELETE", "/api/masses/2030-02-01", undefined, manager.json.token)).status === 403);
const deletedMass = await call("DELETE", "/api/masses/2030-02-01", undefined, admin.token);
check(
  "admin deletes mass and assignments only",
  deletedMass.status === 200 && deletedMass.json.massExists === false &&
    !mock.db.masses.some((m) => m.mass_date === "2030-02-01") &&
    !mock.db.mass_songs.some((l) => l.mass_id === massIdToDelete) &&
    mock.db.songs.some((s) => s.id === massSongId),
  deletedMass,
);
const deleteEditorCreated = await call("DELETE", `/api/songs/${editorCreated.json.id}`, undefined, admin.token);
check("admin can delete song created by editor", deleteEditorCreated.status === 200, deleteEditorCreated);
check("pdf + docx", (await fetch(`${B}/api/masses/2025-04-27/program.pdf`)).status === 200 && (await fetch(`${B}/api/masses/2025-04-27/program.docx`)).status === 200);

console.log(`${passed} passed, ${failed} failed`);
server.close(); mock.close();
process.exit(failed ? 1 : 0);
