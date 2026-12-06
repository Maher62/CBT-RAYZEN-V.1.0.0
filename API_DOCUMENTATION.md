# DOKUMENTASI REST API LENGKAP (API SPECIFICATION)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. STANDAR & PROTOKOL
- **Base URL**: `/api`
- **Format Pertukaran Data**: JSON (`application/json`)
- **Autentikasi**: Bearer Token pada HTTP Header:
  ```http
  Authorization: Bearer <TOKEN_SESI>
  ```
- **Penanganan Kesalahan**:
  Mengembalikan kode HTTP standar (400, 401, 403, 404, 500) dengan payload JSON:
  ```json
  {
    "error": "Pesan deskripsi kesalahan berbahasa Indonesia yang informatif"
  }
  ```

---

## 2. MODUL 1: AUTENTIKASI & SESI (`/api/auth`)

### A. Login Pengguna
- **Method**: `POST`
- **Endpoint**: `/api/auth/login`
- **Request Body**:
  ```json
  {
    "username": "siswa.tkj1",
    "password": "<KATA_SANDI_PENGGUNA>"
  }
  ```
- **Response 200 OK**:
  ```json
  {
    "success": true,
    "token": "4a7c8e9b-...",
    "user": {
      "userId": 5,
      "username": "siswa.tkj1",
      "fullName": "Ahmad Rizky Pratama",
      "roleName": "peserta",
      "roleDisplayName": "Peserta Didik (Siswa)",
      "studentId": 1,
      "classId": 1
    }
  }
  ```

### B. Cek Sesi Aktif
- **Method**: `GET`
- **Endpoint**: `/api/auth/me`
- **Headers**: `Authorization: Bearer <token>`
- **Response 200 OK**: Objek profil pengguna aktif beserta hak akses.

### C. Logout Sesi
- **Method**: `POST`
- **Endpoint**: `/api/auth/logout`
- **Response 200 OK**: `{ "success": true, "message": "Berhasil logout" }`

---

## 3. MODUL 2: CBT ENGINE & SESI SISWA (`/api/cbt`)

### A. Mulai / Sambung Ujian (Start Exam)
- **Method**: `POST`
- **Endpoint**: `/api/cbt/start`
- **Request Body**:
  ```json
  {
    "scheduleId": 1,
    "tokenInput": "TKASM1",
    "deviceFingerprint": "browser-fingerprint-hash"
  }
  ```
- **Response 200 OK**:
  ```json
  {
    "sessionId": 12,
    "status": "IN_PROGRESS",
    "remainingSeconds": 7200,
    "deadlineAt": "2026-11-04T12:00:00.000Z",
    "serverTime": "2026-11-04T10:00:00.000Z",
    "sessionToken": "uuid-v4",
    "questions": [
      {
        "answer_id": 45,
        "question_id": 1,
        "question_alias_number": 1,
        "question_type": 1,
        "stimulus": null,
        "question_text": "Apa fungsi router?",
        "points": 1.0,
        "student_answer": null,
        "is_doubtful": 0,
        "options": [
          { "label": "A", "text": "Menghubungkan jaringan berbeda" },
          { "label": "B", "text": "Penguat sinyal" }
        ]
      }
    ]
  }
  ```

### B. Sinkronisasi Timer Server (Heartbeat)
- **Method**: `POST`
- **Endpoint**: `/api/cbt/session/sync-timer`
- **Request Body**:
  ```json
  {
    "sessionId": 12,
    "sessionToken": "uuid-v4",
    "isTabActive": true
  }
  ```
- **Response 200 OK**:
  ```json
  {
    "sessionId": 12,
    "status": "IN_PROGRESS",
    "isLocked": false,
    "remainingSeconds": 6840,
    "deadlineAt": "2026-11-04T12:00:00.000Z",
    "autoSubmitted": false,
    "violationCount": 1
  }
  ```

### C. Autosave Jawaban Siswa
- **Method**: `POST`
- **Endpoint**: `/api/cbt/answer`
- **Request Body**:
  ```json
  {
    "sessionId": 12,
    "questionId": 1,
    "studentAnswer": "A",
    "isDoubtful": false,
    "answerVersion": 2,
    "idempotencyKey": "ans-12-1-1730700000"
  }
  ```
- **Response 200 OK**:
  ```json
  {
    "success": true,
    "sessionId": 12,
    "questionId": 1,
    "studentAnswer": "A",
    "isDoubtful": false,
    "answerVersion": 2,
    "savedAt": "2026-11-04T10:05:00.000Z"
  }
  ```

### D. Pencatatan Audit Pelanggaran (Anti-Cheat)
- **Method**: `POST`
- **Endpoint**: `/api/cbt/session/log-violation`
- **Request Body**:
  ```json
  {
    "sessionId": 12,
    "eventType": "TAB_SWITCH",
    "severity": "WARNING",
    "details": "Peserta meninggalkan tab ujian (1/3)"
  }
  ```
