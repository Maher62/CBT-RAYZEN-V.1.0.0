import { getDatabase } from '../db/connection.js';

interface BankConfigSnapshot {
  kkm?: number;
  weight_pg?: number;
  weight_pgk?: number;
  weight_matching?: number;
  weight_short?: number;
  weight_essay?: number;
}

interface QuestionSnapshot {
  id?: number;
  question_number?: number;
  question_type: number;
  stimulus?: string | null;
  question_text?: string;
  answer_key: string;
  points: number;
  media_url?: string | null;
}

export function calculateAndSaveScore(sessionId: number) {
  const db = getDatabase();

  const session = db
    .prepare(`
      SELECT ses.*, es.question_bank_id, es.id as schedule_id,
             qb.kkm, qb.weight_pg, qb.weight_pgk, qb.weight_matching, qb.weight_short, qb.weight_essay
      FROM exam_sessions ses
      JOIN exam_schedules es ON es.id = ses.exam_schedule_id
      LEFT JOIN question_banks qb ON qb.id = es.question_bank_id
      WHERE ses.id = ?
    `)
    .get(sessionId) as {
    id: number;
    student_id: number;
    schedule_id: number;
    bank_config_snapshot_json?: string | null;
    kkm: number | null;
    weight_pg: number | null;
    weight_pgk: number | null;
    weight_matching: number | null;
    weight_short: number | null;
    weight_essay: number | null;
  };

  if (!session) throw new Error('Sesi ujian tidak ditemukan untuk penilaian');

  let configSnap: BankConfigSnapshot = {};
  if (session.bank_config_snapshot_json) {
    try {
      configSnap = JSON.parse(session.bank_config_snapshot_json) as BankConfigSnapshot;
    } catch {
      configSnap = {};
    }
  }

  const kkm = configSnap.kkm ?? session.kkm ?? 75.0;
  const weightPg = configSnap.weight_pg ?? session.weight_pg ?? 40.0;
  const weightPgk = configSnap.weight_pgk ?? session.weight_pgk ?? 20.0;
  const weightMatching = configSnap.weight_matching ?? session.weight_matching ?? 15.0;
  const weightShort = configSnap.weight_short ?? session.weight_short ?? 15.0;
  const weightEssay = configSnap.weight_essay ?? session.weight_essay ?? 10.0;

  const answers = db
    .prepare(`
      SELECT sa.id as answer_id, sa.student_answer, sa.is_manually_graded, sa.score_awarded,
             sa.question_id, sa.question_snapshot_json,
             q.question_type as live_question_type, q.answer_key as live_answer_key, q.points as live_points
      FROM student_answers sa
      LEFT JOIN questions q ON q.id = sa.question_id
      WHERE sa.exam_session_id = ?
    `)
    .all(sessionId) as Array<{
    answer_id: number;
    student_answer: string | null;
    is_manually_graded: number;
    score_awarded: number;
    question_id: number;
    question_snapshot_json: string | null;
    live_question_type: number | null;
    live_answer_key: string | null;
    live_points: number | null;
  }>;

  let earnedPg = 0, maxPg = 0;
  let earnedPgk = 0, maxPgk = 0;
  let earnedMatch = 0, maxMatch = 0;
  let earnedShort = 0, maxShort = 0;
  let earnedEssay = 0, maxEssay = 0;

  const updateAnswerStmt = db.prepare(`
    UPDATE student_answers
    SET is_correct = ?, score_awarded = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);

  for (const item of answers) {
    let snap: QuestionSnapshot | null = null;
    if (item.question_snapshot_json) {
      try {
        snap = JSON.parse(item.question_snapshot_json) as QuestionSnapshot;
      } catch {
        snap = null;
      }
    }

    const qType = Number(snap?.question_type ?? item.live_question_type ?? 1);
    const answerKey = String(snap?.answer_key ?? item.live_answer_key ?? '');
    const qPoints = Number(snap?.points ?? item.live_points ?? 1.0) || 1.0;

    let earnedThis = 0;
    let isCorrect = 0;

    if (qType === 1) {
      // 1. Pilihan Ganda (PG)
      maxPg += qPoints;
      if (item.student_answer && item.student_answer.trim().toUpperCase() === answerKey.trim().toUpperCase()) {
        earnedThis = qPoints;
        isCorrect = 1;
      }
      earnedPg += earnedThis;
    } else if (qType === 2) {
      // 2. PG Kompleks (Multi Select)
      maxPgk += qPoints;
      try {
        const rawCorrect = JSON.parse(answerKey) as string[];
        const correctKeys = rawCorrect.map((k) => String(k).trim().toUpperCase());
        const rawChoices = item.student_answer ? (JSON.parse(item.student_answer) as string[]) : [];
        const studentChoices = rawChoices.map((c) => String(c).trim().toUpperCase());

        if (studentChoices.length > 0 && correctKeys.length > 0) {
          const correctChosen = studentChoices.filter((c) => correctKeys.includes(c)).length;
          const wrongChosen = studentChoices.filter((c) => !correctKeys.includes(c)).length;

          // Proportional scoring: subtract penalty for selecting wrong choices
          const ratio = Math.max(0, (correctChosen - wrongChosen) / correctKeys.length);
          earnedThis = ratio * qPoints;
          isCorrect = ratio >= 0.99 ? 1 : 0;
        }
      } catch {
        earnedThis = 0;
      }
      earnedPgk += earnedThis;
    } else if (qType === 3) {
      // 3. Menjodohkan (Matching)
      maxMatch += qPoints;
      try {
        const keyParsed = JSON.parse(answerKey);
        const pairs = keyParsed.pairs as Array<{ premise: string; target: string }>;
        const studentObj = item.student_answer ? JSON.parse(item.student_answer) : {};

        let correctCount = 0;
        for (const p of pairs) {
          if (studentObj[p.premise] && String(studentObj[p.premise]).trim().toLowerCase() === String(p.target).trim().toLowerCase()) {
            correctCount++;
          }
        }
        const ratio = pairs.length > 0 ? correctCount / pairs.length : 0;
        earnedThis = ratio * qPoints;
        isCorrect = ratio >= 0.99 ? 1 : 0;
      } catch {
        earnedThis = 0;
      }
      earnedMatch += earnedThis;
    } else if (qType === 4) {
      // 4. Isian Singkat (Short Answer)
      maxShort += qPoints;
      if (item.student_answer) {
        const studentClean = item.student_answer.trim().toLowerCase().replace(/\s+/g, ' ');
        try {
          const parsed = JSON.parse(answerKey);
          const accepted = parsed.accepted ? (parsed.accepted as string[]) : [answerKey];
          const matched = accepted.some((ans) => String(ans).trim().toLowerCase() === studentClean);
          if (matched) {
            earnedThis = qPoints;
            isCorrect = 1;
          }
        } catch {
          if (studentClean === answerKey.trim().toLowerCase()) {
            earnedThis = qPoints;
            isCorrect = 1;
          }
        }
      }
      earnedShort += earnedThis;
    } else if (qType === 5) {
      // 5. Uraian/Esai
      maxEssay += qPoints;
      earnedThis = item.score_awarded || 0;
      isCorrect = earnedThis > 0 ? 1 : 0;
      earnedEssay += earnedThis;
    }

    if (qType !== 5 || !item.is_manually_graded) {
      updateAnswerStmt.run(isCorrect, earnedThis, item.answer_id);
    }
  }

  // Calculate composite percentage score based on question bank weights
  let weightedTotal = 0;
  let totalWeightsUsed = 0;

  if (maxPg > 0) {
    weightedTotal += (earnedPg / maxPg) * weightPg;
    totalWeightsUsed += weightPg;
  }
  if (maxPgk > 0) {
    weightedTotal += (earnedPgk / maxPgk) * weightPgk;
    totalWeightsUsed += weightPgk;
  }
  if (maxMatch > 0) {
    weightedTotal += (earnedMatch / maxMatch) * weightMatching;
    totalWeightsUsed += weightMatching;
  }
  if (maxShort > 0) {
    weightedTotal += (earnedShort / maxShort) * weightShort;
    totalWeightsUsed += weightShort;
  }
  if (maxEssay > 0) {
    weightedTotal += (earnedEssay / maxEssay) * weightEssay;
    totalWeightsUsed += weightEssay;
  }

  // Normalize to 0 - 100
  const finalScore = totalWeightsUsed > 0 ? Math.round((weightedTotal / totalWeightsUsed) * 100 * 100) / 100 : 0;
  const isPassed = finalScore >= kkm ? 1 : 0;

  // Insert or Update exam_results
  const existingRes = db.prepare('SELECT id FROM exam_results WHERE exam_session_id = ?').get(sessionId) as
    | { id: number }
    | undefined;

  if (existingRes) {
    db.prepare(`
      UPDATE exam_results
      SET pg_score = ?, pgk_score = ?, matching_score = ?, short_score = ?, essay_score = ?,
          total_score = ?, is_passed = ?, graded_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(earnedPg, earnedPgk, earnedMatch, earnedShort, earnedEssay, finalScore, isPassed, existingRes.id);
  } else {
    db.prepare(`
      INSERT INTO exam_results (
        exam_session_id, student_id, exam_schedule_id,
        pg_score, pgk_score, matching_score, short_score, essay_score, total_score, is_passed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sessionId,
      session.student_id,
      session.schedule_id,
      earnedPg,
      earnedPgk,
      earnedMatch,
      earnedShort,
      earnedEssay,
      finalScore,
      isPassed
    );
  }

  return {
    sessionId,
    finalScore,
    isPassed: isPassed === 1,
    breakdown: { earnedPg, maxPg, earnedPgk, maxPgk, earnedMatch, maxMatch, earnedShort, maxShort, earnedEssay, maxEssay }
  };
}

export function getEssayAnswersForGrading(scheduleId: number) {
  const db = getDatabase();
  const rows = db
    .prepare(`
      SELECT sa.id as answer_id, sa.exam_session_id, sa.question_id, sa.question_alias_number,
             sa.student_answer, sa.score_awarded, sa.is_manually_graded, sa.question_snapshot_json,
             ses.student_id, ses.status as session_status,
             s.nis, s.full_name as student_name, c.name as class_name,
             q.question_number, q.question_type, q.stimulus, q.question_text, q.answer_key, q.points
      FROM student_answers sa
      JOIN exam_sessions ses ON ses.id = sa.exam_session_id
      JOIN students s ON s.id = ses.student_id
      JOIN classes c ON c.id = s.class_id
      LEFT JOIN questions q ON q.id = sa.question_id
      WHERE ses.exam_schedule_id = ?
      ORDER BY c.name ASC, s.full_name ASC, sa.question_alias_number ASC
    `)
    .all(scheduleId) as Array<Record<string, any>>;

  return rows
    .map((r) => {
      let snap: QuestionSnapshot | null = null;
      if (r.question_snapshot_json) {
        try {
          snap = JSON.parse(r.question_snapshot_json) as QuestionSnapshot;
        } catch {
          snap = null;
        }
      }
      const qType = Number(snap?.question_type ?? r.question_type ?? 0);
      if (qType !== 5) return null;

      return {
        answer_id: r.answer_id,
        exam_session_id: r.exam_session_id,
        question_id: r.question_id,
        question_number: snap?.question_number ?? r.question_number ?? r.question_alias_number,
        student_id: r.student_id,
        nis: r.nis,
        student_name: r.student_name,
        class_name: r.class_name,
        session_status: r.session_status,
        stimulus: snap?.stimulus ?? r.stimulus ?? null,
        question_text: snap?.question_text ?? r.question_text ?? '',
        rubric: snap?.answer_key ?? r.answer_key ?? '',
        max_points: Number(snap?.points ?? r.points ?? 10),
        student_answer: r.student_answer || '',
        score_awarded: Number(r.score_awarded ?? 0),
        is_manually_graded: Number(r.is_manually_graded ?? 0) === 1
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

export function gradeEssayAnswer(
  answerId: number,
  awardedScore: number,
  actor?: { roleName?: string; teacherId?: number | null }
) {
  const db = getDatabase();
  const answer = db
    .prepare(`
      SELECT sa.*, q.points as live_points, ses.id as session_id,
             es.created_by_teacher_id, qb.teacher_id as bank_teacher_id, sub.teacher_id as subject_teacher_id
      FROM student_answers sa
      LEFT JOIN questions q ON q.id = sa.question_id
      JOIN exam_sessions ses ON ses.id = sa.exam_session_id
      JOIN exam_schedules es ON es.id = ses.exam_schedule_id
      LEFT JOIN question_banks qb ON qb.id = es.question_bank_id
      LEFT JOIN subjects sub ON sub.id = qb.subject_id
      WHERE sa.id = ?
    `)
    .get(answerId) as {
    id: number;
    live_points: number | null;
    question_snapshot_json: string | null;
    session_id: number;
    created_by_teacher_id: number | null;
    bank_teacher_id: number | null;
    subject_teacher_id: number | null;
  } | undefined;

  if (!answer) throw new Error('Data jawaban esai tidak ditemukan');

  if (actor?.roleName === 'guru') {
    const tId = actor.teacherId;
    const allowed =
      tId &&
      (Number(answer.created_by_teacher_id) === Number(tId) ||
        Number(answer.bank_teacher_id) === Number(tId) ||
        (!answer.bank_teacher_id && Number(answer.subject_teacher_id) === Number(tId)));
    if (!allowed) {
      throw new Error('Akses Ditolak: Anda tidak memiliki kewenangan menilai jawaban esai pada jadwal ini.');
    }
  }

  let maxPoints = Number(answer.live_points ?? 10);
  if (answer.question_snapshot_json) {
    try {
      const snap = JSON.parse(answer.question_snapshot_json) as QuestionSnapshot;
      if (snap?.points) maxPoints = Number(snap.points);
    } catch {}
  }

  const numericScore = Number(awardedScore);
  if (!Number.isFinite(numericScore)) {
    throw new Error('Nilai skor esai tidak valid.');
  }

  const validScore = Math.min(maxPoints, Math.max(0, numericScore));

  db.prepare(`
    UPDATE student_answers
    SET score_awarded = ?, is_manually_graded = 1, is_correct = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(validScore, validScore > 0 ? 1 : 0, answerId);

  // Recalculate composite session score
  return calculateAndSaveScore(answer.session_id);
}

export function getItemAnalysis(scheduleId: number) {
  const db = getDatabase();

  const scheduleInfo = db
    .prepare('SELECT id, code, title FROM exam_schedules WHERE id = ?')
    .get(scheduleId) as { id: number; code: string; title: string } | undefined;

  const questions = db
    .prepare(`
      SELECT q.id, q.question_number, q.question_type, q.question_text, q.answer_key, q.points
      FROM questions q
      JOIN exam_schedules es ON es.question_bank_id = q.question_bank_id
      WHERE es.id = ?
      ORDER BY q.question_number ASC
    `)
    .all(scheduleId) as Array<{
    id: number;
    question_number: number;
    question_type: number;
    question_text: string;
    answer_key: string;
    points: number;
  }>;

  // Retrieve all submitted results ranked for THIS schedule
  const sessions = db
    .prepare(`
      SELECT ses.id as session_id, res.total_score
      FROM exam_sessions ses
      JOIN exam_results res ON res.exam_session_id = ses.id
      WHERE ses.exam_schedule_id = ? AND ses.status = 'SUBMITTED'
      ORDER BY res.total_score DESC
    `)
    .all(scheduleId) as Array<{ session_id: number; total_score: number }>;

  const N = sessions.length;
  const baseScheduleMeta = scheduleInfo
    ? { id: scheduleInfo.id, code: scheduleInfo.code, title: scheduleInfo.title, totalParticipants: N }
    : { id: scheduleId, code: '-', title: 'Jadwal Tidak Ditemukan', totalParticipants: N };

  if (N === 0) {
    return { schedule: baseScheduleMeta, totalParticipants: 0, questions: [] };
  }

  // 27% upper group and 27% lower group
  const groupSize = Math.max(1, Math.round(N * 0.27));
  const upperGroupIds = new Set(sessions.slice(0, groupSize).map((s) => s.session_id));
  const lowerGroupIds = new Set(sessions.slice(-groupSize).map((s) => s.session_id));

  const analysisStmt = db.prepare(`
    SELECT sa.exam_session_id, sa.is_correct, sa.student_answer
    FROM student_answers sa
    JOIN exam_sessions ses ON ses.id = sa.exam_session_id
    WHERE sa.question_id = ?
      AND ses.exam_schedule_id = ?
      AND ses.status = 'SUBMITTED'
  `);

  const analysis = questions.map((q) => {
    const answers = analysisStmt.all(q.id, scheduleId) as Array<{
      exam_session_id: number;
      is_correct: number;
      student_answer: string | null;
    }>;

    const totalAnswered = answers.length;
    const totalCorrect = answers.filter((a) => a.is_correct === 1).length;

    // Tingkat Kesukaran (P) = Total Correct / Total Tested
    const P = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) / 100 : 0;
    let difficultyCategory = 'Sedang';
    if (P >= 0.7) difficultyCategory = 'Mudah';
    else if (P < 0.3) difficultyCategory = 'Sukar';

    // Daya Pembeda (D) = (BA - BB) / groupSize
    const upperCorrect = answers.filter((a) => upperGroupIds.has(a.exam_session_id) && a.is_correct === 1).length;
    const lowerCorrect = answers.filter((a) => lowerGroupIds.has(a.exam_session_id) && a.is_correct === 1).length;

    const D = groupSize > 0 ? Math.round(((upperCorrect - lowerCorrect) / groupSize) * 100) / 100 : 0;
    let discriminationCategory = 'Cukup';
    let recommendation = 'Pertahankan';

    if (D >= 0.4) {
      discriminationCategory = 'Sangat Baik';
      recommendation = 'Pertahankan (Kualitas Sangat Tinggi)';
    } else if (D >= 0.3) {
      discriminationCategory = 'Baik';
      recommendation = 'Pertahankan';
    } else if (D >= 0.2) {
      discriminationCategory = 'Cukup';
      recommendation = 'Revisi redaksi soal/opsi';
    } else {
      discriminationCategory = 'Buruk';
      recommendation = 'Dibuang atau ditinjau ulang total';
    }

    return {
      questionId: q.id,
      number: q.question_number,
      type: q.question_type,
      text: q.question_text,
      totalAnswered,
      totalCorrect,
      difficultyIndex: P,
      difficultyCategory,
      discriminationIndex: D,
      discriminationCategory,
      recommendation
    };
  });

  return { schedule: baseScheduleMeta, totalParticipants: N, questions: analysis };
}
