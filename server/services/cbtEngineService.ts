import { randomUUID } from 'node:crypto';
import { getDatabase } from '../db/connection.js';
import { calculateAndSaveScore } from './scoringService.js';
import { logExamEvent } from './auditService.js';

// Deterministic Fisher-Yates shuffle
function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function startOrResumeExamSession(
  scheduleId: number,
  studentId: number,
  tokenInput: string,
  clientInfo?: { ip?: string; userAgent?: string; deviceFingerprint?: string; sessionToken?: string }
) {
  const db = getDatabase();

  // 1. Fetch schedule and validate
  const schedule = db
    .prepare(`
      SELECT es.*, qb.option_count, qb.title as bank_title, qb.kkm,
             qb.weight_pg, qb.weight_pgk, qb.weight_matching, qb.weight_short, qb.weight_essay,
             s.name as subject_name
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects s ON s.id = qb.subject_id
      WHERE es.id = ?
    `)
    .get(scheduleId) as
    | {
        id: number;
        code: string;
        title: string;
        question_bank_id: number;
        start_time: string;
        end_time: string;
        duration_minutes: number;
        target_class_ids: string;
        shuffle_questions: number;
        shuffle_options: number;
        show_results: number;
        require_token: number;
        current_token: string;
        allow_proctor_reset: number;
        is_active: number;
        approval_status?: string;
        kkm?: number;
        weight_pg?: number;
        weight_pgk?: number;
        weight_matching?: number;
        weight_short?: number;
        weight_essay?: number;
      }
    | undefined;

  if (!schedule) throw new Error('Jadwal ujian tidak ditemukan');
  if (schedule.is_active !== 1) throw new Error('Jadwal ujian ini sedang dinonaktifkan oleh Administrator');
  if (schedule.approval_status && schedule.approval_status !== 'approved') {
    throw new Error('Jadwal ujian ini belum disetujui untuk dilaksanakan.');
  }

  // Validate student eligibility & active account
  const student = db
    .prepare(`
      SELECT s.id, s.class_id, s.full_name, s.nis, s.is_active, u.is_active as user_active
      FROM students s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ?
    `)
    .get(studentId) as { id: number; class_id: number; full_name: string; nis: string; is_active: number; user_active: number } | undefined;

  if (!student) throw new Error('Data peserta tidak valid');
  if (student.is_active !== 1 || student.user_active !== 1) {
    throw new Error('Akun peserta didik Anda berstatus nonaktif. Hubungi Administrator atau Pengawas.');
  }

  const targetClassIds = JSON.parse(schedule.target_class_ids || '[]') as (string | number)[];
  if (targetClassIds.length > 0 && !targetClassIds.map(Number).includes(Number(student.class_id))) {
    throw new Error('Anda tidak terdaftar dalam kelas target untuk ujian ini');
  }

  // Validate schedule window
  const now = new Date();
  if (now < new Date(schedule.start_time)) {
    throw new Error('Waktu pelaksanaan ujian belum dimulai');
  }
  if (now > new Date(schedule.end_time)) {
    throw new Error('Batas waktu pelaksanaan ujian telah berakhir');
  }

  // Sanitize schedule object before returning to student client
  const safeSchedule = { ...schedule, current_token: undefined };

  // Check existing session
  let session = db
    .prepare('SELECT * FROM exam_sessions WHERE exam_schedule_id = ? AND student_id = ?')
    .get(scheduleId, studentId) as
    | {
        id: number;
        exam_schedule_id: number;
        student_id: number;
        status: 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'BLOCKED';
        started_at: string;
        deadline_at: string | null;
        finished_at: string | null;
        remaining_seconds: number;
        last_active_at: string;
        is_locked: number;
        reset_count: number;
        session_token: string | null;
        device_fingerprint: string | null;
        auto_submitted: number;
        bank_config_snapshot_json?: string | null;
      }
    | undefined;

  // If already submitted, return summary respecting show_results policy
  if (session && session.status === 'SUBMITTED') {
    const result = db.prepare('SELECT * FROM exam_results WHERE exam_session_id = ?').get(session.id);
    return {
      status: 'SUBMITTED',
      sessionId: session.id,
      schedule: safeSchedule,
      finishedAt: session.finished_at,
      showResults: schedule.show_results === 1,
      result: schedule.show_results === 1 ? result : null,
      message: 'Ujian ini telah selesai dikerjakan.'
    };
  }

  // Validate Token if token required (unless already started OR resuming with matching valid sessionToken)
  if (schedule.require_token === 1) {
    const isResumingWithToken = Boolean(
      session && clientInfo?.sessionToken && session.session_token && clientInfo.sessionToken === session.session_token
    );
    if (!isResumingWithToken) {
      if (!tokenInput || tokenInput.trim().toUpperCase() !== schedule.current_token.trim().toUpperCase()) {
        throw new Error('Token ujian tidak valid atau telah diperbarui oleh Pengawas');
      }
    }
  }

  // If session is locked by proctor
  if (session && session.is_locked === 1) {
    throw new Error('Sesi ujian terkunci karena terdeteksi aktivitas keluar jendela/tab. Hubungi Pengawas untuk reset.');
  }

  const newSessionToken = randomUUID();
  const fingerprint = clientInfo?.deviceFingerprint || clientInfo?.userAgent || null;

  // 2. Initialize new session (or populate restarted session that has no answers yet)
  const existingAnswersCount = session
    ? ((db.prepare('SELECT COUNT(*) as count FROM student_answers WHERE exam_session_id = ?').get(session.id) as { count: number })?.count || 0)
    : 0;

  if (!session || (session.status === 'NOT_STARTED' && existingAnswersCount === 0)) {
    db.exec('BEGIN TRANSACTION;');
    try {
      const durationSeconds = schedule.duration_minutes * 60;
      const startedAt = new Date();
      const deadlineAt = new Date(startedAt.getTime() + durationSeconds * 1000).toISOString();
      const bankConfigSnapshot = JSON.stringify({
        kkm: schedule.kkm ?? 75.0,
        weight_pg: schedule.weight_pg ?? 40.0,
        weight_pgk: schedule.weight_pgk ?? 20.0,
        weight_matching: schedule.weight_matching ?? 15.0,
        weight_short: schedule.weight_short ?? 15.0,
        weight_essay: schedule.weight_essay ?? 10.0
      });

      let sessionId: number;
      if (!session) {
        const sessionRes = db
          .prepare(`
            INSERT INTO exam_sessions (
              exam_schedule_id, student_id, status, started_at, deadline_at, remaining_seconds,
              last_active_at, ip_address, user_agent, session_token, device_fingerprint,
              bank_config_snapshot_json, is_locked, reset_count
            ) VALUES (?, ?, 'IN_PROGRESS', ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, 0, 0)
          `)
          .run(
            scheduleId,
            studentId,
            startedAt.toISOString(),
            deadlineAt,
            durationSeconds,
            clientInfo?.ip || null,
            clientInfo?.userAgent || null,
            newSessionToken,
            fingerprint,
            bankConfigSnapshot
          );
        sessionId = Number(sessionRes.lastInsertRowid);
      } else {
        sessionId = session.id;
        db.prepare(`
          UPDATE exam_sessions
          SET status = 'IN_PROGRESS', started_at = ?, deadline_at = ?, remaining_seconds = ?,
              last_active_at = CURRENT_TIMESTAMP, ip_address = ?, user_agent = ?,
              session_token = ?, device_fingerprint = ?, bank_config_snapshot_json = ?,
              is_locked = 0, auto_submitted = 0, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          startedAt.toISOString(),
          deadlineAt,
          durationSeconds,
          clientInfo?.ip || null,
          clientInfo?.userAgent || null,
          newSessionToken,
          fingerprint,
          bankConfigSnapshot,
          sessionId
        );
      }

      // Fetch questions from question bank
      const rawQuestions = db
        .prepare('SELECT * FROM questions WHERE question_bank_id = ? ORDER BY question_number ASC')
        .all(schedule.question_bank_id) as Array<{
          id: number;
          question_number: number;
          question_type: number;
          stimulus: string | null;
          question_text: string;
          answer_key: string;
          points: number;
          media_url?: string | null;
        }>;

      if (rawQuestions.length === 0) {
        throw new Error('Bank soal untuk ujian ini belum memiliki butir soal');
      }

      // Shuffle questions if configured
      const questionsToAssign = schedule.shuffle_questions === 1 ? shuffleArray(rawQuestions) : rawQuestions;

      const insertAnswer = db.prepare(`
        INSERT INTO student_answers (
          exam_session_id, question_id, student_id, question_alias_number, option_order_alias,
          question_snapshot_json, answer_version
        ) VALUES (?, ?, ?, ?, ?, ?, 1)
      `);

      for (let idx = 0; idx < questionsToAssign.length; idx++) {
        const q = questionsToAssign[idx];
        const aliasNumber = idx + 1;
        let optionOrderAlias: string | null = null;
        let snapOptions: Array<{ option_label: string; option_text: string; is_correct: number; sort_order: number }> = [];
        let matchingTargets: string[] | undefined;

        if (q.question_type === 1 || q.question_type === 2) {
          snapOptions = db
            .prepare('SELECT option_label, option_text, is_correct, sort_order FROM question_options WHERE question_id = ? ORDER BY sort_order ASC')
            .all(q.id) as Array<{ option_label: string; option_text: string; is_correct: number; sort_order: number }>;
          const optionLabels = snapOptions.map((o) => o.option_label);
          const shuffledLabels = schedule.shuffle_options === 1 ? shuffleArray(optionLabels) : optionLabels;
          optionOrderAlias = JSON.stringify(shuffledLabels);
        } else if (q.question_type === 3) {
          try {
            const parsed = JSON.parse(q.answer_key);
            if (Array.isArray(parsed?.pairs)) {
              const rawTargets = parsed.pairs.map((p: { target: string }) => String(p.target));
              matchingTargets = schedule.shuffle_options === 1 ? shuffleArray(rawTargets) : rawTargets;
            }
          } catch {}
        }

        const questionSnapshot = JSON.stringify({
          id: q.id,
          question_number: q.question_number,
          question_type: q.question_type,
          stimulus: q.stimulus ?? null,
          question_text: q.question_text,
          answer_key: q.answer_key,
          points: q.points ?? 1.0,
          media_url: q.media_url ?? null,
          options: snapOptions,
          matching_targets: matchingTargets
        });

        insertAnswer.run(sessionId, q.id, studentId, aliasNumber, optionOrderAlias, questionSnapshot);
      }

      logExamEvent(sessionId, studentId, 'START_EXAM', 'Memulai pengerjaan ujian', clientInfo?.ip);
      db.exec('COMMIT;');

      session = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as typeof session;
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  } else {
    // Session Resume: Server-authoritative timer check
    let deadlineMs: number;
    if (session.deadline_at) {
      deadlineMs = new Date(session.deadline_at).getTime();
    } else {
      const startTimeMs = new Date(session.started_at).getTime();
      deadlineMs = startTimeMs + schedule.duration_minutes * 60 * 1000;
      db.prepare('UPDATE exam_sessions SET deadline_at = ? WHERE id = ?').run(
        new Date(deadlineMs).toISOString(),
        session.id
      );
    }

    const remainingSeconds = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));

    if (remainingSeconds <= 0) {
      // Auto-submit when time expired
      const autoRes = finalizeExamSession(session.id, false, true);
      return {
        status: 'SUBMITTED',
        sessionId: session.id,
        schedule: safeSchedule,
        showResults: schedule.show_results === 1,
        result: schedule.show_results === 1 ? autoRes.result : null,
        message: 'Waktu ujian telah habis. Jawaban Anda telah otomatis disimpan dan dikirim oleh sistem.'
      };
    }

    // Multi-session detection (skip false positive on F5 same browser sessionToken or matching deviceFingerprint when no explicit token change)
    if (
      clientInfo?.sessionToken &&
      session.session_token &&
      clientInfo.sessionToken !== session.session_token &&
      (!clientInfo?.deviceFingerprint || !session.device_fingerprint || clientInfo.deviceFingerprint !== session.device_fingerprint)
    ) {
      logViolationEvent(
        session.id,
        studentId,
        'MULTIPLE_SESSION',
        'WARNING',
        'Deteksi penyambungan dari peramban/perangkat lain. Sesi dialihkan ke koneksi baru.',
        clientInfo?.ip
      );
    }

    // Update remaining seconds, session token, and last active
    db.prepare(`
      UPDATE exam_sessions
      SET remaining_seconds = ?, last_active_at = CURRENT_TIMESTAMP, session_token = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(remainingSeconds, newSessionToken, session.id);

    session.remaining_seconds = remainingSeconds;
    session.session_token = newSessionToken;
    logExamEvent(session.id, studentId, 'RECONNECT', 'Menyambung kembali sesi ujian', clientInfo?.ip);
  }

  // 3. Return session with mapped question list (sanitized without answer keys)
  const sessionData = getSessionExamData(session!.id, safeSchedule);
  return {
    ...sessionData,
    sessionToken: session!.session_token || newSessionToken
  };
}

export function getSessionExamData(sessionId: number, schedule?: unknown, actorStudentId?: number) {
  const db = getDatabase();
  const session = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as {
    id: number;
    exam_schedule_id: number;
    student_id: number;
    status: string;
    started_at: string;
    deadline_at: string | null;
    remaining_seconds: number;
    is_locked: number;
    session_token: string | null;
  };

  if (!session) throw new Error('Sesi ujian tidak ditemukan');
  if (actorStudentId !== undefined && Number(session.student_id) !== Number(actorStudentId)) {
    throw new Error('Akses ditolak: Anda tidak berhak mengakses sesi ujian peserta lain.');
  }

  const sched = (schedule ||
    db
      .prepare(`
        SELECT es.id, es.code, es.title, es.question_bank_id, es.academic_year_id,
               es.start_time, es.end_time, es.duration_minutes, es.target_class_ids,
               es.shuffle_questions, es.shuffle_options, es.show_results, es.require_token,
               es.allow_proctor_reset, es.is_active,
               qb.title as bank_title, s.name as subject_name
        FROM exam_schedules es
        JOIN question_banks qb ON qb.id = es.question_bank_id
        JOIN subjects s ON s.id = qb.subject_id
        WHERE es.id = ?
      `)
      .get(session.exam_schedule_id)) as {
    id: number;
    title: string;
    duration_minutes: number;
    subject_name: string;
    bank_title: string;
  };

  // Recalculate remaining seconds authoritatively
  let deadlineMs: number;
  if (session.deadline_at) {
    deadlineMs = new Date(session.deadline_at).getTime();
  } else {
    const startTimeMs = new Date(session.started_at).getTime();
    deadlineMs = startTimeMs + sched.duration_minutes * 60 * 1000;
  }
  const serverRemainingSeconds = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));

  // Fetch answers with snapshot-first fallback to live questions
  const rawRows = db
    .prepare(`
      SELECT sa.id as answer_id, sa.question_id, sa.question_alias_number, sa.option_order_alias,
             sa.student_answer, sa.is_doubtful, sa.answer_version, sa.question_snapshot_json,
             q.question_type as live_question_type, q.stimulus as live_stimulus,
             q.question_text as live_question_text, q.points as live_points,
             q.media_url as live_media_url, q.answer_key as live_answer_key
      FROM student_answers sa
      LEFT JOIN questions q ON q.id = sa.question_id
      WHERE sa.exam_session_id = ?
      ORDER BY sa.question_alias_number ASC
    `)
    .all(sessionId) as Array<Record<string, any>>;

  const questions = rawRows.map((row) => {
    let snap: {
      question_type?: number;
      stimulus?: string | null;
      question_text?: string;
      answer_key?: string;
      points?: number;
      media_url?: string | null;
      options?: Array<{ option_label: string; option_text: string }>;
      matching_targets?: string[];
    } | null = null;

    if (row.question_snapshot_json) {
      try {
        snap = JSON.parse(row.question_snapshot_json);
      } catch {
        snap = null;
      }
    }

    const qType = Number(snap?.question_type ?? row.live_question_type ?? 1);
    const stimulus = snap ? snap.stimulus ?? null : row.live_stimulus ?? null;
    const questionText = snap ? snap.question_text ?? '' : row.live_question_text ?? '';
    const points = Number(snap ? snap.points ?? 1.0 : row.live_points ?? 1.0);
    const mediaUrl = snap ? snap.media_url ?? null : row.live_media_url ?? null;

    const item: Record<string, any> = {
      answer_id: row.answer_id,
      question_id: row.question_id,
      question_alias_number: row.question_alias_number,
      option_order_alias: row.option_order_alias,
      student_answer: row.student_answer,
      is_doubtful: row.is_doubtful,
      answer_version: row.answer_version,
      question_type: qType,
      stimulus,
      question_text: questionText,
      points,
      media_url: mediaUrl
    };

    if (qType === 1 || qType === 2) {
      const sourceOpts =
        snap?.options && Array.isArray(snap.options) && snap.options.length > 0
          ? snap.options
          : (db
              .prepare('SELECT option_label, option_text FROM question_options WHERE question_id = ?')
              .all(row.question_id) as { option_label: string; option_text: string }[]);

      const optionMap = new Map(sourceOpts.map((o) => [o.option_label, o.option_text]));
      const order = row.option_order_alias
        ? (JSON.parse(row.option_order_alias) as string[])
        : sourceOpts.map((o) => o.option_label);

      item.options = order
        .filter((label) => optionMap.has(label))
        .map((label) => ({
          label,
          text: optionMap.get(label) || ''
        }));
    } else if (qType === 3) {
      const answerKeyRaw = snap?.answer_key ?? row.live_answer_key;
      try {
        const parsed = JSON.parse(answerKeyRaw);
        const premises = parsed.pairs.map((p: { premise: string }) => p.premise);
        const availableTargets =
          Array.isArray(snap?.matching_targets) && snap.matching_targets.length > 0
            ? snap.matching_targets
            : shuffleArray(parsed.pairs.map((p: { target: string }) => p.target));
        item.matching_pairs = { premises, availableTargets };
      } catch {}
    }

    return item;
  });

  return {
    sessionId: session.id,
    schedule: sched,
    serverTime: new Date().toISOString(),
    deadlineAt: session.deadline_at,
    remainingSeconds: serverRemainingSeconds,
    status: session.status,
    isLocked: session.is_locked === 1,
    sessionToken: session.session_token,
    questions
  };
}

export function syncTimerAndHeartbeat(
  sessionId: number,
  studentId: number,
  clientInfo?: { ip?: string; sessionToken?: string; isTabActive?: boolean }
) {
  const db = getDatabase();
  const session = db
    .prepare('SELECT id, exam_schedule_id, student_id, status, started_at, deadline_at, is_locked, session_token FROM exam_sessions WHERE id = ?')
    .get(sessionId) as {
      id: number;
      exam_schedule_id: number;
      student_id: number;
      status: string;
      started_at: string;
      deadline_at: string | null;
      is_locked: number;
      session_token: string | null;
    } | undefined;

  if (!session) throw new Error('Sesi ujian tidak valid');
  if (studentId && Number(session.student_id) !== Number(studentId)) {
    throw new Error('Akses ditolak: Sesi ujian bukan milik akun peserta Anda.');
  }

  if (session.status === 'SUBMITTED') {
    return {
      sessionId,
      status: 'SUBMITTED',
      isLocked: false,
      remainingSeconds: 0,
      serverTime: new Date().toISOString(),
      deadlineAt: session.deadline_at,
      autoSubmitted: false,
      violationCount: 0
    };
  }

  // Authoritative deadline check
  let deadlineMs: number;
  if (session.deadline_at) {
    deadlineMs = new Date(session.deadline_at).getTime();
  } else {
    const sched = db.prepare('SELECT duration_minutes FROM exam_schedules WHERE id = ?').get(session.exam_schedule_id) as { duration_minutes: number };
    const startTimeMs = new Date(session.started_at).getTime();
    deadlineMs = startTimeMs + sched.duration_minutes * 60 * 1000;
  }

  const remainingSeconds = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));

  if (remainingSeconds <= 0) {
    finalizeExamSession(sessionId, false, true);
    return {
      sessionId,
      status: 'SUBMITTED',
      isLocked: false,
      remainingSeconds: 0,
      serverTime: new Date().toISOString(),
      deadlineAt: session.deadline_at,
      autoSubmitted: true,
      violationCount: 0
    };
  }

  // Count violations
  const violationRow = db
    .prepare("SELECT COUNT(*) as count FROM exam_violations WHERE exam_session_id = ? AND severity IN ('WARNING', 'CRITICAL')")
    .get(sessionId) as { count: number };
  const violationCount = violationRow?.count || 0;

  // Auto-lock if threshold reached
  let isLocked = session.is_locked === 1;
  if (violationCount >= 3 && !isLocked) {
    db.prepare('UPDATE exam_sessions SET is_locked = 1 WHERE id = ?').run(sessionId);
    isLocked = true;
  }

  // Touch session
  db.prepare('UPDATE exam_sessions SET remaining_seconds = ?, last_active_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    remainingSeconds,
    sessionId
  );

  return {
    sessionId,
    status: session.status,
    isLocked,
    remainingSeconds,
    serverTime: new Date().toISOString(),
    deadlineAt: session.deadline_at,
    autoSubmitted: false,
    violationCount
  };
}