- **Response 200 OK**:
  ```json
  {
    "logged": true,
    "totalViolations": 1,
    "isLocked": false
  }
  ```

### E. Penyerahan Lembar Ujian (Finish Exam)
- **Method**: `POST`
- **Endpoint**: `/api/cbt/finish`
- **Request Body**: `{ "sessionId": 12 }`
- **Response 200 OK**: `{ "success": true, "sessionId": 12, "status": "SUBMITTED" }`

---

## 4. MODUL 3: PENGAWAS & PROCTOR CONTROL (`/api/cbt/proctor`)

- `GET /api/exam-schedules/:id/proctor-monitor`: Mengambil daftar status live seluruh siswa lab.
- `POST /api/cbt/proctor/add-time`: Menambah waktu siswa `{ "sessionId": 12, "extraMinutes": 10 }`.
- `POST /api/cbt/proctor/unlock`: Membuka kunci anti-cheat siswa `{ "sessionId": 12 }`.
- `POST /api/cbt/proctor/force-submit`: Mengakhiri paksa ujian siswa `{ "sessionId": 12 }`.
- `GET /api/cbt/proctor/violations/:scheduleId`: Mengambil riwayat pelanggaran log lab.

---

## 5. MODUL 4: IMPOR & EKSPOR DATA & BANK SOAL

- `POST /api/import/students`: Mengunggah berkas Excel/CSV siswa `{ "base64Data": "..." }`.
- `GET /api/export/students?format=xlsx|csv`: Mengunduh data siswa master.
- `GET /api/templates/question-bank/excel`: Mengunduh template resmi naskah bank soal format Excel (`.xlsx`) lengkap dengan contoh 5 tipe soal dan lembar petunjuk pengisian.
- `GET /api/templates/question-bank/word`: Mengunduh template resmi naskah bank soal format Word (`.docx`) lengkap dengan pembatas standar `=== SOAL [Nomor] ===`.
- `POST /api/import/question-bank/:bankId/preview`: Pratinjau berkas impor soal (`.xlsx` / `.docx`) dengan payload `{ "base64Data": "...", "filename": "..." }` menghasilkan metrik validasi, baris valid, dan daftar masalah.
- `POST /api/import/question-bank/:bankId/confirm`: Konfirmasi impor atomik ke SQLite `{ "questions": [...] }`.
- `GET /api/export/results/:scheduleId?format=xlsx|csv`: Mengunduh rekap nilai ujian (Gradebook).
- `GET /api/print/student-cards`: Mengambil data cetak kartu peserta ujian.
- `GET /api/print/attendance-list/:scheduleId`: Mengambil data cetak daftar hadir & berita acara.

---

## 6. MODUL 5: PAKET UJIAN & JADWAL UJIAN (`/api/exam-packages`, `/api/exam-schedules`)

- `GET /api/exam-packages`: Mengambil seluruh paket ujian (`exam_packages`).
- `POST /api/exam-packages`: Membuat paket ujian baru (Admin/Operator).
- `PUT /api/exam-packages/:id`: Memperbarui paket ujian (Admin/Operator).
- `DELETE /api/exam-packages/:id`: Menghapus paket ujian yang tidak terikat ke jadwal aktif (Admin/Operator).
- `GET /api/exam-schedules`: Mengambil seluruh jadwal ujian. Untuk peran `peserta`, otomatis disaring ke kelas siswa & `current_token` disanitasi; untuk `guru`, disaring ke jadwal milik guru.
- `GET /api/exam-schedules/:id`: Mengambil detail jadwal ujian (peserta hanya dapat membaca jadwal kelasnya dengan `current_token` tersanitasi).
- `POST /api/exam-schedules`: Membuat jadwal ujian baru (Admin/Operator) dengan validasi `start_time < end_time` & `duration_minutes > 0`.
- `PUT /api/exam-schedules/:id`: Memperbarui data jadwal (nama, durasi, tanggal, target kelas, status). Jika jadwal telah memiliki riwayat sesi peserta, pergantian bank soal diblokir otomatis.
- `DELETE /api/exam-schedules/:id`: Menghapus jadwal. Jadwal yang memiliki riwayat sesi peserta ditolak demi integritas nilai (tersedia alternatif nonaktifkan jadwal).
- `POST /api/exam-schedules/check-conflict`: Memeriksa potensi tabrakan rombel kelas pada rentang waktu bersamaan `{ "target_class_ids": [1], "start_time": "...", "end_time": "...", "exclude_schedule_id": 5 }`.
- `POST /api/admin/schedules/:id/approve`: Menyetujui usulan jadwal ujian dari guru.
- `POST /api/admin/schedules/:id/reject`: Menolak draf jadwal guru dengan catatan revisi `{ "reason": "..." }`.
- `GET /api/teacher/subjects`: Mengambil daftar mata pelajaran yang diampu guru aktif.
- `GET /api/teacher/schedules`: Mengambil jadwal usulan guru aktif.
- `POST /api/teacher/schedules`: Merancang draf jadwal usulan baru guru.
- `PUT /api/teacher/schedules/:id`: Memperbarui draf jadwal milik guru aktif.
- `POST /api/teacher/schedules/:id/submit`: Mengajukan draf jadwal guru untuk diverifikasi Admin/Operator.
- `DELETE /api/teacher/schedules/:id`: Menghapus draf jadwal yang masih berstatus `draft` atau `rejected`.

