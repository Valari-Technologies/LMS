import { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { getAdminBatch, getBatchStudents, updateBatch, removeBatchStudent, changeBatchStudent, getCourseBatches } from '../../api/batches';
import { getCourse } from '../../api/courses';
import { getStudentDetail } from '../../api/users';
import { getAdminLiveSessions, getSessionAttendance } from '../../api/live';
import { getAdminAssessments } from '../../api/assessments';
import { listSections } from '../../api/sections';
import {
  AnimatedNumber,
  AnimatedDonutChart,
  AnimatedBarChart,
  AnimatedAreaTrendChart
} from '../../components/admin/CrmAnimatedCharts';
import {
  getStoredAttendanceRecords,
  computeStudentAttendance,
  markStudentAttendanceOverride,
  getSessionAttendanceSheet,
  recordStudentAttendance
} from '../../utils/attendanceStorage';
import { toast, confirmDialog } from '../../context/NotificationContext';
import { usePermission } from '../../hooks/usePermission';
import { PLAN_DEFINITIONS, PLAN_TYPES, getStudentEnrolledPlan } from '../../utils/courseSellingPlans';

function formatLastSeen(timestamp) {
  if (!timestamp) return { primary: 'Offline', secondary: 'No activity recorded', isOnline: false };
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now - date;
  if (isNaN(diffMs)) return { primary: 'Offline', secondary: 'No activity recorded', isOnline: false };
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  const formattedDateTime = date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });

  if (diffSecs >= 0 && diffSecs < 90) {
    return { primary: 'Online Now', secondary: 'Active currently', isOnline: true };
  }
  if (diffMins < 60) {
    return { primary: `${Math.max(1, diffMins)}m ago`, secondary: formattedDateTime, isOnline: false };
  }
  if (diffHours < 24) {
    return { primary: `${diffHours}h ago`, secondary: formattedDateTime, isOnline: false };
  }
  if (diffDays < 7) {
    return { primary: `${diffDays}d ago`, secondary: formattedDateTime, isOnline: false };
  }
  return { primary: formattedDateTime, secondary: null, isOnline: false };
}

function getResolvedLastSeen(student, detail, attSessions) {
  const candidates = [];
  if (detail?.lastActiveAt) candidates.push(new Date(detail.lastActiveAt));
  if (student?.lastActiveAt) candidates.push(new Date(student.lastActiveAt));
  if (student?.lastLogin) candidates.push(new Date(student.lastLogin));

  // Check course summary last accessed
  const courseSummary = (detail?.enrolledCourses || []).find(c => String(c.courseId) === String(student?.courseId));
  if (courseSummary?.lastAccessedAt) candidates.push(new Date(courseSummary.lastAccessedAt));

  // Check attendance records
  (attSessions || []).forEach(ses => {
    if (ses.attendedAt && ses.attendanceStatus === 'PRESENT') {
      candidates.push(new Date(ses.attendedAt));
    }
  });

  // Check assessment attempts
  (detail?.assessments || []).forEach(a => {
    if (a.completedAt) candidates.push(new Date(a.completedAt));
    else if (a.startedAt) candidates.push(new Date(a.startedAt));
  });

  // Check recent activities
  (detail?.recentActivity || []).forEach(act => {
    if (act.timestamp) candidates.push(new Date(act.timestamp));
  });

  // Fallback to enrolledAt
  if (student?.enrolledAt) candidates.push(new Date(student.enrolledAt));

  const validDates = candidates.filter(d => d instanceof Date && !isNaN(d.getTime()));
  if (validDates.length === 0) return null;
  validDates.sort((a, b) => b.getTime() - a.getTime());
  return validDates[0];
}

