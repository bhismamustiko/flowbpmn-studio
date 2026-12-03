export const MAGANG = {
  title: "Pengajuan magang",
  actors: ["Mahasiswa", "Staf"],
  elements: [
    { id: "s1", type: "start", name: "Pengajuan masuk", actor: "Mahasiswa" },
    { id: "t1", type: "task", name: "Ajukan magang", actor: "Mahasiswa" },
    { id: "t2", type: "task", name: "Periksa berkas", actor: "Staf" },
    { id: "g1", type: "gateway", name: "Berkas lengkap?", actor: "Staf" },
    { id: "t3", type: "task", name: "Terima pengajuan", actor: "Staf" },
    { id: "t4", type: "task", name: "Lengkapi berkas", actor: "Mahasiswa" },
    { id: "e1", type: "end", name: "Selesai", actor: "Staf" },
  ],
  flows: [
    { from: "s1", to: "t1" }, { from: "t1", to: "t2" }, { from: "t2", to: "g1" },
    { from: "g1", to: "t3", label: "Ya", condition: "berkasLengkap == true" },
    { from: "g1", to: "t4", label: "Tidak", default: true },
    { from: "t4", to: "t2" }, { from: "t3", to: "e1" },
  ],
};
/** Tanpa pelaksana, gateway tanpa kondisi (mode pilih manual). */
export const MANUAL = {
  title: "Status permintaan",
  actors: [],
  elements: [
    { id: "s", type: "start", name: "", actor: null }, { id: "g", type: "gateway", name: "Status?", actor: null },
    { id: "a", type: "task", name: "Setujui", actor: null }, { id: "b", type: "task", name: "Tolak", actor: null }, { id: "e", type: "end", name: "Selesai", actor: null },
  ],
  flows: [
    { from: "s", to: "g" }, { from: "g", to: "a", label: "Disetujui" }, { from: "g", to: "b", label: "Ditolak" }, { from: "a", to: "e" }, { from: "b", to: "e" },
  ],
};