---

## 7. MODUL 6: RESET DATA SISTEM & LIVE STATS (`/api/system`)

- `GET /api/system/stats`: Mengambil statistik real-time sistem (Total Siswa, Guru, Pengawas, Kelas, Mapel, Bank Soal, Jadwal, Sesi, Jawaban, Cadangan Database, dan Riwayat Reset).
- `POST /api/system/reset`: Mengeksekusi reset terproteksi dengan pencadangan otomatis wajib (Role: Admin):
  ```json
  {
    "type": "exam_data | schedules_and_sessions | operational_data | total_reset",
    "confirmation": "RESET DATA"
  }
  ```

---

## 8. MODUL 7: PENCADANGAN & PEMULIHAN (`/api/backup`)

- `GET /api/backup/history`: Mengambil riwayat arsip berkas cadangan database.
- `POST /api/backup/export`: Memicu pembuatan backup manual dengan catatan `{ "notes": "Snapshot Persiapan Ujian" }` (mencakup seluruh tabel inti termasuk `exam_violations` & snapshot sesi).
- `GET /api/backup/:id/download`: Mengunduh berkas arsip database fisik `.json`.
- `DELETE /api/backup/:id`: Menghapus satu arsip cadangan (dengan proteksi retensi minimal 1 arsip aktif tersisa).
- `POST /api/backup/bulk-delete`: Menghapus beberapa arsip sekaligus `{ "ids": [2, 3] }`.
- `POST /api/backup/restore`: Memulihkan database secara atomik dari payload JSON cadangan `{ "jsonContent": "..." }`.

---

## 9. MODUL 8: BANK SOAL TKA, MONITORING & WORKFLOW (`/api/question-banks`, `/api/academic-years`)

- `GET /api/academic-years`: Mengambil daftar tahun ajaran aktif & historis.
- `GET /api/question-banks`: Mengambil daftar bank soal dengan filter opsional (`academicYearId`, `level`, `departmentId`, `classId`, `subjectId`, `teacherId`, `status`, `search`, `onlyUnmapped`). Guru otomatis terisolasi hanya ke bank soal miliknya.
- `GET /api/question-banks/monitoring`: Mengambil dashboard monitoring progres penyusunan soal oleh guru (Admin/Operator).
- `GET /api/question-banks/monitoring/export`: Mengunduh laporan Excel monitoring progres penyusunan soal (Admin/Operator).
- `GET /api/question-banks/:id`: Mengambil detail bank soal beserta daftar butir soal & opsi jawaban.
- `POST /api/question-banks` & `PUT /api/question-banks/:id`: Membuat atau memperbarui metadata & pengelompokan bank soal dengan validasi relasi kelas, jurusan, mapel, dan pengampu.
- `PUT /api/question-banks/:id/target`: Mengatur target jumlah butir soal bank (Admin).
- `POST /api/question-banks/:id/submit`: Guru mengirimkan bank soal untuk diperiksa (`MENUNGGU_PEMERIKSAAN`, terkunci dari edit guru).
- `POST /api/question-banks/:id/approve`: Admin menyetujui bank soal menjadi `SELESAI`.
- `POST /api/question-banks/:id/revise`: Admin mengembalikan bank soal untuk revisi (`PERLU_REVISI`) disertai `{ "notes": "..." }`.
- `POST /api/question-banks/:id/reopen`: Admin membuka kembali kunci penyusunan bank soal.
- `POST /api/question-banks/:id/questions`, `GET /api/questions/:id`, `PUT /api/questions/:id`, `DELETE /api/questions/:id`: CRUD butir soal 5 tipe. Mutasi ditolak otomatis jika bank soal sedang digunakan oleh sesi ujian berstatus `IN_PROGRESS` atau jika bank soal guru berstatus terkunci.

---

## 10. MODUL 9: KOREKSI ESAI & ANALISIS BUTIR SOAL (`/api/grading`, `/api/reports`)

