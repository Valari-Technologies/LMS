/**
 * Pure, backend-data-driven attendance computations shared by the admin batch/course dashboards.
 * These take a flat array of per-session-per-student attendance records (produced by flattening
 * the backend's SessionAttendanceSheetResponse for each live session — see refreshAttendanceRecords
 * in AdminBatchDetailsPage.jsx) and derive per-student / per-session summaries. There is no
 * localStorage involved: attendance is measured server-side from real Zoom join/leave time.
 */

/**
 * Computes individual attendance statistics for a given student across a batch or course.
 */
export function computeStudentAttendance(student, liveSessions = [], attendanceRecords = []) {
  if (!student) {
    return {
      attendedCount: 0,
      totalHeld: 0,
      absentCount: 0,
      percentage: null,
      sessions: []
    };
  }

  const records = attendanceRecords || [];
  const studentId = student.studentId != null ? String(student.studentId) : (student.id != null ? String(student.id) : null);
  const studentEmail = student.studentEmail ? String(student.studentEmail).toLowerCase().trim() : (student.email ? String(student.email).toLowerCase().trim() : '');

  const now = new Date();

  const sessionAttendanceList = (liveSessions || []).map(s => {
    const sId = s.id || s.sessionId;
    const isCompleted = s.status === 'completed';
    const isScheduledPast = s.scheduledAt && new Date(s.scheduledAt) <= now;
    const isHeld = isCompleted || isScheduledPast;

    const match = records.find(r => {
      const matchSession = String(r.sessionId) === String(sId);
      if (!matchSession) return false;
      const matchId = studentId && r.studentId && String(r.studentId) === studentId;
      const matchEmail = studentEmail && r.studentEmail && String(r.studentEmail).toLowerCase().trim() === studentEmail;
      return matchId || matchEmail;
    });

    const isPresent = match && String(match.status).toUpperCase() === 'PRESENT';
    const isExplicitAbsent = match && String(match.status).toUpperCase() === 'ABSENT';

    let finalStatus = 'UPCOMING';
    if (isPresent) {
      finalStatus = 'PRESENT';
    } else if (isExplicitAbsent || isHeld) {
      finalStatus = 'ABSENT';
    }

    return {
      sessionId: sId,
      sessionTitle: s.title || s.sessionTitle || `Live Class #${sId}`,
      scheduledAt: s.scheduledAt,
      endTime: s.endTime,
      sessionStatus: s.status,
      attendanceStatus: finalStatus,
      attendedAt: isPresent ? (match.attendedAt || match.joinTime || s.scheduledAt) : null,
      attendedDurationSeconds: match?.attendedDurationSeconds ?? 0,
      attendancePercentage: match?.attendancePercentage ?? 0,
      isHeld
    };
  });

  const heldSessions = sessionAttendanceList.filter(s => s.isHeld || s.attendanceStatus === 'PRESENT');
  const attendedCount = heldSessions.filter(s => s.attendanceStatus === 'PRESENT').length;
  const totalHeld = heldSessions.length;
  const absentCount = Math.max(0, totalHeld - attendedCount);
  const percentage = totalHeld > 0 ? Math.round((attendedCount / totalHeld) * 100) : null;

  return {
    studentId,
    studentName: student.studentName || student.name || 'Student',
    studentEmail,
    attendedCount,
    totalHeld,
    absentCount,
    percentage,
    sessions: sessionAttendanceList
  };
}

/**
 * Computes the full session attendance sheet (who is PRESENT vs ABSENT) for a live session.
 */
export function getSessionAttendanceSheet(session, batchStudents = [], attendanceRecords = []) {
  if (!session) return { session: null, students: [], summary: { total: 0, present: 0, absent: 0, rate: 100 } };

  const sId = session.id || session.sessionId;
  const records = attendanceRecords || [];
  const now = new Date();
  const isHeld = session.status === 'completed' || (session.scheduledAt && new Date(session.scheduledAt) <= now);

  const studentRows = (batchStudents || []).map(st => {
    const stId = st.studentId != null ? String(st.studentId) : (st.id != null ? String(st.id) : null);
    const stEmail = st.studentEmail ? String(st.studentEmail).toLowerCase().trim() : (st.email ? String(st.email).toLowerCase().trim() : '');

    const match = records.find(r => {
      const matchSession = String(r.sessionId) === String(sId);
      if (!matchSession) return false;
      const matchId = stId && r.studentId && String(r.studentId) === stId;
      const matchEmail = stEmail && r.studentEmail && String(r.studentEmail).toLowerCase().trim() === stEmail;
      return matchId || matchEmail;
    });

    const isPresent = match && String(match.status).toUpperCase() === 'PRESENT';
    const isExplicitAbsent = match && String(match.status).toUpperCase() === 'ABSENT';

    let status = 'UPCOMING';
    if (isPresent) {
      status = 'PRESENT';
    } else if (isExplicitAbsent || isHeld) {
      status = 'ABSENT';
    }

    return {
      studentId: st.studentId || st.id,
      studentName: st.studentName || st.name || 'Student',
      studentEmail: st.studentEmail || st.email || '',
      profileImage: st.profileImage || null,
      status,
      attendedAt: isPresent ? (match?.attendedAt || match?.joinTime) : null,
      attendedDurationSeconds: match?.attendedDurationSeconds ?? 0,
      attendancePercentage: match?.attendancePercentage ?? 0
    };
  });

  const presentCount = studentRows.filter(s => s.status === 'PRESENT').length;
  const absentCount = studentRows.filter(s => s.status === 'ABSENT').length;
  const totalStudents = studentRows.length;
  const rate = totalStudents > 0 ? Math.round((presentCount / totalStudents) * 100) : 100;

  return {
    session,
    isHeld,
    students: studentRows,
    summary: {
      total: totalStudents,
      present: presentCount,
      absent: absentCount,
      rate
    }
  };
}

/**
 * Fetches each session's real Zoom-measured attendance sheet from the backend and flattens it
 * into one array of {sessionId, studentId, studentEmail, studentName, status, attendedAt,
 * joinTime, leaveTime, attendedDurationSeconds, attendancePercentage} records — the shape
 * computeStudentAttendance/getSessionAttendanceSheet above expect.
 */
export async function fetchFlattenedAttendanceRecords(sessions, getSessionAttendanceFn) {
  const list = sessions || [];
  const sheets = await Promise.all(list.map(s => getSessionAttendanceFn(s.id || s.sessionId).catch(() => null)));
  const flattened = [];
  sheets.forEach((sheet, idx) => {
    if (sheet?.students && Array.isArray(sheet.students)) {
      const sessionId = list[idx].id || list[idx].sessionId;
      sheet.students.forEach(st => {
        flattened.push({
          sessionId,
          studentId: st.studentId,
          studentName: st.studentName,
          studentEmail: st.studentEmail,
          status: st.status,
          attendedAt: st.attendedAt,
          joinTime: st.joinTime,
          leaveTime: st.leaveTime,
          attendedDurationSeconds: st.attendedDurationSeconds,
          attendancePercentage: st.attendancePercentage
        });
      });
    }
  });
  return flattened;
}
