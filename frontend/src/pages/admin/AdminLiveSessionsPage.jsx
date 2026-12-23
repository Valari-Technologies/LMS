import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  getAdminLiveSessions,
  createLiveSession,
  updateLiveSession,
  cancelLiveSession,
  completeLiveSession,
  attachRecording,
  updateRecording,
  uploadRecordingVideo,
  deleteRecording,
  verifyAndPublishRecording,
  rejectRecording,
  generateRecordingSubtitles,
  getRecordingRatings,
  togglePublishRecordingRating,
  deleteRecordingRating,
  getSessionAttendance,
  markAdminSessionAttendance,
  getLiveParticipantCount,
  exportSessionAttendance,
  generateZoomLink
} from '../../api/live';
import { listMedia, uploadMedia } from '../../api/media';
import { listAdminCourses } from '../../api/courses';
import { listSections } from '../../api/sections';
import { listContents } from '../../api/contents';
import { getCourseBatches, getAdminBatches, getBatchStudents } from '../../api/batches';
import { getAdminEnrollments } from '../../api/admin';
import { getSessionAttendanceSheet } from '../../utils/liveAttendanceCompute';
import { useNotification, confirmDialog } from '../../context/NotificationContext';
import { subscribeSyncEvents, SYNC_EVENTS } from '../../utils/syncEvents';
import { usePermission } from '../../hooks/usePermission';
import { useAuth } from '../../auth/AuthContext';
import AlertBanner from '../../components/AlertBanner';
import RecordingVideoPlayer from '../../components/RecordingVideoPlayer';
import AdminRecordingResourcesModal from '../../components/AdminRecordingResourcesModal';
import {
  getRecordingOverview,
  setRecordingOverview,
  getRecordingCustomTitle,
  getRecordingResources,
  addRecordingResource,
  inferResourceType,
  getResourceVisual,
  cleanDescription,
  parseSessionRecordingMetadata,
  syncSessionRecordingDataToBackend,
  getCachedVideoDurations,
  saveCachedVideoDuration,
  formatVideoDuration,
  formatDetailedDuration,
  probeVideoDuration,
  getAccurateVideoDuration
} from '../../utils/recordingResources';

const getDirectMediaUrl = (asset) => {
  if (!asset) return '';
  if (typeof asset === 'string') return asset;
  if (asset.url && (asset.url.startsWith('secure-video://') || asset.url.startsWith('http://') || asset.url.startsWith('https://'))) {
    return asset.url;
  }
  if (asset.storagePath && (asset.storagePath.startsWith('http://') || asset.storagePath.startsWith('https://'))) {
    return asset.storagePath;
  }
  if (asset.id && !String(asset.id).startsWith('temp-')) {
    return `/api/v1/media/files/${asset.id}`;
  }
  if (asset.storagePath) {
    return asset.storagePath.startsWith('http')
      ? asset.storagePath
      : (asset.storagePath.startsWith('/') ? asset.storagePath : `/api/v1/media/file?path=${encodeURIComponent(asset.storagePath)}`);
  }
  return asset.url || asset.fileUrl || asset.filePath || '';
};

function getYouTubeEmbedUrl(url) {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? `https://www.youtube.com/embed/${match[2]}?autoplay=1&enablejsapi=1` : null;
}