- `GET /api/grading/essay/:scheduleId`: Mengambil antrean jawaban esai (tipe 5) siswa per jadwal ujian (Admin / Guru pengampu terkait).
- `POST /api/grading/essay`: Menyimpan nilai koreksi esai manual `{ "answerId": 101, "awardedScore": 8.5 }` dan menghitung ulang `total_score` pada `exam_results` (Admin / Guru pengampu terkait).
- `GET /api/reports/item-analysis/:scheduleId`: Mengambil analisis tingkat kesukaran dan jumlah benar butir soal terisolasi per `scheduleId` (Admin / Operator / Guru pengampu terkait).

---

## 11. MODUL 10: INTEGRASI DAPODIK WEB SERVICE (`/api/dapodik`) — PHASE 7

Seluruh endpoint pada modul ini menolak akses tidak terautentikasi (`401`) serta peran `guru`, `pengawas`, dan `peserta` (`403 Forbidden`).

### A. Konfigurasi, Handshake & Probe Kontrak
- `GET /api/dapodik/config` *(Admin & Operator)*: Mengambil konfigurasi Web Service Dapodik dengan token tersensor (*never returns plaintext token*).
- `PUT /api/dapodik/config` *(Admin Only)*: Menyimpan/memperbarui host LAN, port (`5774`), NPSN (`69990338`), kode semester, versi Dapodik, nama aplikasi, dan token *write-only* (dienkripsi `AES-256-GCM`).
- `POST /api/dapodik/test-connection` *(Admin & Operator)*: Menguji koneksi HTTP LAN serta validasi silang NPSN 3-arah terhadap `getSekolah`.
- `POST /api/dapodik/probe-contract` *(Admin & Operator)*: Menjalankan *Live Contract Probe* baca-saja ke seluruh endpoint resmi (`getSekolah`, `getPesertaDidik`, `getGtk`, `getPTK` opsional, `getRombonganBelajar`, `getMataPelajaran`) dengan penyensoran PII otomatis.
- `GET /api/dapodik/logs?limit=50` *(Admin & Operator)*: Mengambil riwayat audit *probe*, *dry-run preview*, dan *apply sync* (bebas token & PII).
- `GET /api/dapodik/schema-status` *(Admin & Operator)*: Mengambil ringkasan kesiapan skema database v7, identitas NPSN sekolah, jumlah entitas tertaut, antrean akun manual, dan referensi mapel terisolasi.

### B. Dry-Run Preview & Atomic Apply Sync
- `POST /api/dapodik/sync/preview` *(Admin & Operator)*: Pratinjau *read-only* tanpa mengubah database untuk entitas `{ "entityType": "SCHOOL | ROMBELS | TEACHERS | STUDENTS | SUBJECT_REFERENCES" }`. Mengembalikan rincian hitungan, sampel perubahan, daftar konflik, serta status `canApplyNow` & `activeCbtSessionsCount`.
- `POST /api/dapodik/sync/apply` *(Admin & Operator)*: Menerapkan sinkronisasi dalam transaksi ACID SQLite dengan opsi `{ "entityType": "...", "createAutoBackup": true }`. Mengembalikan **HTTP 409 Conflict** bila terdapat sesi CBT berstatus `IN_PROGRESS` atau sinkronisasi lain sedang berjalan. Tidak pernah membuat akun `users` baru maupun mengimpor massal referensi mapel ke tabel `subjects`.

### C. Pemetaan Manual, Antrean Akun Manual & Referensi Mapel Terisolasi
- `GET /api/dapodik/mappings?entityType=...&status=...` *(Admin & Operator)*: Mengambil daftar pemetaan identitas (`MAPPED`, `PENDING`, `CONFLICT`, `MISSING_IN_DAPODIK`, `IGNORED`).
- `POST /api/dapodik/mappings/resolve` *(Admin & Operator)*: Resolusi manual konflik/tautan `{ "entityType": "STUDENT|TEACHER|CLASS|DEPARTMENT|SUBJECT", "dapodikId": "...", "action": "LINK|IGNORE", "localId": 12 }`.
- `GET /api/dapodik/pending-accounts?entityType=STUDENT|TEACHER` *(Admin & Operator)*: Mengambil daftar antrean siswa & GTK Dapodik berstatus `AWAITING_MANUAL_ACCOUNT` yang menunggu aktivasi akun manual oleh Operator.
- `GET /api/dapodik/subject-references?activeOnly=true&search=...` *(Admin & Operator)*: Mengambil katalog terisolasi `dapodik_subject_references` (default menyaring mapel aktif sekolah hasil pembelajaran rombel).
- `POST /api/dapodik/subject-references/map` *(Admin & Operator)*: Menautkan atau melepas satu referensi mapel Dapodik ke master mata pelajaran lokal TKA `{ "dapodikSubjectId": "1001", "localSubjectId": 2 }`.