export function saveStudentAnswer(
  sessionId: number,
  questionId: number,
  studentAnswer: string | null,
  isDoubtful: boolean,
  optionsOrIp?: string | {
    clientIp?: string;
    answerVersion?: number;
    idempotencyKey?: string;
    studentId?: number;
  }
) {
  const options = typeof optionsOrIp === 'string' ? { clientIp: optionsOrIp } : optionsOrIp;
  const db = getDatabase();
  const session = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as {
    id: number;
    status: string;
    is_locked: number;
    started_at: string;
    deadline_at: string | null;
    exam_schedule_id: number;
    student_id: number;
  } | undefined;

  if (!session) throw new Error('Sesi ujian tidak valid');
  if (options?.studentId !== undefined && Number(session.student_id) !== Number(options.studentId)) {
    throw new Error('Akses ditolak: Anda tidak berhak menyimpan jawaban pada sesi peserta lain.');
  }
  if (session.status !== 'IN_PROGRESS') throw new Error('Ujian telah selesai atau tidak dapat menerima jawaban');
  if (session.is_locked === 1) throw new Error('Sesi ujian Anda terkunci oleh pengawas');

  // Verify time has not expired authoritatively
  let deadlineMs: number;
  if (session.deadline_at) {
    deadlineMs = new Date(session.deadline_at).getTime();
  } else {
    const sched = db.prepare('SELECT duration_minutes FROM exam_schedules WHERE id = ?').get(session.exam_schedule_id) as {
      duration_minutes: number;
    };
    deadlineMs = new Date(session.started_at).getTime() + sched.duration_minutes * 60 * 1000;
  }

  if (Date.now() >= deadlineMs) {
    finalizeExamSession(sessionId, false, true);
    throw new Error('Waktu ujian telah berakhir');
  }

  // Fetch current answer record
  const existing = db
    .prepare('SELECT id, student_answer, is_doubtful, answer_version, idempotency_key FROM student_answers WHERE exam_session_id = ? AND question_id = ?')
    .get(sessionId, questionId) as {
      id: number;
      student_answer: string | null;
      is_doubtful: number;
      answer_version: number;
      idempotency_key: string | null;
    } | undefined;

  if (!existing) throw new Error('Butir soal tidak terdaftar pada sesi ujian ini');

  // 1. Idempotency Check: if identical key, return cached success
  if (options?.idempotencyKey && existing.idempotency_key === options.idempotencyKey) {
    return {
      success: true,
      deduplicated: true,
      sessionId,
      questionId,
      studentAnswer: existing.student_answer,
      isDoubtful: Boolean(existing.is_doubtful),
      answerVersion: existing.answer_version,
      savedAt: new Date().toISOString()
    };
  }

  // 2. Optimistic Concurrency / Version Check
  const incomingVersion = options?.answerVersion !== undefined ? options.answerVersion : existing.answer_version + 1;
  if (options?.answerVersion !== undefined && options.answerVersion < existing.answer_version) {
    return {
      success: false,
      stale: true,
      currentVersion: existing.answer_version,
      message: 'Versi jawaban di server lebih baru. Pembaruan dibatalkan.'
    };
  }

  db.prepare(`
    UPDATE student_answers
    SET student_answer = ?, is_doubtful = ?, answer_version = ?, idempotency_key = ?, answered_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    studentAnswer,
    isDoubtful ? 1 : 0,
    incomingVersion,
    options?.idempotencyKey || null,
    existing.id
  );

  db.prepare('UPDATE exam_sessions SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?').run(sessionId);

  return {
    success: true,
    sessionId,
    questionId,
    studentAnswer,
    isDoubtful,
    answerVersion: incomingVersion,
    savedAt: new Date().toISOString()
  };
}

export function logViolationEvent(
  sessionId: number,
  studentId: number,
  eventType: string,
  severity: 'INFORMATIONAL' | 'WARNING' | 'CRITICAL',
  details: string,
  clientIp?: string
) {
  const db = getDatabase();

  const session = db.prepare('SELECT id, student_id FROM exam_sessions WHERE id = ?').get(sessionId) as
    | { id: number; student_id: number }
    | undefined;
  if (!session) throw new Error('Sesi ujian tidak valid');
  if (studentId && Number(session.student_id) !== Number(studentId)) {
    throw new Error('Akses ditolak: Anda tidak berhak mencatat aktivitas pada sesi peserta lain.');
  }

  db.prepare(`
    INSERT INTO exam_violations (exam_session_id, student_id, event_type, severity, details, ip_address)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(sessionId, session.student_id, eventType, severity, details, clientIp || null);

  logExamEvent(sessionId, session.student_id, eventType, `[${severity}] ${details}`, clientIp);

  // Count warning/critical violations
  const countRow = db
    .prepare("SELECT COUNT(*) as count FROM exam_violations WHERE exam_session_id = ? AND severity IN ('WARNING', 'CRITICAL')")
    .get(sessionId) as { count: number };
  const totalWarnings = countRow?.count || 0;

  let isLocked = false;
  if (totalWarnings >= 3) {
    db.prepare('UPDATE exam_sessions SET is_locked = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(sessionId);
    isLocked = true;
    logExamEvent(sessionId, session.student_id, 'SESSION_LOCKED', 'Sesi ujian terkunci otomatis karena pelanggaran mencapai batas (3 kali)', clientIp);
  }

  return {
    logged: true,
    totalViolations: totalWarnings,
    isLocked
  };
}

export function finalizeExamSession(
  sessionId: number,
  isProctorForce: boolean = false,
  isAutoSubmit: boolean = false,
  actorStudentId?: number
) {
  const db = getDatabase();
  const session = db
    .prepare(`
      SELECT ses.*, es.show_results
      FROM exam_sessions ses
      JOIN exam_schedules es ON es.id = ses.exam_schedule_id
      WHERE ses.id = ?
    `)
    .get(sessionId) as {
    id: number;
    exam_schedule_id: number;
    student_id: number;
    status: string;
    show_results: number;
  } | undefined;

  if (!session) throw new Error('Sesi ujian tidak ditemukan');
  if (actorStudentId !== undefined && Number(session.student_id) !== Number(actorStudentId)) {
    throw new Error('Akses ditolak: Anda tidak berhak menyelesaikan sesi ujian peserta lain.');
  }

  if (session.status === 'SUBMITTED') {
    const existingResult = db.prepare('SELECT * FROM exam_results WHERE exam_session_id = ?').get(sessionId);
    return {
      success: true,
      sessionId,
      status: 'SUBMITTED',
      showResults: session.show_results === 1,
      result: session.show_results === 1 ? existingResult : null,
      message: 'Ujian sudah diserahkan sebelumnya'
    };
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(`
      UPDATE exam_sessions
      SET status = 'SUBMITTED', finished_at = CURRENT_TIMESTAMP, remaining_seconds = 0, auto_submitted = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(isAutoSubmit ? 1 : 0, sessionId);

    let submitReason = 'Peserta menyelesaikan dan mengirimkan ujian';
    if (isProctorForce) submitReason = 'Ujian diakhiri paksa oleh Pengawas';
    if (isAutoSubmit) submitReason = 'Ujian otomatis dikirim oleh server karena waktu pengerjaan telah habis';

    logExamEvent(sessionId, session.student_id, 'SUBMIT', submitReason);

    // Compute automatic scores immediately
    calculateAndSaveScore(sessionId);

    db.exec('COMMIT;');

    const resultRow = db.prepare('SELECT * FROM exam_results WHERE exam_session_id = ?').get(sessionId);
    return {
      success: true,
      sessionId,
      status: 'SUBMITTED',
      autoSubmitted: isAutoSubmit,
      showResults: session.show_results === 1,
      result: session.show_results === 1 ? resultRow : null
    };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function proctorAddExtraTime(sessionId: number, extraMinutes: number) {
  const db = getDatabase();
  const session = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as {
    id: number;
    deadline_at: string | null;
    remaining_seconds: number;
    student_id: number;
  } | undefined;

  if (!session) throw new Error('Sesi ujian tidak ditemukan');

  const addedSeconds = extraMinutes * 60;
  let newDeadline: string;
  if (session.deadline_at) {
    const d = new Date(session.deadline_at).getTime() + addedSeconds * 1000;
    newDeadline = new Date(d).toISOString();
  } else {
    newDeadline = new Date(Date.now() + addedSeconds * 1000).toISOString();
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(`
      UPDATE exam_sessions
      SET deadline_at = ?, remaining_seconds = remaining_seconds + ?, is_locked = 0, reset_count = reset_count + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newDeadline, addedSeconds, sessionId);

    db.prepare(`
      UPDATE exam_violations
      SET severity = 'INFORMATIONAL',
          details = CASE WHEN details LIKE '[DIBUKA PENGAWAS]%' THEN details ELSE '[DIBUKA PENGAWAS] ' || COALESCE(details, '') END
      WHERE exam_session_id = ? AND severity IN ('WARNING', 'CRITICAL')
    `).run(sessionId);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logExamEvent(sessionId, session.student_id, 'PROCTOR_ADD_TIME', `Pengawas menambahkan waktu ${extraMinutes} menit`);

  return { success: true, sessionId, addedMinutes: extraMinutes, newDeadline };
}

export function proctorUnlockSession(sessionId: number) {
  const db = getDatabase();
  const session = db.prepare('SELECT student_id FROM exam_sessions WHERE id = ?').get(sessionId) as { student_id: number } | undefined;
  if (!session) throw new Error('Sesi ujian tidak ditemukan');

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(`
      UPDATE exam_sessions
      SET is_locked = 0, reset_count = reset_count + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(sessionId);

    // Acknowledge prior warnings/criticals so 15s heartbeat counter resets cleanly while retaining forensic audit rows
    db.prepare(`
      UPDATE exam_violations
      SET severity = 'INFORMATIONAL',
          details = CASE WHEN details LIKE '[DIBUKA PENGAWAS]%' THEN details ELSE '[DIBUKA PENGAWAS] ' || COALESCE(details, '') END
      WHERE exam_session_id = ? AND severity IN ('WARNING', 'CRITICAL')
    `).run(sessionId);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logExamEvent(sessionId, session.student_id, 'PROCTOR_UNLOCK', 'Kunci sesi dibuka kembali oleh Pengawas');

  return { success: true, sessionId };
}

export function proctorForceSubmit(sessionId: number) {
  return finalizeExamSession(sessionId, true, false);
}

export function getExamViolations(scheduleId?: number, sessionId?: number) {
  const db = getDatabase();
  let query = `
    SELECT ev.*, s.full_name as student_name, s.nis, c.name as class_name
    FROM exam_violations ev
    JOIN students s ON s.id = ev.student_id
    JOIN classes c ON c.id = s.class_id
    JOIN exam_sessions es ON es.id = ev.exam_session_id
  `;
  const params: (number | string)[] = [];

  if (sessionId) {
    query += ' WHERE ev.exam_session_id = ?';
    params.push(sessionId);
  } else if (scheduleId) {
    query += ' WHERE es.exam_schedule_id = ?';
    params.push(scheduleId);
  }

  query += ' ORDER BY ev.created_at DESC LIMIT 100';

  return db.prepare(query).all(...params);
}

export function resetProctorSession(
  sessionId: number,
  action: 'UNLOCK' | 'ADD_TIME' | 'RESET_TIMER' | 'RESTART_ALL' | 'FORCE_SUBMIT',
  extraMinutes?: number
) {
  if (action === 'UNLOCK') return proctorUnlockSession(sessionId);
  if (action === 'ADD_TIME') return proctorAddExtraTime(sessionId, extraMinutes || 5);
  if (action === 'FORCE_SUBMIT') return proctorForceSubmit(sessionId);

  const db = getDatabase();
  const session = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as {
    id: number;
    status: string;
    reset_count: number;
    exam_schedule_id: number;
    student_id: number;
  } | undefined;

  if (!session) throw new Error('Sesi ujian tidak ditemukan');

  db.exec('BEGIN TRANSACTION;');
  try {
    if (action === 'RESET_TIMER') {
      const sched = db.prepare('SELECT duration_minutes FROM exam_schedules WHERE id = ?').get(session.exam_schedule_id) as {
        duration_minutes: number;
      };
      const durationSeconds = sched.duration_minutes * 60;
      const startedAt = new Date().toISOString();
      const deadlineAt = new Date(Date.now() + durationSeconds * 1000).toISOString();

      db.prepare(`
        UPDATE exam_sessions
        SET started_at = ?, deadline_at = ?, remaining_seconds = ?, status = 'IN_PROGRESS', is_locked = 0, reset_count = reset_count + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(startedAt, deadlineAt, durationSeconds, sessionId);
      logExamEvent(sessionId, session.student_id, 'PROCTOR_RESET', 'Waktu ujian direset dari awal oleh Pengawas');
    } else if (action === 'RESTART_ALL') {
      const sched = db.prepare('SELECT duration_minutes FROM exam_schedules WHERE id = ?').get(session.exam_schedule_id) as {
        duration_minutes: number;
      };
      const durationSeconds = sched.duration_minutes * 60;
      db.prepare('DELETE FROM student_answers WHERE exam_session_id = ?').run(sessionId);
      db.prepare('DELETE FROM exam_results WHERE exam_session_id = ?').run(sessionId);
      db.prepare('DELETE FROM exam_violations WHERE exam_session_id = ?').run(sessionId);

      db.prepare(`
        UPDATE exam_sessions
        SET status = 'NOT_STARTED', started_at = NULL, deadline_at = NULL, finished_at = NULL, remaining_seconds = ?, is_locked = 0, reset_count = reset_count + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(durationSeconds, sessionId);
      logExamEvent(sessionId, session.student_id, 'PROCTOR_RESET', 'Sesi ujian di-reset total oleh Pengawas');
    }

    db.exec('COMMIT;');
    return { success: true, sessionId, action };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