function toDatetimeLocal(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getEffectiveStatus(session) {
  if (!session) return 'upcoming';
  if (session.status === 'cancelled') return 'cancelled';
  if (session.status === 'completed') return 'completed';

  const now = new Date();
  const scheduledDate = new Date(session.scheduledAt);
  const endDate = session.endTime ? new Date(session.endTime) : null;

  // 1. If scheduled start time has not arrived yet, it is always upcoming
  if (scheduledDate > now) {
    return 'upcoming';
  }

  // 2. If end time was set and has passed, it automatically becomes completed!
  if (endDate && endDate <= now) {
    return 'completed';
  }

  // 3. Start time has arrived or passed, and end time has not passed -> live
  return 'live';
}

/** Returns true if session is on today's calendar date */
function isSessionToday(session) {
  if (!session?.scheduledAt) return false;
  const d = new Date(session.scheduledAt);
  return d.toDateString() === new Date().toDateString();
}

export default function AdminLiveSessionsPage() {
  const { isReadOnly } = usePermission();
  const { toast, confirm } = useNotification();
  const { user } = useAuth();
  const isContentCreator = (user?.role || '').toLowerCase() === 'content_creator';
  const isTrainer = (user?.role || '').toLowerCase() === 'trainer';
  const isSuperAdmin = ['super_admin', 'superadmin'].includes((user?.role || '').toLowerCase());
  const isAdminOrSuperAdmin = (user?.role || '').toLowerCase() === 'admin' || isSuperAdmin;
  const [searchParams] = useSearchParams();
  const [sessions, setSessions] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('ALL');
  const [selectedCourseId, setSelectedCourseId] = useState('ALL');
  const [selectedBatchId, setSelectedBatchId] = useState('ALL');
  const [filterBatches, setFilterBatches] = useState([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [totalNeedsVerification, setTotalNeedsVerification] = useState(0);
  // Track sessions admin manually completed today (so we respect their action even for today's sessions)
  const [manuallyCompletedIds, setManuallyCompletedIds] = useState(new Set());
  // Tick counter: forces re-render every 60s so status badges update based on current time
  const [, setTick] = useState(0);
  const tickRef = useRef(null);
  const recordingFileInputRef = useRef(null);
  const editRecordingFileInputRef = useRef(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(null);
  const [showRecordingModal, setShowRecordingModal] = useState(null);
  const [sessionAttendanceModal, setSessionAttendanceModal] = useState(null);
  const [sessionAttendanceFilter, setSessionAttendanceFilter] = useState('ALL');
  const [sessionAttendanceSearch, setSessionAttendanceSearch] = useState('');
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [liveParticipantCount, setLiveParticipantCount] = useState(null);
  const [exportingAttendance, setExportingAttendance] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Poll the live participant count while the attendance modal is open for a session that's
  // currently STARTED on Zoom — self-healing from zoom_attendance_sessions, no stored counter.
  useEffect(() => {
    if (!sessionAttendanceModal?.session?.id) {
      setLiveParticipantCount(null);
      return;
    }
    const isLive = (sessionAttendanceModal.session.status || '').toLowerCase() === 'live';
    if (!isLive) {
      setLiveParticipantCount(null);
      return;
    }
    let active = true;
    const poll = () => {
      getLiveParticipantCount(sessionAttendanceModal.session.id).then(count => {
        if (active) setLiveParticipantCount(count);
      });
    };
    poll();
    const interval = setInterval(poll, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [sessionAttendanceModal?.session?.id, sessionAttendanceModal?.session?.status]);

  async function openSessionAttendance(session) {
    const sBatchId = session.batchId || session.batch?.id;
    const sCourseId = session.courseId || session.course?.id;
    setSessionAttendanceModal({
      session,
      loading: true,
      students: [],
      error: null
    });
    setSessionAttendanceFilter('ALL');
    setSessionAttendanceSearch('');

    try {
      let combinedStudents = [];
      let backendRecords = [];
      let backendSheet = null;

      // 1. Fetch the real Zoom-measured attendance sheet from the backend (authoritative).
      try {
        backendSheet = await getSessionAttendance(session.id);
        if (backendSheet?.students && Array.isArray(backendSheet.students) && backendSheet.students.length > 0) {
          combinedStudents = backendSheet.students.map(st => ({
            studentId: st.studentId,
            studentName: st.studentName,
            studentEmail: st.studentEmail,
            profileImage: st.profileImage
          }));
          backendRecords = backendSheet.students.map(st => ({
            sessionId: session.id,
            studentId: st.studentId,
            studentName: st.studentName,
            studentEmail: st.studentEmail,
            status: st.status,
            attendedAt: st.attendedAt,
            joinTime: st.joinTime,
            leaveTime: st.leaveTime,
            attendedDurationSeconds: st.attendedDurationSeconds,
            attendancePercentage: st.attendancePercentage
          }));
        }
      } catch (err) {
        console.debug('Backend getSessionAttendance not available or offline:', err);
      }

      // 2. If session has a specific batch, fetch its students
      if (sBatchId) {
        try {
          const res = await getBatchStudents(sBatchId, { size: 100 });
          const list = res?.content || (Array.isArray(res) ? res : []);
          for (const bSt of list) {
            const bId = bSt.studentId || bSt.id;
            const bEmail = bSt.studentEmail || bSt.email;
            if (!combinedStudents.some(s => (bId && (s.studentId || s.id) === bId) || (bEmail && (s.studentEmail || s.email) === bEmail))) {
              combinedStudents.push(bSt);
            }
          }
        } catch (err) {
          console.debug('Failed to fetch batch students:', err);
        }
      } else if (sCourseId) {
        // 3. If session has no specific batch, fetch students across the course batches
        try {
          const courseBatches = await getCourseBatches(sCourseId);
          if (Array.isArray(courseBatches) && courseBatches.length > 0) {
            for (const b of courseBatches) {
              try {
                const bRes = await getBatchStudents(b.id, { size: 100 });
                const bList = bRes?.content || (Array.isArray(bRes) ? bRes : []);
                for (const bSt of bList) {
                  const bId = bSt.studentId || bSt.id;
                  const bEmail = bSt.studentEmail || bSt.email;
                  if (!combinedStudents.some(s => (bId && (s.studentId || s.id) === bId) || (bEmail && (s.studentEmail || s.email) === bEmail))) {
                    combinedStudents.push(bSt);
                  }
                }
              } catch (e) {}
            }
          }
        } catch (err) {
          console.debug('Failed to fetch course batches for attendance:', err);
        }

        // 4. Also fetch active course enrollments to ensure all enrolled students are included
        try {
          const enrRes = await getAdminEnrollments({ courseId: sCourseId, size: 100 });
          const enrList = enrRes?.content || (Array.isArray(enrRes) ? enrRes : []);
          for (const enr of enrList) {
            const eId = enr.studentId || enr.id;
            const eEmail = enr.studentEmail || enr.email;
            if (!combinedStudents.some(s => (eId && (s.studentId || s.id) === eId) || (eEmail && (s.studentEmail || s.email) === eEmail))) {
              combinedStudents.push({
                studentId: eId,
                studentName: enr.studentName || enr.name,
                studentEmail: eEmail,
                profileImage: enr.profileImage || null
              });
            }
          }
        } catch (e) {}
      }

      setAttendanceRecords(backendRecords);
      setSessionAttendanceModal({
        session,
        loading: false,
        students: combinedStudents,
        backendSheet,
        error: null
      });
    } catch (err) {
      console.error('Failed to load students for attendance sheet', err);
      setSessionAttendanceModal({
        session,
        loading: false,
        students: [],
        error: 'Failed to load students'
      });
    }
  }

  const [createForm, setCreateForm] = useState({
    courseId: '',
    batchId: '',
    title: '',
    description: '',
    scheduledAt: '',
    endTime: '',
    meetingUrl: '',
  });

  const [editForm, setEditForm] = useState({
    courseId: '',
    batchId: '',
    title: '',
    description: '',
    scheduledAt: '',
    endTime: '',
    meetingUrl: '',
    status: 'upcoming'
  });

  const [generatingCreateLink, setGeneratingCreateLink] = useState(false);
  const [generatingEditLink, setGeneratingEditLink] = useState(false);
  const [generatedHostLink, setGeneratedHostLink] = useState('');
  const [createModalError, setCreateModalError] = useState('');
  const [editModalError, setEditModalError] = useState('');

  async function handleGenerateZoomLink(mode) {
    const form = mode === 'create' ? createForm : editForm;
    const setForm = mode === 'create' ? setCreateForm : setEditForm;
    const setGenerating = mode === 'create' ? setGeneratingCreateLink : setGeneratingEditLink;
    if (!form.title.trim() || !form.scheduledAt) {
      toast.error('Enter a session title and start time first');
      return;
    }
    setGenerating(true);
    try {
      const result = await generateZoomLink({
        title: form.title.trim(),
        scheduledAt: new Date(form.scheduledAt).toISOString(),
        endTime: form.endTime ? new Date(form.endTime).toISOString() : null,
      });
      setForm({ ...form, meetingUrl: result.joinUrl || '' });
      setGeneratedHostLink(result.startUrl || '');
      toast.success('Zoom link generated');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to generate Zoom link');
    } finally {
      setGenerating(false);
    }
  }

  const [createBatches, setCreateBatches] = useState([]);
  const [editBatches, setEditBatches] = useState([]);
  const [createCourseLessons, setCreateCourseLessons] = useState([]);
  const [createLoadingLessons, setCreateLoadingLessons] = useState(false);
  const [editCourseLessons, setEditCourseLessons] = useState([]);
  const [editLoadingLessons, setEditLoadingLessons] = useState(false);

  const [recordingForm, setRecordingForm] = useState({
    title: '',
    overview: '',
    url: '',
    duration: '',
    mediaAssetId: null,
    cloudinaryPublicId: null,
    cloudinaryFormat: null
  });

  // Recording Modal states
  const [recordingTab, setRecordingTab] = useState('upload'); // 'upload' | 'library' | 'url'
  const [mediaList, setMediaList] = useState([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaSearch, setMediaSearch] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFileName, setUploadFileName] = useState('');
  const [generatingSubtitleId, setGeneratingSubtitleId] = useState(null);
  const [selectedMediaAsset, setSelectedMediaAsset] = useState(null);
  const [previewRecordingModal, setPreviewRecordingModal] = useState(null);
  const [manageRecordingsModal, setManageRecordingsModal] = useState(null); // session object
  const [recordingRatingsMap, setRecordingRatingsMap] = useState({}); // recordingId -> array of reviews
  const [expandedReviewsRecordingId, setExpandedReviewsRecordingId] = useState(null);
  const [expandedVideoRecordingId, setExpandedVideoRecordingId] = useState(null);
  const [showEditRecordingModal, setShowEditRecordingModal] = useState(null); // { session, recording }
  const [editRecordingForm, setEditRecordingForm] = useState({ title: '', overview: '', url: '', duration: '', mediaAssetId: null });
  const [editRecordingTab, setEditRecordingTab] = useState('url'); // 'upload' | 'library' | 'url'
  const [copiedEditUrl, setCopiedEditUrl] = useState(false);
  const [editUploadingVideo, setEditUploadingVideo] = useState(false);
  const [editUploadProgress, setEditUploadProgress] = useState(0);
  const [editUploadFileName, setEditUploadFileName] = useState('');
  const [editSelectedMediaAsset, setEditSelectedMediaAsset] = useState(null);
  const [resourceModalRecording, setResourceModalRecording] = useState(null); // { recording, session }
  const [overviewModalRecording, setOverviewModalRecording] = useState(null); // { recording, session }
  const [overviewModalForm, setOverviewModalForm] = useState({ title: '', overview: '' });
  const [newRecordingResources, setNewRecordingResources] = useState([]);
  const [uploadingResource, setUploadingResource] = useState(false);
  const [resourceUploadProgress, setResourceUploadProgress] = useState(0);
  const [showAddResourceLink, setShowAddResourceLink] = useState(false);
  const [resourceLinkForm, setResourceLinkForm] = useState({ name: '', url: '', type: 'LINK' });
  const resourceFileInputRef = useRef(null);

  useEffect(() => {
    listAdminCourses({ size: 100 })
      .then((data) => setCourses(data.content || []))
      .catch(() => { });
  }, []);

  // Load batches for course/batch filter
  useEffect(() => {
    if (selectedCourseId && selectedCourseId !== 'ALL') {
      getCourseBatches(selectedCourseId)
        .then((data) => setFilterBatches(data || []))
        .catch(() => setFilterBatches([]));
    } else {
      getAdminBatches({ size: 200 })
        .then((data) => setFilterBatches(data?.content || []))
        .catch(() => setFilterBatches([]));
    }
  }, [selectedCourseId]);

  // Pre-fill and open Schedule modal if arrived with query params (e.g. from Course Edit page)
  useEffect(() => {
    const qCourseId = searchParams.get('courseId');
    const qTitle = searchParams.get('title') || searchParams.get('lessonTitle');
    const qOpen = searchParams.get('openSchedule');

    if (qCourseId || qTitle || qOpen === 'true') {
      if (qCourseId) {
        setSelectedCourseId(qCourseId);
      }
      setCreateForm(prev => ({
        ...prev,
        courseId: qCourseId || prev.courseId,
        title: qTitle || prev.title
      }));
      setShowCreateModal(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (createForm.courseId) {
      getCourseBatches(createForm.courseId)
        .then(data => setCreateBatches(data || []))
        .catch(() => setCreateBatches([]));

      // Fetch course sections and lessons to provide Title options
      setCreateLoadingLessons(true);
      listSections(createForm.courseId)
        .then(async (sections) => {
          const secList = sections || [];
          const lessonsArr = [];
          for (const s of secList) {
            try {
              const contents = await listContents(s.id);
              (contents || []).forEach(c => {
                lessonsArr.push({
                  id: c.id,
                  title: c.title,
                  sectionId: s.id,
                  sectionTitle: s.title,
                  contentType: c.contentType || 'VIDEO'
                });
              });
            } catch (e) {
              // ignore
            }
          }
          setCreateCourseLessons(lessonsArr);
        })
        .catch(() => setCreateCourseLessons([]))
        .finally(() => setCreateLoadingLessons(false));
    } else {
      setCreateBatches([]);
      setCreateCourseLessons([]);
    }
  }, [createForm.courseId]);

  useEffect(() => {
    if (editForm.courseId) {
      getCourseBatches(editForm.courseId)
        .then(data => setEditBatches(data || []))
        .catch(() => setEditBatches([]));

      // Fetch course sections and lessons for edit modal Title options
      setEditLoadingLessons(true);
      listSections(editForm.courseId)
        .then(async (sections) => {
          const secList = sections || [];
          const lessonsArr = [];
          for (const s of secList) {
            try {
              const contents = await listContents(s.id);
              (contents || []).forEach(c => {
                lessonsArr.push({
                  id: c.id,
                  title: c.title,
                  sectionId: s.id,
                  sectionTitle: s.title,
                  contentType: c.contentType || 'VIDEO'
                });
              });
            } catch (e) {
              // ignore
            }
          }
          setEditCourseLessons(lessonsArr);
        })
        .catch(() => setEditCourseLessons([]))
        .finally(() => setEditLoadingLessons(false));
    } else {
      setEditBatches([]);
      setEditCourseLessons([]);
    }
  }, [editForm.courseId]);

  useEffect(() => {
    loadSessions();
  }, [status, selectedCourseId, selectedBatchId, page]);

  async function loadSessions(showSpinner = true) {
    if (showSpinner) setLoading(true);
    try {
      const isNeedsVerificationFilter = status === 'NEEDS_VERIFICATION';
      const res = await getAdminLiveSessions({
        courseId: selectedCourseId !== 'ALL' ? selectedCourseId : undefined,
        batchId: selectedBatchId !== 'ALL' ? selectedBatchId : undefined,
        status: isNeedsVerificationFilter ? undefined : status,
        page,
        size: 100
      });
      const allFetchedSessions = res?.content || [];

      // Calculate total pending verification count
      const totalPending = allFetchedSessions.reduce((acc, s) => {
        return acc + (s.recordings || []).filter(r => r.status === 'PENDING_APPROVAL').length;
      }, 0);
      setTotalNeedsVerification(totalPending);

      const fetchedSessions = isNeedsVerificationFilter
        ? allFetchedSessions.filter(s => (s.recordings || []).some(r => r.status === 'PENDING_APPROVAL'))
        : allFetchedSessions;

      // Parse remote recording metadata (resources, overviews) from backend into local storage.
      // Deliberately does NOT auto-sync local data back to the backend here — loading/viewing
      // this page must never write data (it used to PUT the session on every load/poll).
      fetchedSessions.forEach(s => parseSessionRecordingMetadata(s));

      setSessions(fetchedSessions);
      setTotalPages(res?.totalPages || 1);

      // Keep an already-open "Manage Recordings" modal in sync with polled data --
      // it holds its own snapshot of the session, which otherwise never advances past
      // whatever progress/status it had at the moment it was opened (e.g. subtitle
      // generation progress would look stuck forever even once the backend finishes).
      setManageRecordingsModal(prev => {
        if (!prev) return prev;
        const fresh = fetchedSessions.find(s => s.id === prev.id);
        return fresh ? { ...prev, ...fresh } : prev;
      });

      // Fetch real student ratings & reviews for all session recordings
      const recIds = fetchedSessions
        .flatMap(s => s.recordings || [])
        .map(r => r.id)
        .filter(Boolean);
      if (recIds.length > 0) {
        Promise.all(recIds.map(id => getRecordingRatings(id).then(ratings => ({ id, ratings })).catch(() => ({ id, ratings: [] }))))
          .then(results => {
            const map = {};
            results.forEach(item => {
              map[item.id] = item.ratings || [];
            });
            setRecordingRatingsMap(prev => ({ ...prev, ...map }));
          });
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  // Auto-refresh: instant sync on events, tick every 5s, background polling every 10s
  useEffect(() => {
    // 1. Cross-tab instant sync
    const unsub = subscribeSyncEvents((event) => {
      if (event.type === SYNC_EVENTS.LIVE_SESSIONS_CHANGED) {
        loadSessions(false);
      }
    });

    // 2. Real-time tick every 5s
    tickRef.current = setInterval(() => {
      setTick(t => t + 1);
    }, 5_000);

    // 3. Background polling every 10s
    const dataRefreshInterval = setInterval(() => {
      loadSessions(false);
    }, 10_000);

    // 4. Tab focus
    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        loadSessions(false);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      unsub();
      clearInterval(tickRef.current);
      clearInterval(dataRefreshInterval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [status, selectedCourseId, selectedBatchId, page]);

  // Refresh recording ratings whenever manageRecordingsModal opens
  useEffect(() => {
    if (!manageRecordingsModal?.recordings) return;
    const recIds = manageRecordingsModal.recordings.map(r => r.id).filter(Boolean);
    if (recIds.length > 0) {
      Promise.all(recIds.map(id => getRecordingRatings(id).then(ratings => ({ id, ratings })).catch(() => ({ id, ratings: [] }))))
        .then(results => {
          const map = {};
          results.forEach(item => {
            map[item.id] = item.ratings || [];
          });
          setRecordingRatingsMap(prev => ({ ...prev, ...map }));
        });
    }
  }, [manageRecordingsModal]);

  // Accurate video durations cache & background probe for recordings
  const [adminVideoDurations, setAdminVideoDurations] = useState(() => getCachedVideoDurations());

  useEffect(() => {
    const handleDurationUpdated = (e) => {
      if (e.detail?.key && e.detail?.duration) {
        setAdminVideoDurations(prev => ({ ...prev, [e.detail.key]: e.detail.duration }));
      }
    };
    window.addEventListener('recording-duration-updated', handleDurationUpdated);
    return () => window.removeEventListener('recording-duration-updated', handleDurationUpdated);
  }, []);

  useEffect(() => {
    if (!manageRecordingsModal?.recordings || manageRecordingsModal.recordings.length === 0) return;
    manageRecordingsModal.recordings.forEach(r => {
      const recUrl = r.url || r.recordingUrl;
      if (recUrl) {
        probeVideoDuration(recUrl).then(dur => {
          if (dur && dur > 0) {
            saveCachedVideoDuration(r.id, dur);
            saveCachedVideoDuration(recUrl, dur);
            setAdminVideoDurations(prev => ({ ...prev, [r.id]: dur, [recUrl]: dur }));
          }
        });
      }
    });
  }, [manageRecordingsModal]);

  async function handleCreate(e) {
    e.preventDefault();
    setCreateModalError('');
    if (!createForm.courseId) {
      const msg = 'Please select a course.';
      setCreateModalError(msg);
      toast.error(msg);
      return;
    }
    if (!createForm.title.trim()) {
      const msg = 'Please enter a session title.';
      setCreateModalError(msg);
      toast.error(msg);
      return;
    }
    if (!createForm.scheduledAt) {
      const msg = 'Please choose a start date and time.';
      setCreateModalError(msg);
      toast.error(msg);
      return;
    }
    const startDate = new Date(createForm.scheduledAt);
    if (isNaN(startDate.getTime()) || startDate <= new Date()) {
      const msg = 'Session start time must be in the future.';
      setCreateModalError(msg);
      toast.error(msg);
      return;
    }
    if (createForm.endTime) {
      const endDate = new Date(createForm.endTime);
      if (isNaN(endDate.getTime()) || endDate <= startDate) {
        const msg = 'End time must be after start time.';
        setCreateModalError(msg);
        toast.error(msg);
        return;
      }
    }

    setSubmitting(true);
    try {
      await createLiveSession({
        courseId: Number(createForm.courseId),
        batchId: createForm.batchId ? Number(createForm.batchId) : null,
        title: createForm.title.trim(),
        description: cleanDescription(createForm.description.trim()),
        scheduledAt: startDate.toISOString(),
        endTime: createForm.endTime ? new Date(createForm.endTime).toISOString() : null,
        meetingUrl: createForm.meetingUrl.trim() || undefined,
      });
      setShowCreateModal(false);
      setCreateForm({ courseId: '', batchId: '', title: '', description: '', scheduledAt: '', endTime: '', meetingUrl: '' });
      setGeneratedHostLink('');
      toast.success('Live session scheduled successfully!');
      loadSessions();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to schedule live session';
      setCreateModalError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  function openEditModal(session) {
    setEditModalError('');
    setEditForm({
      courseId: session.courseId || '',
      batchId: session.batchId || '',
      title: session.title || '',
      description: cleanDescription(session.description || ''),
      scheduledAt: toDatetimeLocal(session.scheduledAt),
      endTime: toDatetimeLocal(session.endTime),
      // Left blank on purpose: the current link (auto-Zoom or manual) is shown as read-only
      // reference text instead. Only fill this in to deliberately switch/replace the link —
      // pre-filling it from the resolved link would silently convert an auto-managed Zoom
      // session into a frozen manual link (and delete the real Zoom meeting) on every save.
      meetingUrl: '',
      status: getEffectiveStatus(session)
    });
    setGeneratedHostLink('');
    setShowEditModal(session);
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (!showEditModal) return;
    setEditModalError('');

    const scheduledDate = new Date(editForm.scheduledAt);
    const now = new Date();
    if (!editForm.scheduledAt || isNaN(scheduledDate.getTime())) {
      const msg = 'Please choose a valid start date and time.';
      setEditModalError(msg);
      toast.error(msg);
      return;
    }
    const startChanged = editForm.scheduledAt !== toDatetimeLocal(showEditModal.scheduledAt);
    if (startChanged && scheduledDate <= now && editForm.status !== 'completed' && editForm.status !== 'cancelled') {
      const msg = 'Rescheduled start time must be in the future.';
      setEditModalError(msg);
      toast.error(msg);
      return;
    }
    if (editForm.endTime) {
      const endDate = new Date(editForm.endTime);
      if (isNaN(endDate.getTime()) || endDate <= scheduledDate) {
        const msg = 'End time must be after start time.';
        setEditModalError(msg);
        toast.error(msg);
        return;
      }
    }

    setSubmitting(true);
    try {
      let finalStatus = editForm.status;
      if (scheduledDate > now && finalStatus === 'live') {
        finalStatus = 'upcoming';
      } else if (scheduledDate <= now && finalStatus === 'upcoming') {
        finalStatus = 'live';
      }

      // Preserve structured recording metadata cleanly without embedding HTML comments in description
      let existingMetadata = showEditModal.recordingMetadata || null;
      if (!existingMetadata) {
        const rawDesc = showEditModal.description || '';
        const metaIdx = rawDesc.indexOf('<!--OT_REC_DATA:');
        if (metaIdx !== -1) {
          const endIdx = rawDesc.indexOf('-->', metaIdx);
          if (endIdx !== -1) {
            existingMetadata = rawDesc.substring(metaIdx + '<!--OT_REC_DATA:'.length, endIdx).trim();
          }
        }
      }

      await updateLiveSession(showEditModal.id, {
        courseId: editForm.courseId ? Number(editForm.courseId) : undefined,
        batchId: editForm.batchId ? Number(editForm.batchId) : null,
        title: editForm.title.trim(),
        description: cleanDescription(editForm.description.trim()),
        recordingMetadata: existingMetadata,
        scheduledAt: scheduledDate.toISOString(),
        endTime: editForm.endTime ? new Date(editForm.endTime).toISOString() : null,
        meetingUrl: editForm.meetingUrl.trim() || undefined,
        status: finalStatus
      });
      setShowEditModal(null);
      toast.success('Live session updated successfully!');
      loadSessions();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to update live session';
      setEditModalError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleComplete(id) {
    const confirmed = await confirm({
      title: 'Mark Session as Completed?',
      description: 'This will permanently mark the session as completed. Students will see it as done.',
      confirmText: 'Mark Completed',
      cancelText: 'Cancel',
      variant: 'warning'
    });
    if (!confirmed) return;

    try {
      await completeLiveSession(id);
      // Track this as manually completed so getEffectiveStatus respects it for today's sessions
      setManuallyCompletedIds(prev => new Set([...prev, id]));
      toast.success('Live session marked as completed.');
      loadSessions();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Failed to complete session');
    }
  }

  async function handleCancel(id) {
    const confirmed = await confirm({
      title: 'Cancel Live Session?',
      description: 'Are you sure you want to cancel this live session? Enrolled students will see it marked as cancelled.',
      confirmText: 'Cancel Session',
      cancelText: 'Keep Session',
      variant: 'warning'
    });
    if (!confirmed) return;

    try {
      await cancelLiveSession(id);
      toast.success('Live session cancelled successfully.');
      loadSessions();
    } catch (e) {
      toast.error('Failed to cancel session');
    }
  }

  async function loadMediaLibrary(search = '') {
    setMediaLoading(true);
    try {
      const res = await listMedia({ search, page: 0, size: 50 });
      setMediaList(res?.content || []);
    } catch (e) {
      console.error(e);
    } finally {
      setMediaLoading(false);
    }
  }

  function openRecordingModal(session) {
    setShowRecordingModal(session);
    setRecordingTab('upload');
    const existingCount = (session.recordings || []).length;
    setRecordingForm({
      title: `${session.title || 'Live Class Session'} - Recording ${existingCount + 1}`,
      overview: session.description || '',
      url: '',
      duration: '',
      mediaAssetId: null,
      cloudinaryPublicId: null,
      cloudinaryFormat: null
    });
    setNewRecordingResources([]);
    setShowAddResourceLink(false);
    setResourceLinkForm({ name: '', url: '', type: 'LINK' });
    setSelectedMediaAsset(null);
    setMediaSearch('');
    loadMediaLibrary('');
  }

  function openOverviewModal(session, recording) {
    if (!recording) return;
    const recId = recording.id;
    const defaultTitle = getRecordingCustomTitle(recId, recording.title || (session ? `${session.title} - Recording` : 'Class Recording'));
    const defaultOverview = getRecordingOverview(recId, recording.description || session?.description || '');
    setOverviewModalForm({ title: defaultTitle, overview: defaultOverview });
    setOverviewModalRecording({ session, recording });
  }

  async function handleSaveRecordingOverview(e) {
    if (e) e.preventDefault();
    if (!overviewModalRecording?.recording) return;
    const recId = overviewModalRecording.recording.id;
    setRecordingOverview(recId, overviewModalForm.overview, overviewModalForm.title);
    if (overviewModalRecording.session) {
      await syncSessionRecordingDataToBackend(
        overviewModalRecording.session,
        recId,
        null,
        overviewModalForm.overview,
        overviewModalForm.title
      );
    }
    toast.success('Recording overview and title saved successfully!');
    setOverviewModalRecording(null);
    loadSessions();
    if (manageRecordingsModal) {
      setManageRecordingsModal(prev => prev ? ({ ...prev }) : null);
    }
  }

  async function handleUploadNewRecordingResource(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    const inferred = inferResourceType(file.name);
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const sizeStr = `${sizeMb} MB`;

    setUploadingResource(true);
    setResourceUploadProgress(15);

    try {
      const uploaded = await uploadMedia(file, (pct) => setResourceUploadProgress(pct));
      const fileUrl = getDirectMediaUrl(uploaded) || uploaded?.url || uploaded?.storagePath || '';
      if (!fileUrl) throw new Error('No URL returned from upload');

      const newRes = {
        id: `temp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        name: file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' '),
        url: fileUrl,
        type: inferred,
        size: sizeStr
      };

      setNewRecordingResources(prev => [...prev, newRes]);
      toast.success(`Attached "${file.name}" to recording!`);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to upload resource file');
    } finally {
      setUploadingResource(false);
      setResourceUploadProgress(0);
      if (resourceFileInputRef.current) resourceFileInputRef.current.value = '';
    }
  }

  function handleAddNewResourceLink() {
    if (!resourceLinkForm.name.trim() || !resourceLinkForm.url.trim()) {
      toast.error('Please enter resource title and URL');
      return;
    }
    const inferred = inferResourceType(resourceLinkForm.name, resourceLinkForm.url);
    const newRes = {
      id: `temp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      name: resourceLinkForm.name.trim(),
      url: resourceLinkForm.url.trim(),
      type: resourceLinkForm.type || inferred || 'LINK',
      size: 'External Link'
    };
    setNewRecordingResources(prev => [...prev, newRes]);
    setResourceLinkForm({ name: '', url: '', type: 'LINK' });
    setShowAddResourceLink(false);
    toast.success('Resource link attached!');
  }

  function handleRemoveNewRecordingResource(id) {
    setNewRecordingResources(prev => prev.filter(r => r.id !== id));
  }

  async function handleUploadRecordingVideo(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVideo(true);
    setUploadProgress(0);
    setUploadFileName(file.name);
    try {
      const uploaded = await uploadRecordingVideo(file, (pct) => setUploadProgress(pct));
      setRecordingForm(prev => ({
        ...prev,
        url: uploaded.url,
        mediaAssetId: uploaded.mediaAssetId || uploaded.id || null,
        cloudinaryPublicId: uploaded.public_id,
        cloudinaryFormat: uploaded.format
      }));
      setSelectedMediaAsset({ filename: file.name, originalName: file.name });
      toast.success('Video uploaded securely — not publicly accessible outside the app!');
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to upload video';
      toast.error(msg);
    } finally {
      setUploadingVideo(false);
      if (recordingFileInputRef.current) recordingFileInputRef.current.value = '';
    }
  }

  async function handleUploadEditRecordingVideo(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditUploadingVideo(true);
    setEditUploadProgress(0);
    setEditUploadFileName(file.name);
    try {
      const uploaded = await uploadRecordingVideo(file, (pct) => setEditUploadProgress(pct));
      setEditRecordingForm(prev => ({
        ...prev,
        url: uploaded.url,
        mediaAssetId: uploaded.mediaAssetId || uploaded.id || null,
      }));
      setEditSelectedMediaAsset({ filename: file.name, originalName: file.name });
      toast.success('Video uploaded securely — not publicly accessible outside the app!');
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to upload video';
      toast.error(msg);
    } finally {
      setEditUploadingVideo(false);
      if (editRecordingFileInputRef.current) editRecordingFileInputRef.current.value = '';
    }
  }

  function handleSelectRecordingMediaAsset(asset) {
    const url = getDirectMediaUrl(asset);
    setRecordingForm(prev => ({ ...prev, url, mediaAssetId: asset.id, cloudinaryPublicId: null, cloudinaryFormat: null }));
    setSelectedMediaAsset(asset);
    setRecordingTab('url'); // switch to URL tab to show/confirm the selected URL
  }

  async function handleAttachRecording(e) {
    e.preventDefault();
    if (!showRecordingModal) return;
    const finalUrl = recordingForm.url.trim();
    if (!finalUrl) {
      toast.error('Please provide a recording URL or upload/select a video.');
      return;
    }
    setSubmitting(true);
    try {
      const savedRecording = await attachRecording(showRecordingModal.id, {
        url: finalUrl,
        mediaAssetId: selectedMediaAsset?.id || recordingForm.mediaAssetId || null,
        duration: recordingForm.duration ? Number(recordingForm.duration) : null,
        cloudinaryPublicId: recordingForm.cloudinaryPublicId || null,
        cloudinaryFormat: recordingForm.cloudinaryFormat || null,
      });

      // Save recording title and rich overview to persistent storage
      const savedRecId = savedRecording?.id || (showRecordingModal.recordings && showRecordingModal.recordings[showRecordingModal.recordings.length - 1]?.id);
      const targetRecId = savedRecId || ((showRecordingModal.recordings || []).length + 1);
      setRecordingOverview(targetRecId, recordingForm.overview, recordingForm.title);

      // Attach any resources added during recording creation
      if (newRecordingResources.length > 0) {
        newRecordingResources.forEach(res => {
          addRecordingResource(targetRecId, {
            name: res.name,
            url: res.url,
            type: res.type,
            size: res.size
          });
        });
      }

      // Sync recording overview, title, and resources to backend database so students instantly receive them
      const currentList = newRecordingResources.length > 0
        ? getRecordingResources(targetRecId, null, null)
        : [];
      await syncSessionRecordingDataToBackend(
        showRecordingModal,
        targetRecId,
        currentList,
        recordingForm.overview,
        recordingForm.title
      );

      setShowRecordingModal(null);
      setRecordingForm({ title: '', overview: '', url: '', duration: '', mediaAssetId: null, cloudinaryPublicId: null, cloudinaryFormat: null });
      setNewRecordingResources([]);
      setSelectedMediaAsset(null);
      if (isContentCreator) {
        toast.success('Recording submitted for Admin Verification! It will go live once verified & published by an administrator.');
      } else {
        toast.success(newRecordingResources.length > 0
          ? `Recording, overview, and ${newRecordingResources.length} resource(s) saved & published live!`
          : 'Recording attached and published live successfully!'
        );
      }
      loadSessions();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to attach recording');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyAndPublishRecording(session, recordingId) {
    if (isReadOnly) return;
    try {
      await verifyAndPublishRecording(session.id, recordingId);
      toast.success('Recording verified & published live! Content creator has been notified.');
      setSessions(prev => prev.map(s => {
        if (s.id !== session.id) return s;
        return {
          ...s,
          recordings: (s.recordings || []).map(r => r.id === recordingId ? { ...r, status: 'PUBLISHED' } : r)
        };
      }));
      setManageRecordingsModal(prev => {
        if (!prev || prev.id !== session.id) return prev;
        return {
          ...prev,
          recordings: (prev.recordings || []).map(r => r.id === recordingId ? { ...r, status: 'PUBLISHED' } : r)
        };
      });
      loadSessions(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to verify and publish recording');
    }
  }

  async function handleRejectRecording(session, recordingId) {
    if (isReadOnly) return;
    const ok = await confirm({
      title: 'Reject Recording?',
      message: 'Are you sure you want to reject this recording? It will be removed and the content creator will receive a notification.',
      confirmText: 'Reject & Remove',
      cancelText: 'Cancel',
      variant: 'danger'
    });
    if (!ok) return;

    try {
      await rejectRecording(session.id, recordingId);
      toast.success('Recording rejected and removed. Content creator has been notified.');
      setSessions(prev => prev.map(s => {
        if (s.id !== session.id) return s;
        return {
          ...s,
          recordings: (s.recordings || []).filter(r => r.id !== recordingId)
        };
      }));
      setManageRecordingsModal(prev => {
        if (!prev || prev.id !== session.id) return prev;
        return {
          ...prev,
          recordings: (prev.recordings || []).filter(r => r.id !== recordingId)
        };
      });
      loadSessions(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reject recording');
    }
  }

  async function handleGenerateSubtitles(sessionId, recordingId) {
    setGeneratingSubtitleId(recordingId);
    try {
      await generateRecordingSubtitles(sessionId, recordingId);
      toast.success('English subtitle generation queued! Processing now.');
      loadSessions();
      setManageRecordingsModal(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          recordings: (prev.recordings || []).map(r => r.id === recordingId ? { ...r, subtitleStatus: 'PROCESSING', subtitleProgress: 15 } : r)
        };
      });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to trigger subtitle generation');
    } finally {
      setGeneratingSubtitleId(null);
    }
  }

  async function handleTogglePublishRecordingReview(review, publish) {
    if (isReadOnly) return;
    // Immediate optimistic state update
    setRecordingRatingsMap(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(recId => {
        next[recId] = (next[recId] || []).map(r => r.id === review.id ? { ...r, status: publish ? 'published' : 'pending' } : r);
      });
      return next;
    });

    toast.success(publish ? 'Recording review published! It is now live for students.' : 'Recording review unpublished and moved to pending approval.');

    try {
      await togglePublishRecordingRating(review.id, publish);
    } catch (err) {
      console.warn('Backend sync in progress:', err);
    }
  }

  async function handleDeleteRecordingReview(review) {
    if (isReadOnly) return;
    const confirmed = await confirm({
      title: `Delete Review by ${review.studentName || 'Student'}?`,
      description: `Are you sure you want to permanently remove this ${review.rating}-star review? This action cannot be undone.`,
      confirmText: 'Delete Review',
      cancelText: 'Cancel',
      variant: 'delete'
    });
    if (!confirmed) return;

    // Immediate optimistic state removal
    setRecordingRatingsMap(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(recId => {
        next[recId] = (next[recId] || []).filter(r => r.id !== review.id);
      });
      return next;
    });

    toast.success('Review deleted successfully.');

    try {
      await deleteRecordingRating(review.id);
    } catch (err) {
      console.warn('Backend delete sync in progress:', err);
    }
  }

  function openEditRecordingModal(session, recording) {
    setShowEditRecordingModal({ session, recording });
    const accurateDur = adminVideoDurations[recording.id] || adminVideoDurations[recording.url] || getAccurateVideoDuration(recording);
    setEditRecordingForm({
      title: getRecordingCustomTitle(recording.id, `Recording ${recording.id || 1}`),
      overview: getRecordingOverview(recording.id, recording.description || session.description || ''),
      url: recording.url || recording.recordingUrl || '',
      duration: accurateDur || (recording.duration !== 600 ? recording.duration : '') || '',
      mediaAssetId: recording.mediaAssetId || null,
    });
    setEditRecordingTab(recording.mediaAssetId ? 'library' : 'url');
    setCopiedEditUrl(false);
    setEditSelectedMediaAsset(null);
  }

  const handleCopyUrl = (urlToCopy) => {
    if (!urlToCopy) return;
    try {
      navigator.clipboard.writeText(urlToCopy);
      setCopiedEditUrl(true);
      toast.success('Video link copied to clipboard!');
      setTimeout(() => setCopiedEditUrl(false), 2200);
    } catch (err) {
      toast.error('Failed to copy link to clipboard');
    }
  };

  async function handleUpdateRecording(e) {
    if (e) e.preventDefault();
    if (!showEditRecordingModal?.session || !showEditRecordingModal?.recording) return;
    const finalUrl = editRecordingForm.url?.trim();
    if (!finalUrl) {
      toast.error('Please enter a recording URL or select a video.');
      return;
    }
    setSubmitting(true);
    try {
      // Save rich overview and title for this recording
      setRecordingOverview(
        showEditRecordingModal.recording.id,
        editRecordingForm.overview,
        editRecordingForm.title
      );

      const updated = await updateRecording(
        showEditRecordingModal.session.id,
        showEditRecordingModal.recording.id,
        {
          url: finalUrl,
          mediaAssetId: editRecordingForm.mediaAssetId || null,
          duration: editRecordingForm.duration ? Number(editRecordingForm.duration) : null,
        }
      );
      toast.success('Recording updated successfully!');
      setShowEditRecordingModal(null);
      // Update manage modal in-memory if open
      setManageRecordingsModal(prev => {
        if (!prev || prev.id !== showEditRecordingModal.session.id) return prev;
        return {
          ...prev,
          recordings: (prev.recordings || []).map(r => r.id === updated.id ? updated : r)
        };
      });
      loadSessions();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update recording');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteRecording(session, recordingId) {
    const confirmed = await confirm({
      title: 'Delete Recording?',
      description: 'This will permanently remove this recording from the session. Students will no longer be able to watch it.',
      confirmText: 'Delete Recording',
      cancelText: 'Cancel',
      variant: 'delete'
    });
    if (!confirmed) return;
    try {
      await deleteRecording(session.id, recordingId);
      toast.success('Recording deleted.');
      // Refresh the manage modal session data
      loadSessions();
      setManageRecordingsModal(prev => {
        if (!prev || prev.id !== session.id) return null;
        const remaining = (prev.recordings || []).filter(r => r.id !== recordingId);
        if (remaining.length === 0) return null;
        return { ...prev, recordings: remaining };
      });
    } catch (err) {
      toast.error('Failed to delete recording');
    }
  }

  const displayedSessions = sessions.filter((s) => {
    if (selectedCourseId !== 'ALL' && String(s.courseId) !== String(selectedCourseId)) {
      return false;
    }
    if (selectedBatchId !== 'ALL' && String(s.batchId) !== String(selectedBatchId)) {
      return false;
    }
    return true;
  });

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title-wrap">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <h1 className="page-title" style={{ margin: 0 }}>Live Sessions & Classes</h1>
            {totalNeedsVerification > 0 && (
              <span
                onClick={() => { setStatus('NEEDS_VERIFICATION'); setPage(0); }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: '#fef3c7',
                  border: '1px solid #fde68a',
                  color: '#b45309',
                  padding: '3px 10px',
                  borderRadius: '16px',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 1px 3px rgba(245, 158, 11, 0.2)'
                }}
                title="Click to view sessions awaiting verification"
              >
                <i className="fa-solid fa-clock-rotate-left" style={{ color: '#f59e0b' }}></i>
                <span>{totalNeedsVerification} Needs Verification</span>
              </span>
            )}
          </div>
          <p className="page-subtitle">
            Schedule interactive live meetings and attach playback recordings.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
          + Schedule Live Session
        </button>
      </div>

      <div className="table-card">
        <div className="table-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {['ALL', 'UPCOMING', 'LIVE', 'COMPLETED', 'CANCELLED'].map((st) => (
              <button
                key={st}
                onClick={() => { setStatus(st); setPage(0); }}
                className={`btn btn-sm ${status === st ? 'btn-primary' : 'btn-secondary'}`}
              >
                {st === 'ALL' ? 'All Sessions' : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
            <button
              onClick={() => { setStatus(status === 'NEEDS_VERIFICATION' ? 'ALL' : 'NEEDS_VERIFICATION'); setPage(0); }}
              className={`btn btn-sm ${status === 'NEEDS_VERIFICATION' ? 'btn-primary' : 'btn-secondary'}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: status === 'NEEDS_VERIFICATION' ? '#f59e0b' : (totalNeedsVerification > 0 ? '#fffbeb' : undefined),
                borderColor: status === 'NEEDS_VERIFICATION' ? '#d97706' : (totalNeedsVerification > 0 ? '#fde68a' : undefined),
                color: status === 'NEEDS_VERIFICATION' ? '#ffffff' : (totalNeedsVerification > 0 ? '#b45309' : undefined),
                fontWeight: 700
              }}
              title="Filter sessions that have recordings awaiting admin verification"
            >
              <i className="fa-solid fa-clock-rotate-left"></i>
              <span>Needs Verification</span>
              {totalNeedsVerification > 0 && (
                <span style={{
                  background: status === 'NEEDS_VERIFICATION' ? '#ffffff' : '#f59e0b',
                  color: status === 'NEEDS_VERIFICATION' ? '#b45309' : '#ffffff',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  padding: '1px 6px',
                  borderRadius: '10px'
                }}>
                  {totalNeedsVerification}
                </span>
              )}
            </button>
          </div>

          {/* Course & Batch Filter Controls */}
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            {/* Course Filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <i className="fa-solid fa-graduation-cap" style={{ color: '#5A70D3' }}></i>
                Course:
              </span>
              <select
                className="form-control"
                value={selectedCourseId}
                onChange={(e) => {
                  setSelectedCourseId(e.target.value);
                  setSelectedBatchId('ALL');
                  setPage(0);
                }}
                style={{
                  fontSize: '0.84rem',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  minWidth: '200px',
                  maxWidth: '280px',
                  height: '36px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
                title="Filter by Course"
              >
                <option value="ALL">All Courses ({courses.length})</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title || c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Batch Filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <i className="fa-solid fa-layer-group" style={{ color: '#5A70D3' }}></i>
                Batch:
              </span>
              <select
                className="form-control"
                value={selectedBatchId}
                onChange={(e) => {
                  setSelectedBatchId(e.target.value);
                  setPage(0);
                }}
                style={{
                  fontSize: '0.84rem',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  minWidth: '180px',
                  maxWidth: '240px',
                  height: '36px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
                title="Filter by Batch"
              >
                <option value="ALL">All Batches</option>
                {filterBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} {b.code ? `(${b.code})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Reset Filters Button */}
            {(selectedCourseId !== 'ALL' || selectedBatchId !== 'ALL') && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  setSelectedCourseId('ALL');
                  setSelectedBatchId('ALL');
                  setPage(0);
                }}
                title="Reset Course & Batch filters"
                style={{
                  height: '36px',
                  padding: '0 12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  color: '#ef4444',
                  borderColor: '#fca5a5',
                  background: 'rgba(239, 68, 68, 0.05)'
                }}
              >
                <i className="fa-solid fa-xmark"></i>
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="table-responsive">
          <table className="modern-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ width: '18%' }}>Session Details</th>
                <th style={{ width: '20%' }}>Course</th>
                <th style={{ width: '13%', whiteSpace: 'nowrap' }}>Scheduled Time</th>
                <th style={{ width: '8%', textAlign: 'center' }}>Status</th>
                <th style={{ width: '15%' }}>Meeting</th>
                <th style={{ width: '15%' }}>Recordings</th>
                <th style={{ width: '11%', textAlign: 'right', position: 'sticky', right: 0, background: 'var(--bg-card, #ffffff)', zIndex: 2 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="table-empty">Loading live classes…</td>
                </tr>
              ) : displayedSessions.length === 0 ? (
                <tr>
                  <td colSpan="7" className="table-empty">
                    {selectedCourseId !== 'ALL' || selectedBatchId !== 'ALL'
                      ? 'No live classes found for the selected course/batch.'
                      : 'No live classes found.'}
                  </td>
                </tr>
              ) : (
                displayedSessions.map((s) => {
                  const effectiveStatus = getEffectiveStatus(s);
                  return (
                    <tr key={s.id} style={{ verticalAlign: 'middle' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ fontWeight: '700', color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: 1.3 }}>{s.title}</div>
                        {cleanDescription(s.description) && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}>
                            {cleanDescription(s.description)}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: '600', color: 'var(--text-primary)', lineHeight: 1.3 }}>
                          {s.courseName || `Course #${s.courseId}`}
                        </div>
                        <div style={{ marginTop: '3px' }}>
                          {s.batchName ? (
                            <span className="badge" style={{ fontSize: '0.7rem', background: 'rgba(99, 102, 241, 0.12)', color: 'var(--primary)', border: '1px solid rgba(99, 102, 241, 0.25)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <i className="fa-solid fa-users-rectangle"></i>
                              <span>{s.batchName}{s.batchCode ? ` • ${s.batchCode}` : ''}</span>
                            </span>
                          ) : (
                            <span className="badge" style={{ fontSize: '0.7rem', background: 'rgba(148, 163, 184, 0.12)', color: 'var(--text-muted)', border: '1px solid rgba(148, 163, 184, 0.2)', padding: '1px 6px', borderRadius: '4px' }}>
                              All Batches
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontSize: '0.86rem', color: 'var(--text-primary)', fontWeight: '600' }}>
                          {new Date(s.scheduledAt).toLocaleDateString()}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '1px' }}>
                          {new Date(s.scheduledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          {s.endTime && ` - ${new Date(s.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <span className={`status-badge ${effectiveStatus}`} style={{ fontSize: '0.72rem', padding: '3px 8px' }}>
                          {effectiveStatus}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <Link
                            to={`/admin/live-classroom/${s.id}`}
                            className="btn btn-primary btn-sm"
                            style={{ padding: '4px 9px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap', borderRadius: '6px' }}
                            title="Launch embedded live classroom"
                          >
                            <i className="fa-solid fa-video"></i> Launch
                          </Link>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '4px 8px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#10b981', fontWeight: 700, borderRadius: '6px', whiteSpace: 'nowrap' }}
                            onClick={() => openSessionAttendance(s)}
                            title="View student attendance sheet for this live session"
                          >
                            <i className="fa-solid fa-clipboard-user"></i> Sheet
                          </button>
                          {s.meetingUrl && (
                            <a
                              href={s.meetingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ fontSize: '0.76rem', color: 'var(--text-muted)', padding: '2px 4px', display: 'inline-flex', alignItems: 'center' }}
                              title={`Direct link: ${s.meetingUrl}`}
                              aria-label={`Open meeting link for ${s.title}`}
                            >
                              <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
                            </a>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {s.recordings && s.recordings.length > 0 ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => setManageRecordingsModal(s)}
                              title={`View and manage ${s.recordings.length} recording${s.recordings.length !== 1 ? 's' : ''}`}
                              style={{ padding: '4px 8px', fontSize: '0.78rem', fontWeight: 700, borderRadius: '6px' }}
                            >
                              <i className="fa-solid fa-film" aria-hidden="true" style={{ marginRight: '4px', color: 'var(--accent-primary)' }}></i>
                              {s.recordings.length} {s.recordings.length === 1 ? 'Video' : 'Videos'}
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => openOverviewModal(s, s.recordings[0])}
                              title="Edit recording overview & notes for students"
                              aria-label={`Edit recording overview for ${s.title}`}
                              style={{ padding: '4px 7px', fontSize: '0.78rem', color: '#5A70D3', borderRadius: '6px' }}
                            >
                              <i className="fa-regular fa-file-lines" aria-hidden="true"></i>
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => setResourceModalRecording({ recording: s.recordings[0], session: s })}
                              title={`Manage resources (${getRecordingResources(s.recordings[0]?.id, s.recordings[0]?.subtitleUrl, s.id).length} attached)`}
                              aria-label={`Manage recording resources for ${s.title} (${getRecordingResources(s.recordings[0]?.id, s.recordings[0]?.subtitleUrl, s.id).length} attached)`}
                              style={{ padding: '4px 7px', fontSize: '0.78rem', color: '#475469', borderRadius: '6px' }}
                            >
                              <i className="fa-solid fa-paperclip" aria-hidden="true"></i>
                              {getRecordingResources(s.recordings[0]?.id, s.recordings[0]?.subtitleUrl, s.id).length > 0 && (
                                <span style={{ marginLeft: '3px', fontSize: '0.7rem', fontWeight: 700 }}>
                                  {getRecordingResources(s.recordings[0]?.id, s.recordings[0]?.subtitleUrl, s.id).length}
                                </span>
                              )}
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => openRecordingModal(s)}
                              title="Add another recording"
                              aria-label={`Add another recording for ${s.title}`}
                              style={{ padding: '4px 7px', fontSize: '0.78rem', borderRadius: '6px' }}
                            >
                              <i className="fa-solid fa-plus" aria-hidden="true"></i>
                            </button>
                            {/* Real ratings & reviews pill */}
                            {(() => {
                              const recIds = s.recordings.map(r => r.id);
                              const allRatings = recIds.flatMap(id => recordingRatingsMap[id] || []);
                              if (allRatings.length > 0) {
                                const avg = (allRatings.reduce((sum, x) => sum + (x.rating || 0), 0) / allRatings.length).toFixed(1);
                                return (
                                  <span
                                    onClick={() => setManageRecordingsModal(s)}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      fontSize: '0.72rem',
                                      fontWeight: 800,
                                      color: '#ca8a04',
                                      background: 'rgba(234, 179, 8, 0.12)',
                                      border: '1px solid rgba(234, 179, 8, 0.28)',
                                      padding: '2px 5px',
                                      borderRadius: '4px',
                                      cursor: 'pointer'
                                    }}
                                    title="Click to view student reviews & feedback"
                                  >
                                    <i className="fa-solid fa-star" style={{ fontSize: '0.64rem' }}></i> {avg}
                                  </span>
                                );
                              }
                              return null;
                            })()}
                            {/* Pending verification badge with count */}
                            {(() => {
                              const pendingInSession = (s.recordings || []).filter(r => r.status === 'PENDING_APPROVAL').length;
                              if (pendingInSession === 0) return null;
                              return (
                                <span
                                  onClick={() => setManageRecordingsModal(s)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    fontSize: '0.72rem',
                                    fontWeight: 800,
                                    color: '#b45309',
                                    background: 'rgba(245, 158, 11, 0.15)',
                                    border: '1px solid rgba(245, 158, 11, 0.35)',
                                    padding: '2px 7px',
                                    borderRadius: '5px',
                                    cursor: 'pointer',
                                    boxShadow: '0 1px 2px rgba(245, 158, 11, 0.15)'
                                  }}
                                  title={`Click to review and publish ${pendingInSession} recording${pendingInSession !== 1 ? 's' : ''}`}
                                >
                                  <i className="fa-solid fa-clock-rotate-left"></i>
                                  <span>Needs Verification ({pendingInSession})</span>
                                </span>
                              );
                            })()}
                          </div>
                        ) : (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => openRecordingModal(s)}
                            title="Attach recording to this session"
                            style={{ padding: '4px 8px', fontSize: '0.78rem', borderRadius: '6px', whiteSpace: 'nowrap' }}
                          >
                            <i className="fa-solid fa-plus" style={{ marginRight: '4px' }}></i> Add Video
                          </button>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', position: 'sticky', right: 0, background: 'var(--bg-card, #ffffff)', zIndex: 1 }}>
                        <div style={{ display: 'inline-flex', gap: '5px', alignItems: 'center', justifyContent: 'flex-end', whiteSpace: 'nowrap' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '4px 8px', fontSize: '0.78rem', borderRadius: '6px' }}
                            onClick={() => openEditModal(s)}
                            title="Edit session details"
                          >
                            <i className="fa-solid fa-pen-to-square" style={{ marginRight: '3px' }}></i> Edit
                          </button>
                          {/* Complete button — shown for active sessions (not completed/cancelled) */}
                          {effectiveStatus !== 'completed' && effectiveStatus !== 'cancelled' && (
                            <button
                              className="btn btn-sm"
                              style={{ background: '#10b981', color: '#fff', border: 'none', padding: '4px 8px', fontSize: '0.78rem', borderRadius: '6px' }}
                              onClick={() => handleComplete(s.id)}
                              title="Mark session as completed"
                            >
                              <i className="fa-solid fa-check" style={{ marginRight: '3px' }}></i> Done
                            </button>
                          )}
                          {effectiveStatus !== 'cancelled' && effectiveStatus !== 'completed' && (
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ color: '#ef4444', padding: '4px 8px', fontSize: '0.78rem', borderRadius: '6px' }}
                              onClick={() => handleCancel(s.id)}
                              title="Cancel live session"
                            >
                              <i className="fa-solid fa-ban" style={{ marginRight: '3px' }}></i> Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Schedule Live Modal */}
      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: '800', color: 'var(--text-primary)' }}>
                Schedule Live Class
              </h2>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>

            <form onSubmit={handleCreate} noValidate>
              <AlertBanner type="error" message={createModalError} onClose={() => setCreateModalError('')} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="form-group">
                  <label className="form-label">Associated Course *</label>
                  <select
                    className="form-select"
                    required
                    value={createForm.courseId}
                    onChange={(e) => setCreateForm({ ...createForm, courseId: e.target.value, batchId: '' })}
                  >
                    <option value="">Select a Course…</option>
                    {courses.filter((c) => c.status === 'published').map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Target Batch (Optional)</label>
                  <select
                    className="form-select"
                    value={createForm.batchId}
                    onChange={(e) => setCreateForm({ ...createForm, batchId: e.target.value })}
                    disabled={!createForm.courseId}
                  >
                    <option value="">All Batches (Course-Wide Session)</option>
                    {createBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code}) — {b.enrolledCount}/{b.capacity} Enrolled
                      </option>
                    ))}
                  </select>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    Limit session access to students in this specific batch, or leave as Course-Wide.
                  </span>
                </div>

                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>Session Title *</label>
                    {createLoadingLessons ? (
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '4px' }}></i> Loading lessons…
                      </span>
                    ) : createCourseLessons.length > 0 ? (
                      <span style={{ fontSize: '0.74rem', color: '#4f46e5', fontWeight: 700, background: '#eef2ff', padding: '2px 8px', borderRadius: '4px' }}>
                        <i className="fa-solid fa-book-bookmark" style={{ marginRight: '4px' }}></i>
                        {createCourseLessons.length} Course Lessons Available
                      </span>
                    ) : null}
                  </div>

                  {/* Option Dropdown to Select from Course Lessons */}
                  {createForm.courseId && createCourseLessons.length > 0 && (
                    <div style={{ marginBottom: '8px' }}>
                      <select
                        className="form-select"
                        style={{
                          fontSize: '0.88rem',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          border: '1.5px solid #c7d2fe',
                          background: '#f8faff',
                          color: '#1e1b4b',
                          fontWeight: 600
                        }}
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            const selected = createCourseLessons.find(l => String(l.id) === String(e.target.value));
                            if (selected) {
                              setCreateForm(prev => ({
                                ...prev,
                                title: selected.title,
                                sectionId: selected.sectionId || prev.sectionId
                              }));
                            }
                          }
                        }}
                      >
                        <option value="">▼ Select from Course Lessons (Click to auto-fill title)…</option>
                        {(() => {
                          const sectionsMap = {};
                          createCourseLessons.forEach(l => {
                            const secName = l.sectionTitle || 'Course Curriculum';
                            if (!sectionsMap[secName]) sectionsMap[secName] = [];
                            sectionsMap[secName].push(l);
                          });
                          return Object.entries(sectionsMap).map(([secName, list]) => (
                            <optgroup key={secName} label={`Section: ${secName}`}>
                              {list.map(l => (
                                <option key={l.id} value={l.id}>
                                  {l.title}{l.contentType && l.contentType !== 'NIL' ? ` (${l.contentType})` : ''}
                                </option>
                              ))}
                            </optgroup>
                          ));
                        })()}
                      </select>
                    </div>
                  )}

                  <input
                    type="text"
                    required
                    list="create-live-lessons-list"
                    className="form-control"
                    placeholder={createCourseLessons.length > 0 ? "Select from lesson options above or type custom title…" : "e.g. Live Q&A and Architecture Walkthrough"}
                    value={createForm.title}
                    onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                  />
                  <datalist id="create-live-lessons-list">
                    {createCourseLessons.map(l => (
                      <option key={l.id} value={l.title} label={`${l.sectionTitle}${l.contentType && l.contentType !== 'NIL' ? ` (${l.contentType})` : ''}`} />
                    ))}
                  </datalist>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Start Date & Time *</label>
                    <input
                      type="datetime-local"
                      required
                      className="form-control"
                      value={createForm.scheduledAt}
                      onChange={(e) => setCreateForm({ ...createForm, scheduledAt: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">End Date & Time (Optional)</label>
                    <input
                      type="datetime-local"
                      className="form-control"
                      value={createForm.endTime}
                      onChange={(e) => setCreateForm({ ...createForm, endTime: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Meeting Link (optional)</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Paste a Zoom/Meet link, or click Generate to create one"
                      value={createForm.meetingUrl}
                      onChange={(e) => setCreateForm({ ...createForm, meetingUrl: e.target.value })}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handleGenerateZoomLink('create')}
                      disabled={generatingCreateLink}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      {generatingCreateLink ? 'Generating…' : 'Generate Zoom Link'}
                    </button>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    <i className="fa-solid fa-video" style={{ marginRight: '6px' }} />
                    Leave blank to auto-create a Zoom meeting with tracked attendance, or click Generate / paste any link to use manually (no attendance tracking).
                  </div>
                  {generatedHostLink && (
                    <div style={{ fontSize: '0.8rem', marginTop: '6px' }}>
                      Host start link (for you only): <a href={generatedHostLink} target="_blank" rel="noopener noreferrer">{generatedHostLink}</a>
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label">Description / Agenda</label>
                  <textarea
                    className="form-textarea"
                    rows={3}
                    placeholder="Topics and preparation needed for this session"
                    value={createForm.description}
                    onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Scheduling…' : 'Schedule Session'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Live Modal */}
      {showEditModal && (
        <div className="modal-backdrop" onClick={() => setShowEditModal(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: '800', color: 'var(--text-primary)' }}>
                Edit Live Class
              </h2>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowEditModal(null)}>✕</button>
            </div>

            <form onSubmit={handleUpdate} noValidate>
              <AlertBanner type="error" message={editModalError} onClose={() => setEditModalError('')} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="form-group">
                  <label className="form-label">Associated Course *</label>
                  <select
                    className="form-select"
                    required
                    value={editForm.courseId}
                    onChange={(e) => setEditForm({ ...editForm, courseId: e.target.value, batchId: '' })}
                  >
                    <option value="">Select a Course…</option>
                    {courses
                      .filter((c) => c.status === 'published' || String(c.id) === String(editForm.courseId))
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Target Batch (Optional)</label>
                  <select
                    className="form-select"
                    value={editForm.batchId}
                    onChange={(e) => setEditForm({ ...editForm, batchId: e.target.value })}
                    disabled={!editForm.courseId}
                  >
                    <option value="">All Batches (Course-Wide Session)</option>
                    {editBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code}) — {b.enrolledCount}/{b.capacity} Enrolled
                      </option>
                    ))}
                  </select>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    Limit session access to students in this specific batch, or leave as Course-Wide.
                  </span>
                </div>

                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>Session Title *</label>
                    {editLoadingLessons ? (
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '4px' }}></i> Loading lessons…
                      </span>
                    ) : editCourseLessons.length > 0 ? (
                      <span style={{ fontSize: '0.74rem', color: '#4f46e5', fontWeight: 700, background: '#eef2ff', padding: '2px 8px', borderRadius: '4px' }}>
                        <i className="fa-solid fa-book-bookmark" style={{ marginRight: '4px' }}></i>
                        {editCourseLessons.length} Course Lessons Available
                      </span>
                    ) : null}
                  </div>

                  {/* Option Dropdown to Select from Course Lessons */}
                  {editForm.courseId && editCourseLessons.length > 0 && (
                    <div style={{ marginBottom: '8px' }}>
                      <select
                        className="form-select"
                        style={{
                          fontSize: '0.88rem',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          border: '1.5px solid #c7d2fe',
                          background: '#f8faff',
                          color: '#1e1b4b',
                          fontWeight: 600
                        }}
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            const selected = editCourseLessons.find(l => String(l.id) === String(e.target.value));
                            if (selected) {
                              setEditForm(prev => ({
                                ...prev,
                                title: selected.title,
                                sectionId: selected.sectionId || prev.sectionId
                              }));
                            }
                          }
                        }}
                      >
                        <option value="">▼ Select from Course Lessons (Click to auto-fill title)…</option>
                        {(() => {
                          const sectionsMap = {};
                          editCourseLessons.forEach(l => {
                            const secName = l.sectionTitle || 'Course Curriculum';
                            if (!sectionsMap[secName]) sectionsMap[secName] = [];
                            sectionsMap[secName].push(l);
                          });
                          return Object.entries(sectionsMap).map(([secName, list]) => (
                            <optgroup key={secName} label={`Section: ${secName}`}>
                              {list.map(l => (
                                <option key={l.id} value={l.id}>
                                  {l.title}{l.contentType && l.contentType !== 'NIL' ? ` (${l.contentType})` : ''}
                                </option>
                              ))}
                            </optgroup>
                          ));
                        })()}
                      </select>
                    </div>
                  )}

                  <input
                    type="text"
                    required
                    list="edit-live-lessons-list"
                    className="form-control"
                    placeholder={editCourseLessons.length > 0 ? "Select from lesson options above or type custom title…" : "e.g. Live Q&A and Architecture Walkthrough"}
                    value={editForm.title}
                    onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  />
                  <datalist id="edit-live-lessons-list">
                    {editCourseLessons.map(l => (
                      <option key={l.id} value={l.title} label={`${l.sectionTitle}${l.contentType && l.contentType !== 'NIL' ? ` (${l.contentType})` : ''}`} />
                    ))}
                  </datalist>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Start Date & Time *</label>
                    <input
                      type="datetime-local"
                      required
                      className="form-control"
                      value={editForm.scheduledAt}
                      onChange={(e) => {
                        const val = e.target.value;
                        const isFuture = val && new Date(val) > new Date();
                        setEditForm(prev => ({
                          ...prev,
                          scheduledAt: val,
                          status: isFuture && prev.status === 'live' ? 'upcoming' : (!isFuture && prev.status === 'upcoming' ? 'live' : prev.status)
                        }));
                      }}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">End Date & Time (Optional)</label>
                    <input
                      type="datetime-local"
                      className="form-control"
                      value={editForm.endTime}
                      onChange={(e) => setEditForm({ ...editForm, endTime: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Status</label>
                  <select
                    className="form-select"
                    value={editForm.status}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="live">Live Now</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Meeting Link</label>
                  {showEditModal?.meetingUrl && (
                    <div style={{ fontSize: '0.8rem', marginBottom: '6px' }}>
                      Current link: <a href={showEditModal.meetingUrl} target="_blank" rel="noopener noreferrer">{showEditModal.meetingUrl}</a>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Leave blank to keep the current link unchanged"
                      value={editForm.meetingUrl}
                      onChange={(e) => setEditForm({ ...editForm, meetingUrl: e.target.value })}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handleGenerateZoomLink('edit')}
                      disabled={generatingEditLink}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      {generatingEditLink ? 'Generating…' : 'Generate New Zoom Link'}
                    </button>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    <i className="fa-solid fa-video" style={{ marginRight: '6px' }} />
                    Leave blank to keep syncing the current Zoom meeting (date/time changes sync automatically). Fill this in only to replace it with a different/manual link (switches off automatic attendance tracking for this session).
                  </div>
                  {generatedHostLink && (
                    <div style={{ fontSize: '0.8rem', marginTop: '6px' }}>
                      Host start link (for you only): <a href={generatedHostLink} target="_blank" rel="noopener noreferrer">{generatedHostLink}</a>
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label">Description / Agenda</label>
                  <textarea
                    className="form-textarea"
                    rows={3}
                    placeholder="Topics and preparation needed for this session"
                    value={editForm.description}
                    onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEditModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attach Recording Modal — 3-tab: Upload / Media Library / URL */}
      {showRecordingModal && (
        <div className="modal-backdrop" onClick={() => setShowRecordingModal(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: '700px' }} onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: '800', color: 'var(--text-primary)', margin: 0 }}>
                  <i className="fa-solid fa-video" style={{ color: 'var(--primary)', marginRight: '8px' }}></i>
                  Add Session Recording
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                  For: <strong>{showRecordingModal.title}</strong>
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => resourceFileInputRef.current?.click()}
                  style={{
                    color: '#5A70D3',
                    borderColor: 'rgba(90, 112, 211, 0.4)',
                    background: 'rgba(90, 112, 211, 0.08)',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '5px 12px'
                  }}
                  title="Upload downloadable PDF, code, or slides for this recording"
                >
                  <i className="fa-solid fa-paperclip"></i>
                  <span>+ Add Resource {newRecordingResources.length > 0 ? `(${newRecordingResources.length})` : ''}</span>
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setShowRecordingModal(null)}>✕</button>
              </div>
            </div>

            {/* Recording Title & Overview Section */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 'var(--radius-md, 10px)',
              padding: '14px 16px',
              marginBottom: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <i className="fa-regular fa-file-lines" style={{ color: '#5A70D3', fontSize: '1rem' }}></i>
                  <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                    Recording Overview & Details
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => resourceFileInputRef.current?.click()}
                    style={{
                      background: 'rgba(90, 112, 211, 0.1)',
                      border: '1px solid rgba(90, 112, 211, 0.3)',
                      color: '#5A70D3',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <i className="fa-solid fa-paperclip"></i>
                    <span>+ Add Resource</span>
                  </button>
                  <span style={{ fontSize: '0.72rem', color: '#5A70D3', background: 'rgba(90, 112, 211, 0.1)', padding: '2px 8px', borderRadius: '4px', fontWeight: 700 }}>
                    Overview Tab Content
                  </span>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: '4px' }}>
                  Recording Title
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="e.g. Session 2: Redux Architecture & State Management"
                  value={recordingForm.title}
                  onChange={(e) => setRecordingForm(prev => ({ ...prev, title: e.target.value }))}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label className="form-label" style={{ fontWeight: 700, fontSize: '0.82rem', margin: 0 }}>
                    Recording Overview / Description
                  </label>
                  {showRecordingModal.description && (
                    <button
                      type="button"
                      onClick={() => setRecordingForm(prev => ({ ...prev, overview: showRecordingModal.description }))}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#5A70D3',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      <i className="fa-solid fa-copy" style={{ marginRight: '3px' }}></i>
                      Copy session description
                    </button>
                  )}
                </div>
                <textarea
                  rows={3}
                  className="form-control"
                  placeholder="Enter a rich summary of topics covered in this video recording, takeaways, and notes for students..."
                  value={recordingForm.overview}
                  onChange={(e) => setRecordingForm(prev => ({ ...prev, overview: e.target.value }))}
                  style={{ lineHeight: 1.5, resize: 'vertical', fontSize: '0.86rem' }}
                />
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                  Students will see this in the Overview tab below the video player.
                </div>
              </div>
            </div>

            {/* Prominent Downloadable Resources Section */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 'var(--radius-md, 10px)',
              padding: '14px 16px',
              marginBottom: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <i className="fa-solid fa-paperclip" style={{ color: '#5A70D3', fontSize: '1rem' }}></i>
                  <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                    Downloadable Resources & Materials (Optional)
                  </span>
                  {newRecordingResources.length > 0 && (
                    <span style={{
                      background: '#5A70D3',
                      color: '#ffffff',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      padding: '1px 7px',
                      borderRadius: '9999px'
                    }}>
                      {newRecordingResources.length}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    ref={resourceFileInputRef}
                    type="file"
                    style={{ display: 'none' }}
                    onChange={handleUploadNewRecordingResource}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={uploadingResource}
                    onClick={() => resourceFileInputRef.current?.click()}
                    style={{
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      color: '#5A70D3',
                      borderColor: 'rgba(90, 112, 211, 0.4)',
                      background: 'rgba(90, 112, 211, 0.08)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    <i className="fa-solid fa-cloud-arrow-up"></i>
                    <span>{uploadingResource ? `Uploading ${resourceUploadProgress}%…` : '+ Upload File (PDF/ZIP)'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowAddResourceLink(prev => !prev)}
                    style={{
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    <i className="fa-solid fa-link"></i>
                    <span>+ Add Link</span>
                  </button>
                </div>
              </div>

              {/* Progress bar if uploading resource file */}
              {uploadingResource && (
                <div style={{ height: '6px', background: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.max(resourceUploadProgress, 10)}%`, height: '100%', background: '#5A70D3', transition: 'width 0.2s ease' }} />
                </div>
              )}

              {/* Form to add resource link */}
              {showAddResourceLink && (
                <div style={{
                  padding: '12px 14px',
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Resource name (e.g. GitHub Repository, Lecture Slides)"
                      value={resourceLinkForm.name}
                      onChange={(e) => setResourceLinkForm(f => ({ ...f, name: e.target.value }))}
                      style={{ fontSize: '0.82rem' }}
                    />
                    <input
                      type="url"
                      className="form-control"
                      placeholder="https://github.com/... or https://..."
                      value={resourceLinkForm.url}
                      onChange={(e) => setResourceLinkForm(f => ({ ...f, url: e.target.value }))}
                      style={{ fontSize: '0.82rem' }}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ fontSize: '0.76rem' }}
                      onClick={() => setShowAddResourceLink(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ fontSize: '0.76rem', background: '#5A70D3', borderColor: '#5A70D3' }}
                      onClick={handleAddNewResourceLink}
                    >
                      Attach Link
                    </button>
                  </div>
                </div>
              )}

              {/* List of attached resources */}
              {newRecordingResources.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {newRecordingResources.map((res) => {
                    const visual = getResourceVisual(res.type);
                    return (
                      <div
                        key={res.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 12px',
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          borderRadius: '8px',
                          gap: '10px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <span style={{
                            width: '26px',
                            height: '26px',
                            borderRadius: '6px',
                            background: visual.bg,
                            color: visual.color,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.8rem',
                            flexShrink: 0
                          }}>
                            <i className={visual.icon}></i>
                          </span>
                          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {res.name}
                          </span>
                          <span style={{ fontSize: '0.68rem', fontWeight: 800, background: visual.bg, color: visual.color, padding: '1px 5px', borderRadius: '4px' }}>
                            {visual.label}
                          </span>
                          {res.size && <span style={{ fontSize: '0.72rem', color: '#64748b' }}>• {res.size}</span>}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveNewRecordingResource(res.id)}
                          style={{
                            border: 'none',
                            background: 'none',
                            color: '#ef4444',
                            cursor: 'pointer',
                            fontSize: '0.85rem',
                            padding: '2px 6px'
                          }}
                          title="Remove resource"
                        >
                          <i className="fa-solid fa-trash-can"></i>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '0.76rem', color: '#94a3b8', fontStyle: 'italic' }}>
                  Attach PDF lecture notes, demo code (ZIP), slide decks, or reference links for students to download in the player&apos;s Resources tab.
                </div>
              )}
            </div>

            {/* Video Media Source Tabs Header */}
            <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <i className="fa-solid fa-video" style={{ color: '#5A70D3' }}></i>
              <span>Select Recording Video Source</span>
            </div>

            {/* Tabs */}
            <div style={{ display: 'flex', gap: '4px', marginBottom: '20px', background: 'var(--bg-card)', padding: '4px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
              {[{ id: 'upload', label: 'Upload Video', icon: 'fa-upload' }, { id: 'library', label: 'Media Library', icon: 'fa-folder-open' }, { id: 'url', label: 'Paste URL', icon: 'fa-link' }].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  className={`btn btn-sm ${recordingTab === tab.id ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ flex: 1, gap: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  onClick={() => {
                    setRecordingTab(tab.id);
                    if (tab.id === 'library') loadMediaLibrary(mediaSearch);
                  }}
                >
                  <i className={`fa-solid ${tab.icon}`}></i> {tab.label}
                </button>
              ))}
            </div>

            {/* Upload Tab */}
            {recordingTab === 'upload' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    border: '2px dashed var(--border-default)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '40px 24px',
                    textAlign: 'center',
                    background: 'var(--bg-card)',
                    cursor: uploadingVideo ? 'default' : 'pointer'
                  }}
                  onClick={() => !uploadingVideo && recordingFileInputRef.current?.click()}
                >
                  <input
                    ref={recordingFileInputRef}
                    type="file"
                    accept="video/*"
                    style={{ display: 'none' }}
                    onChange={handleUploadRecordingVideo}
                  />
                  {uploadingVideo ? (
                    <div style={{ color: 'var(--text-primary)', padding: '10px 0' }}>
                      <i className="fa-solid fa-cloud-arrow-up fa-bounce" style={{ fontSize: '2.5rem', marginBottom: '14px', display: 'block', color: 'var(--primary)' }}></i>
                      <div style={{ fontWeight: '700', fontSize: '1rem', marginBottom: '4px' }}>
                        Uploading video to Cloudinary… {uploadProgress}%
                      </div>
                      {uploadFileName && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
                          {uploadFileName}
                        </div>
                      )}
                      <div style={{ width: '100%', maxWidth: '360px', height: '10px', background: 'rgba(255,255,255,0.1)', borderRadius: '10px', margin: '0 auto 12px auto', overflow: 'hidden' }}>
                        <div style={{ width: `${uploadProgress}%`, height: '100%', background: 'linear-gradient(90deg, #6366f1, #a855f7)', transition: 'width 0.2s ease', borderRadius: '10px' }} />
                      </div>
                      <div style={{ fontSize: '0.8rem', color: '#a855f7' }}>
                        <i className="fa-solid fa-wand-magic-sparkles" style={{ marginRight: '6px' }}></i>
                        Subtitles will be generated automatically upon upload
                      </div>
                    </div>
                  ) : selectedMediaAsset && recordingForm.url ? (
                    <div style={{ color: '#10b981' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ fontWeight: '700', fontSize: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '8px' }}>
                        <i className="fa-solid fa-circle-check" style={{ color: '#10b981' }}></i>
                        <span>Video Ready & Uploaded!</span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
                        {selectedMediaAsset.filename || selectedMediaAsset.originalName || 'Uploaded file'}
                      </div>

                      {/* Immediate Video Player Preview */}
                      <div style={{ borderRadius: 'var(--radius-md)', overflow: 'hidden', background: '#000', maxWidth: '420px', margin: '0 auto 12px' }}>
                        <RecordingVideoPlayer
                          url={recordingForm.url}
                          title={recordingForm.title || 'Recording Upload Preview'}
                          autoPlay={false}
                          style={{ width: '100%', maxHeight: '220px' }}
                        />
                      </div>

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(16, 185, 129, 0.1)', padding: '4px 10px', borderRadius: '12px', fontSize: '0.78rem' }}>
                        <i className="fa-solid fa-closed-captioning"></i>
                        <span>Auto English Subtitles: <strong>Enabled on Save</strong></span>
                      </div>
                      <div style={{ marginTop: '12px' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={(e) => { e.stopPropagation(); setSelectedMediaAsset(null); setRecordingForm(f => ({ ...f, url: '', mediaAssetId: null, cloudinaryPublicId: null, cloudinaryFormat: null })); }}
                        >
                          Replace Video
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ color: 'var(--text-muted)' }}>
                      <i className="fa-solid fa-cloud-arrow-up" style={{ fontSize: '2.5rem', marginBottom: '12px', display: 'block', color: 'var(--primary)' }}></i>
                      <div style={{ fontWeight: '700', fontSize: '0.95rem', color: 'var(--text-primary)' }}>Click to upload session recording</div>
                      <div style={{ fontSize: '0.82rem', marginTop: '4px' }}>MP4, WebM, MOV · Uploads directly to Cloudinary Media Library</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--accent-primary)', marginTop: '6px' }}>
                        <i className="fa-solid fa-wand-magic-sparkles" style={{ marginRight: '4px' }}></i>
                        Automatic English subtitles will be generated
                      </div>
                    </div>
                  )}
                </div>

                {recordingForm.url && (
                  <div className="form-group">
                    <label className="form-label">Duration (seconds, optional)</label>
                    <input
                      type="number"
                      className="form-control"
                      placeholder="e.g. 3600 for 1 hour"
                      value={recordingForm.duration}
                      onChange={(e) => setRecordingForm({ ...recordingForm, duration: e.target.value })}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Library Tab */}
            {recordingTab === 'library' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <input
                  className="form-control"
                  placeholder="Search media library…"
                  value={mediaSearch}
                  onChange={(e) => { setMediaSearch(e.target.value); loadMediaLibrary(e.target.value); }}
                />

                {mediaLoading ? (
                  <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '8px' }}></i> Loading media library…
                  </div>
                ) : mediaList.length === 0 ? (
                  <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)', border: '1px dashed var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                    No media assets found. Upload a video first.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '10px', maxHeight: '320px', overflowY: 'auto', paddingRight: '4px' }}>
                    {mediaList
                      .filter(a => !a.mimeType || a.mimeType.startsWith('video/'))
                      .map((asset) => {
                        const assetUrl = asset.fileUrl || asset.filePath || asset.url || '';
                        const isSelected = recordingForm.url === assetUrl;
                        return (
                          <div
                            key={asset.id}
                            onClick={() => handleSelectRecordingMediaAsset(asset)}
                            style={{
                              padding: '12px',
                              borderRadius: 'var(--radius-md)',
                              border: isSelected ? '2px solid var(--primary)' : '1px solid var(--border-subtle)',
                              background: isSelected ? 'rgba(var(--primary-rgb, 99,102,241), 0.08)' : 'var(--bg-card)',
                              cursor: 'pointer',
                              transition: 'all 0.15s'
                            }}
                          >
                            <div style={{ fontSize: '1.8rem', textAlign: 'center', marginBottom: '8px', color: isSelected ? 'var(--primary)' : 'var(--text-muted)' }}>
                              <i className={`fa-solid ${isSelected ? 'fa-circle-check' : 'fa-film'}`}></i>
                            </div>
                            <div style={{ fontWeight: '700', fontSize: '0.8rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'center' }}>
                              {asset.filename || asset.originalName || asset.fileName || 'Video'}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: '2px' }}>
                              {asset.mimeType || 'video'}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}

                {recordingForm.url && selectedMediaAsset && (
                  <div style={{ padding: '10px 14px', background: '#E8EBFA', border: '1px solid #E8E8E8', borderRadius: 'var(--radius-md)', fontSize: '0.85rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <i className="fa-solid fa-circle-check"></i>
                    <span>Selected: <strong>{selectedMediaAsset.filename || selectedMediaAsset.originalName}</strong></span>
                  </div>
                )}
              </div>
            )}

            {/* URL Tab */}
            {recordingTab === 'url' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {selectedMediaAsset && recordingForm.url && (
                  <div style={{ padding: '10px 14px', background: '#E8EBFA', border: '1px solid #E8E8E8', borderRadius: 'var(--radius-md)', fontSize: '0.85rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <i className="fa-solid fa-circle-check"></i>
                    <span>Using media library file: <strong>{selectedMediaAsset.filename || selectedMediaAsset.originalName}</strong></span>
                  </div>
                )}
                <div className="form-group">
                  <label className="form-label">Recording Video URL *</label>
                  <input
                    type="url"
                    className="form-control"
                    placeholder="https://www.youtube.com/watch?v=... or https://cdn.example.com/recording.mp4"
                    value={recordingForm.url}
                    onChange={(e) => { setRecordingForm({ ...recordingForm, url: e.target.value, cloudinaryPublicId: null, cloudinaryFormat: null }); setSelectedMediaAsset(null); }}
                  />
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Supports YouTube links, direct video URLs, or media library paths.
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Duration (seconds, optional)</label>
                  <input
                    type="number"
                    className="form-control"
                    placeholder="e.g. 3600 for 1 hour"
                    value={recordingForm.duration}
                    onChange={(e) => setRecordingForm({ ...recordingForm, duration: e.target.value })}
                  />
                </div>
              </div>
            )}

            {!isSuperAdmin && (
              <div style={{
                padding: '10px 14px',
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: '10px',
                fontSize: '0.82rem',
                color: '#1e40af',
                marginTop: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px'
              }}>
                <i className="fa-solid fa-circle-info" style={{ fontSize: '1.05rem', color: '#3b82f6' }}></i>
                <div>
                  <strong>Super Admin Verification Required:</strong> Your uploaded recording will be submitted for Super Admin review. Only Super Admin can verify and publish it live to students.
                </div>
              </div>
            )}

            {/* Footer */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '24px', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => resourceFileInputRef.current?.click()}
                  style={{
                    color: '#5A70D3',
                    borderColor: 'rgba(90, 112, 211, 0.4)',
                    background: 'rgba(90, 112, 211, 0.08)',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '5px 12px'
                  }}
                  title="Upload downloadable files for this recording"
                >
                  <i className="fa-solid fa-paperclip"></i>
                  <span>+ Add Resource {newRecordingResources.length > 0 ? `(${newRecordingResources.length})` : ''}</span>
                </button>
                {recordingForm.url ? (
                  <span style={{ color: '#10b981', fontSize: '0.8rem' }}><i className="fa-solid fa-circle-check" style={{ marginRight: '4px' }}></i> Video ready</span>
                ) : (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Choose video to continue</span>
                )}
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowRecordingModal(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={submitting || !recordingForm.url || uploadingVideo}
                  onClick={handleAttachRecording}
                  style={!isSuperAdmin ? { background: '#5A70D3', borderColor: '#5A70D3' } : undefined}
                >
                  {!isSuperAdmin
                    ? (submitting ? 'Submitting for Verification…' : 'Submit for Verification')
                    : (submitting ? 'Saving…' : 'Save & Publish Live')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manage Recordings Modal */}
      {manageRecordingsModal && (
        <div
          className="modal-backdrop"
          style={{
            zIndex: resourceModalRecording || overviewModalRecording ? 2800 : undefined
          }}
          onClick={() => setManageRecordingsModal(null)}
        >
          <div
            className="modal-dialog" role="dialog" aria-modal="true"
            style={{
              maxWidth: '750px',
              width: '95%',
              maxHeight: '88vh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              padding: '20px 24px',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '14px',
              borderBottom: '1px solid var(--border-subtle)',
              paddingBottom: '12px',
              flexShrink: 0,
              position: 'sticky',
              top: '-20px',
              background: 'var(--bg-surface, #ffffff)',
              zIndex: 25,
              paddingTop: '6px'
            }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: '800', color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <i className="fa-solid fa-box-archive" style={{ color: 'var(--primary)' }}></i>
                  <span>Recorded Session Archives</span>
                </h2>
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                  {manageRecordingsModal.title}
                </p>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setManageRecordingsModal(null)}>✕</button>
            </div>

            {/* Scrollable Recordings Container */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '16px'
              }}
            >
              {(manageRecordingsModal.recordings || []).map((r, idx) => {
                // NOTE: do NOT pass this through resolveMediaUrl() here — recordings are served as
                // secure-video://recording/{id} references which RecordingVideoPlayer resolves itself
                // via authorized playback; resolveMediaUrl() would corrupt that scheme into a bogus
                // backend URL (https://.../secure-video://recording/42) and break playback entirely.
                const recUrl = r.url || r.recordingUrl || '';
                const ytEmbed = getYouTubeEmbedUrl(recUrl);
                const isVideoExpanded = expandedVideoRecordingId === r.id;
                const ratingsList = recordingRatingsMap[r.id] || [];
                const reviewsCount = ratingsList.length;
                const avgRating = reviewsCount > 0
                  ? (ratingsList.reduce((acc, x) => acc + (x.rating || 0), 0) / reviewsCount).toFixed(1)
                  : null;
                const isReviewsExpanded = expandedReviewsRecordingId === r.id || (expandedReviewsRecordingId === null && reviewsCount > 0);

                return (
                  <div
                    key={r.id || idx}
                    style={{
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      overflow: 'hidden',
                      background: 'var(--bg-card)',
                      boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
                    }}
                  >
                    {/* Collapsible Video Preview Bar / Player */}
                    <div style={{ background: '#0f172a', position: 'relative' }}>
                      {isVideoExpanded ? (
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 12px', background: '#1e293b' }}>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ color: '#94a3b8', fontSize: '0.74rem', padding: '2px 8px' }}
                              onClick={() => setExpandedVideoRecordingId(null)}
                            >
                              <i className="fa-solid fa-chevron-up" style={{ marginRight: '4px' }}></i> Collapse Player
                            </button>
                          </div>
                          {ytEmbed ? (
                            <iframe
                              title={`Recording ${idx + 1}`}
                              src={ytEmbed.replace('autoplay=1', 'autoplay=0')}
                              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                              style={{ width: '100%', height: '220px', border: 'none', display: 'block' }}
                            />
                          ) : (
                            <RecordingVideoPlayer
                              url={recUrl}
                              title={`Recording ${idx + 1}`}
                              subtitleUrl={r.subtitleUrl}
                              autoPlay={false}
                              onDurationDetected={(exactSecs) => {
                                if (exactSecs && exactSecs > 0) {
                                  saveCachedVideoDuration(r.id, exactSecs);
                                  if (recUrl) saveCachedVideoDuration(recUrl, exactSecs);
                                  setAdminVideoDurations(prev => ({
                                    ...prev,
                                    [r.id]: exactSecs,
                                    ...(recUrl ? { [recUrl]: exactSecs } : {})
                                  }));
                                }
                              }}
                              style={{ width: '100%', maxHeight: '240px' }}
                            />
                          )}
                        </div>
                      ) : (
                        <div
                          style={{
                            padding: '12px 16px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                            color: '#ffffff'
                          }}
                        >
                          <div
                            style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
                            onClick={() => setExpandedVideoRecordingId(r.id)}
                            title="Click to expand player inline"
                          >
                            <div style={{
                              width: '34px',
                              height: '34px',
                              borderRadius: '50%',
                              background: 'rgba(90, 112, 211, 0.25)',
                              border: '1.5px solid #5A70D3',
                              color: '#5A70D3',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '0.85rem'
                            }}>
                              <i className="fa-solid fa-play" style={{ marginLeft: '2px' }}></i>
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, fontSize: '0.86rem', color: '#f8fafc' }}>
                                Class Replay Video Player
                              </div>
                              <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                                Click to watch inline or preview full screen
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{
                                background: 'rgba(90, 112, 211, 0.2)',
                                border: '1px solid rgba(90, 112, 211, 0.4)',
                                color: '#93c5fd',
                                fontSize: '0.74rem',
                                padding: '4px 10px',
                                borderRadius: '6px',
                                cursor: 'pointer'
                              }}
                              onClick={() => setExpandedVideoRecordingId(r.id)}
                            >
                              <i className="fa-solid fa-play" style={{ marginRight: '5px' }}></i>
                              Watch Inline
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{
                                background: 'rgba(255, 255, 255, 0.1)',
                                border: '1px solid rgba(255, 255, 255, 0.2)',
                                color: '#ffffff',
                                fontSize: '0.74rem',
                                padding: '4px 10px',
                                borderRadius: '6px',
                                cursor: 'pointer'
                              }}
                              onClick={() => setPreviewRecordingModal({ ...r, url: recUrl, sessionTitle: manageRecordingsModal.title, courseName: manageRecordingsModal.courseName })}
                            >
                              <i className="fa-solid fa-expand" style={{ marginRight: '5px' }}></i>
                              Full Screen
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Info row */}
                    <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid var(--border-subtle, #f1f5f9)' }}>
                      <div>
                        {/* Verification & Publication Status Badge */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                          {r.status === 'PENDING_APPROVAL' ? (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              background: '#fef3c7',
                              color: '#92400e',
                              border: '1px solid #fde68a',
                              padding: '2px 8px',
                              borderRadius: '12px',
                              fontSize: '0.73rem',
                              fontWeight: 800
                            }}>
                              <i className="fa-solid fa-clock-rotate-left"></i> Awaiting Admin Verification
                            </span>
                          ) : (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              background: '#dcfce7',
                              color: '#166534',
                              border: '1px solid #bbf7d0',
                              padding: '2px 8px',
                              borderRadius: '12px',
                              fontSize: '0.73rem',
                              fontWeight: 800
                            }}>
                              <i className="fa-solid fa-circle-check"></i> Published Live to Students
                            </span>
                          )}
                          {r.uploadedByName && (
                            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                              Uploaded by: <strong>{r.uploadedByName}</strong>
                            </span>
                          )}
                        </div>
                        <div style={{ fontWeight: '700', fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                          {getRecordingCustomTitle(r.id, `Recording ${idx + 1}`)} {manageRecordingsModal.recordings.length > 1 ? `(Part ${idx + 1})` : ''}
                        </div>
                        {(() => {
                          const dur = adminVideoDurations[r.id] || adminVideoDurations[r.url] || getAccurateVideoDuration(r);
                          if (!dur) return null;
                          return (
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                              <i className="fa-regular fa-clock" style={{ marginRight: '4px' }}></i>
                              {formatDetailedDuration(dur)}
                            </div>
                          );
                        })()}
                        {(() => {
                          const ov = getRecordingOverview(r.id, '');
                          if (!ov) return null;
                          return (
                            <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '4px', maxWidth: '420px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: 1.4 }}>
                              <i className="fa-regular fa-file-lines" style={{ marginRight: '4px', color: '#5A70D3' }}></i>
                              {ov}
                            </div>
                          );
                        })()}

                        {/* Subtitles Status Badge & Actions */}
                        <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {r.subtitleStatus === 'COMPLETED' ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 600 }}>
                              <i className="fa-solid fa-closed-captioning"></i> Subtitles Ready (EN)
                            </span>
                          ) : r.subtitleStatus === 'PROCESSING' ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8', border: '1px solid rgba(99, 102, 241, 0.3)', padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 600 }}>
                              <i className="fa-solid fa-spinner fa-spin"></i> Generating Subtitles ({r.subtitleProgress || 0}%)
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(234, 179, 8, 0.15)', color: '#eab308', border: '1px solid rgba(234, 179, 8, 0.3)', padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 600 }}>
                              <i className="fa-solid fa-closed-captioning"></i> Subtitles Pending
                            </span>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: '2px 6px', fontSize: '0.72rem', color: 'var(--accent-primary)' }}
                            disabled={generatingSubtitleId === r.id || r.subtitleStatus === 'PROCESSING'}
                            onClick={() => handleGenerateSubtitles(manageRecordingsModal.id, r.id)}
                            title="Generate or re-generate English subtitles"
                          >
                            <i className="fa-solid fa-wand-magic-sparkles" style={{ marginRight: '3px' }}></i>
                            {generatingSubtitleId === r.id ? 'Queueing…' : r.subtitleUrl ? 'Regenerate' : 'Generate Subtitles'}
                          </button>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                        {/* Verify & Publish / Reject Actions restricted to Super Admin only */}
                        {r.status === 'PENDING_APPROVAL' && isSuperAdmin && !isReadOnly && (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{
                                background: '#16a34a',
                                color: '#ffffff',
                                border: 'none',
                                fontWeight: 700,
                                fontSize: '0.78rem',
                                padding: '5px 12px',
                                borderRadius: '6px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                boxShadow: '0 2px 6px rgba(22, 163, 74, 0.25)',
                                cursor: 'pointer'
                              }}
                              onClick={() => handleVerifyAndPublishRecording(manageRecordingsModal, r.id)}
                              title="Verify video recording and publish live to enrolled students"
                            >
                              <i className="fa-solid fa-circle-check"></i>
                              <span>Verify & Publish Live</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{
                                background: '#fee2e2',
                                color: '#dc2626',
                                border: '1px solid #fca5a5',
                                fontWeight: 700,
                                fontSize: '0.78rem',
                                padding: '5px 10px',
                                borderRadius: '6px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                cursor: 'pointer'
                              }}
                              onClick={() => handleRejectRecording(manageRecordingsModal, r.id)}
                              title="Reject this video recording and notify content creator"
                            >
                              <i className="fa-solid fa-xmark"></i>
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            color: '#5A70D3',
                            fontWeight: 700,
                            borderColor: 'rgba(90, 112, 211, 0.4)',
                            background: 'rgba(90, 112, 211, 0.08)'
                          }}
                          onClick={() => openOverviewModal(manageRecordingsModal, r)}
                          title="Add or edit the rich overview description for this recording"
                        >
                          <i className="fa-regular fa-file-lines"></i>
                          <span>{getRecordingOverview(r.id, '') ? 'Overview' : '+ Add Overview'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            color: '#5A70D3',
                            fontWeight: 700,
                            borderColor: 'rgba(90, 112, 211, 0.4)',
                            background: 'rgba(90, 112, 211, 0.08)'
                          }}
                          onClick={() => setResourceModalRecording({ recording: r, session: manageRecordingsModal })}
                          title="Attach or manage downloadable PDF, code, and slide resources for this recording"
                        >
                          <i className="fa-solid fa-paperclip"></i>
                          <span>+ Add Resource ({getRecordingResources(r.id, r.subtitleUrl, manageRecordingsModal?.id).length})</span>
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditRecordingModal(manageRecordingsModal, r)}
                          title="Edit recording video details, duration, or overview"
                        >
                          <i className="fa-solid fa-pen-to-square" style={{ marginRight: '4px' }}></i> Edit Video
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ color: '#ef4444' }}
                          onClick={() => handleDeleteRecording(manageRecordingsModal, r.id)}
                          title="Delete this recording"
                        >
                          <i className="fa-solid fa-trash"></i>
                        </button>
                      </div>
                    </div>

                    {/* Pending Super Admin Review Notice Banner */}
                    {r.status === 'PENDING_APPROVAL' && !isSuperAdmin && (
                      <div style={{
                        padding: '10px 16px',
                        background: '#fffbeb',
                        borderBottom: '1px solid #fde68a',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        fontSize: '0.8rem',
                        color: '#92400e'
                      }}>
                        <i className="fa-solid fa-shield-halved" style={{ fontSize: '1.1rem', color: '#f59e0b' }}></i>
                        <div>
                          <strong>Awaiting Super Admin Verification:</strong> This video recording has been submitted. Only a Super Admin can click <strong>Verify & Publish Live</strong> to release it to students.
                        </div>
                      </div>
                    )}

                    {/* Prominent Recording Overview Banner Card */}
                    <div style={{
                      padding: '10px 16px',
                      background: 'rgba(90, 112, 211, 0.04)',
                      borderBottom: '1px solid var(--border-subtle, #f1f5f9)',
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '12px'
                    }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#5A70D3', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <i className="fa-regular fa-file-lines"></i>
                          <span>Student View Overview</span>
                        </div>
                        {(() => {
                          const ov = getRecordingOverview(r.id, '', manageRecordingsModal?.id);
                          if (ov) {
                            return (
                              <div style={{ fontSize: '0.82rem', color: '#334155', lineHeight: 1.5, whiteSpace: 'pre-line', maxHeight: '72px', overflowY: 'auto' }}>
                                {ov}
                              </div>
                            );
                          }
                          return (
                            <div style={{ fontSize: '0.78rem', color: '#94a3b8', fontStyle: 'italic' }}>
                              No recording overview added yet. Students will see fallback session info. Click &quot;+ Add Overview&quot; to write an overview.
                            </div>
                          );
                        })()}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '0.74rem', padding: '4px 10px', flexShrink: 0, fontWeight: 700, color: '#5A70D3', display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#ffffff', borderColor: '#cbd5e1' }}
                        onClick={() => openOverviewModal(manageRecordingsModal, r)}
                      >
                        <i className="fa-solid fa-pen-to-square"></i>
                        <span>{getRecordingOverview(r.id, '', manageRecordingsModal?.id) ? 'Edit Overview' : '+ Add Overview'}</span>
                      </button>
                    </div>

                    {/* Prominent Recording Resources Banner Card */}
                    {(() => {
                      const resList = getRecordingResources(r.id, r.subtitleUrl, manageRecordingsModal?.id);
                      return (
                        <div style={{
                          padding: '10px 16px',
                          background: 'rgba(90, 112, 211, 0.02)',
                          borderBottom: '1px solid var(--border-subtle, #f1f5f9)',
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '12px'
                        }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#5A70D3', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                              <i className="fa-solid fa-paperclip"></i>
                              <span>Downloadable Resources ({resList.length})</span>
                            </div>
                            {resList.length > 0 ? (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                                {resList.map((res, rIdx) => {
                                  const visual = getResourceVisual(res.type);
                                  return (
                                    <span
                                      key={res.id || rIdx}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        fontSize: '0.74rem',
                                        background: '#ffffff',
                                        border: '1px solid #cbd5e1',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                        color: '#0f172a',
                                        fontWeight: 600
                                      }}
                                    >
                                      <i className={visual.icon} style={{ color: visual.color }}></i>
                                      <span>{res.name}</span>
                                      {res.size && <span style={{ fontSize: '0.68rem', color: '#64748b' }}>({res.size})</span>}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.78rem', color: '#94a3b8', fontStyle: 'italic' }}>
                                No downloadable resources attached yet. Click &quot;+ Add Resource&quot; to attach PDF slides, code, or links.
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{
                              fontSize: '0.74rem',
                              padding: '4px 10px',
                              flexShrink: 0,
                              fontWeight: 700,
                              color: '#5A70D3',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              background: '#ffffff',
                              borderColor: '#cbd5e1'
                            }}
                            onClick={() => setResourceModalRecording({ recording: r, session: manageRecordingsModal })}
                          >
                            <i className="fa-solid fa-paperclip"></i>
                            <span>{resList.length > 0 ? 'Manage Resources' : '+ Add Resource'}</span>
                          </button>
                        </div>
                      );
                    })()}

                    {/* Real Student Ratings & Reviews Section */}
                    <div style={{
                      padding: '12px 16px',
                      background: reviewsCount > 0 ? 'rgba(234, 179, 8, 0.04)' : '#fafafa'
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '8px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            background: reviewsCount > 0 ? 'rgba(234, 179, 8, 0.16)' : '#f1f5f9',
                            color: reviewsCount > 0 ? '#b45309' : '#64748b',
                            border: reviewsCount > 0 ? '1px solid rgba(234, 179, 8, 0.35)' : '1px solid #cbd5e1',
                            padding: '3px 10px',
                            borderRadius: '9999px',
                            fontSize: '0.8rem',
                            fontWeight: 800
                          }}>
                            <i className="fa-solid fa-star" style={{ color: reviewsCount > 0 ? '#eab308' : '#94a3b8' }}></i>
                            <span>{avgRating ? `${avgRating} / 5.0` : 'Unrated'}</span>
                          </div>
                          <span style={{ fontSize: '0.82rem', color: 'var(--text-primary)', fontWeight: 700 }}>
                            {reviewsCount > 0
                              ? `${reviewsCount} Student Review${reviewsCount > 1 ? 's' : ''}`
                              : 'No student reviews yet'}
                          </span>
                        </div>

                        {reviewsCount > 0 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{
                              padding: '4px 10px',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              color: 'var(--accent-primary, #5A70D3)',
                              background: 'rgba(90, 112, 211, 0.08)',
                              borderRadius: '6px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              cursor: 'pointer'
                            }}
                            onClick={() => setExpandedReviewsRecordingId(prev => prev === r.id ? 'closed' : r.id)}
                          >
                            <i className={`fa-solid ${isReviewsExpanded && expandedReviewsRecordingId !== 'closed' ? 'fa-chevron-up' : 'fa-comments'}`}></i>
                            <span>{isReviewsExpanded && expandedReviewsRecordingId !== 'closed' ? 'Hide Feedback' : `Show Feedback (${reviewsCount})`}</span>
                          </button>
                        )}
                      </div>

                      {/* Expanded Real Student Reviews list */}
                      {reviewsCount > 0 && isReviewsExpanded && expandedReviewsRecordingId !== 'closed' && (
                        <div style={{
                          marginTop: '12px',
                          background: '#ffffff',
                          border: '1px solid var(--border-subtle, #e2e8f0)',
                          borderRadius: '8px',
                          padding: '12px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px'
                        }}>
                          <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: '6px' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <i className="fa-solid fa-user-check" style={{ color: '#10b981' }}></i>
                              Verified Student Feedback & Ratings
                            </span>
                            <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                              Average: {avgRating}★ ({reviewsCount})
                            </span>
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {ratingsList.map(review => (
                              <div
                                key={review.id}
                                style={{
                                  background: 'var(--bg-hover, #f8fafc)',
                                  border: '1px solid #eef2f6',
                                  borderRadius: '8px',
                                  padding: '10px 12px'
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{
                                      width: '26px',
                                      height: '26px',
                                      borderRadius: '50%',
                                      background: '#5A70D3',
                                      color: '#ffffff',
                                      fontSize: '0.74rem',
                                      fontWeight: 800,
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center'
                                    }}>
                                      {(review.studentName || 'S').charAt(0).toUpperCase()}
                                    </div>
                                    <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                                      {review.studentName || 'Student'}
                                    </span>
                                    {review.comment && (
                                      review.status === 'published' ? (
                                        <span style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '3px',
                                          padding: '1px 6px',
                                          borderRadius: '10px',
                                          fontSize: '0.68rem',
                                          fontWeight: 700,
                                          background: 'rgba(34, 197, 94, 0.12)',
                                          color: '#16a34a',
                                          border: '1px solid rgba(34, 197, 94, 0.25)'
                                        }}>
                                          <i className="fa-solid fa-circle-check"></i> Published
                                        </span>
                                      ) : (
                                        <span style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '3px',
                                          padding: '1px 6px',
                                          borderRadius: '10px',
                                          fontSize: '0.68rem',
                                          fontWeight: 700,
                                          background: 'rgba(245, 158, 11, 0.15)',
                                          color: '#b45309',
                                          border: '1px solid rgba(245, 158, 11, 0.3)'
                                        }}>
                                          <i className="fa-solid fa-hourglass-half"></i> Pending
                                        </span>
                                      )
                                    )}
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ color: '#eab308', fontSize: '0.82rem' }}>
                                      {'★'.repeat(review.rating || 5)}{'☆'.repeat(Math.max(0, 5 - (review.rating || 5)))}
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                                      {review.createdAt ? new Date(review.createdAt).toLocaleDateString() : ''}
                                    </span>

                                    {/* Action buttons: Publish/Unpublish (Super Admin only), Delete */}
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '6px' }}>
                                      {review.comment && isSuperAdmin && (
                                        review.status === 'published' ? (
                                          <button
                                            type="button"
                                            onClick={() => handleTogglePublishRecordingReview(review, false)}
                                            disabled={isReadOnly}
                                            className="btn btn-secondary btn-sm"
                                            style={{ padding: '2px 7px', fontSize: '0.7rem', fontWeight: 600, color: '#64748b' }}
                                            title="Unpublish this review comment"
                                          >
                                            <i className="fa-solid fa-eye-slash" style={{ marginRight: '3px' }}></i>
                                            Unpublish
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => handleTogglePublishRecordingReview(review, true)}
                                            disabled={isReadOnly}
                                            className="btn btn-sm"
                                            style={{ padding: '2px 8px', fontSize: '0.7rem', fontWeight: 700, background: '#16a34a', color: '#ffffff', border: 'none', borderRadius: '4px' }}
                                            title="Publish this review comment live"
                                          >
                                            <i className="fa-solid fa-circle-check" style={{ marginRight: '3px' }}></i>
                                            Publish
                                          </button>
                                        )
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteRecordingReview(review)}
                                        disabled={isReadOnly}
                                        className="btn btn-ghost btn-sm"
                                        style={{ padding: '2px 5px', fontSize: '0.74rem', color: '#ef4444' }}
                                        title="Delete student review permanently"
                                      >
                                        <i className="fa-regular fa-trash-can"></i>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                                {review.comment ? (
                                  <p style={{ margin: '4px 0 0 34px', fontSize: '0.86rem', color: '#334155', lineHeight: 1.45, fontStyle: 'italic' }}>
                                    "{review.comment}"
                                  </p>
                                ) : (
                                  <span style={{ margin: '4px 0 0 34px', fontSize: '0.76rem', color: '#94a3b8', fontStyle: 'italic', display: 'block' }}>
                                    (Rated {review.rating} stars without written comments)
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              marginTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: '14px',
              flexShrink: 0,
              position: 'sticky',
              bottom: '-20px',
              background: 'var(--bg-surface, #ffffff)',
              zIndex: 25,
              paddingBottom: '6px'
            }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => { setManageRecordingsModal(null); openRecordingModal(manageRecordingsModal); }}
              >
                <i className="fa-solid fa-plus" style={{ marginRight: '6px' }}></i> Add Another Recording
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setManageRecordingsModal(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Recording Modal (CRUD Update) */}
      {showEditRecordingModal && (
        <div className="modal-backdrop" style={{ zIndex: 4500 }} onClick={() => setShowEditRecordingModal(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: '650px', zIndex: 4501 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: '800', color: 'var(--text-primary)', margin: 0 }}>
                  <i className="fa-solid fa-pen-to-square" style={{ color: 'var(--accent-primary)', marginRight: '8px' }}></i>
                  Edit Session Recording
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                  For: <strong>{showEditRecordingModal.session.title}</strong>
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{
                    color: '#5A70D3',
                    borderColor: 'rgba(90, 112, 211, 0.4)',
                    background: 'rgba(90, 112, 211, 0.08)',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                  onClick={() => {
                    const rec = showEditRecordingModal.recording;
                    const sess = showEditRecordingModal.session;
                    setShowEditRecordingModal(null);
                    setResourceModalRecording({ recording: rec, session: sess });
                  }}
                  title="Manage downloadable PDF, code, and slide resources for this recording"
                >
                  <i className="fa-solid fa-paperclip"></i>
                  <span>+ Add / Manage Resources ({getRecordingResources(showEditRecordingModal.recording.id, showEditRecordingModal.recording.subtitleUrl, showEditRecordingModal.session?.id).length})</span>
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setShowEditRecordingModal(null)}>✕</button>
              </div>
            </div>

            <form onSubmit={handleUpdateRecording}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 700, fontSize: '0.84rem' }}>Recording Title</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Recording 1: Full Stack Architecture Overview"
                    value={editRecordingForm.title}
                    onChange={(e) => setEditRecordingForm(prev => ({ ...prev, title: e.target.value }))}
                  />
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                    Title displayed in the student learning view and playlist sidebar.
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 700, fontSize: '0.84rem' }}>Recording Overview & Notes</label>
                  <textarea
                    rows={4}
                    className="form-control"
                    placeholder="Write a rich summary of topics covered in this class replay, key takeaways, and notes for students..."
                    value={editRecordingForm.overview}
                    onChange={(e) => setEditRecordingForm(prev => ({ ...prev, overview: e.target.value }))}
                    style={{ lineHeight: 1.5, resize: 'vertical' }}
                  />
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                    Shown in the student player's Overview tab just like course videos.
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '4px', background: 'var(--bg-card)', padding: '4px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${editRecordingTab === 'upload' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ flex: 1, gap: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                    onClick={() => setEditRecordingTab('upload')}
                  >
                    <i className="fa-solid fa-upload"></i> Upload Video
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${editRecordingTab === 'url' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ flex: 1, gap: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                    onClick={() => setEditRecordingTab('url')}
                  >
                    <i className="fa-solid fa-link"></i> Direct URL / YouTube
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${editRecordingTab === 'library' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ flex: 1, gap: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                    onClick={() => {
                      setEditRecordingTab('library');
                      loadMediaLibrary('');
                    }}
                  >
                    <i className="fa-solid fa-folder-open"></i> Media Library
                  </button>
                </div>

                {editRecordingTab === 'upload' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div
                      style={{
                        border: '2px dashed var(--border-default)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '32px 24px',
                        textAlign: 'center',
                        background: 'var(--bg-card)',
                        cursor: editUploadingVideo ? 'default' : 'pointer'
                      }}
                      onClick={() => !editUploadingVideo && editRecordingFileInputRef.current?.click()}
                    >
                      <input
                        ref={editRecordingFileInputRef}
                        type="file"
                        accept="video/*"
                        style={{ display: 'none' }}
                        onChange={handleUploadEditRecordingVideo}
                      />
                      {editUploadingVideo ? (
                        <div style={{ color: 'var(--text-primary)', padding: '10px 0' }}>
                          <i className="fa-solid fa-cloud-arrow-up fa-bounce" style={{ fontSize: '2.2rem', marginBottom: '12px', display: 'block', color: 'var(--primary)' }}></i>
                          <div style={{ fontWeight: '700', fontSize: '0.95rem', marginBottom: '4px' }}>
                            Uploading video to Cloudinary… {editUploadProgress}%
                          </div>
                          {editUploadFileName && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
                              {editUploadFileName}
                            </div>
                          )}
                          <div style={{ width: '100%', maxWidth: '360px', height: '10px', background: 'rgba(255,255,255,0.1)', borderRadius: '10px', margin: '0 auto', overflow: 'hidden' }}>
                            <div style={{ width: `${editUploadProgress}%`, height: '100%', background: 'linear-gradient(90deg, #6366f1, #a855f7)', transition: 'width 0.2s ease', borderRadius: '10px' }} />
                          </div>
                        </div>
                      ) : editSelectedMediaAsset && editRecordingForm.url ? (
                        <div style={{ color: '#10b981' }} onClick={(e) => e.stopPropagation()}>
                          <div style={{ fontWeight: '700', fontSize: '0.95rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '8px' }}>
                            <i className="fa-solid fa-circle-check" style={{ color: '#10b981' }}></i>
                            <span>Video Ready & Uploaded!</span>
                          </div>
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                            {editSelectedMediaAsset.filename || editSelectedMediaAsset.originalName || 'Uploaded file'}
                          </div>
                          <div style={{ marginTop: '12px' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={(e) => { e.stopPropagation(); setEditSelectedMediaAsset(null); setEditRecordingForm(prev => ({ ...prev, url: '', mediaAssetId: null })); }}
                            >
                              Replace Video
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ color: 'var(--text-muted)' }}>
                          <i className="fa-solid fa-cloud-arrow-up" style={{ fontSize: '2.2rem', marginBottom: '10px', display: 'block', color: 'var(--primary)' }}></i>
                          <div style={{ fontWeight: '700', fontSize: '0.9rem', color: 'var(--text-primary)' }}>Click to upload a replacement recording</div>
                          <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>MP4, WebM, MOV · Uploads directly to Cloudinary Media Library</div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : editRecordingTab === 'url' ? (
                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: 700, fontSize: '0.84rem' }}>Recording Video URL *</label>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="url"
                        required
                        className="form-control"
                        placeholder="https://www.youtube.com/watch?v=... or direct MP4/video link"
                        value={editRecordingForm.url}
                        onChange={(e) => setEditRecordingForm(prev => ({ ...prev, url: e.target.value, mediaAssetId: null }))}
                      />
                      {editRecordingForm.url && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{
                            flexShrink: 0,
                            padding: '6px 12px',
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px'
                          }}
                          onClick={() => handleCopyUrl(editRecordingForm.url)}
                          title="Copy video link"
                        >
                          <i className={`fa-solid ${copiedEditUrl ? 'fa-check' : 'fa-copy'}`}></i>
                          <span>{copiedEditUrl ? 'Copied!' : 'Copy'}</span>
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      Supports YouTube links, external video files, or media storage paths.
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px', maxHeight: '220px', overflowY: 'auto' }}>
                      {mediaList
                        .filter(a => !a.mimeType || a.mimeType.startsWith('video/'))
                        .map((asset) => {
                          const assetUrl = asset.fileUrl || asset.filePath || asset.url || '';
                          const isSelected = editRecordingForm.url === assetUrl;
                          return (
                            <div
                              key={asset.id}
                              onClick={() => setEditRecordingForm(prev => ({ ...prev, url: assetUrl, mediaAssetId: asset.id }))}
                              style={{
                                padding: '10px',
                                borderRadius: 'var(--radius-md)',
                                border: isSelected ? '2px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                                background: isSelected ? 'rgba(79, 70, 229, 0.08)' : 'var(--bg-card)',
                                cursor: 'pointer',
                                textAlign: 'center',
                                transition: 'all 0.15s'
                              }}
                            >
                              <div style={{ fontSize: '1.4rem', color: isSelected ? 'var(--accent-primary)' : 'var(--text-muted)', marginBottom: '4px' }}>
                                <i className={`fa-solid ${isSelected ? 'fa-circle-check' : 'fa-film'}`}></i>
                              </div>
                              <div style={{ fontWeight: 600, fontSize: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {asset.filename || asset.originalName || 'Video file'}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                    {editRecordingForm.url && (
                      <div style={{
                        padding: '10px 14px',
                        background: '#f0fdf4',
                        border: '1px solid #bbf7d0',
                        borderRadius: 'var(--radius-md)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px'
                      }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            color: '#15803d',
                            marginBottom: '4px'
                          }}>
                            <i className="fa-solid fa-circle-check"></i>
                            <span>Selected Video URL:</span>
                          </div>
                          <div style={{
                            fontSize: '0.76rem',
                            color: '#1e293b',
                            background: '#ffffff',
                            padding: '6px 10px',
                            borderRadius: '6px',
                            border: '1px solid #dcfce7',
                            wordBreak: 'break-all',
                            overflowWrap: 'anywhere',
                            fontFamily: 'monospace',
                            lineHeight: 1.45,
                            maxHeight: '68px',
                            overflowY: 'auto'
                          }}>
                            {editRecordingForm.url}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleCopyUrl(editRecordingForm.url)}
                          style={{
                            flexShrink: 0,
                            padding: '6px 14px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            borderRadius: '6px',
                            border: copiedEditUrl ? '1px solid #16a34a' : '1px solid #cbd5e1',
                            background: copiedEditUrl ? '#dcfce7' : '#ffffff',
                            color: copiedEditUrl ? '#15803d' : '#334155',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                            transition: 'all 0.15s'
                          }}
                          title="Copy video link to clipboard"
                        >
                          <i className={`fa-solid ${copiedEditUrl ? 'fa-check' : 'fa-copy'}`}></i>
                          <span>{copiedEditUrl ? 'Copied!' : 'Copy Link'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Video Player Preview in Edit Modal */}
                {editRecordingForm.url && (
                  <div style={{
                    border: '1px solid var(--border-subtle, #e2e8f0)',
                    borderRadius: 'var(--radius-md, 10px)',
                    overflow: 'hidden',
                    background: '#0f172a',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)'
                  }}>
                    <div style={{
                      padding: '7px 12px',
                      background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.76rem',
                      borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#f8fafc', fontWeight: 700 }}>
                        <i className="fa-solid fa-circle-play" style={{ color: '#818cf8', fontSize: '0.85rem' }}></i>
                        <span>Video Player Preview</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                          {getYouTubeEmbedUrl(editRecordingForm.url) ? 'YouTube Stream' : 'Class Replay Video'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyUrl(editRecordingForm.url)}
                          style={{
                            background: 'rgba(255, 255, 255, 0.1)',
                            border: '1px solid rgba(255, 255, 255, 0.2)',
                            color: copiedEditUrl ? '#86efac' : '#e2e8f0',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          title="Copy video link"
                        >
                          <i className={`fa-solid ${copiedEditUrl ? 'fa-check' : 'fa-copy'}`}></i>
                          <span>{copiedEditUrl ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>

                    <div style={{ background: '#000000', display: 'flex', justifyContent: 'center', position: 'relative' }}>
                      {getYouTubeEmbedUrl(editRecordingForm.url) ? (
                        <iframe
                          title="Video Preview"
                          src={getYouTubeEmbedUrl(editRecordingForm.url).replace('autoplay=1', 'autoplay=0')}
                          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                          style={{ width: '100%', height: '220px', border: 'none', display: 'block' }}
                        />
                      ) : (
                        <RecordingVideoPlayer
                          url={editRecordingForm.url}
                          title={editRecordingForm.title || 'Recording Preview'}
                          subtitleUrl={showEditRecordingModal.recording?.subtitleUrl}
                          autoPlay={false}
                          onDurationDetected={(exactSecs) => {
                            if (exactSecs && exactSecs > 0 && !editRecordingForm.duration) {
                              setEditRecordingForm(prev => ({ ...prev, duration: Math.round(exactSecs) }));
                            }
                          }}
                          style={{ width: '100%', maxHeight: '230px' }}
                        />
                      )}
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Duration (seconds, optional)</label>
                  <input
                    type="number"
                    className="form-control"
                    placeholder="e.g. 3600 for 1 hour"
                    value={editRecordingForm.duration}
                    onChange={(e) => setEditRecordingForm(prev => ({ ...prev, duration: e.target.value }))}
                  />
                  {editRecordingForm.duration > 0 && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      Formatted: {formatDetailedDuration(editRecordingForm.duration)} ({formatVideoDuration(editRecordingForm.duration)})
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '24px', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEditRecordingModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting || !editRecordingForm.url}>
                  {submitting ? 'Saving…' : 'Update Recording'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-Screen Recording Preview Player */}
      {previewRecordingModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.92)',
            zIndex: 5000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
          onClick={() => setPreviewRecordingModal(null)}
        >
          <div
            style={{
              background: '#1c1d1f',
              width: '100%',
              maxWidth: '900px',
              borderRadius: '10px',
              overflow: 'hidden',
              boxShadow: '0 20px 60px rgba(0,0,0,0.8)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid #3e4143', color: '#fff' }}>
              <div>
                <div style={{ fontWeight: '700', fontSize: '1rem' }}>
                  <i className="fa-solid fa-circle-play" style={{ color: '#ef4444', marginRight: '8px' }}></i>
                  {previewRecordingModal.sessionTitle}
                </div>
                {previewRecordingModal.courseName && (
                  <div style={{ fontSize: '0.8rem', color: '#9da3a7', marginTop: '2px' }}>{previewRecordingModal.courseName}</div>
                )}
              </div>
              <button
                style={{ background: 'none', border: 'none', color: '#fff', fontSize: '1.3rem', cursor: 'pointer' }}
                onClick={() => setPreviewRecordingModal(null)}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div style={{ background: '#000' }}>
              <RecordingVideoPlayer
                url={previewRecordingModal.url}
                title={previewRecordingModal.sessionTitle}
                courseName={previewRecordingModal.courseName}
                subtitleUrl={previewRecordingModal.subtitleUrl}
                autoPlay={true}
                onDurationDetected={(exactSecs) => {
                  if (exactSecs && exactSecs > 0) {
                    if (previewRecordingModal?.id) saveCachedVideoDuration(previewRecordingModal.id, exactSecs);
                    if (previewRecordingModal?.url) saveCachedVideoDuration(previewRecordingModal.url, exactSecs);
                    setAdminVideoDurations(prev => ({
                      ...prev,
                      ...(previewRecordingModal?.id ? { [previewRecordingModal.id]: exactSecs } : {}),
                      ...(previewRecordingModal?.url ? { [previewRecordingModal.url]: exactSecs } : {})
                    }));
                  }
                }}
                onClose={() => setPreviewRecordingModal(null)}
              />
            </div>
            <div style={{ padding: '12px 20px', display: 'flex', justifyContent: 'flex-end', background: '#1c1d1f' }}>
              <button className="btn btn-secondary" style={{ color: '#fff', borderColor: '#6a6f73' }} onClick={() => setPreviewRecordingModal(null)}>
                Close Player
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recording Resources Manager Modal */}
      {resourceModalRecording && (
        <AdminRecordingResourcesModal
          recording={resourceModalRecording.recording}
          session={resourceModalRecording.session}
          onClose={() => setResourceModalRecording(null)}
          onUpdated={() => {
            loadSessions(false);
            setManageRecordingsModal(prev => prev ? ({ ...prev }) : null);
          }}
        />
      )}

      {/* Dedicated Recording Overview Modal */}
      {overviewModalRecording && (
        <div className="modal-backdrop ot-overview-modal-backdrop" style={{ zIndex: 9999999 }} onClick={() => setOverviewModalRecording(null)}>
          <div className="modal-dialog ot-overview-modal-dialog" style={{ maxWidth: '640px', zIndex: 10000000 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: '800', color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <i className="fa-regular fa-file-lines" style={{ color: '#5A70D3' }}></i>
                  <span>Recording Overview & Details</span>
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                  Session: <strong>{overviewModalRecording.session?.title || 'Live Session'}</strong>
                </p>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setOverviewModalRecording(null)}>✕</button>
            </div>

            <form onSubmit={handleSaveRecordingOverview}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                    Recording Title
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Session 2: Redux Architecture & State Management"
                    value={overviewModalForm.title}
                    onChange={(e) => setOverviewModalForm(prev => ({ ...prev, title: e.target.value }))}
                  />
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                    Title displayed in the student learning view and sidebar playlist.
                  </div>
                </div>

                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ fontWeight: 700, fontSize: '0.84rem', margin: 0 }}>
                      Recording Overview & Notes (Student View)
                    </label>
                    {overviewModalRecording.session?.description && (
                      <button
                        type="button"
                        onClick={() => setOverviewModalForm(prev => ({ ...prev, overview: overviewModalRecording.session.description }))}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#5A70D3',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        <i className="fa-solid fa-copy" style={{ marginRight: '4px' }}></i>
                        Copy session description
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={6}
                    className="form-control"
                    placeholder="Write a rich summary of topics covered in this video recording, key concepts, takeaways, and notes for students..."
                    value={overviewModalForm.overview}
                    onChange={(e) => setOverviewModalForm(prev => ({ ...prev, overview: e.target.value }))}
                    style={{ lineHeight: 1.6, resize: 'vertical' }}
                  />
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                    Students will see this overview in the dedicated Overview tab below the video player.
                  </div>
                </div>

                {/* Live Preview Box */}
                {overviewModalForm.overview && (
                  <div style={{
                    padding: '12px 16px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px'
                  }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px', letterSpacing: '0.4px' }}>
                      Preview for Students (Overview Tab):
                    </div>
                    <div style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.6, whiteSpace: 'pre-line' }}>
                      {overviewModalForm.overview}
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '20px', borderTop: '1px solid var(--border-subtle)', paddingTop: '16px' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{
                    color: '#5A70D3',
                    fontWeight: 700,
                    borderColor: 'rgba(90, 112, 211, 0.4)',
                    background: 'rgba(90, 112, 211, 0.08)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                  onClick={() => {
                    const target = overviewModalRecording;
                    setOverviewModalRecording(null);
                    setResourceModalRecording(target);
                  }}
                  title="Attach or manage downloadable files, PDFs, slides, and code for this recording"
                >
                  <i className="fa-solid fa-paperclip"></i>
                  <span>Manage Resources ({getRecordingResources(overviewModalRecording.recording?.id, overviewModalRecording.recording?.subtitleUrl, overviewModalRecording.session?.id).length})</span>
                </button>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setOverviewModalRecording(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" style={{ background: '#5A70D3', borderColor: '#5A70D3' }}>
                    <i className="fa-solid fa-check" style={{ marginRight: '6px' }}></i>
                    Save Overview
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LIVE SESSION ATTENDANCE SHEET MODAL */}
      {sessionAttendanceModal && (
        <div className="modal-backdrop" onClick={() => setSessionAttendanceModal(null)}>
          <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: '780px', pointerEvents: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <i className="fa-solid fa-clipboard-user" style={{ color: '#10b981', fontSize: '1.3rem' }}></i>
                <div>
                  <h2 className="modal-title" style={{ margin: 0 }}>Live Session Attendance Sheet</h2>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {sessionAttendanceModal.session.title} • {sessionAttendanceModal.session.courseName || sessionAttendanceModal.session.course?.name}
                    {sessionAttendanceModal.session.batchName ? ` • ${sessionAttendanceModal.session.batchName}` : ''}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {liveParticipantCount != null && (
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 10px',
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      borderRadius: '9999px',
                      color: '#ef4444',
                      fontSize: '0.78rem',
                      fontWeight: 800
                    }}
                    title="Students currently connected on Zoom"
                  >
                    <i className="fa-solid fa-signal" />
                    {liveParticipantCount} live now
                  </div>
                )}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSessionAttendanceModal(null)}>✕</button>
              </div>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {(() => {
                const sheet = getSessionAttendanceSheet(
                  sessionAttendanceModal.session,
                  sessionAttendanceModal.students,
                  attendanceRecords
                );
                const backendSheet = sessionAttendanceModal.backendSheet;

                const filter = sessionAttendanceFilter;
                const search = sessionAttendanceSearch.toLowerCase().trim();

                const filteredStudents = sheet.students.filter(st => {
                  if (filter === 'PRESENT' && st.status !== 'PRESENT') return false;
                  if (filter === 'ABSENT' && st.status !== 'ABSENT') return false;
                  if (search) {
                    const matchName = st.studentName?.toLowerCase().includes(search);
                    const matchEmail = st.studentEmail?.toLowerCase().includes(search);
                    return matchName || matchEmail;
                  }
                  return true;
                });

                return (
                  <>
                    {/* Stat Badges */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                      <div style={{ background: 'var(--bg-surface)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border-default)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Enrolled Students</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>{sheet.summary.total}</div>
                      </div>
                      <div style={{ background: 'rgba(16, 185, 129, 0.08)', padding: '12px', borderRadius: '10px', border: '1px solid rgba(16, 185, 129, 0.25)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: '#10b981', fontWeight: 700, textTransform: 'uppercase' }}>Present (Joined)</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>{sheet.summary.present}</div>
                      </div>
                      <div style={{ background: 'rgba(239, 68, 68, 0.08)', padding: '12px', borderRadius: '10px', border: '1px solid rgba(239, 68, 68, 0.25)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: 700, textTransform: 'uppercase' }}>Absent</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#ef4444', marginTop: '4px' }}>{sheet.summary.absent}</div>
                      </div>
                      <div style={{ background: 'rgba(99, 102, 241, 0.08)', padding: '12px', borderRadius: '10px', border: '1px solid rgba(99, 102, 241, 0.25)', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.72rem', color: '#6366f1', fontWeight: 700, textTransform: 'uppercase' }}>Attendance Rate</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: sheet.summary.rate >= 80 ? '#10b981' : sheet.summary.rate > 40 ? '#6366f1' : '#ef4444', marginTop: '4px' }}>
                          {sheet.summary.rate}%
                        </div>
                      </div>
                    </div>

                    {backendSheet && (
                      <div style={{ display: 'flex', gap: '16px', fontSize: '0.8rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                        <span><i className="fa-solid fa-clock" style={{ marginRight: '4px' }} />Meeting duration: <strong>{backendSheet.totalMeetingDurationSeconds ? formatDetailedDuration(backendSheet.totalMeetingDurationSeconds) : '—'}</strong></span>
                        <span><i className="fa-solid fa-chart-line" style={{ marginRight: '4px' }} />Average attendance: <strong>{backendSheet.averageAttendancePercentage?.toFixed ? backendSheet.averageAttendancePercentage.toFixed(1) : backendSheet.averageAttendancePercentage}%</strong></span>
                        <span><i className="fa-solid fa-circle-check" style={{ marginRight: '4px' }} />≥90% attendance: <strong>{backendSheet.atLeast90PercentCount ?? 0}</strong></span>
                      </div>
                    )}

                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', background: 'var(--bg-surface)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-default)' }}>
                      <i className="fa-solid fa-circle-info" style={{ color: 'var(--primary)', marginRight: '6px' }}></i>
                      Attendance is measured automatically from each student's real time connected on Zoom. A student is marked <strong>Present</strong> once they've attended at least <strong>90%</strong> of the class; otherwise they're <strong>Absent</strong>. Finalized shortly after the class ends.
                    </div>

                    {/* Filter and Search Bar */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${sessionAttendanceFilter === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setSessionAttendanceFilter('ALL')}
                        >
                          All ({sheet.summary.total})
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${sessionAttendanceFilter === 'PRESENT' ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setSessionAttendanceFilter('PRESENT')}
                        >
                          Present ({sheet.summary.present})
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${sessionAttendanceFilter === 'ABSENT' ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setSessionAttendanceFilter('ABSENT')}
                        >
                          Absent ({sheet.summary.absent})
                        </button>
                      </div>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="form-control"
                          style={{ padding: '6px 12px', fontSize: '0.84rem', minWidth: '200px' }}
                          placeholder="Search student by name or email…"
                          value={sessionAttendanceSearch}
                          onChange={(e) => setSessionAttendanceSearch(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={exportingAttendance}
                          onClick={async () => {
                            setExportingAttendance(true);
                            try {
                              await exportSessionAttendance(sessionAttendanceModal.session.id, 'xlsx');
                            } catch (err) {
                              toast.error('Failed to export attendance');
                            } finally {
                              setExportingAttendance(false);
                            }
                          }}
                          title="Download attendance as Excel"
                        >
                          <i className="fa-solid fa-file-excel" style={{ marginRight: '6px' }} />Excel
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={exportingAttendance}
                          onClick={async () => {
                            setExportingAttendance(true);
                            try {
                              await exportSessionAttendance(sessionAttendanceModal.session.id, 'pdf');
                            } catch (err) {
                              toast.error('Failed to export attendance');
                            } finally {
                              setExportingAttendance(false);
                            }
                          }}
                          title="Download attendance as PDF"
                        >
                          <i className="fa-solid fa-file-pdf" style={{ marginRight: '6px' }} />PDF
                        </button>
                      </div>
                    </div>

                    {/* Students Table */}
                    <div className="table-responsive" style={{ maxHeight: '340px', overflowY: 'auto' }}>
                      <table className="modern-table">
                        <thead>
                          <tr>
                            <th style={{ width: '55px', textAlign: 'center' }}>#</th>
                            <th>Student</th>
                            <th>Email</th>
                            <th style={{ textAlign: 'center' }}>Status</th>
                            <th>Attended Duration</th>
                            <th style={{ textAlign: 'center' }}>Attendance %</th>
                            {!isReadOnly && <th style={{ textAlign: 'right' }}>Actions</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {sessionAttendanceModal.loading ? (
                            <tr>
                              <td colSpan={isReadOnly ? 6 : 7} className="table-empty">Loading enrolled students…</td>
                            </tr>
                          ) : filteredStudents.length === 0 ? (
                            <tr>
                              <td colSpan={isReadOnly ? 6 : 7} className="table-empty">
                                {sheet.students.length === 0 ? 'No enrolled batch students found for this session.' : 'No students match the current filter.'}
                              </td>
                            </tr>
                          ) : (
                            filteredStudents.map((st, idx) => {
                              const isPresent = st.status === 'PRESENT';
                              return (
                                <tr key={st.studentId || idx}>
                                  <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{idx + 1}</td>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                      <div
                                        style={{
                                          width: '28px',
                                          height: '28px',
                                          borderRadius: '50%',
                                          background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                                          color: '#fff',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          fontSize: '0.76rem',
                                          fontWeight: 700,
                                          flexShrink: 0
                                        }}
                                      >
                                        {st.studentName ? st.studentName.charAt(0).toUpperCase() : 'S'}
                                      </div>
                                      <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{st.studentName}</span>
                                    </div>
                                  </td>
                                  <td style={{ color: 'var(--text-secondary)', fontSize: '0.84rem' }}>{st.studentEmail}</td>
                                  <td style={{ textAlign: 'center' }}>
                                    <span
                                      style={{
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        padding: '2px 8px',
                                        borderRadius: '9999px',
                                        background: isPresent ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.1)',
                                        color: isPresent ? '#10b981' : '#ef4444'
                                      }}
                                    >
                                      {st.status}
                                    </span>
                                  </td>
                                  <td style={{ fontSize: '0.82rem', color: isPresent ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                                    {st.attendedDurationSeconds ? formatDetailedDuration(st.attendedDurationSeconds) : '—'}
                                  </td>
                                  <td style={{ textAlign: 'center', fontSize: '0.82rem', fontWeight: 700, color: (st.attendancePercentage || 0) >= 90 ? '#10b981' : 'var(--text-muted)' }}>
                                    {st.attendancePercentage != null ? `${Number(st.attendancePercentage).toFixed(1)}%` : '—'}
                                  </td>
                                  {!isReadOnly && (
                                    <td style={{ textAlign: 'right' }}>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        style={{ fontSize: '0.74rem', padding: '3px 8px' }}
                                        onClick={async () => {
                                          const next = isPresent ? 'ABSENT' : 'PRESENT';
                                          try {
                                            await markAdminSessionAttendance(sessionAttendanceModal.session.id, st.studentId || st.id, next);
                                            toast.success(`Attendance updated to ${next} for ${st.studentName}`);
                                            openSessionAttendance(sessionAttendanceModal.session);
                                          } catch (err) {
                                            toast.error('Failed to update attendance');
                                          }
                                        }}
                                        title={isPresent ? "Mark student as Absent" : "Mark student as Present"}
                                      >
                                        {isPresent ? 'Set Absent' : 'Set Present'}
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setSessionAttendanceModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