export default function AdminBatchDetailsPage() {
  const { isReadOnly } = usePermission();
  const { batchId } = useParams();
  const navigate = useNavigate();

  const [batch, setBatch] = useState(null);
  const [courseInfo, setCourseInfo] = useState(null);
  const [batchAssessments, setBatchAssessments] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [totalStudents, setTotalStudents] = useState(0);
  const [page, setPage] = useState(0);

  // CRM Chart Interactive Tabs & Filters
  const [distributionTab, setDistributionTab] = useState('plans'); // 'plans' | 'progress' | 'attendance'
  const [velocityTab, setVelocityTab] = useState('enrollments'); // 'enrollments' | 'sessions' | 'pulse'
  const [filterHealth, setFilterHealth] = useState('ALL'); // 'ALL' | 'TOP' | 'AT_RISK' | 'COMPLETED'

  // Purchase Plan Filter & Search State
  const [filterPlan, setFilterPlan] = useState('ALL'); // 'ALL' | 'FULL_ACCESS' | 'LIVE_ONLY' | 'RECORDED_ONLY' | 'FREE'
  const [searchQuery, setSearchQuery] = useState('');

  // Live Sessions & Attendance State
  const [liveSessions, setLiveSessions] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState(() => getStoredAttendanceRecords());
  const [selectedAttendanceStudent, setSelectedAttendanceStudent] = useState(null);
  const [showBatchAttendanceModal, setShowBatchAttendanceModal] = useState(false);

  // Edit Capacity Modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [formCapacity, setFormCapacity] = useState('');
  const [formStatus, setFormStatus] = useState('');
  const [formStartDate, setFormStartDate] = useState('');
  const [formEndDate, setFormEndDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // View Student Modal
  const [viewStudent, setViewStudent] = useState(null);
  const [studentDetail, setStudentDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [studentModalTab, setStudentModalTab] = useState('overview'); // 'overview' | 'curriculum' | 'attendance' | 'assessments'
  const [courseAssessmentsList, setCourseAssessmentsList] = useState([]);
  const [courseSectionsList, setCourseSectionsList] = useState([]);

  // Change Batch Modal
  const [batchChangeStudent, setBatchChangeStudent] = useState(null);
  const [otherBatches, setOtherBatches] = useState([]);
  const [selectedTargetBatchId, setSelectedTargetBatchId] = useState('');
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [submittingBatchChange, setSubmittingBatchChange] = useState(false);
  const [batchChangeError, setBatchChangeError] = useState('');

  // Enhance students with resolved plan, live attendance, assessment scores, progress, and CRM health status
  const studentsWithPlan = useMemo(() => {
    const nowTime = new Date();
    const heldCount = liveSessions.filter(s => s.status === 'completed' || (s.scheduledAt && new Date(s.scheduledAt) <= nowTime)).length;
    const courseHasAssessments = batchAssessments.length > 0 || (students || []).some(st => (st.assessmentsAttempted || 0) > 0);

    return (students || []).map(s => {
      const plan = getStudentEnrolledPlan(batch?.courseId, s.studentId || s.studentEmail, s);
      const isFree = s.pricingType === 'free' || Number(s.amountPaid || 0) === 0;
      const planType = s.planType || plan?.id || (isFree ? 'FREE' : 'FULL_ACCESS');
      const att = computeStudentAttendance(s, liveSessions, attendanceRecords);
      const hasHeldSessions = att.totalHeld > 0 && planType !== PLAN_TYPES.RECORDED_ONLY;
      const attPct = att.totalHeld > 0 ? (att.percentage ?? 0) : 100;
      const liveAttPct = hasHeldSessions ? (att.percentage ?? 0) : 0;
      const progPct = Math.min(100, Math.round(s.progressPercent || 0));

      const assessmentObtainedMarks = Number(s.assessmentObtainedMarks || 0);
      const assessmentTotalMarks = Number(s.assessmentTotalMarks || 0);
      const assessmentsAttempted = Number(s.assessmentsAttempted || 0);
      const assessmentScorePct = assessmentTotalMarks > 0
        ? Math.round((assessmentObtainedMarks / assessmentTotalMarks) * 100)
        : 0;

      const isCompleted = progPct >= 100 && (s.totalContents || 0) > 0;

      // Top Performer calculation: Attendance % + Assessment Total Marks
      let isTopPerformer = false;
      if (hasHeldSessions && courseHasAssessments) {
        isTopPerformer = liveAttPct >= 75 && assessmentsAttempted > 0 && assessmentScorePct >= 60 && assessmentObtainedMarks > 0;
      } else if (hasHeldSessions && !courseHasAssessments) {
        isTopPerformer = liveAttPct >= 80;
      } else if (!hasHeldSessions && courseHasAssessments) {
        isTopPerformer = assessmentsAttempted > 0 && assessmentScorePct >= 60 && assessmentObtainedMarks > 0;
      }

      const combinedPerformancePct = (hasHeldSessions && courseHasAssessments)
        ? Math.round((liveAttPct + assessmentScorePct) / 2)
        : (hasHeldSessions ? Math.round(liveAttPct) : (assessmentsAttempted > 0 ? assessmentScorePct : 0));

      let crmHealth = 'ON_TRACK';
      if (isTopPerformer) {
        crmHealth = 'TOP';
      } else if (isCompleted) {
        crmHealth = 'COMPLETED';
      } else if (
        (heldCount > 0 && planType !== PLAN_TYPES.RECORDED_ONLY && attPct < 50) ||
        (assessmentsAttempted > 0 && assessmentScorePct < 40) ||
        ((s.totalContents || 0) > 0 && progPct === 0)
      ) {
        crmHealth = 'AT_RISK';
      }

      return {
        ...s,
        resolvedPlan: plan,
        planType,
        isFree,
        att,
        attPct,
        liveAttPct,
        hasHeldSessions,
        progPct,
        assessmentObtainedMarks,
        assessmentTotalMarks,
        assessmentsAttempted,
        assessmentScorePct,
        isCompleted,
        isTopPerformer,
        combinedPerformancePct,
        crmHealth
      };
    });
  }, [students, batch?.courseId, liveSessions, attendanceRecords, batchAssessments]);

  // Compute breakdown counts across the batch
  const planCounts = useMemo(() => {
    const counts = {
      ALL: (studentsWithPlan || []).length,
      [PLAN_TYPES.FULL_ACCESS]: 0,
      [PLAN_TYPES.LIVE_ONLY]: 0,
      [PLAN_TYPES.RECORDED_ONLY]: 0,
      FREE: 0
    };
    (studentsWithPlan || []).forEach(s => {
      if (s.planType && counts[s.planType] !== undefined) {
        counts[s.planType] += 1;
      } else {
        counts[PLAN_TYPES.FULL_ACCESS] += 1;
      }
      if (s.isFree) {
        counts.FREE += 1;
      }
    });
    return counts;
  }, [studentsWithPlan]);

  // Compute full CRM analytics for animated KPIs and charts
  const crmAnalytics = useMemo(() => {
    const list = studentsWithPlan || [];
    const totalRevenue = list.reduce((sum, s) => sum + (Number(s.amountPaid) || 0), 0);
    const paidCount = list.filter(s => !s.isFree).length;
    const freeCount = list.length - paidCount;

    const studentsWithVideos = list.filter(s => (s.totalContents || 0) > 0);
    const avgProgressPct = studentsWithVideos.length > 0
      ? Math.round(studentsWithVideos.reduce((sum, s) => sum + s.progPct, 0) / studentsWithVideos.length)
      : 0;

    const completedCount = list.filter(s => s.isCompleted).length;
    const topPerformers = list
      .filter(s => s.isTopPerformer)
      .sort((a, b) => (
        (b.liveAttPct - a.liveAttPct) ||
        (b.assessmentObtainedMarks - a.assessmentObtainedMarks) ||
        (b.assessmentScorePct - a.assessmentScorePct) ||
        (b.progPct - a.progPct)
      ));
    const atRiskStudents = list.filter(s => s.crmHealth === 'AT_RISK');

    // Progress Distribution Tiers
    const progressTiers = [
      { label: 'Completed (100%)', value: list.filter(s => (s.totalContents || 0) > 0 && s.progPct >= 100).length, color: '#10b981', filterKey: 'COMPLETED' },
      { label: 'On Track (50-99%)', value: list.filter(s => (s.totalContents || 0) > 0 && s.progPct >= 50 && s.progPct < 100).length, color: '#5A70D3', filterKey: 'TOP' },
      { label: 'Started (1-49%)', value: list.filter(s => (s.totalContents || 0) > 0 && s.progPct > 0 && s.progPct < 50).length, color: '#0284c7', filterKey: 'ALL' },
      { label: 'Not Started (0%)', value: list.filter(s => (s.totalContents || 0) === 0 || s.progPct === 0).length, color: '#f59e0b', filterKey: 'AT_RISK' }
    ];

    // Attendance Distribution Tiers
    const liveEligible = list.filter(s => s.planType !== PLAN_TYPES.RECORDED_ONLY);
    const attendanceTiers = [
      { label: 'High Attendance (80%+)', value: liveEligible.filter(s => s.attPct >= 80).length, color: '#10b981', filterKey: 'TOP' },
      { label: 'Moderate (40-79%)', value: liveEligible.filter(s => s.attPct >= 40 && s.attPct < 80).length, color: '#f59e0b', filterKey: 'ALL' },
      { label: 'Low / At-Risk (<40%)', value: liveEligible.filter(s => s.attPct < 40).length, color: '#ef4444', filterKey: 'AT_RISK' }
    ];

    // Enrollment Trend grouped by enrollment date
    const dateGroups = {};
    [...list]
      .filter(s => s.enrolledAt)
      .sort((a, b) => new Date(a.enrolledAt) - new Date(b.enrolledAt))
      .forEach(s => {
        const d = new Date(s.enrolledAt);
        const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        if (!dateGroups[label]) dateGroups[label] = { label, count: 0, revenue: 0 };
        dateGroups[label].count += 1;
        dateGroups[label].revenue += (Number(s.amountPaid) || 0);
      });
    const enrollmentTrend = Object.values(dateGroups).slice(-8).map((g, idx) => ({
      label: g.label,
      value: g.count,
      revenue: g.revenue,
      color: idx % 2 === 0 ? '#5A70D3' : '#6366f1',
      tooltip: `${g.label}: ${g.count} student${g.count > 1 ? 's' : ''}`
    }));

    // Live session attendance bars
    const nowTime = new Date();
    const held = liveSessions.filter(s => s.status === 'completed' || (s.scheduledAt && new Date(s.scheduledAt) <= nowTime));
    const upcomingCount = liveSessions.filter(s => s.status !== 'completed' && s.status !== 'cancelled' && s.scheduledAt && new Date(s.scheduledAt) > nowTime).length;

    const sessionBars = held.slice(-7).map((ses, idx) => {
      const sheet = getSessionAttendanceSheet(ses, liveEligible, attendanceRecords);
      const rows = Array.isArray(sheet?.students) ? sheet.students : [];
      const presentCnt = sheet?.summary?.present ?? rows.filter(r => r.status === 'PRESENT').length;
      const denom = sheet?.summary?.total || liveEligible.length || 0;
      const rate = denom > 0 ? Math.round((presentCnt / denom) * 100) : 0;
      return {
        label: ses.title?.length > 12 ? `${ses.title.slice(0, 11)}…` : (ses.title || `Class ${idx + 1}`),
        value: rate,
        color: rate >= 75 ? '#10b981' : rate >= 45 ? '#5A70D3' : '#f59e0b',
        tooltip: `${ses.title || 'Live Session'}: ${presentCnt}/${denom} present (${rate}%)`
      };
    });

    return {
      totalRevenue,
      paidCount,
      freeCount,
      avgProgressPct,
      completedCount,
      topPerformers,
      atRiskStudents,
      progressTiers,
      attendanceTiers,
      liveEligibleCount: liveEligible.length,
      enrollmentTrend,
      sessionBars,
      upcomingCount
    };
  }, [studentsWithPlan, liveSessions, attendanceRecords]);

  // Filter students by selected purchase plan, CRM health, and search query
  const filteredStudents = useMemo(() => {
    const filtered = (studentsWithPlan || []).filter(s => {
      if (filterPlan !== 'ALL') {
        if (filterPlan === 'FREE') {
          if (!s.isFree) return false;
        } else if (s.planType !== filterPlan) {
          return false;
        }
      }
      if (filterHealth !== 'ALL') {
        if (filterHealth === 'AT_RISK' && s.crmHealth !== 'AT_RISK') return false;
        if (filterHealth === 'TOP' && !s.isTopPerformer) return false;
        if (filterHealth === 'COMPLETED' && !s.isCompleted) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const nameMatch = (s.studentName || '').toLowerCase().includes(q);
        const emailMatch = (s.studentEmail || '').toLowerCase().includes(q);
        if (!nameMatch && !emailMatch) return false;
      }
      return true;
    });

    if (filterHealth === 'TOP') {
      return [...filtered].sort((a, b) => (
        (b.liveAttPct - a.liveAttPct) ||
        (b.assessmentObtainedMarks - a.assessmentObtainedMarks) ||
        (b.assessmentScorePct - a.assessmentScorePct) ||
        (b.progPct - a.progPct)
      ));
    }
    return filtered;
  }, [studentsWithPlan, filterPlan, filterHealth, searchQuery]);

  const pageSize = 20;
  const paginatedStudents = useMemo(() => {
    const start = page * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [filteredStudents, page]);

  useEffect(() => {
    setPage(0);
  }, [filterPlan, filterHealth, searchQuery]);

  // Listen for real-time attendance changes (e.g. student clicked join or admin override)
  useEffect(() => {
    function handleAttendanceUpdate() {
      setAttendanceRecords(getStoredAttendanceRecords());
    }
    window.addEventListener('onetutor_attendance_updated', handleAttendanceUpdate);
    return () => {
      window.removeEventListener('onetutor_attendance_updated', handleAttendanceUpdate);
    };
  }, []);

  useEffect(() => {
    loadBatchData();
  }, [batchId]);

  async function loadBatchData() {
    setLoading(true);
    setAttendanceRecords(getStoredAttendanceRecords());
    try {
      const [batchData, studentPage] = await Promise.all([
        getAdminBatch(batchId),
        getBatchStudents(batchId, { page: 0, size: 200 }),
      ]);
      setBatch(batchData);
      setStudents(studentPage?.content || []);
      setTotalStudents(studentPage?.totalElements || 0);
      setFormCapacity(String(batchData.capacity));
      setFormStatus(batchData.status || 'active');
      setFormStartDate(batchData.startDate || '');
      setFormEndDate(batchData.endDate || '');

      // Fetch course metadata & assessments in parallel for CRM dashboard
      Promise.all([
        getCourse(batchData.courseId).catch(() => null),
        getAdminAssessments(batchData.courseId).catch(() => []),
      ]).then(([courseRes, assessmentsRes]) => {
        if (courseRes) setCourseInfo(courseRes);
        const assList = Array.isArray(assessmentsRes) ? assessmentsRes : (assessmentsRes?.content || []);
        setBatchAssessments(assList);
      }).catch(() => {});

      // Load batch live sessions for calculating attendance
      try {
        const sessionRes = await getAdminLiveSessions({ courseId: batchData.courseId, size: 100 });
        const allSes = sessionRes?.content || (Array.isArray(sessionRes) ? sessionRes : []);
        const filteredSes = allSes.filter(s => {
          if (s.batchId != null) return String(s.batchId) === String(batchId);
          if (s.batch?.id != null) return String(s.batch.id) === String(batchId);
          return true;
        });
        const targetSessions = filteredSes.length > 0 ? filteredSes : allSes;
        setLiveSessions(targetSessions);

        // Synchronize backend attendance for these sessions
        Promise.all(targetSessions.map(s => getSessionAttendance(s.id).catch(() => null))).then(sheets => {
          let updated = false;
          sheets.forEach((sheet, idx) => {
            if (sheet?.students && Array.isArray(sheet.students)) {
              sheet.students.forEach(st => {
                if ((st.attendanceStatus || st.status) === 'PRESENT') {
                  updated = true;
                  recordStudentAttendance(targetSessions[idx].id, {
                    id: st.studentId,
                    studentId: st.studentId,
                    email: st.studentEmail,
                    studentEmail: st.studentEmail,
                    name: st.studentName,
                    studentName: st.studentName
                  }, {
                    courseId: batchData.courseId,
                    batchId: batchData.id,
                    sessionTitle: targetSessions[idx].title,
                    attendedAt: st.attendedAt || st.joinTime
                  });
                }
              });
            }
          });
          if (updated) {
            setAttendanceRecords(getStoredAttendanceRecords());
          }
        }).catch(() => {});
      } catch (e) {
        console.debug('Failed to load batch live sessions', e);
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load batch details');
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdateSubmit(e) {
    e.preventDefault();
    const cap = parseInt(formCapacity, 10);
    if (isNaN(cap) || cap <= 0) {
      setFormError('Capacity must be at least 1');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      await updateBatch(batch.id, {
        name: batch.name,
        code: batch.code,
        capacity: cap,
        status: formStatus,
        startDate: formStartDate || null,
        endDate: formEndDate || null,
      });
      toast.success('Batch capacity updated successfully!');
      setShowEditModal(false);
      loadBatchData();
    } catch (err) {
      setFormError(err.response?.data?.error?.message || err.response?.data?.message || 'Failed to update capacity');
    } finally {
      setSaving(false);
    }
  }

  async function handleViewStudent(student) {
    setViewStudent(student);
    setDetailLoading(true);
    setStudentDetail(null);
    setStudentModalTab('overview');
    try {
      const [detail, assessments, sections] = await Promise.all([
        getStudentDetail(student.studentId).catch(err => {
          console.debug('Failed to load student detail', err);
          return null;
        }),
        batch?.courseId ? getAdminAssessments(batch.courseId).catch(() => []) : Promise.resolve([]),
        batch?.courseId ? listSections(batch.courseId).catch(() => []) : Promise.resolve([])
      ]);
      setStudentDetail(detail);
      setCourseAssessmentsList(Array.isArray(assessments) ? assessments : []);
      setCourseSectionsList(Array.isArray(sections) ? sections : []);
    } catch (err) {
      console.error('Failed to load student detail info', err);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleRemoveStudent(student) {
    if (isReadOnly) return;
    const confirmed = await confirmDialog({
      title: 'Remove Student from Batch?',
      description: `Are you sure you want to remove ${student.studentName} from this batch (${batch.name})? This will immediately free up 1 seat in the batch.`,
      confirmText: 'Remove Student',
      cancelText: 'Cancel',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      await removeBatchStudent(batch.id, student.enrollmentId);
      toast.success(`${student.studentName} was removed from ${batch.name}. 1 seat has been freed up!`);
      if (viewStudent && viewStudent.enrollmentId === student.enrollmentId) {
        setViewStudent(null);
        setStudentDetail(null);
      }
      loadBatchData();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error?.message || err.response?.data?.message || 'Failed to remove student');
    }
  }

  async function handleOpenChangeBatch(student) {
    setBatchChangeStudent(student);
    setSelectedTargetBatchId('');
    setBatchChangeError('');
    setLoadingBatches(true);
    try {
      const batches = await getCourseBatches(batch.courseId);
      const filtered = (batches || []).filter(b => b.id !== batch.id);
      setOtherBatches(filtered);
      if (filtered.length > 0) {
        const firstAvailable = filtered.find(b => !b.isFull && b.availableSeats > 0);
        if (firstAvailable) {
          setSelectedTargetBatchId(String(firstAvailable.id));
        } else {
          setSelectedTargetBatchId(String(filtered[0].id));
        }
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load other batches for this course');
    } finally {
      setLoadingBatches(false);
    }
  }

  async function handleSubmitBatchChange(e) {
    e.preventDefault();
    if (isReadOnly) return;
    if (!selectedTargetBatchId) {
      setBatchChangeError('Please select a target batch');
      return;
    }

    setSubmittingBatchChange(true);
    setBatchChangeError('');
    try {
      await changeBatchStudent(batch.id, batchChangeStudent.enrollmentId, parseInt(selectedTargetBatchId, 10));
      const target = otherBatches.find(b => String(b.id) === String(selectedTargetBatchId));
      toast.success(`${batchChangeStudent.studentName} transferred to ${target ? target.name : 'new batch'}! 1 seat freed in ${batch.name}.`);
      setBatchChangeStudent(null);
      if (viewStudent && viewStudent.enrollmentId === batchChangeStudent.enrollmentId) {
        setViewStudent(null);
        setStudentDetail(null);
      }
      loadBatchData();
    } catch (err) {
      console.error(err);
      setBatchChangeError(err.response?.data?.error?.message || err.response?.data?.message || 'Failed to transfer student to new batch');
    } finally {
      setSubmittingBatchChange(false);
    }
  }

  if (loading && !batch) {
    return (
      <div className="page" style={{ textAlign: 'center', padding: '60px' }}>
        Loading batch details…
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="page" style={{ textAlign: 'center', padding: '60px' }}>
        <h2>Batch not found</h2>
        <Link to="/admin/batches" className="btn btn-secondary">Back to Batches</Link>
      </div>
    );
  }

  const pct = Math.min(100, Math.round((batch.enrolledCount / batch.capacity) * 100));
  const isFull = batch.isFull || batch.enrolledCount >= batch.capacity;
  const currencySymbol = courseInfo?.currency === 'USD' ? '$' : '₹';

  // Export filtered students CSV
  const handleExportStudentsCsv = () => {
    const rows = [
      ['Name', 'Email', 'Enrolled Date', 'Plan', 'Amount Paid', 'Attendance %', 'Course Progress %', 'Health Status']
    ];
    filteredStudents.forEach(s => {
      rows.push([
        `"${(s.studentName || '').replace(/"/g, '""')}"`,
        `"${(s.studentEmail || '').replace(/"/g, '""')}"`,
        s.enrolledAt ? new Date(s.enrolledAt).toLocaleDateString() : '',
        `"${s.resolvedPlan?.shortName || s.resolvedPlan?.name || 'Full Access'}"`,
        s.isFree ? 'Free' : String(s.amountPaid || 0),
        `${s.attPct}%`,
        `${s.progPct}%`,
        s.crmHealth
      ]);
    });
    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${batch.code || 'batch'}-students-crm.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredStudents.length} student records`);
  };

  // Batch overall live attendance calculations (computed among students with live access)
  const nowTime = new Date();
  const heldSessions = liveSessions.filter(s => s.status === 'completed' || (s.scheduledAt && new Date(s.scheduledAt) <= nowTime));
  const totalHeldSessionsCount = heldSessions.length;

  const liveEligibleStudents = studentsWithPlan.filter(s => s.planType !== PLAN_TYPES.RECORDED_ONLY);
  let totalStudentAttendances = 0;
  let totalStudentPossibleHeldAttendances = totalHeldSessionsCount * (liveEligibleStudents.length || 1);
  liveEligibleStudents.forEach(st => {
    const stAtt = computeStudentAttendance(st, liveSessions, attendanceRecords);
    totalStudentAttendances += stAtt.attendedCount;
  });
  const overallBatchAttendancePct = totalHeldSessionsCount > 0
    ? Math.round((totalStudentAttendances / Math.max(1, totalStudentPossibleHeldAttendances)) * 100)
    : 100;

  return (
    <div className="page">
      <style>{`
        @keyframes crmFadeUp {
          0% { opacity: 0; transform: translateY(14px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes crmDonutSpinIn {
          0% { transform: rotate(-180deg) scale(0.86); opacity: 0; }
          100% { transform: rotate(-90deg) scale(1); opacity: 1; }
        }
        .crm-kpi-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
          gap: 16px;
          margin-bottom: 24px;
        }
        .crm-kpi-card {
          background: var(--bg-card, #ffffff);
          border: 1px solid var(--border-default, #e2e8f0);
          border-radius: 14px;
          padding: 18px 20px;
          display: flex;
          align-items: center;
          gap: 14px;
          box-shadow: 0 2px 8px rgba(15, 23, 42, 0.03);
          animation: crmFadeUp 0.42s cubic-bezier(0.16, 1, 0.3, 1) both;
          transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.25s ease, border-color 0.25s ease;
          position: relative;
          overflow: hidden;
        }
        .crm-kpi-card::before {
          content: '';
          position: absolute;
          top: 0; left: 0; right: 0;
          height: 3px;
          background: transparent;
          transition: background 0.25s ease;
        }
        .crm-kpi-card:hover {
          transform: translateY(-4px);
          box-shadow: 0 12px 24px -6px rgba(90, 112, 211, 0.16);
          border-color: rgba(90, 112, 211, 0.38);
        }
        .crm-kpi-card:hover::before {
          background: linear-gradient(90deg, #5A70D3, #10b981);
        }
        .crm-kpi-icon {
          width: 46px;
          height: 46px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.2rem;
          flex-shrink: 0;
          transition: transform 0.25s ease;
        }
        .crm-kpi-card:hover .crm-kpi-icon {
          transform: scale(1.1) rotate(4deg);
        }
        .crm-analytics-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
          gap: 20px;
          margin-bottom: 24px;
        }
        .crm-analytics-card {
          background: var(--bg-card, #ffffff);
          border: 1px solid var(--border-default, #e2e8f0);
          border-radius: 16px;
          padding: 22px;
          box-shadow: 0 2px 10px rgba(15, 23, 42, 0.03);
          animation: crmFadeUp 0.5s cubic-bezier(0.16, 1, 0.3, 1) both;
          transition: box-shadow 0.25s ease, border-color 0.25s ease;
        }
        .crm-analytics-card:hover {
          box-shadow: 0 12px 26px -6px rgba(15, 23, 42, 0.08);
          border-color: var(--border-strong, #cbd5e1);
        }
        .crm-chart-tab {
          padding: 5px 12px;
          font-size: 0.78rem;
          font-weight: 700;
          border-radius: 9999px;
          border: 1px solid var(--border-default, #e2e8f0);
          background: var(--bg-surface, #f8fafc);
          color: var(--text-secondary, #475569);
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .crm-chart-tab.active {
          background: #5A70D3;
          color: #ffffff;
          border-color: #5A70D3;
          box-shadow: 0 2px 8px rgba(90, 112, 211, 0.3);
        }
      `}</style>

      {/* Breadcrumb & Navigation */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
        <Link to="/admin/batches" style={{ color: 'inherit', textDecoration: 'none' }}>Batches</Link>
        <span>/</span>
        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{batch.name}</span>
      </div>

      {/* CRM Header */}
      <div className="page-header" style={{ marginBottom: '22px' }}>
        <div className="page-title-wrap">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 className="page-title" style={{ margin: 0 }}>{batch.name}</h1>
            <span className={`status-badge ${batch.status}`}>{batch.status}</span>
            {courseInfo?.courseType && (
              <span style={{
                fontSize: '0.75rem',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '9999px',
                background: courseInfo.courseType === 'video' ? '#ecfdf5' : '#f0f9ff',
                color: courseInfo.courseType === 'video' ? '#059669' : '#0284c7',
                border: `1px solid ${courseInfo.courseType === 'video' ? '#a7f3d0' : '#bae6fd'}`
              }}>
                <i className={`fa-solid ${courseInfo.courseType === 'video' ? 'fa-circle-play' : 'fa-tower-broadcast'}`} style={{ marginRight: '5px' }}></i>
                {courseInfo.courseType === 'video' ? 'Video Course' : 'Live Course'}
              </span>
            )}
          </div>
          <p className="page-subtitle" style={{ margin: '6px 0 0', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span>Course: <strong>{batch.courseName}</strong></span>
            <span>•</span>
            <span>Code: <code style={{ color: 'var(--primary)', fontWeight: 700 }}>{batch.code}</code></span>
            <span>•</span>
            <span>
              Tutor: <strong style={{ color: batch.trainerName ? '#15803d' : 'var(--text-muted)' }}>
                {batch.trainerName || 'Unassigned'}
              </strong>
            </span>
            <span>•</span>
            <span>
              Schedule: <strong>{batch.startDate ? new Date(batch.startDate).toLocaleDateString() : 'Immediate'}</strong>
              {batch.endDate ? ` → ${new Date(batch.endDate).toLocaleDateString()}` : ''}
            </span>
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            className="btn btn-secondary"
            onClick={() => setShowBatchAttendanceModal(true)}
            title="View full batch attendance sheet across all sessions"
          >
            <i className="fa-solid fa-clipboard-user" style={{ marginRight: '6px', color: '#10b981' }}></i> Batch Attendance Sheet
          </button>
          <button
            className="btn btn-secondary"
            onClick={handleExportStudentsCsv}
            title="Export batch student details as CSV"
          >
            <i className="fa-solid fa-file-csv" style={{ marginRight: '6px', color: '#5A70D3' }}></i> Export CSV
          </button>
          {!isReadOnly && (
            <button className="btn btn-secondary" onClick={() => setShowEditModal(true)}>
              <i className="fa-solid fa-pen-to-square" style={{ marginRight: '6px' }}></i> Edit Capacity
            </button>
          )}
          <Link to={`/admin/batches?courseId=${batch.courseId}`} className="btn btn-ghost">
            All Course Batches
          </Link>
        </div>
      </div>

      {/* CRM Animated KPI Cards Grid */}
      <div className="crm-kpi-grid">
        <div className="crm-kpi-card" style={{ animationDelay: '0ms' }}>
          <div className="crm-kpi-icon" style={{ background: 'rgba(90, 112, 211, 0.12)', color: '#5A70D3' }}>
            <i className="fa-solid fa-users"></i>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Seats Occupied</div>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: 'var(--text-primary)', lineHeight: 1.15, marginTop: '2px' }}>
              <AnimatedNumber value={batch.enrolledCount} /> <span style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-muted)' }}>/ {batch.capacity}</span>
            </div>
            <div style={{ fontSize: '0.76rem', color: isFull ? '#ef4444' : '#10b981', fontWeight: 700, marginTop: '3px' }}>
              {pct}% full • {batch.availableSeats} seats left
            </div>
          </div>
        </div>

        <div className="crm-kpi-card" style={{ animationDelay: '60ms' }}>
          <div className="crm-kpi-icon" style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#10b981' }}>
            <i className="fa-solid fa-indian-rupee-sign"></i>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Batch Revenue</div>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#059669', lineHeight: 1.15, marginTop: '2px' }}>
              <AnimatedNumber value={crmAnalytics.totalRevenue} prefix={currencySymbol} />
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600, marginTop: '3px' }}>
              {crmAnalytics.paidCount} paid • {crmAnalytics.freeCount} free students
            </div>
          </div>
        </div>

        <div className="crm-kpi-card" style={{ animationDelay: '120ms' }}>
          <div className="crm-kpi-icon" style={{ background: 'rgba(99, 102, 241, 0.12)', color: '#6366f1' }}>
            <i className="fa-solid fa-chart-line"></i>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Avg Progress</div>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#6366f1', lineHeight: 1.15, marginTop: '2px' }}>
              <AnimatedNumber value={crmAnalytics.avgProgressPct} suffix="%" />
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600, marginTop: '3px' }}>
              {crmAnalytics.completedCount} completed 100%
            </div>
          </div>
        </div>

        <div className="crm-kpi-card" style={{ animationDelay: '180ms' }}>
          <div className="crm-kpi-icon" style={{ background: 'rgba(2, 132, 199, 0.12)', color: '#0284c7' }}>
            <i className="fa-solid fa-clipboard-user"></i>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Live Attendance</div>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: totalHeldSessionsCount > 0 && overallBatchAttendancePct < 50 ? '#ef4444' : '#0284c7', lineHeight: 1.15, marginTop: '2px' }}>
              <AnimatedNumber value={totalHeldSessionsCount > 0 ? overallBatchAttendancePct : 100} suffix="%" />
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600, marginTop: '3px' }}>
              {totalHeldSessionsCount} held • {crmAnalytics.upcomingCount} upcoming
            </div>
          </div>
        </div>

        <div
          className="crm-kpi-card"
          style={{ animationDelay: '240ms', cursor: 'pointer' }}
          onClick={() => setFilterHealth(prev => prev === 'AT_RISK' ? 'ALL' : 'AT_RISK')}
          title="Click to filter Needs Attention students"
        >
          <div className="crm-kpi-icon" style={{
            background: crmAnalytics.atRiskStudents.length > 0 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)',
            color: crmAnalytics.atRiskStudents.length > 0 ? '#ef4444' : '#10b981'
          }}>
            <i className={`fa-solid ${crmAnalytics.atRiskStudents.length > 0 ? 'fa-triangle-exclamation' : 'fa-heart-pulse'}`}></i>
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Needs Attention</div>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: crmAnalytics.atRiskStudents.length > 0 ? '#ef4444' : '#10b981', lineHeight: 1.15, marginTop: '2px' }}>
              <AnimatedNumber value={crmAnalytics.atRiskStudents.length} />
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600, marginTop: '3px' }}>
              {crmAnalytics.topPerformers.length} top • {batchAssessments.length} quizzes
            </div>
          </div>
        </div>
      </div>

      {/* CRM Interactive Animated Charts Section */}
      <div className="crm-analytics-grid">
        {/* Left Analytics Card: Donut Distribution */}
        <div className="crm-analytics-card" style={{ animationDelay: '180ms' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <i className="fa-solid fa-chart-pie" style={{ color: '#5A70D3' }}></i>
                <span>Student Segmentation Analytics</span>
              </h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
                Click any segment to filter the student directory below
              </p>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`crm-chart-tab ${distributionTab === 'plans' ? 'active' : ''}`}
                onClick={() => setDistributionTab('plans')}
              >
                Plans
              </button>
              <button
                type="button"
                className={`crm-chart-tab ${distributionTab === 'progress' ? 'active' : ''}`}
                onClick={() => setDistributionTab('progress')}
              >
                Progress
              </button>
              <button
                type="button"
                className={`crm-chart-tab ${distributionTab === 'attendance' ? 'active' : ''}`}
                onClick={() => setDistributionTab('attendance')}
              >
                Attendance
              </button>
            </div>
          </div>

          {distributionTab === 'plans' && (
            <AnimatedDonutChart
              total={studentsWithPlan.length}
              centerValue={studentsWithPlan.length}
              centerLabel="Students"
              onSliceClick={(key) => { if (key) setFilterPlan(key); }}
              data={[
                { label: 'Live + Recordings', value: planCounts[PLAN_TYPES.FULL_ACCESS], color: '#5A70D3', filterKey: PLAN_TYPES.FULL_ACCESS },
                { label: 'Live Only', value: planCounts[PLAN_TYPES.LIVE_ONLY], color: '#0284c7', filterKey: PLAN_TYPES.LIVE_ONLY },
                { label: 'Recordings Only', value: planCounts[PLAN_TYPES.RECORDED_ONLY], color: '#10b981', filterKey: PLAN_TYPES.RECORDED_ONLY },
                { label: 'Free Access', value: planCounts.FREE, color: '#94a3b8', filterKey: 'FREE' }
              ]}
            />
          )}

          {distributionTab === 'progress' && (
            <AnimatedDonutChart
              total={studentsWithPlan.length}
              centerValue={`${crmAnalytics.avgProgressPct}%`}
              centerLabel="Avg Progress"
              onSliceClick={(key) => { if (key) setFilterHealth(key); }}
              data={crmAnalytics.progressTiers}
            />
          )}

          {distributionTab === 'attendance' && (
            <AnimatedDonutChart
              total={crmAnalytics.liveEligibleCount}
              centerValue={`${totalHeldSessionsCount > 0 ? overallBatchAttendancePct : 100}%`}
              centerLabel="Attendance"
              onSliceClick={(key) => { if (key) setFilterHealth(key); }}
              data={crmAnalytics.attendanceTiers}
            />
          )}
        </div>

        {/* Right Analytics Card: Animated Velocity & Activity Charts */}
        <div className="crm-analytics-card" style={{ animationDelay: '260ms' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <i className="fa-solid fa-chart-column" style={{ color: '#10b981' }}></i>
                <span>Batch Velocity &amp; Health Pulse</span>
              </h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
                Enrollment growth, session attendance &amp; student risk tracker
              </p>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`crm-chart-tab ${velocityTab === 'enrollments' ? 'active' : ''}`}
                onClick={() => setVelocityTab('enrollments')}
              >
                Enrollments
              </button>
              <button
                type="button"
                className={`crm-chart-tab ${velocityTab === 'sessions' ? 'active' : ''}`}
                onClick={() => setVelocityTab('sessions')}
              >
                Class Attendance
              </button>
              <button
                type="button"
                className={`crm-chart-tab ${velocityTab === 'pulse' ? 'active' : ''}`}
                onClick={() => setVelocityTab('pulse')}
              >
                CRM Pulse
              </button>
            </div>
          </div>

          {velocityTab === 'enrollments' && (
            <AnimatedAreaTrendChart
              data={crmAnalytics.enrollmentTrend}
              color="#5A70D3"
              emptyMessage="Enroll students into this batch to track enrollment velocity"
            />
          )}

          {velocityTab === 'sessions' && (
            <AnimatedBarChart
              data={crmAnalytics.sessionBars}
              maxValue={100}
              valueSuffix="%"
              emptyMessage="No held live sessions yet for this batch"
            />
          )}

          {velocityTab === 'pulse' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              {/* Top Performers */}
              <div style={{ background: 'rgba(16, 185, 129, 0.06)', border: '1px solid rgba(16, 185, 129, 0.2)', borderRadius: '12px', padding: '12px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#059669', marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <i className="fa-solid fa-trophy"></i>
                  <span>Top Performers ({crmAnalytics.topPerformers.length})</span>
                </div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
                  Ranked by Attendance % then Assessment Marks
                </div>
                {crmAnalytics.topPerformers.length === 0 ? (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>No standout students yet</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {crmAnalytics.topPerformers.slice(0, 4).map(st => (
                      <button
                        key={st.enrollmentId}
                        type="button"
                        onClick={() => handleViewStudent(st)}
                        style={{
                          border: 'none', background: '#ffffff', borderRadius: '8px', padding: '7px 10px',
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
                          cursor: 'pointer', textAlign: 'left', boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                        }}
                      >
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.studentName}</span>
                        <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#059669', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          {st.hasHeldSessions ? `${st.liveAttPct}% Att` : ''}
                          {st.hasHeldSessions && st.assessmentsAttempted > 0 ? ' • ' : ''}
                          {st.assessmentsAttempted > 0 ? `${st.assessmentObtainedMarks}/${st.assessmentTotalMarks} (${st.assessmentScorePct}%)` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Needs Attention */}
              <div style={{ background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '12px', padding: '12px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#dc2626', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <i className="fa-solid fa-bell"></i>
                  <span>Needs Attention ({crmAnalytics.atRiskStudents.length})</span>
                </div>
                {crmAnalytics.atRiskStudents.length === 0 ? (
                  <div style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 600 }}>All students on track!</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {crmAnalytics.atRiskStudents.slice(0, 4).map(st => (
                      <button
                        key={st.enrollmentId}
                        type="button"
                        onClick={() => handleViewStudent(st)}
                        style={{
                          border: 'none', background: '#ffffff', borderRadius: '8px', padding: '7px 10px',
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                          cursor: 'pointer', textAlign: 'left', boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                        }}
                      >
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.studentName}</span>
                        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#ef4444', flexShrink: 0 }}>
                          {st.att.totalHeld > 0 ? `${st.attPct}% att` : `${st.progPct}%`}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Capacity Progress Bar */}
      <div style={{ background: 'var(--bg-surface)', padding: '16px 20px', borderRadius: '14px', border: '1px solid var(--border-default)', marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Batch Seat Utilization</span>
          <span style={{ fontWeight: 800, fontSize: '0.9rem', color: isFull ? '#ef4444' : pct > 80 ? '#f59e0b' : '#10b981' }}>
            {batch.enrolledCount} / {batch.capacity} Students ({pct}%)
          </span>
        </div>
        <div style={{ height: '10px', width: '100%', background: 'var(--border-default)', borderRadius: '5px', overflow: 'hidden' }}>
          <div
            style={{
              height: '100%',
              width: `${pct}%`,
              background: isFull ? '#ef4444' : pct > 80 ? '#f59e0b' : 'linear-gradient(90deg, #5A70D3, #10b981)',
              transition: 'width 0.6s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          />
        </div>
      </div>

      {/* Students List */}
      <div className="table-card">
        {/* Table Toolbar Header with Title & Student Search */}
        <div className="table-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px', paddingBottom: '14px' }}>
          <div>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <i className="fa-solid fa-users" style={{ color: '#5A70D3' }}></i>
              <span>Enrolled Students</span>
              <span style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                background: 'rgba(90, 112, 211, 0.1)',
                color: '#5A70D3',
                padding: '2px 8px',
                borderRadius: '9999px'
              }}>
                {filteredStudents.length} {filteredStudents.length !== students.length ? `of ${totalStudents}` : `total`}
              </span>
            </h2>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Divide and manage students based on their purchased selling plan and attendance eligibility.
            </p>
          </div>

          {/* Quick Search Input */}
          <div style={{ position: 'relative', minWidth: '260px' }}>
            <i className="fa-solid fa-magnifying-glass" style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: '#94a3b8',
              fontSize: '0.85rem'
            }}></i>
            <input
              type="text"
              className="form-control"
              placeholder="Search student by name or email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                paddingLeft: '34px',
                paddingRight: searchQuery ? '32px' : '12px',
                height: '38px',
                fontSize: '0.85rem',
                borderRadius: '10px'
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  padding: 0,
                  fontSize: '0.85rem'
                }}
                title="Clear search"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            )}
          </div>
        </div>

        {/* Purchase Plan Division Filter Tabs / Pills */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '12px 18px',
          background: 'var(--bg-surface-secondary, #f8fafc)',
          borderTop: '1px solid var(--border-default)',
          borderBottom: '1px solid var(--border-default)',
          flexWrap: 'wrap'
        }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginRight: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <i className="fa-solid fa-filter" style={{ color: '#5A70D3' }}></i> Filter by Plan:
          </span>

          {/* 1. All Purchases */}
          <button
            type="button"
            onClick={() => setFilterPlan('ALL')}
            style={{
              padding: '6px 14px',
              borderRadius: '9999px',
              fontSize: '0.8rem',
              fontWeight: 800,
              cursor: 'pointer',
              border: filterPlan === 'ALL' ? '1.5px solid #5A70D3' : '1px solid var(--border-default)',
              background: filterPlan === 'ALL' ? '#5A70D3' : 'var(--bg-surface, #ffffff)',
              color: filterPlan === 'ALL' ? '#ffffff' : 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease',
              boxShadow: filterPlan === 'ALL' ? '0 2px 8px rgba(90, 112, 211, 0.3)' : 'none'
            }}
          >
            <i className="fa-solid fa-layer-group"></i>
            <span>All Purchases</span>
            <span style={{
              fontSize: '0.72rem',
              padding: '1px 6px',
              borderRadius: '9999px',
              background: filterPlan === 'ALL' ? 'rgba(255, 255, 255, 0.25)' : 'rgba(0, 0, 0, 0.06)',
              color: filterPlan === 'ALL' ? '#ffffff' : 'var(--text-muted)',
              fontWeight: 700
            }}>
              {planCounts.ALL}
            </span>
          </button>

          {/* 2. Live + Recordings (FULL_ACCESS) */}
          <button
            type="button"
            onClick={() => setFilterPlan(PLAN_TYPES.FULL_ACCESS)}
            style={{
              padding: '6px 14px',
              borderRadius: '9999px',
              fontSize: '0.8rem',
              fontWeight: 800,
              cursor: 'pointer',
              border: filterPlan === PLAN_TYPES.FULL_ACCESS ? '1.5px solid #5A70D3' : '1px solid var(--border-default)',
              background: filterPlan === PLAN_TYPES.FULL_ACCESS ? 'rgba(90, 112, 211, 0.12)' : 'var(--bg-surface, #ffffff)',
              color: filterPlan === PLAN_TYPES.FULL_ACCESS ? '#5A70D3' : 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease',
              boxShadow: filterPlan === PLAN_TYPES.FULL_ACCESS ? '0 2px 8px rgba(90, 112, 211, 0.2)' : 'none'
            }}
          >
            <i className="fa-solid fa-crown" style={{ color: '#5A70D3' }}></i>
            <span>Live + Recordings</span>
            <span style={{
              fontSize: '0.72rem',
              padding: '1px 6px',
              borderRadius: '9999px',
              background: filterPlan === PLAN_TYPES.FULL_ACCESS ? '#5A70D3' : 'rgba(0, 0, 0, 0.06)',
              color: filterPlan === PLAN_TYPES.FULL_ACCESS ? '#ffffff' : 'var(--text-muted)',
              fontWeight: 700
            }}>
              {planCounts[PLAN_TYPES.FULL_ACCESS]}
            </span>
          </button>

          {/* 3. Live Sessions Only (LIVE_ONLY) */}
          <button
            type="button"
            onClick={() => setFilterPlan(PLAN_TYPES.LIVE_ONLY)}
            style={{
              padding: '6px 14px',
              borderRadius: '9999px',
              fontSize: '0.8rem',
              fontWeight: 800,
              cursor: 'pointer',
              border: filterPlan === PLAN_TYPES.LIVE_ONLY ? '1.5px solid #0284c7' : '1px solid var(--border-default)',
              background: filterPlan === PLAN_TYPES.LIVE_ONLY ? 'rgba(2, 132, 199, 0.12)' : 'var(--bg-surface, #ffffff)',
              color: filterPlan === PLAN_TYPES.LIVE_ONLY ? '#0284c7' : 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease',
              boxShadow: filterPlan === PLAN_TYPES.LIVE_ONLY ? '0 2px 8px rgba(2, 132, 199, 0.2)' : 'none'
            }}
          >
            <i className="fa-solid fa-tower-broadcast" style={{ color: '#0284c7' }}></i>
            <span>Live Sessions Only</span>
            <span style={{
              fontSize: '0.72rem',
              padding: '1px 6px',
              borderRadius: '9999px',
              background: filterPlan === PLAN_TYPES.LIVE_ONLY ? '#0284c7' : 'rgba(0, 0, 0, 0.06)',
              color: filterPlan === PLAN_TYPES.LIVE_ONLY ? '#ffffff' : 'var(--text-muted)',
              fontWeight: 700
            }}>
              {planCounts[PLAN_TYPES.LIVE_ONLY]}
            </span>
          </button>

          {/* 4. Recordings Only (RECORDED_ONLY) */}
          <button
            type="button"
            onClick={() => setFilterPlan(PLAN_TYPES.RECORDED_ONLY)}
            style={{
              padding: '6px 14px',
              borderRadius: '9999px',
              fontSize: '0.8rem',
              fontWeight: 800,
              cursor: 'pointer',
              border: filterPlan === PLAN_TYPES.RECORDED_ONLY ? '1.5px solid #059669' : '1px solid var(--border-default)',
              background: filterPlan === PLAN_TYPES.RECORDED_ONLY ? 'rgba(5, 150, 105, 0.12)' : 'var(--bg-surface, #ffffff)',
              color: filterPlan === PLAN_TYPES.RECORDED_ONLY ? '#059669' : 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease',
              boxShadow: filterPlan === PLAN_TYPES.RECORDED_ONLY ? '0 2px 8px rgba(5, 150, 105, 0.2)' : 'none'
            }}
          >
            <i className="fa-solid fa-film" style={{ color: '#059669' }}></i>
            <span>Recordings Only</span>
            <span style={{
              fontSize: '0.72rem',
              padding: '1px 6px',
              borderRadius: '9999px',
              background: filterPlan === PLAN_TYPES.RECORDED_ONLY ? '#059669' : 'rgba(0, 0, 0, 0.06)',
              color: filterPlan === PLAN_TYPES.RECORDED_ONLY ? '#ffffff' : 'var(--text-muted)',
              fontWeight: 700
            }}>
              {planCounts[PLAN_TYPES.RECORDED_ONLY]}
            </span>
          </button>

          {/* 5. Free Access (if applicable) */}
          {planCounts.FREE > 0 && (
            <button
              type="button"
              onClick={() => setFilterPlan('FREE')}
              style={{
                padding: '6px 14px',
                borderRadius: '9999px',
                fontSize: '0.8rem',
                fontWeight: 800,
                cursor: 'pointer',
                border: filterPlan === 'FREE' ? '1.5px solid #64748b' : '1px solid var(--border-default)',
                background: filterPlan === 'FREE' ? 'rgba(100, 116, 139, 0.12)' : 'var(--bg-surface, #ffffff)',
                color: filterPlan === 'FREE' ? '#475569' : 'var(--text-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
            >
              <i className="fa-solid fa-gift" style={{ color: '#64748b' }}></i>
              <span>Free Access</span>
              <span style={{
                fontSize: '0.72rem',
                padding: '1px 6px',
                borderRadius: '9999px',
                background: filterPlan === 'FREE' ? '#64748b' : 'rgba(0, 0, 0, 0.06)',
                color: filterPlan === 'FREE' ? '#ffffff' : 'var(--text-muted)',
                fontWeight: 700
              }}>
                {planCounts.FREE}
              </span>
            </button>
          )}

          {/* Reset filter button if filtered */}
          {(filterPlan !== 'ALL' || filterHealth !== 'ALL' || searchQuery) && (
            <button
              type="button"
              onClick={() => { setFilterPlan('ALL'); setFilterHealth('ALL'); setSearchQuery(''); }}
              style={{
                marginLeft: 'auto',
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: 'transparent',
                color: '#ef4444',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <i className="fa-solid fa-rotate-left"></i> Reset Filters
            </button>
          )}
        </div>

        {/* CRM Health Status Filter Row */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 18px',
          background: '#ffffff',
          borderBottom: '1px solid var(--border-default)',
          flexWrap: 'wrap'
        }}>
          <span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginRight: '4px', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <i className="fa-solid fa-heart-pulse" style={{ color: '#10b981' }}></i> CRM Health:
          </span>
          {[
            { key: 'ALL', label: 'All Students', count: studentsWithPlan.length, color: '#475569' },
            { key: 'TOP', label: 'Top Performers', count: crmAnalytics.topPerformers.length, color: '#5A70D3' },
            { key: 'COMPLETED', label: 'Completed 100%', count: crmAnalytics.completedCount, color: '#10b981' },
            { key: 'AT_RISK', label: 'Needs Attention', count: crmAnalytics.atRiskStudents.length, color: '#ef4444' }
          ].map(item => {
            const active = filterHealth === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilterHealth(item.key)}
                style={{
                  padding: '4px 12px',
                  borderRadius: '9999px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: active ? `1.5px solid ${item.color}` : '1px solid var(--border-default)',
                  background: active ? `${item.color}16` : 'var(--bg-surface, #f8fafc)',
                  color: active ? item.color : 'var(--text-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                <span>{item.label}</span>
                <span style={{
                  fontSize: '0.7rem',
                  padding: '0 6px',
                  borderRadius: '9999px',
                  background: active ? item.color : 'rgba(0,0,0,0.06)',
                  color: active ? '#ffffff' : 'var(--text-muted)'
                }}>
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="table-responsive">
          <style>{`
            .student-batch-table-row:hover td {
              background-color: var(--bg-surface-hover, rgba(99, 102, 241, 0.05)) !important;
            }
          `}</style>
          <table className="modern-table">
            <thead>
              <tr>
                <th style={{ width: '60px', textAlign: 'center' }}>S.No</th>
                <th>Student Name</th>
                <th>Email</th>
                <th>Enrolled Date</th>
                <th style={{ minWidth: '170px' }}>Purchased Plan</th>
                <th style={{ minWidth: '130px' }}>CRM Health</th>
                <th style={{ minWidth: '180px' }}>Attendance</th>
                <th style={{ minWidth: '150px' }}>Assessment Marks</th>
                <th style={{ minWidth: '160px' }}>Course Progress</th>
                <th style={{ textAlign: 'right', minWidth: '170px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedStudents.length === 0 ? (
                <tr>
                  <td colSpan="10" className="table-empty" style={{ padding: '36px 16px', textAlign: 'center' }}>
                    <div style={{ color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                      <i className="fa-solid fa-filter-circle-xmark" style={{ fontSize: '2rem', color: '#cbd5e1' }}></i>
                      <span>
                        {students.length === 0
                          ? 'No students currently enrolled in this batch.'
                          : 'No students found matching the selected filters or search query.'}
                      </span>
                      {(filterPlan !== 'ALL' || filterHealth !== 'ALL' || searchQuery) && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => { setFilterPlan('ALL'); setFilterHealth('ALL'); setSearchQuery(''); }}
                          style={{ marginTop: '4px' }}
                        >
                          Clear Filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedStudents.map((s, idx) => (
                  <tr
                    key={s.enrollmentId}
                    onClick={() => handleViewStudent(s)}
                    style={{ cursor: 'pointer', transition: 'background-color 0.15s ease' }}
                    className="student-batch-table-row"
                    title="Click to view student details, curriculum progress, attendance & assessment marks"
                  >
                    <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>
                      {page * 20 + idx + 1}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '34px',
                            height: '34px',
                            borderRadius: '50%',
                            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '0.85rem',
                            overflow: 'hidden',
                            flexShrink: 0
                          }}
                        >
                          {s.profileImage ? (
                            <img src={s.profileImage} alt={s.studentName} referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            s.studentName ? s.studentName.charAt(0).toUpperCase() : 'S'
                          )}
                        </div>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{s.studentName}</div>
                      </div>
                    </td>
                    <td>
                      <span style={{ color: 'var(--text-secondary)' }}>{s.studentEmail}</span>
                    </td>
                    <td>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        {s.enrolledAt ? new Date(s.enrolledAt).toLocaleString() : '—'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            padding: '4px 10px',
                            borderRadius: '9999px',
                            background: s.resolvedPlan?.bgColor || 'rgba(90, 112, 211, 0.1)',
                            color: s.resolvedPlan?.color || '#5A70D3',
                            border: `1px solid ${s.resolvedPlan?.borderColor || 'rgba(90, 112, 211, 0.2)'}`,
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <i className={s.resolvedPlan?.icon || 'fa-solid fa-layer-group'} style={{ fontSize: '0.72rem' }}></i>
                          <span>{s.resolvedPlan?.shortName || s.resolvedPlan?.name || 'Full Access'}</span>
                        </span>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: s.isFree ? '#64748b' : '#059669', paddingLeft: '4px' }}>
                          {s.isFree ? 'Free Enrollment' : `Paid ${currencySymbol}${Number(s.amountPaid || 0).toLocaleString()}`}
                        </span>
                      </div>
                    </td>
                    <td>
                      {(() => {
                        const badgeMap = {
                          COMPLETED: { label: 'Completed', bg: '#ecfdf5', color: '#059669', border: '#a7f3d0', icon: 'fa-circle-check' },
                          TOP: { label: 'Top Performer', bg: 'rgba(90, 112, 211, 0.1)', color: '#5A70D3', border: 'rgba(90, 112, 211, 0.25)', icon: 'fa-star' },
                          ON_TRACK: { label: 'On Track', bg: '#f0f9ff', color: '#0284c7', border: '#bae6fd', icon: 'fa-arrow-trend-up' },
                          AT_RISK: { label: 'Needs Attention', bg: '#fef2f2', color: '#dc2626', border: '#fecaca', icon: 'fa-triangle-exclamation' }
                        };
                        const bInfo = badgeMap[s.crmHealth] || badgeMap.ON_TRACK;
                        return (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '9999px',
                            background: bInfo.bg,
                            color: bInfo.color,
                            border: `1px solid ${bInfo.border}`,
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            whiteSpace: 'nowrap'
                          }}>
                            <i className={`fa-solid ${bInfo.icon}`} style={{ fontSize: '0.7rem' }}></i>
                            <span>{bInfo.label}</span>
                          </span>
                        );
                      })()}
                    </td>
                    <td>
                      {(() => {
                        const att = computeStudentAttendance(s, liveSessions, attendanceRecords);
                        if (!att.totalHeld) {
                          return (
                            <span
                              onClick={(e) => { e.stopPropagation(); setSelectedAttendanceStudent({ student: s, att }); }}
                              style={{
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                background: '#f1f5f9',
                                color: '#64748b',
                                border: '1px solid #cbd5e1',
                                borderRadius: '9999px',
                                padding: '4px 10px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                whiteSpace: 'nowrap'
                              }}
                              title="Click to view session attendance breakdown"
                            >
                              <i className="fa-regular fa-clock"></i> No classes held
                            </span>
                          );
                        }

                        const rate = att.percentage ?? 0;
                        const isAllPresent = att.absentCount === 0 && att.attendedCount > 0;
                        const isAllAbsent = att.attendedCount === 0;

                        return (
                          <div
                            onClick={(e) => { e.stopPropagation(); setSelectedAttendanceStudent({ student: s, att }); }}
                            style={{
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center'
                            }}
                            title="Click to view student session breakdown & attendance sheet"
                          >
                            {isAllAbsent ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  background: 'rgba(239, 68, 68, 0.1)',
                                  color: '#ef4444',
                                  border: '1px solid rgba(239, 68, 68, 0.25)',
                                  borderRadius: '9999px',
                                  padding: '4px 12px',
                                  fontSize: '0.8rem',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                <i className="fa-solid fa-circle-xmark"></i>
                                <span>Absent ({att.absentCount}/{att.totalHeld})</span>
                              </span>
                            ) : isAllPresent ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  background: 'rgba(16, 185, 129, 0.12)',
                                  color: '#10b981',
                                  border: '1px solid rgba(16, 185, 129, 0.25)',
                                  borderRadius: '9999px',
                                  padding: '4px 12px',
                                  fontSize: '0.8rem',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                <i className="fa-solid fa-circle-check"></i>
                                <span>Present ({att.attendedCount}/{att.totalHeld})</span>
                              </span>
                            ) : (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  background: 'rgba(99, 102, 241, 0.12)',
                                  color: '#6366f1',
                                  border: '1px solid rgba(99, 102, 241, 0.25)',
                                  borderRadius: '9999px',
                                  padding: '4px 12px',
                                  fontSize: '0.8rem',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                <i className="fa-solid fa-circle-half-stroke"></i>
                                <span>{rate}% ({att.attendedCount} Present • {att.absentCount} Absent)</span>
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td>
                      {s.assessmentsAttempted > 0 ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              background: s.assessmentScorePct >= 60 ? 'rgba(90, 112, 211, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                              color: s.assessmentScorePct >= 60 ? '#5A70D3' : '#d97706',
                              border: `1px solid ${s.assessmentScorePct >= 60 ? 'rgba(90, 112, 211, 0.25)' : 'rgba(245, 158, 11, 0.25)'}`,
                              borderRadius: '9999px',
                              padding: '4px 10px',
                              fontSize: '0.78rem',
                              fontWeight: 800,
                              whiteSpace: 'nowrap'
                            }}
                            title={`Best attempts across ${s.assessmentsAttempted} assessment(s)`}
                          >
                            <i className="fa-solid fa-award"></i>
                            <span>{s.assessmentObtainedMarks}/{s.assessmentTotalMarks} ({s.assessmentScorePct}%)</span>
                          </span>
                        </div>
                      ) : (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            background: '#f1f5f9',
                            color: '#64748b',
                            border: '1px solid #cbd5e1',
                            borderRadius: '9999px',
                            padding: '4px 10px',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <i className="fa-regular fa-file-lines"></i> No attempts
                        </span>
                      )}
                    </td>
                    <td>
                      {(s.totalContents || 0) === 0 ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              background: 'var(--bg-surface, #f1f5f9)',
                              border: '1px solid var(--border-default, #cbd5e1)',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              color: 'var(--text-muted, #64748b)',
                            }}
                            title="This class has no video lessons (recordings only)"
                          >
                            <i className="fa-solid fa-video-slash" style={{ fontSize: '0.72rem', color: '#94a3b8' }}></i>
                            <span>No videos</span>
                          </span>
                        </div>
                      ) : (
                        <div style={{ minWidth: '160px', maxWidth: '220px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: (s.progressPercent || 0) >= 100 ? '#10b981' : 'var(--text-primary)' }}>
                              {Math.round(s.progressPercent || 0)}%
                            </span>
                            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                              {s.completedContents || 0} / {s.totalContents || 0} lessons
                            </span>
                          </div>
                          <div style={{ height: '6px', width: '100%', background: 'var(--border-default)', borderRadius: '3px', overflow: 'hidden' }}>
                            <div
                              style={{
                                height: '100%',
                                width: `${Math.min(100, Math.round(s.progressPercent || 0))}%`,
                                background: (s.progressPercent || 0) >= 100 ? '#10b981' : (s.progressPercent || 0) > 40 ? '#6366f1' : '#3b82f6',
                                borderRadius: '3px',
                                transition: 'width 0.3s ease',
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleViewStudent(s)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 12px' }}
                          title="View student details and progress"
                        >
                          <i className="fa-solid fa-eye"></i> View
                        </button>
                        {!isReadOnly && (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleOpenChangeBatch(s)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 12px' }}
                              title="Change student's batch"
                            >
                              <i className="fa-solid fa-arrow-right-arrow-left"></i> Change Batch
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleRemoveStudent(s)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '6px 12px',
                                background: 'rgba(239, 68, 68, 0.1)',
                                color: '#ef4444',
                                border: '1px solid rgba(239, 68, 68, 0.25)',
                                fontWeight: 600,
                                borderRadius: '6px',
                                cursor: 'pointer'
                              }}
                              title="Remove student from batch and free 1 seat"
                            >
                              <i className="fa-solid fa-user-minus"></i> Remove
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {filteredStudents.length > pageSize && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', borderTop: '1px solid var(--border-default)' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Showing {page * pageSize + 1}–{Math.min((page + 1) * pageSize, filteredStudents.length)} of {filteredStudents.length} matching students ({totalStudents} total)
            </span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                className="btn btn-secondary btn-sm"
                disabled={page === 0}
                onClick={() => setPage(p => Math.max(0, p - 1))}
              >
                Previous
              </button>
              <button
                className="btn btn-secondary btn-sm"
                disabled={(page + 1) * pageSize >= filteredStudents.length}
                onClick={() => setPage(p => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* EDIT CAPACITY MODAL */}
      {showEditModal && (
        <div className="modal-backdrop" onClick={() => setShowEditModal(false)}>
          <div className="modal-dialog" style={{ maxWidth: '500px', pointerEvents: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Edit Batch Capacity & Status</h2>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowEditModal(false)}>✕</button>
            </div>

            <form onSubmit={handleUpdateSubmit}>
              <div className="modal-body">
                {formError && (
                  <div style={{ color: '#ef4444', background: 'rgba(239, 68, 68, 0.1)', padding: '10px 14px', borderRadius: '6px', fontSize: '0.86rem', fontWeight: 600 }}>
                    {formError}
                  </div>
                )}

                <div style={{ padding: '10px 14px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '6px' }}>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Current active enrollments: <strong>{batch.enrolledCount}</strong>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Note: You cannot reduce capacity below the active enrollment count ({batch.enrolledCount}).
                  </div>
                </div>

                <div>
                  <label className="form-label" style={{ fontWeight: 600 }}>Max Student Capacity *</label>
                  <input
                    type="number"
                    min={batch.enrolledCount || 1}
                    className="form-control"
                    value={formCapacity}
                    onChange={(e) => setFormCapacity(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontWeight: 600 }}>Batch Status</label>
                  <select
                    className="form-control"
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value)}
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="active">Active</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label className="form-label" style={{ fontWeight: 600 }}>Start Date</label>
                    <input
                      type="date"
                      className="form-control"
                      value={formStartDate}
                      onChange={(e) => setFormStartDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="form-label" style={{ fontWeight: 600 }}>End Date</label>
                    <input
                      type="date"
                      className="form-control"
                      value={formEndDate}
                      onChange={(e) => setFormEndDate(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowEditModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Updating…' : 'Update Capacity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW STUDENT DETAILS & PROGRESS MODAL */}
      {viewStudent && (() => {
        const sPlan = getStudentEnrolledPlan(batch.courseId, viewStudent.studentId || viewStudent.studentEmail, viewStudent);
        const att = computeStudentAttendance(viewStudent, liveSessions, attendanceRecords);
        const courseSummary = (studentDetail?.enrolledCourses || []).find(c => String(c.courseId) === String(batch.courseId)) || studentDetail?.enrolledCourses?.[0];
        const lastSeenDate = getResolvedLastSeen(viewStudent, studentDetail, att?.sessions);
        const { primary: lastSeenPrimary, secondary: lastSeenSecondary, isOnline } = formatLastSeen(lastSeenDate);

        // Student assessment attempts for this course / general
        const allStudentAssessments = studentDetail?.assessments || [];
        const courseAttempts = allStudentAssessments.filter(a => {
          if (!a.courseName) return true;
          if (batch.courseName && a.courseName.toLowerCase().includes(batch.courseName.toLowerCase())) return true;
          if (a.courseName === 'Course Assessment' || a.courseName === 'Module Assessment') return true;
          return (studentDetail?.enrolledCourses || []).length <= 1;
        });
        const activeAssessmentsList = courseAttempts.length > 0 ? courseAttempts : allStudentAssessments;
        const totalAttemptsCount = activeAssessmentsList.length;
        const passedAttemptsCount = activeAssessmentsList.filter(a => a.passed).length;
        const avgScore = totalAttemptsCount > 0
          ? Math.round(activeAssessmentsList.reduce((acc, a) => acc + (a.percentage || 0), 0) / totalAttemptsCount)
          : null;

        // Video and lesson progress
        const overallVideoPct = Math.round(courseSummary?.progressPercent ?? viewStudent.progressPercent ?? 0);
        const completedLessonsCount = courseSummary?.completedContents ?? viewStudent.completedContents ?? 0;
        const totalLessonsCount = courseSummary?.totalContents ?? viewStudent.totalContents ?? 0;

        // Section breakdown
        const displaySections = (courseSummary?.sections && courseSummary.sections.length > 0)
          ? courseSummary.sections
          : courseSectionsList.map(sec => ({
              sectionId: sec.id,
              sectionTitle: sec.title,
              totalContents: sec.contents?.length || 0,
              completedContents: 0,
              progressPercent: 0,
              contents: sec.contents || []
            }));

        return (
          <div className="modal-backdrop" onClick={() => { setViewStudent(null); setStudentDetail(null); }}>
            <div
              className="modal-dialog"
              style={{
                maxWidth: '780px',
                width: '94vw',
                maxHeight: '92vh',
                display: 'flex',
                flexDirection: 'column',
                pointerEvents: 'auto',
                borderRadius: '16px',
                overflow: 'hidden',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div
                className="modal-header"
                style={{
                  padding: '16px 22px',
                  borderBottom: '1px solid var(--border-default)',
                  background: 'var(--bg-card, #ffffff)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      background: 'rgba(99, 102, 241, 0.12)',
                      color: 'var(--primary, #6366f1)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '1.15rem'
                    }}
                  >
                    <i className="fa-solid fa-user-graduate"></i>
                  </div>
                  <div>
                    <h2 className="modal-title" style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                      Student Course & Curriculum Profile
                    </h2>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {batch.name} ({batch.code}) • {batch.courseName}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => { setViewStudent(null); setStudentDetail(null); }}
                  style={{ borderRadius: '8px', padding: '6px 12px', fontSize: '0.85rem' }}
                >
                  ✕
                </button>
              </div>

              {/* Modal Body */}
              <div
                className="modal-body"
                style={{
                  padding: '20px 22px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '18px',
                  overflowY: 'auto'
                }}
              >
                {/* 1. Profile & Last Seen Bar */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '16px',
                    padding: '16px 18px',
                    background: 'var(--bg-surface, #f8fafc)',
                    border: '1px solid var(--border-default, #e2e8f0)',
                    borderRadius: '14px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '56px',
                        height: '56px',
                        borderRadius: '50%',
                        background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                        color: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '1.4rem',
                        overflow: 'hidden',
                        flexShrink: 0,
                        boxShadow: '0 4px 12px rgba(99, 102, 241, 0.25)'
                      }}
                    >
                      {viewStudent.profileImage || studentDetail?.profileImage ? (
                        <img
                          src={viewStudent.profileImage || studentDetail?.profileImage}
                          alt={viewStudent.studentName}
                          referrerPolicy="no-referrer"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        viewStudent.studentName ? viewStudent.studentName.charAt(0).toUpperCase() : 'S'
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span>{viewStudent.studentName}</span>
                        {studentDetail?.emailVerified && (
                          <span title="Email Verified" style={{ display: 'inline-flex', alignItems: 'center' }}>
                            <i className="fa-solid fa-circle-check" style={{ color: '#10b981', fontSize: '0.9rem' }}></i>
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px', wordBreak: 'break-all' }}>
                        {viewStudent.studentEmail}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          <i className="fa-regular fa-calendar" style={{ marginRight: '4px' }}></i>
                          Enrolled: {viewStudent.enrolledAt ? new Date(viewStudent.enrolledAt).toLocaleDateString() : '—'}
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '9999px',
                            background: sPlan?.bgColor || 'rgba(90, 112, 211, 0.1)',
                            color: sPlan?.color || '#5A70D3',
                            border: `1px solid ${sPlan?.borderColor || 'rgba(90, 112, 211, 0.2)'}`
                          }}
                        >
                          <i className={sPlan?.icon || 'fa-solid fa-layer-group'} style={{ fontSize: '0.68rem' }}></i>
                          {sPlan?.shortName || sPlan?.name || 'Full Access'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Last Seen / Active Status Badge */}
                  <div
                    style={{
                      padding: '10px 14px',
                      borderRadius: '10px',
                      background: isOnline ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-card, #ffffff)',
                      border: `1px solid ${isOnline ? 'rgba(16, 185, 129, 0.3)' : 'var(--border-default, #e2e8f0)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: '3px',
                      minWidth: '150px',
                      boxShadow: 'var(--shadow-sm)'
                    }}
                  >
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span
                        style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: isOnline ? '#10b981' : '#94a3b8',
                          display: 'inline-block',
                          boxShadow: isOnline ? '0 0 0 2px rgba(16, 185, 129, 0.25)' : 'none'
                        }}
                      />
                      <span>Last Seen</span>
                    </div>
                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: isOnline ? '#059669' : 'var(--text-primary)' }}>
                      {lastSeenPrimary}
                    </div>
                    {lastSeenSecondary && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {lastSeenSecondary}
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Four Key Stats Grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: '12px'
                  }}
                >
                  {/* Video Progress */}
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.06) 0%, rgba(79, 70, 229, 0.02) 100%)',
                      border: '1px solid rgba(99, 102, 241, 0.18)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Video Progress</span>
                      <span style={{ width: '26px', height: '26px', borderRadius: '6px', background: 'rgba(99, 102, 241, 0.12)', color: '#6366f1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem' }}>
                        <i className="fa-solid fa-play"></i>
                      </span>
                    </div>
                    <div>
                      <div style={{ fontSize: '1.3rem', fontWeight: 800, color: overallVideoPct >= 100 ? '#10b981' : '#6366f1' }}>
                        {overallVideoPct}%
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {completedLessonsCount} / {totalLessonsCount} Lessons Done
                      </div>
                    </div>
                  </div>

                  {/* Live Attendance */}
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.06) 0%, rgba(5, 150, 105, 0.02) 100%)',
                      border: '1px solid rgba(16, 185, 129, 0.18)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Live Attendance</span>
                      <span style={{ width: '26px', height: '26px', borderRadius: '6px', background: 'rgba(16, 185, 129, 0.12)', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem' }}>
                        <i className="fa-solid fa-video"></i>
                      </span>
                    </div>
                    <div>
                      <div style={{ fontSize: '1.3rem', fontWeight: 800, color: att.totalHeld ? (att.percentage >= 75 ? '#10b981' : att.percentage >= 50 ? '#6366f1' : '#ef4444') : '#64748b' }}>
                        {att.totalHeld ? `${att.percentage}%` : 'N/A'}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {att.attendedCount} Present • {att.absentCount} Absent
                      </div>
                    </div>
                  </div>

                  {/* Assessment Marks */}
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.06) 0%, rgba(217, 119, 6, 0.02) 100%)',
                      border: '1px solid rgba(245, 158, 11, 0.18)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Assessments</span>
                      <span style={{ width: '26px', height: '26px', borderRadius: '6px', background: 'rgba(245, 158, 11, 0.12)', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem' }}>
                        <i className="fa-solid fa-award"></i>
                      </span>
                    </div>
                    <div>
                      <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#d97706' }}>
                        {avgScore !== null ? `${avgScore}%` : (totalAttemptsCount > 0 ? `${passedAttemptsCount}/${totalAttemptsCount} Passed` : '—')}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {totalAttemptsCount > 0 ? `${passedAttemptsCount} of ${totalAttemptsCount} Passed` : 'No Tests Attempted'}
                      </div>
                    </div>
                  </div>

                  {/* Purchased Plan */}
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.06) 0%, rgba(124, 58, 237, 0.02) 100%)',
                      border: '1px solid rgba(139, 92, 246, 0.18)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Plan Access</span>
                      <span style={{ width: '26px', height: '26px', borderRadius: '6px', background: 'rgba(139, 92, 246, 0.12)', color: '#8b5cf6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem' }}>
                        <i className="fa-solid fa-layer-group"></i>
                      </span>
                    </div>
                    <div>
                      <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {sPlan?.shortName || sPlan?.name || 'Full Access'}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {sPlan?.allowsLive && sPlan?.allowsRecordings ? 'Live + Videos' : sPlan?.allowsLive ? 'Live Only' : 'Recordings Only'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Navigation Tabs */}
                <div
                  style={{
                    display: 'flex',
                    borderBottom: '1px solid var(--border-default)',
                    gap: '4px',
                    paddingBottom: '0',
                    overflowX: 'auto'
                  }}
                >
                  {[
                    { id: 'overview', label: 'Overview', icon: 'fa-chart-pie' },
                    {
                      id: 'curriculum',
                      label: 'Curriculum & Video Progress',
                      icon: 'fa-book-open',
                      count: `${completedLessonsCount}/${totalLessonsCount}`
                    },
                    {
                      id: 'attendance',
                      label: 'Class Attendance',
                      icon: 'fa-clipboard-user',
                      count: att.totalHeld ? `${att.attendedCount}/${att.totalHeld}` : null
                    },
                    {
                      id: 'assessments',
                      label: 'Assessment Marks',
                      icon: 'fa-award',
                      count: totalAttemptsCount || (courseAssessmentsList.length > 0 ? courseAssessmentsList.length : null)
                    }
                  ].map((t) => {
                    const isActive = studentModalTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setStudentModalTab(t.id)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '7px',
                          padding: '10px 16px',
                          borderRadius: '8px 8px 0 0',
                          border: 'none',
                          borderBottom: isActive ? '3px solid var(--primary, #6366f1)' : '3px solid transparent',
                          background: isActive ? 'var(--bg-surface, #f8fafc)' : 'transparent',
                          color: isActive ? 'var(--primary, #6366f1)' : 'var(--text-secondary)',
                          fontWeight: isActive ? 800 : 600,
                          fontSize: '0.84rem',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <i className={`fa-solid ${t.icon}`}></i>
                        <span>{t.label}</span>
                        {t.count !== null && t.count !== undefined && (
                          <span
                            style={{
                              fontSize: '0.72rem',
                              padding: '1px 7px',
                              borderRadius: '9999px',
                              background: isActive ? 'var(--primary, #6366f1)' : 'var(--border-default, #e2e8f0)',
                              color: isActive ? '#ffffff' : 'var(--text-muted)',
                              fontWeight: 700
                            }}
                          >
                            {t.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* 4. TAB CONTENTS */}
                {detailLoading ? (
                  <div style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-muted)' }}>
                    <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '1.5rem', marginBottom: '8px', color: 'var(--primary)' }}></i>
                    <div style={{ fontSize: '0.88rem' }}>Loading student curriculum activity…</div>
                  </div>
                ) : (
                  <>
                    {/* TAB 1: OVERVIEW */}
                    {studentModalTab === 'overview' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {/* Batch Info Details */}
                        <div style={{ padding: '16px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '12px' }}>
                          <div style={{ fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '10px' }}>
                            Batch & Enrollment Specifications
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', fontSize: '0.88rem' }}>
                            <div>
                              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.76rem' }}>Course Name</span>
                              <strong style={{ color: 'var(--text-primary)' }}>{batch.courseName}</strong>
                            </div>
                            <div>
                              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.76rem' }}>Batch Assigned</span>
                              <strong style={{ color: 'var(--text-primary)' }}>{batch.name} ({batch.code})</strong>
                            </div>
                            <div>
                              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.76rem' }}>Enrolled Timestamp</span>
                              <span style={{ color: 'var(--text-primary)' }}>
                                {viewStudent.enrolledAt ? new Date(viewStudent.enrolledAt).toLocaleString() : '—'}
                              </span>
                            </div>
                            <div>
                              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.76rem' }}>Student Status</span>
                              <span className="status-badge active" style={{ fontSize: '0.72rem' }}>Active Enrollment</span>
                            </div>
                          </div>
                        </div>

                        {/* Plan Details & Permissions */}
                        <div
                          style={{
                            padding: '16px',
                            background: sPlan?.bgColor || 'rgba(90, 112, 211, 0.05)',
                            border: `1.5px solid ${sPlan?.borderColor || 'rgba(90, 112, 211, 0.2)'}`,
                            borderRadius: '12px'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', color: sPlan?.color || '#5A70D3', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <i className={sPlan?.icon || 'fa-solid fa-layer-group'}></i>
                              <span>Purchased Plan Privileges</span>
                            </div>
                            <span
                              style={{
                                fontSize: '0.74rem',
                                fontWeight: 800,
                                padding: '3px 9px',
                                borderRadius: '9999px',
                                background: sPlan?.color || '#5A70D3',
                                color: '#ffffff'
                              }}
                            >
                              {sPlan?.shortName || sPlan?.name}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.92rem', color: 'var(--text-primary)', fontWeight: 800, marginBottom: '4px' }}>
                            {sPlan?.name}
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.4, marginBottom: '10px' }}>
                            {sPlan?.description}
                          </div>
                          <div style={{ display: 'flex', gap: '14px', fontSize: '0.78rem', fontWeight: 700, flexWrap: 'wrap' }}>
                            <span style={{ color: sPlan?.allowsLive ? '#0284c7' : '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <i className={sPlan?.allowsLive ? "fa-solid fa-check" : "fa-solid fa-xmark"} style={{ color: sPlan?.allowsLive ? '#10b981' : '#94a3b8' }}></i>
                              Live Interactive Classes & Realtime Attendance
                            </span>
                            <span style={{ color: sPlan?.allowsRecordings ? '#059669' : '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <i className={sPlan?.allowsRecordings ? "fa-solid fa-check" : "fa-solid fa-xmark"} style={{ color: sPlan?.allowsRecordings ? '#10b981' : '#94a3b8' }}></i>
                              Curriculum Video Lessons & Playback Recordings
                            </span>
                          </div>
                        </div>

                        {/* Recent Activity Timeline Feed */}
                        {studentDetail?.recentActivity && studentDetail.recentActivity.length > 0 && (
                          <div style={{ padding: '16px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '12px' }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <i className="fa-solid fa-clock-rotate-left" style={{ color: 'var(--primary)' }}></i>
                              <span>Recent Student Milestones & Activity</span>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {studentDetail.recentActivity.slice(0, 4).map((act, idx) => (
                                <div
                                  key={idx}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '12px',
                                    padding: '8px 12px',
                                    borderRadius: '8px',
                                    background: 'var(--bg-card, #ffffff)',
                                    border: '1px solid var(--border-subtle, #f1f5f9)'
                                  }}
                                >
                                  <span
                                    style={{
                                      width: '30px',
                                      height: '30px',
                                      borderRadius: '50%',
                                      background: act.type === 'LESSON_COMPLETED' ? 'rgba(16, 185, 129, 0.15)' : act.type === 'ASSESSMENT' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(99, 102, 241, 0.12)',
                                      color: act.type === 'LESSON_COMPLETED' ? '#059669' : act.type === 'ASSESSMENT' ? '#d97706' : '#6366f1',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      fontSize: '0.75rem',
                                      flexShrink: 0
                                    }}
                                  >
                                    <i className={`fa-solid ${act.icon || 'fa-bolt'}`}></i>
                                  </span>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {act.title}
                                    </div>
                                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                      {act.description}
                                    </div>
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                    {act.timestamp ? new Date(act.timestamp).toLocaleDateString() : ''}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 2: CURRICULUM & VIDEO PROGRESS */}
                    {studentModalTab === 'curriculum' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {/* Overall Progress Bar Card */}
                        <div style={{ padding: '18px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '12px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                              Overall Course Progress
                            </div>
                            <span style={{ fontSize: '1.1rem', fontWeight: 800, color: overallVideoPct >= 100 ? '#10b981' : '#6366f1' }}>
                              {overallVideoPct}% Completed
                            </span>
                          </div>
                          <div style={{ height: '10px', width: '100%', background: 'var(--border-default)', borderRadius: '5px', overflow: 'hidden', marginBottom: '8px' }}>
                            <div
                              style={{
                                height: '100%',
                                width: `${Math.min(100, overallVideoPct)}%`,
                                background: overallVideoPct >= 100 ? '#10b981' : '#6366f1',
                                borderRadius: '5px',
                                transition: 'width 0.4s ease'
                              }}
                            />
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            <span>Completed: <strong>{completedLessonsCount}</strong> of <strong>{totalLessonsCount}</strong> lessons</span>
                            {courseSummary?.lastAccessedAt && (
                              <span>Last lesson access: <strong>{new Date(courseSummary.lastAccessedAt).toLocaleDateString()}</strong></span>
                            )}
                          </div>
                        </div>

                        {/* Curriculum Modules & Sections */}
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '10px' }}>
                            Curriculum Sections & Video Breakdown ({displaySections.length})
                          </div>

                          {displaySections.length === 0 ? (
                            <div
                              style={{
                                textAlign: 'center',
                                padding: '36px 20px',
                                background: 'var(--bg-surface)',
                                borderRadius: '12px',
                                border: '1px dashed var(--border-default)',
                                color: 'var(--text-muted)'
                              }}
                            >
                              <i className="fa-solid fa-video-slash" style={{ fontSize: '1.8rem', marginBottom: '8px', color: '#94a3b8' }}></i>
                              <div style={{ fontWeight: 700 }}>No Video Lessons Configured</div>
                              <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>
                                This course is delivered exclusively via interactive live sessions.
                              </div>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                              {displaySections.map((sec, sIdx) => {
                                const secPct = Math.round(sec.progressPercent || 0);
                                return (
                                  <div
                                    key={sec.sectionId || sIdx}
                                    style={{
                                      padding: '14px 16px',
                                      borderRadius: '10px',
                                      background: 'var(--bg-card, #ffffff)',
                                      border: '1px solid var(--border-default, #e2e8f0)',
                                      boxShadow: 'var(--shadow-sm)'
                                    }}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                      <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                                        {sec.sectionTitle || `Section ${sIdx + 1}`}
                                      </div>
                                      <span
                                        style={{
                                          fontSize: '0.78rem',
                                          fontWeight: 800,
                                          color: secPct >= 100 ? '#10b981' : '#6366f1'
                                        }}
                                      >
                                        {secPct}%
                                      </span>
                                    </div>
                                    <div style={{ height: '6px', width: '100%', background: 'var(--border-default)', borderRadius: '3px', overflow: 'hidden', marginBottom: '6px' }}>
                                      <div
                                        style={{
                                          height: '100%',
                                          width: `${Math.min(100, secPct)}%`,
                                          background: secPct >= 100 ? '#10b981' : '#6366f1',
                                          borderRadius: '3px'
                                        }}
                                      />
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                      <span>{sec.completedContents || 0} / {sec.totalContents || 0} lessons completed</span>
                                      {secPct >= 100 && (
                                        <span style={{ color: '#10b981', fontWeight: 700 }}>
                                          <i className="fa-solid fa-circle-check" style={{ marginRight: '4px' }}></i> Completed
                                        </span>
                                      )}
                                    </div>

                                    {/* Sub-lessons list if available */}
                                    {sec.contents && sec.contents.length > 0 && (
                                      <div style={{ marginTop: '10px', borderTop: '1px solid var(--border-subtle)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                        {sec.contents.map((item, iIdx) => (
                                          <div
                                            key={item.id || iIdx}
                                            style={{
                                              display: 'flex',
                                              justifyContent: 'space-between',
                                              alignItems: 'center',
                                              fontSize: '0.78rem',
                                              padding: '3px 0'
                                            }}
                                          >
                                            <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                              <i className={item.type === 'video' ? 'fa-solid fa-circle-play' : item.type === 'quiz' ? 'fa-solid fa-award' : 'fa-solid fa-file-lines'} style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}></i>
                                              {item.title}
                                            </span>
                                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                              {item.duration ? `${Math.round(item.duration / 60)}m` : 'Lesson'}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* TAB 3: LIVE CLASS ATTENDANCE */}
                    {studentModalTab === 'attendance' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {/* Attendance Summary Banner */}
                        <div
                          style={{
                            padding: '16px 18px',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-default)',
                            borderRadius: '12px'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <i className="fa-solid fa-clipboard-user" style={{ color: 'var(--primary)' }}></i>
                              Live Interactive Attendance
                            </div>
                            <span
                              style={{
                                fontSize: '1.1rem',
                                fontWeight: 800,
                                color: att.totalHeld ? (att.percentage >= 75 ? '#10b981' : att.percentage >= 50 ? '#6366f1' : '#ef4444') : '#64748b'
                              }}
                            >
                              {att.totalHeld ? `${att.percentage}% Overall Attendance` : 'No live sessions held yet'}
                            </span>
                          </div>

                          <div style={{ height: '8px', width: '100%', background: 'var(--border-default)', borderRadius: '4px', overflow: 'hidden', marginBottom: '8px' }}>
                            <div
                              style={{
                                height: '100%',
                                width: `${Math.min(100, att.percentage || 0)}%`,
                                background: att.percentage >= 75 ? '#10b981' : att.percentage >= 50 ? '#6366f1' : '#ef4444',
                                borderRadius: '4px'
                              }}
                            />
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary)', flexWrap: 'wrap', gap: '8px' }}>
                            <span style={{ color: '#10b981', fontWeight: 700 }}>
                              <i className="fa-solid fa-check" style={{ marginRight: '4px' }}></i>
                              Present: <strong>{att.attendedCount}</strong>
                            </span>
                            <span style={{ color: '#ef4444', fontWeight: 700 }}>
                              <i className="fa-solid fa-xmark" style={{ marginRight: '4px' }}></i>
                              Absent: <strong>{att.absentCount}</strong>
                            </span>
                            <span>Total Held Sessions: <strong>{att.totalHeld}</strong></span>
                          </div>
                        </div>

                        {/* Session Attendance Log */}
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '10px' }}>
                            Scheduled Live Meeting Attendance Log ({att.sessions?.length || 0})
                          </div>

                          {(!att.sessions || att.sessions.length === 0) ? (
                            <div
                              style={{
                                textAlign: 'center',
                                padding: '36px 20px',
                                background: 'var(--bg-surface)',
                                borderRadius: '12px',
                                border: '1px dashed var(--border-default)',
                                color: 'var(--text-muted)'
                              }}
                            >
                              <i className="fa-solid fa-calendar-xmark" style={{ fontSize: '1.8rem', marginBottom: '8px', color: '#94a3b8' }}></i>
                              <div style={{ fontWeight: 700 }}>No Sessions Scheduled</div>
                              <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>
                                There are no live sessions scheduled for this batch yet.
                              </div>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {att.sessions.map((ses, i) => {
                                const isPresent = ses.attendanceStatus === 'PRESENT';
                                const isUpcoming = ses.attendanceStatus === 'UPCOMING';
                                return (
                                  <div
                                    key={ses.sessionId || i}
                                    style={{
                                      padding: '12px 16px',
                                      borderRadius: '10px',
                                      background: 'var(--bg-card, #ffffff)',
                                      border: `1px solid ${isPresent ? 'rgba(16, 185, 129, 0.25)' : isUpcoming ? 'rgba(56, 189, 248, 0.25)' : 'rgba(239, 68, 68, 0.2)'}`,
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: '12px',
                                      boxShadow: 'var(--shadow-sm)'
                                    }}
                                  >
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                      <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                                        {ses.sessionTitle}
                                      </div>
                                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                                        <span>
                                          <i className="fa-regular fa-clock" style={{ marginRight: '4px' }}></i>
                                          {ses.scheduledAt ? new Date(ses.scheduledAt).toLocaleString() : 'Scheduled'}
                                        </span>
                                        {ses.attendedAt && (
                                          <span style={{ color: '#059669', fontWeight: 600 }}>
                                            <i className="fa-solid fa-right-to-bracket" style={{ marginRight: '4px' }}></i>
                                            Joined: {new Date(ses.attendedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                      <span
                                        style={{
                                          fontSize: '0.74rem',
                                          fontWeight: 800,
                                          padding: '3px 10px',
                                          borderRadius: '9999px',
                                          background: isPresent ? 'rgba(16, 185, 129, 0.12)' : isUpcoming ? 'rgba(56, 189, 248, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                                          color: isPresent ? '#10b981' : isUpcoming ? '#0284c7' : '#ef4444'
                                        }}
                                      >
                                        <i className={`fa-solid ${isPresent ? 'fa-check' : isUpcoming ? 'fa-hourglass-start' : 'fa-xmark'}`} style={{ marginRight: '4px' }}></i>
                                        {isPresent ? 'Present' : isUpcoming ? 'Upcoming' : 'Absent'}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* TAB 4: ASSESSMENT MARKS & ACTIVITY */}
                    {studentModalTab === 'assessments' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {/* Assessment Marks Banner */}
                        <div
                          style={{
                            padding: '16px 18px',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-default)',
                            borderRadius: '12px'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <i className="fa-solid fa-award" style={{ color: '#d97706' }}></i>
                              Course Assessment & Quiz Scores
                            </div>
                            <span style={{ fontSize: '1.1rem', fontWeight: 800, color: '#d97706' }}>
                              {avgScore !== null ? `Average Score: ${avgScore}%` : 'Tests & Quizzes'}
                            </span>
                          </div>

                          <div style={{ display: 'flex', gap: '16px', fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                            <span>Attempted: <strong>{totalAttemptsCount}</strong></span>
                            <span style={{ color: '#10b981', fontWeight: 700 }}>Passed: <strong>{passedAttemptsCount}</strong></span>
                            <span style={{ color: '#ef4444', fontWeight: 700 }}>Needs Review: <strong>{Math.max(0, totalAttemptsCount - passedAttemptsCount)}</strong></span>
                          </div>
                        </div>

                        {/* List of Assessments */}
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '10px' }}>
                            Curriculum Test Performance & Marks
                          </div>

                          {activeAssessmentsList.length === 0 && courseAssessmentsList.length === 0 ? (
                            <div
                              style={{
                                textAlign: 'center',
                                padding: '36px 20px',
                                background: 'var(--bg-surface)',
                                borderRadius: '12px',
                                border: '1px dashed var(--border-default)',
                                color: 'var(--text-muted)'
                              }}
                            >
                              <i className="fa-solid fa-file-circle-question" style={{ fontSize: '1.8rem', marginBottom: '8px', color: '#94a3b8' }}></i>
                              <div style={{ fontWeight: 700 }}>No Assessments Attempted</div>
                              <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>
                                This student has not submitted any module quizzes or exams for this course yet.
                              </div>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                              {/* 1. Show all student attempts */}
                              {activeAssessmentsList.map((a) => (
                                <div
                                  key={a.attemptId}
                                  style={{
                                    padding: '14px 16px',
                                    borderRadius: '12px',
                                    background: 'var(--bg-card, #ffffff)',
                                    border: `1px solid ${a.passed ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)'}`,
                                    boxShadow: 'var(--shadow-sm)'
                                  }}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                    <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                                      {a.title || 'Course Assessment'}
                                    </div>
                                    <span
                                      style={{
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        padding: '3px 10px',
                                        borderRadius: '9999px',
                                        background: a.passed ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                                        color: a.passed ? '#10b981' : '#ef4444'
                                      }}
                                    >
                                      {a.passed ? 'PASSED' : 'FAILED'}
                                    </span>
                                  </div>

                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '0.82rem', marginTop: '8px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                      <span style={{ fontWeight: 800, color: a.passed ? '#059669' : '#dc2626', fontSize: '0.94rem' }}>
                                        Marks: {a.score != null ? a.score : Math.round((a.percentage || 0) * (a.totalMarks || 10) / 100)} / {a.totalMarks || 10}
                                      </span>
                                      <span style={{ color: 'var(--text-muted)' }}>
                                        ({Math.round(a.percentage || 0)}%)
                                      </span>
                                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', background: 'var(--bg-surface)', padding: '2px 6px', borderRadius: '4px' }}>
                                        Pass requirement: {a.passingPercentage || 60}%
                                      </span>
                                    </div>
                                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                      <i className="fa-regular fa-clock" style={{ marginRight: '4px' }}></i>
                                      {a.completedAt ? new Date(a.completedAt).toLocaleString() : (a.startedAt ? new Date(a.startedAt).toLocaleString() : '')}
                                    </div>
                                  </div>
                                </div>
                              ))}

                              {/* 2. Show unattempted course assessments if any */}
                              {courseAssessmentsList
                                .filter(ca => !activeAssessmentsList.some(att => att.assessmentId === ca.id || (att.title && ca.title && att.title.toLowerCase() === ca.title.toLowerCase())))
                                .map((ca) => (
                                  <div
                                    key={`unatt-${ca.id}`}
                                    style={{
                                      padding: '12px 16px',
                                      borderRadius: '10px',
                                      background: 'var(--bg-surface, #f8fafc)',
                                      border: '1px dashed var(--border-default, #cbd5e1)',
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <div>
                                      <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                                        {ca.title || 'Course Module Assessment'}
                                      </div>
                                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                                        {ca.totalQuestions || 10} Questions • Pass requirement: {ca.passPercentage || 60}%
                                      </div>
                                    </div>
                                    <span
                                      style={{
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        padding: '2px 8px',
                                        borderRadius: '9999px',
                                        background: 'rgba(245, 158, 11, 0.1)',
                                        color: '#d97706'
                                      }}
                                    >
                                      Not Attempted
                                    </span>
                                  </div>
                                ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Modal Footer */}
              <div
                className="modal-footer"
                style={{
                  padding: '14px 22px',
                  borderTop: '1px solid var(--border-default)',
                  background: 'var(--bg-card, #ffffff)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}
              >
                {!isReadOnly && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        background: 'rgba(239, 68, 68, 0.1)',
                        color: '#ef4444',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '7px 14px',
                        borderRadius: '6px',
                        cursor: 'pointer'
                      }}
                      onClick={() => handleRemoveStudent(viewStudent)}
                    >
                      <i className="fa-solid fa-user-minus"></i> Remove from Batch
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const s = viewStudent;
                        setViewStudent(null);
                        setStudentDetail(null);
                        handleOpenChangeBatch(s);
                      }}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <i className="fa-solid fa-arrow-right-arrow-left"></i> Change Batch
                    </button>
                  </div>
                )}

                <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
                  <Link
                    to={`/admin/students?search=${encodeURIComponent(viewStudent.studentEmail)}`}
                    className="btn btn-secondary btn-sm"
                    style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <i className="fa-solid fa-arrow-up-right-from-square"></i> Full Profile
                  </Link>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => { setViewStudent(null); setStudentDetail(null); }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* CHANGE STUDENT BATCH MODAL */}
      {batchChangeStudent && (
        <div className="modal-backdrop" onClick={() => setBatchChangeStudent(null)}>
          <div className="modal-dialog" style={{ maxWidth: '520px', pointerEvents: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <i className="fa-solid fa-arrow-right-arrow-left" style={{ color: 'var(--primary)', fontSize: '1.2rem' }}></i>
                <h2 className="modal-title">Change Student Batch</h2>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBatchChangeStudent(null)}>✕</button>
            </div>

            <form onSubmit={handleSubmitBatchChange}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {batchChangeError && (
                  <div style={{ color: '#ef4444', background: 'rgba(239, 68, 68, 0.1)', padding: '10px 14px', borderRadius: '6px', fontSize: '0.86rem', fontWeight: 600 }}>
                    {batchChangeError}
                  </div>
                )}

                {/* Student & Current Batch Summary */}
                <div style={{ padding: '14px 16px', background: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700, marginBottom: '6px' }}>
                    Student & Current Assignment
                  </div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {batchChangeStudent.studentName}
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    {batchChangeStudent.studentEmail}
                  </div>
                  <div style={{ marginTop: '8px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    Current Batch: <strong>{batch.name}</strong> (<code style={{ color: 'var(--primary)' }}>{batch.code}</code>) • Course: <strong>{batch.courseName}</strong>
                  </div>
                </div>

                {/* Target Batch Selection */}
                <div>
                  <label className="form-label" style={{ fontWeight: 700, marginBottom: '8px', display: 'block' }}>
                    Select Target Batch *
                  </label>

                  {loadingBatches ? (
                    <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      Loading batches for this course…
                    </div>
                  ) : otherBatches.length === 0 ? (
                    <div style={{ padding: '16px', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.25)', borderRadius: '8px', fontSize: '0.88rem', color: '#b45309' }}>
                      <p style={{ margin: 0, fontWeight: 600 }}>
                        No other batches exist for this course yet.
                      </p>
                      <p style={{ margin: '6px 0 0', fontSize: '0.82rem' }}>
                        Create another batch for this course before transferring students.
                      </p>
                      <Link to={`/admin/batches?courseId=${batch.courseId}`} className="btn btn-secondary btn-sm" style={{ marginTop: '10px', display: 'inline-block' }}>
                        Create Batch for Course
                      </Link>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                      {otherBatches.map(b => {
                        const isFull = b.isFull || b.availableSeats <= 0;
                        const isSelected = selectedTargetBatchId === String(b.id);
                        return (
                          <label
                            key={b.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '12px 14px',
                              borderRadius: '8px',
                              border: isSelected ? '2px solid var(--primary)' : '1px solid var(--border-default)',
                              background: isSelected ? 'rgba(99, 102, 241, 0.05)' : isFull ? 'var(--bg-muted)' : 'var(--bg-surface)',
                              cursor: isFull ? 'not-allowed' : 'pointer',
                              opacity: isFull ? 0.6 : 1,
                              transition: 'all 0.15s'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <input
                                type="radio"
                                name="targetBatch"
                                value={b.id}
                                checked={isSelected}
                                disabled={isFull}
                                onChange={(e) => setSelectedTargetBatchId(e.target.value)}
                              />
                              <div>
                                <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                                  {b.name} <code style={{ fontSize: '0.8rem', color: 'var(--primary)', marginLeft: '4px' }}>{b.code}</code>
                                </div>
                                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                                  {b.startDate ? `Starts: ${new Date(b.startDate).toLocaleDateString()}` : 'Immediate'}
                                </div>
                              </div>
                            </div>

                            <div style={{ textAlign: 'right' }}>
                              {isFull ? (
                                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#ef4444', background: 'rgba(239, 68, 68, 0.1)', padding: '2px 8px', borderRadius: '4px' }}>
                                  Full (0 free)
                                </span>
                              ) : (
                                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '2px 8px', borderRadius: '4px' }}>
                                  {b.availableSeats} / {b.capacity} seats free
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Explanatory Notice */}
                <div style={{ padding: '12px 14px', background: 'var(--bg-surface)', border: '1px dashed var(--border-default)', borderRadius: '6px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  <i className="fa-solid fa-circle-info" style={{ color: 'var(--primary)', marginRight: '6px' }}></i>
                  Transferring will free 1 seat in <strong>{batch.name}</strong> and occupy 1 seat in the target batch. The student will be notified automatically.
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setBatchChangeStudent(null)}>Cancel</button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submittingBatchChange || !selectedTargetBatchId || otherBatches.length === 0}
                >
                  {submittingBatchChange ? 'Transferring…' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STUDENT ATTENDANCE DETAILS MODAL */}
      {selectedAttendanceStudent && (
        <div className="modal-backdrop" onClick={() => setSelectedAttendanceStudent(null)}>
          <div className="modal-dialog" style={{ maxWidth: '640px', pointerEvents: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <i className="fa-solid fa-clipboard-user" style={{ color: '#10b981', fontSize: '1.25rem' }}></i>
                <div>
                  <h2 className="modal-title" style={{ margin: 0 }}>Student Attendance Breakdown</h2>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {selectedAttendanceStudent.student?.studentName || selectedAttendanceStudent.studentName} • {batch.name}
                  </div>
                </div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedAttendanceStudent(null)}>✕</button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {(() => {
                const targetStudent = selectedAttendanceStudent.student || selectedAttendanceStudent;
                const att = computeStudentAttendance(targetStudent, liveSessions, attendanceRecords);
                const hasHeld = att.totalHeld > 0;
                const rate = att.percentage ?? (hasHeld ? 0 : 100);

                return (
                  <>
                    {/* Header Pill Summary */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                      <div style={{ background: 'var(--bg-surface)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-default)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Held Classes</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>{att.totalHeld}</div>
                      </div>
                      <div style={{ background: 'rgba(16, 185, 129, 0.08)', padding: '12px', borderRadius: '10px', border: '1px solid rgba(16, 185, 129, 0.25)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: '#10b981', fontWeight: 700, textTransform: 'uppercase' }}>Present</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>{att.attendedCount}</div>
                      </div>
                      <div style={{ background: 'rgba(239, 68, 68, 0.08)', padding: '12px', borderRadius: '10px', border: '1px solid rgba(239, 68, 68, 0.25)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: 700, textTransform: 'uppercase' }}>Absent</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#ef4444', marginTop: '4px' }}>{att.absentCount}</div>
                      </div>
                      <div style={{ background: 'rgba(99, 102, 241, 0.08)', padding: '12px', borderRadius: '10px', border: '1px solid rgba(99, 102, 241, 0.25)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: '#6366f1', fontWeight: 700, textTransform: 'uppercase' }}>Attendance</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: hasHeld ? (rate >= 80 ? '#10b981' : rate > 40 ? '#6366f1' : '#ef4444') : '#64748b', marginTop: '4px' }}>
                          {hasHeld ? `${rate}%` : 'N/A'}
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', background: 'var(--bg-surface)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-default)' }}>
                      <i className="fa-solid fa-circle-info" style={{ color: 'var(--primary)', marginRight: '6px' }}></i>
                      Students who clicked the live joining button are automatically marked <strong>Present</strong> with join timestamps. Balance students are marked <strong>Absent</strong> for completed or held sessions.
                    </div>

                    {/* Session Breakdown List */}
                    <div>
                      <h4 style={{ margin: '0 0 10px 0', fontSize: '0.92rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                        Live Class Sessions ({att.sessions.length})
                      </h4>

                      {att.sessions.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)', background: 'var(--bg-surface)', borderRadius: '10px', border: '1px solid var(--border-default)' }}>
                          No live class sessions scheduled for this batch yet.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '340px', overflowY: 'auto' }}>
                          {att.sessions.map((s, idx) => {
                            const isPresent = s.attendanceStatus === 'PRESENT';
                            const isUpcoming = s.attendanceStatus === 'UPCOMING';
                            return (
                              <div
                                key={s.sessionId || idx}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '12px 14px',
                                  borderRadius: '8px',
                                  background: 'var(--bg-surface)',
                                  border: '1px solid var(--border-default)',
                                  gap: '12px'
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                  <div
                                    style={{
                                      width: '32px',
                                      height: '32px',
                                      borderRadius: '50%',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      background: isPresent ? 'rgba(16, 185, 129, 0.15)' : (isUpcoming ? 'rgba(2, 132, 199, 0.12)' : 'rgba(239, 68, 68, 0.12)'),
                                      color: isPresent ? '#10b981' : (isUpcoming ? '#0284c7' : '#ef4444'),
                                      fontSize: '0.85rem'
                                    }}
                                  >
                                    <i className={`fa-solid ${isPresent ? 'fa-check' : (isUpcoming ? 'fa-clock' : 'fa-xmark')}`}></i>
                                  </div>

                                  <div>
                                    <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                                      {s.sessionTitle}
                                    </div>
                                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                                      {s.scheduledAt ? new Date(s.scheduledAt).toLocaleString() : '—'}
                                      {s.attendedAt && isPresent && (
                                        <span style={{ color: '#10b981', marginLeft: '6px' }}>
                                          • Joined {new Date(s.attendedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <span
                                    style={{
                                      fontSize: '0.74rem',
                                      fontWeight: 800,
                                      padding: '3px 10px',
                                      borderRadius: '9999px',
                                      background: isPresent ? 'rgba(16, 185, 129, 0.15)' : (isUpcoming ? '#e0f2fe' : 'rgba(239, 68, 68, 0.12)'),
                                      color: isPresent ? '#10b981' : (isUpcoming ? '#0284c7' : '#ef4444')
                                    }}
                                  >
                                    {isPresent ? 'PRESENT' : (isUpcoming ? 'UPCOMING' : 'ABSENT')}
                                  </span>

                                  {!isReadOnly && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      style={{ fontSize: '0.74rem', padding: '3px 8px' }}
                                      onClick={() => {
                                        const newStatus = isPresent ? 'ABSENT' : 'PRESENT';
                                        markStudentAttendanceOverride(s.sessionId, targetStudent, newStatus, s);
                                        toast.success(`Attendance updated to ${newStatus} for ${targetStudent.studentName}`);
                                        setAttendanceRecords(getStoredAttendanceRecords());
                                      }}
                                      title={isPresent ? "Mark student as Absent" : "Mark student as Present"}
                                    >
                                      {isPresent ? 'Set Absent' : 'Set Present'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setSelectedAttendanceStudent(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* BATCH ATTENDANCE SHEET MODAL */}
      {showBatchAttendanceModal && (
        <div className="modal-backdrop" onClick={() => setShowBatchAttendanceModal(false)}>
          <div className="modal-dialog" style={{ maxWidth: '820px', pointerEvents: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <i className="fa-solid fa-clipboard-user" style={{ color: '#10b981', fontSize: '1.35rem' }}></i>
                <div>
                  <h2 className="modal-title" style={{ margin: 0 }}>Batch Attendance Sheet</h2>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {batch.name} • {batch.courseName} ({totalStudents} Enrolled Students)
                  </div>
                </div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowBatchAttendanceModal(false)}>✕</button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                <div style={{ background: 'var(--bg-surface)', padding: '14px', borderRadius: '10px', border: '1px solid var(--border-default)', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Total Batch Students</div>
                  <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>{students.length}</div>
                </div>
                <div style={{ background: 'var(--bg-surface)', padding: '14px', borderRadius: '10px', border: '1px solid var(--border-default)', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Held Live Sessions</div>
                  <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#6366f1', marginTop: '4px' }}>{totalHeldSessionsCount}</div>
                </div>
                <div style={{ background: 'rgba(16, 185, 129, 0.08)', padding: '14px', borderRadius: '10px', border: '1px solid rgba(16, 185, 129, 0.25)', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.74rem', color: '#10b981', fontWeight: 700, textTransform: 'uppercase' }}>Overall Batch Attendance</div>
                  <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>{overallBatchAttendancePct}%</div>
                </div>
              </div>

              <div className="table-responsive" style={{ maxHeight: '380px', overflowY: 'auto' }}>
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th style={{ width: '55px', textAlign: 'center' }}>#</th>
                      <th>Student Name</th>
                      <th>Email</th>
                      <th style={{ minWidth: '130px' }}>Purchased Plan</th>
                      <th style={{ textAlign: 'center' }}>Present</th>
                      <th style={{ textAlign: 'center' }}>Absent</th>
                      <th style={{ textAlign: 'center' }}>Rate</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentsWithPlan.length === 0 ? (
                      <tr>
                        <td colSpan="8" className="table-empty">No students enrolled in this batch.</td>
                      </tr>
                    ) : (
                      studentsWithPlan.map((st, i) => {
                        const att = computeStudentAttendance(st, liveSessions, attendanceRecords);
                        const hasHeld = att.totalHeld > 0;
                        const rate = att.percentage ?? (hasHeld ? 0 : 100);
                        const isPerfect = rate >= 100;
                        const isPartial = rate > 0 && rate < 100;

                        return (
                          <tr key={st.enrollmentId || i}>
                            <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{i + 1}</td>
                            <td style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{st.studentName}</td>
                            <td style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{st.studentEmail}</td>
                            <td>
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  padding: '3px 8px',
                                  borderRadius: '9999px',
                                  background: st.resolvedPlan?.bgColor || 'rgba(90, 112, 211, 0.1)',
                                  color: st.resolvedPlan?.color || '#5A70D3',
                                  border: `1px solid ${st.resolvedPlan?.borderColor || 'rgba(90, 112, 211, 0.2)'}`,
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {st.resolvedPlan?.shortName || st.resolvedPlan?.name || 'Full Access'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'center', fontWeight: 700, color: '#10b981' }}>{att.attendedCount}</td>
                            <td style={{ textAlign: 'center', fontWeight: 700, color: att.absentCount > 0 ? '#ef4444' : 'var(--text-muted)' }}>{att.absentCount}</td>
                            <td style={{ textAlign: 'center' }}>
                              <span
                                style={{
                                  fontSize: '0.76rem',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '9999px',
                                  background: isPerfect ? 'rgba(16, 185, 129, 0.12)' : (isPartial ? 'rgba(99, 102, 241, 0.12)' : 'rgba(239, 68, 68, 0.1)'),
                                  color: isPerfect ? '#10b981' : (isPartial ? '#6366f1' : '#ef4444')
                                }}
                              >
                                {hasHeld ? `${rate}%` : 'N/A'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ fontSize: '0.76rem', padding: '4px 10px' }}
                                onClick={() => {
                                  setSelectedAttendanceStudent({ student: st, att });
                                }}
                              >
                                View Breakdown
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setShowBatchAttendanceModal(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
