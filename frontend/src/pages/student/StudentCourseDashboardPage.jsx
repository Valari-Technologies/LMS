import { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { getCourse } from '../../api/courses';
import { myCourses } from '../../api/enrollment';
import { getCourseProgress } from '../../api/progress';
import { getLiveSessions, getCourseAttendance, getCourseTopPerformers, rateRecording, getRecordingRatings } from '../../api/live';
import { getRecordingRatingStats, saveSingleRecordingReviewLocally } from '../../utils/recordingReviewModeration';
import {
  getRecordingOverview,
  getRecordingCustomTitle,
  getRecordingResources,
  getResourceVisual,
  downloadResourceFile,
  cleanDescription,
  parseSessionRecordingMetadata,
  getCachedVideoDurations,
  saveCachedVideoDuration,
  formatVideoDuration,
  formatDetailedDuration,
  getAccurateVideoDuration,
  probeVideoDuration
} from '../../utils/recordingResources';
import { resolveMediaUrl } from '../../utils/mediaUtils';
import { toast } from '../../context/NotificationContext';
import { subscribeSyncEvents, SYNC_EVENTS } from '../../utils/syncEvents';
import { useAuth } from '../../auth/AuthContext';
import { recordStudentAttendance } from '../../utils/attendanceStorage';
import { getPipRestoreData, toRouterPath } from '../../utils/pipManager';
import RecordingVideoPlayer from '../../components/RecordingVideoPlayer';
import oneTutorBrandImg from '../../assets/images/oneTutorBrand.png';
import CourseCommunityWhatsAppView from '../../components/CourseCommunityWhatsAppView';
import StudentTutorDoubtView from '../../components/StudentTutorDoubtView';
import { getUnreadDoubtCount } from '../../api/community';
import { ChatPanel } from '../admin/AdminCommunityPage';
import { isChatMuted, toggleMuteChat } from '../../components/CommunityToastNotifier';
import CoursePaymentModal from '../../components/CoursePaymentModal';
import { getStudentEnrolledPlan, PLAN_TYPES, PLAN_DEFINITIONS } from '../../utils/courseSellingPlans';
import { getCourseAssessments, getAssessmentInfo } from '../../api/assessments';
import { listSections } from '../../api/sections';
import { listContents } from '../../api/contents';
import AssessmentPlayer from '../../components/assessments/AssessmentPlayer';

function getLiveEffectiveStatus(session) {
  if (!session) return 'upcoming';
  if (session.status === 'cancelled') return 'cancelled';
  if (session.status === 'completed') return 'completed';
  const now = new Date();
  const scheduledDate = new Date(session.scheduledAt);
  const endDate = session.endTime ? new Date(session.endTime) : null;
  if (scheduledDate > now) return 'upcoming';
  if (endDate && endDate <= now) return 'completed';
  return 'live';
}

function renderStars(rating, max = 5, isFlipped = false) {
  const rounded = Math.round((rating || 0) * 10) / 10;
  const fullStars = Math.floor(rounded);
  const hasHalf = rounded - fullStars >= 0.4;
  const stars = [];

  for (let i = 1; i <= max; i++) {
    const delay = `${(i - 1) * 0.1}s`;
    const flipClass = isFlipped ? 'ot-star-flip-item is-flipped' : 'ot-star-flip-item';
    const starStyle = {
      color: (i <= fullStars || (i === fullStars + 1 && hasHalf)) ? '#eab308' : '#cbd5e1',
      animationDelay: isFlipped ? delay : undefined
    };

    if (i <= fullStars) {
      stars.push(<i key={i} className={`fa-solid fa-star ${flipClass}`} style={starStyle} />);
    } else if (i === fullStars + 1 && hasHalf) {
      stars.push(<i key={i} className={`fa-solid fa-star-half-stroke ${flipClass}`} style={starStyle} />);
    } else {
      stars.push(<i key={i} className={`fa-regular fa-star ${flipClass}`} style={starStyle} />);
    }
  }
  return stars;
}

function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return null;
  const mins = Math.floor(seconds / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0) {
    return `${hrs}h ${remMins > 0 ? `${remMins}m` : ''}`.trim();
  }
  return `${mins}m`;
}

function formatSessionDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

export default function StudentCourseDashboardPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, logout } = useAuth();
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [avatarImgError, setAvatarImgError] = useState(false);
  const profileMenuRef = useRef(null);

  const userInitials = user?.name
    ? user.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
    : (user?.email ? user.email.substring(0, 2).toUpperCase() : 'U');

  useEffect(() => {
    function handleClickOutside(e) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setShowProfileMenu(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    setAvatarImgError(false);
  }, [user?.profileImage]);

  // Active tab routing (if tab=details or tab=curriculum, route to community)
  const rawTab = searchParams.get('tab') || 'dashboard';
  const activeTab = (rawTab === 'details' || rawTab === 'curriculum') ? 'community' : rawTab;
  const setActiveTab = (tab) => {
    setSearchParams({ tab });
  };
  const [, setChatMuteVersion] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingSlow, setLoadingSlow] = useState(false);
  const [course, setCourse] = useState(null);
  const [enrollment, setEnrollment] = useState(null);
  const [progress, setProgress] = useState(null);
  const [liveSessions, setLiveSessions] = useState([]);
  const [attendance, setAttendance] = useState(null);
  const [topPerformers, setTopPerformers] = useState([]);

  // Video playback state for recordings (full video classes style matching LearningPage)
  const [selectedRecording, setSelectedRecording] = useState(null);
  const lastPlayedRecordingRef = useRef(null);

  useEffect(() => {
    if (selectedRecording) {
      lastPlayedRecordingRef.current = selectedRecording;
    }
  }, [selectedRecording]);

  useEffect(() => {
    const handlePipLeave = (e) => {
      const rec = e.detail?.recordingData || lastPlayedRecordingRef.current;
      if (rec) {
        console.log('[StudentCourseDashboardPage] Restoring recording player from PiP:', rec);
        setSelectedRecording(rec);
        setActiveTab('recordings');
        setPlayingAssessment(null);
      }
    };
    window.addEventListener('onetutor:pip:leave', handlePipLeave);
    return () => window.removeEventListener('onetutor:pip:leave', handlePipLeave);
  }, []);

  const [videoPlayerTab, setVideoPlayerTab] = useState('overview'); // 'overview' | 'curriculum' | 'notes' | 'community' | 'resources'
  const [expandedSections, setExpandedSections] = useState({});

  // Rating section observer & star flip animation
  const ratingSectionRef = useRef(null);
  const [hasReachedRatings, setHasReachedRatings] = useState(false);
  const prevRatingRecIdRef = useRef(selectedRecording?.id);

  useEffect(() => {
    if (prevRatingRecIdRef.current !== selectedRecording?.id) {
      prevRatingRecIdRef.current = selectedRecording?.id;
      setHasReachedRatings(false);
    }
  }, [selectedRecording?.id]);

  useEffect(() => {
    if (hasReachedRatings || !ratingSectionRef.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setHasReachedRatings(true);
      return;
    }

    const node = ratingSectionRef.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry && entry.isIntersecting) {
          setHasReachedRatings(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );

    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, [selectedRecording?.id, videoPlayerTab, hasReachedRatings]);

  // Recordings tab state (Search & Sort)
  const [recordingSearch, setRecordingSearch] = useState('');
  const [recordingSort, setRecordingSort] = useState('newest'); // 'newest' | 'oldest'

  // Doubt Clearance unread badge count
  const [unreadDoubtCount, setUnreadDoubtCount] = useState(0);

  // Assessments tab & player state
  const [courseAssessments, setCourseAssessments] = useState([]);
  const [loadingAssessments, setLoadingAssessments] = useState(false);
  const [playingAssessment, setPlayingAssessment] = useState(null);

  const fetchCourseAssessments = async (courseData = course) => {
    if (!courseId) return;
    setLoadingAssessments(true);
    try {
      // 1. Try course-level endpoint first
      try {
        const direct = await getCourseAssessments(courseId);
        if (Array.isArray(direct) && direct.length > 0) {
          setCourseAssessments(direct);
          return;
        }
      } catch (directErr) {
        console.warn('Course assessment endpoint direct query:', directErr);
      }

      // 2. Fallback: inspect syllabus contents via listSections and listContents
      let sections = [];
      try {
        sections = await listSections(courseId, true);
      } catch (secErr) {
        console.warn('Could not list sections for course assessments fallback:', secErr);
      }

      const allLessons = [];
      if (Array.isArray(sections)) {
        await Promise.all(
          sections.map(async (sec) => {
            try {
              const contents = await listContents(sec.id, true);
              if (Array.isArray(contents)) {
                contents.forEach(lesson => {
                  allLessons.push({
                    contentId: lesson.id,
                    title: lesson.title,
                    sectionTitle: sec.title
                  });
                });
              }
            } catch (cErr) {
              // ignore
            }
          })
        );
      }

      if (allLessons.length === 0) {
        setCourseAssessments([]);
        return;
      }

      const results = await Promise.all(
        allLessons.map(async (lesson) => {
          try {
            const info = await getAssessmentInfo(lesson.contentId);
            if (info && info.enabled) {
              return {
                ...info,
                contentId: lesson.contentId,
                lessonTitle: info.lessonTitle || lesson.title,
                sectionTitle: lesson.sectionTitle
              };
            }
          } catch (e) {
            return null;
          }
          return null;
        })
      );

      const validAssessments = results.filter(Boolean).filter(ass => {
        // Batch scoping: If assessment title specifies a batch (e.g. "Batch-A Assessment")
        // and student has an enrolled batch, only show if student belongs to that batch
        const titleLower = (ass.lessonTitle || '').toLowerCase();
        const studentBatch = (enrollment?.batchName || '').toLowerCase().trim();
        const batchMatch = titleLower.match(/batch-?[a-z0-9]+/i);
        if (batchMatch && studentBatch) {
          const targetBatchClean = batchMatch[0].replace(/[\s-_]/g, '').toLowerCase();
          const studentBatchClean = studentBatch.replace(/[\s-_]/g, '').toLowerCase();
          if (!studentBatchClean.includes(targetBatchClean) && !targetBatchClean.includes(studentBatchClean)) {
            return false;
          }
        }
        return true;
      });
      setCourseAssessments(validAssessments);
    } catch (e) {
      console.warn('Failed to fetch course assessments:', e);
    } finally {
      setLoadingAssessments(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    async function fetchUnreadDoubts() {
      try {
        const count = await getUnreadDoubtCount();
        if (mounted && typeof count === 'number') {
          setUnreadDoubtCount(count);
        }
      } catch (err) {
        // silent fail
      }
    }
    fetchUnreadDoubts();
    const interval = setInterval(fetchUnreadDoubts, 15000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  // Sidebar responsive & collapse state for inside course card pages
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Rating modal state for recording classes
  const [ratingModalRecording, setRatingModalRecording] = useState(null);
  const [modalRating, setModalRating] = useState(5);
  const [modalComment, setModalComment] = useState('');
  const [hoverRating, setHoverRating] = useState(0);
  const [submittingRating, setSubmittingRating] = useState(false);

  // Selling Plan Access & Upgrade Modal State
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeTargetPlan, setUpgradeTargetPlan] = useState(null);

  const enrolledPlan = useMemo(() => {
    return getStudentEnrolledPlan(courseId, user?.id || user?.email, enrollment);
  }, [courseId, user, enrollment]);

  // Recordings-only enrollees have no live obligations, so the course space should behave
  // like a plain self-paced video course instead of showing live attendance telemetry.
  const showLiveAttendanceDashboard = course?.courseType !== 'video' && enrolledPlan?.allowsLive !== false;

  // Real student reviews for the active player recording
  const [recordingReviews, setRecordingReviews] = useState([]);
  const [loadingReviews, setLoadingReviews] = useState(false);

  // Fetch real student reviews whenever a recording is selected in player
  useEffect(() => {
    const recId = selectedRecording?.id;
    if (!recId) {
      setRecordingReviews([]);
      return;
    }
    let isMounted = true;
    setLoadingReviews(true);

    const loadRatings = async () => {
      try {
        const data = await getRecordingRatings(recId);
        if (isMounted) {
          // Strictly only include reviews that belong to this recording ID
          const strictlyThis = (data || []).filter(r => !r.recordingId || String(r.recordingId) === String(recId));
          setRecordingReviews(strictlyThis);
        }
      } catch (err) {
        console.warn('Failed to load recording ratings/reviews:', err);
        if (isMounted) setRecordingReviews([]);
      } finally {
        if (isMounted) setLoadingReviews(false);
      }
    };

    loadRatings();

    const handleReviewsModerated = () => {
      loadRatings();
    };
    window.addEventListener('recording-reviews-moderated', handleReviewsModerated);

    return () => {
      isMounted = false;
      window.removeEventListener('recording-reviews-moderated', handleReviewsModerated);
    };
  }, [selectedRecording?.id]);

  const [, setResourcesVersion] = useState(0);

  useEffect(() => {
    const handleResourcesChanged = () => setResourcesVersion(v => v + 1);
    window.addEventListener('recording-resources-changed', handleResourcesChanged);
    return () => window.removeEventListener('recording-resources-changed', handleResourcesChanged);
  }, []);

  // Auto-refresh tick for live statuses
  const [, setTick] = useState(0);

  const loadData = async (showSpinner = true) => {
    if (showSpinner) {
      setLoading(true);
      setLoadError(null);
      setLoadingSlow(false);
    }
    const slowTimer = setTimeout(() => {
      setLoadingSlow(true);
    }, 3500);

    try {
      const [courseRes, myCoursesRes, progressRes, liveRes, attRes, sectionsRes, topRes] = await Promise.allSettled([
        getCourse(courseId),
        myCourses(),
        getCourseProgress(courseId),
        getLiveSessions(),
        getCourseAttendance(courseId),
        listSections(courseId),
        getCourseTopPerformers(courseId)
      ]);

      let loadedSections = [];
      if (sectionsRes.status === 'fulfilled' && Array.isArray(sectionsRes.value)) {
        loadedSections = await Promise.all(
          sectionsRes.value.map(async (sec) => {
            try {
              const contents = await listContents(sec.id);
              return { ...sec, contents: contents || [] };
            } catch {
              return { ...sec, contents: [] };
            }
          })
        );
      }

      if (courseRes.status === 'fulfilled' && courseRes.value) {
        const fullCourse = { ...courseRes.value, sections: loadedSections };
        setCourse(fullCourse);
        setLoadError(null);
        fetchCourseAssessments(fullCourse);
      } else if (courseRes.status === 'rejected') {
        const msg = courseRes.reason?.response?.data?.message || courseRes.reason?.message || 'Course details could not be loaded.';
        console.warn('Course query failed:', courseRes.reason);
        setCourse(prev => {
          if (!prev) setLoadError(msg);
          return prev;
        });
      }

      if (myCoursesRes.status === 'fulfilled' && Array.isArray(myCoursesRes.value)) {
        const matching = myCoursesRes.value.find(c => String(c.courseId) === String(courseId));
        setEnrollment(matching || null);
      }

      if (progressRes.status === 'fulfilled') {
        setProgress(progressRes.value);
      }

      if (liveRes.status === 'fulfilled') {
        const list = liveRes.value || [];
        list.forEach(s => parseSessionRecordingMetadata(s));
        setLiveSessions(list);
      }

      if (attRes.status === 'fulfilled') {
        setAttendance(attRes.value);
        // Synchronize verified backend attendance into client storage so admin view sees it immediately
        if (attRes.value?.sessions && Array.isArray(attRes.value.sessions)) {
          attRes.value.sessions.forEach(s => {
            if (s.attendanceStatus === 'PRESENT') {
              recordStudentAttendance(s.sessionId, user, {
                courseId,
                sessionTitle: s.sessionTitle,
                attendedAt: s.attendedAt
              });
            }
          });
        }
      }

      if (topRes.status === 'fulfilled') {
        setTopPerformers(Array.isArray(topRes.value) ? topRes.value.slice(0, 5) : []);
      }
    } catch (err) {
      console.error('Failed to load course dashboard data:', err);
      setLoadError(err?.message || 'Failed to load course dashboard data');
    } finally {
      clearTimeout(slowTimer);
      if (showSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    if (!courseId) {
      setLoading(false);
      setLoadError('No course ID specified.');
      return;
    }
    loadData(true);

    const unsub = subscribeSyncEvents((event) => {
      if (
        event.type === SYNC_EVENTS.LIVE_SESSIONS_CHANGED ||
        event.type === SYNC_EVENTS.ENROLLMENTS_CHANGED ||
        event.type === SYNC_EVENTS.PROGRESS_CHANGED
      ) {
        loadData(false);
      }
    });

    const interval = setInterval(() => setTick(t => t + 1), 5000);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [courseId]);

  // Filter live sessions specifically for THIS course only
  const courseSessions = liveSessions.filter(s => String(s.courseId || s.course?.id || '') === String(courseId));

  const upcomingSessions = courseSessions.filter(s => {
    const eff = getLiveEffectiveStatus(s);
    return eff === 'upcoming' || eff === 'live';
  });

  const liveActiveSessions = courseSessions.filter(s => getLiveEffectiveStatus(s) === 'live');
  const recordingSessions = courseSessions
    .map(s => {
      const publishedRecs = (s.recordings || []).filter(r => !r.status || r.status.toUpperCase() === 'PUBLISHED');
      return {
        ...s,
        recordings: publishedRecs,
        hasUnpublishedRecordings: (s.recordings || []).some(r => r.status && r.status.toUpperCase() !== 'PUBLISHED')
      };
    })
    .filter(s => (s.recordings && s.recordings.length > 0) || (s.recordingUrl && !s.hasUnpublishedRecordings));

  // Filtered and sorted recordings for the Recordings tab
  const displayedRecordings = recordingSessions
    .filter(s => {
      if (!recordingSearch.trim()) return true;
      const q = recordingSearch.toLowerCase();
      const matchTitle = (s.title || '').toLowerCase().includes(q);
      const matchDesc = (s.description || '').toLowerCase().includes(q);
      const matchBatch = (s.batchName || '').toLowerCase().includes(q);
      return matchTitle || matchDesc || matchBatch;
    })
    .sort((a, b) => {
      const dateA = new Date(a.scheduledAt || 0).getTime();
      const dateB = new Date(b.scheduledAt || 0).getTime();
      return recordingSort === 'newest' ? dateB - dateA : dateA - dateB;
    });

  // Flatten all recordings for this course into an ordered playlist
  const allRecordings = [];
  recordingSessions.forEach(s => {
    const recs = (s.recordings && s.recordings.length > 0)
      ? s.recordings
      : (s.recordingUrl ? [{ id: `session-${s.id}`, sessionId: s.id, url: s.recordingUrl, sessionTitle: s.title, isVirtual: true }] : []);

    recs.forEach((r, rIdx) => {
      allRecordings.push({
        ...r,
        sessionId: s.id,
        sessionTitle: s.title,
        scheduledAt: s.scheduledAt,
        sessionDescription: s.description,
        batchName: s.batchName,
        recordingNumber: rIdx + 1,
        totalInSession: recs.length,
        url: r.url || r.recordingUrl
      });
    });
  });

  // State to track exact video durations detected from metadata or probed in background
  const [videoDurations, setVideoDurations] = useState(() => getCachedVideoDurations());

  useEffect(() => {
    const handleDurationUpdated = (e) => {
      if (e.detail?.key && e.detail?.duration) {
        setVideoDurations(prev => ({ ...prev, [e.detail.key]: e.detail.duration }));
      }
    };
    window.addEventListener('recording-duration-updated', handleDurationUpdated);
    return () => window.removeEventListener('recording-duration-updated', handleDurationUpdated);
  }, []);

  // Pro-actively probe video durations in background for all recordings in this course
  useEffect(() => {
    if (!allRecordings || allRecordings.length === 0) return;
    allRecordings.forEach(rec => {
      const targetUrl = rec.url;
      if (!targetUrl) return;
      if (!videoDurations[rec.id] && !videoDurations[targetUrl]) {
        probeVideoDuration(targetUrl).then(dur => {
          if (dur && dur > 0) {
            saveCachedVideoDuration(rec.id, dur);
            saveCachedVideoDuration(targetUrl, dur);
            setVideoDurations(prev => ({ ...prev, [rec.id]: dur, [targetUrl]: dur }));
          }
        });
      }
    });
  }, [allRecordings.length]);

  // Auto-open recording if ?play=ID is in URL or restored from PiP
  useEffect(() => {
    const pipRestore = getPipRestoreData();
    const playId = searchParams.get('play') || (pipRestore?.recordingData?.id ? String(pipRestore.recordingData.id) : null);
    if (playId && !selectedRecording && allRecordings.length > 0) {
      const match = allRecordings.find(r => String(r.id) === String(playId) || String(r.sessionId) === String(playId));
      if (match) {
        setSelectedRecording({
          ...match,
          sessionId: match.sessionId,
          url: match.url || match.recordingUrl,
          sessionTitle: match.sessionTitle,
          courseName: course?.name || course?.title,
          description: match.sessionDescription,
          subtitleUrl: match.subtitleUrl || null
        });
        setActiveTab('recordings');
        setPlayingAssessment(null);
      }
    }
  }, [searchParams, allRecordings, selectedRecording, course]);

  const getAccurateDuration = (rec) => {
    if (!rec) return null;
    const fromState = videoDurations[rec.id] || videoDurations[rec.url];
    if (fromState && fromState > 0) return fromState;
    if (String(selectedRecording?.id) === String(rec.id) && videoDurations.current) {
      return videoDurations.current;
    }
    const fromHelper = getAccurateVideoDuration(rec);
    if (fromHelper && fromHelper > 0) return fromHelper;
    return null;
  };

  const currentRecordingIndex = allRecordings.findIndex(r => String(r.id) === String(selectedRecording?.id));
  const hasPrevRecording = currentRecordingIndex > 0;
  const hasNextRecording = currentRecordingIndex >= 0 && currentRecordingIndex < allRecordings.length - 1;

  const playPrevRecording = () => {
    if (hasPrevRecording) {
      const prev = allRecordings[currentRecordingIndex - 1];
      if (prev.id) {
        setSearchParams(p => {
          const next = new URLSearchParams(p);
          next.set('tab', 'recordings');
          next.set('play', prev.id);
          return next;
        }, { replace: true });
      }
      setSelectedRecording({
        ...prev,
        sessionId: prev.sessionId,
        url: prev.url,
        sessionTitle: prev.sessionTitle,
        courseName: course?.name || course?.title,
        description: prev.sessionDescription,
        subtitleUrl: prev.subtitleUrl || null
      });
    }
  };

  const playNextRecording = () => {
    if (hasNextRecording) {
      const next = allRecordings[currentRecordingIndex + 1];
      if (next.id) {
        setSearchParams(p => {
          const next = new URLSearchParams(p);
          next.set('tab', 'recordings');
          next.set('play', next.id);
          return next;
        }, { replace: true });
      }
      setSelectedRecording({
        ...next,
        sessionId: next.sessionId,
        url: next.url,
        sessionTitle: next.sessionTitle,
        courseName: course?.name || course?.title,
        description: next.sessionDescription,
        subtitleUrl: next.subtitleUrl || null
      });
    }
  };

  // Core metrics scoped strictly to this course:
  const upcomingLiveCount = upcomingSessions.length;
  const daysPresent = attendance?.attendedSessions ?? 0;
  const daysAbsent = attendance?.missedSessions ?? 0;
  const totalLiveClassSessions = attendance?.sessions?.length || courseSessions.length || 0;
  const totalHeldSessions = attendance?.totalSessions ?? 0;
  const attendancePercentage = attendance?.attendancePercentage ?? 100;

  // Calculate syllabus stats
  const totalLessons = (course?.sections || []).reduce((acc, sec) => acc + (sec.contents?.length || 0), 0);
  const completedLessons = (progress?.completedContentIds || []).length;
  const progressPercent = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : (enrollment?.percentCompleted || 0);

  // Find next up lesson to resume
  let nextLesson = null;
  let nextSectionTitle = '';
  if (course?.sections) {
    for (const sec of course.sections) {
      for (const c of (sec.contents || [])) {
        if (!progress?.completedContentIds?.includes(c.id)) {
          nextLesson = c;
          nextSectionTitle = sec.title;
          break;
        }
      }
      if (nextLesson) break;
    }
    if (!nextLesson && course.sections[0]?.contents?.[0]) {
      nextLesson = course.sections[0].contents[0];
      nextSectionTitle = course.sections[0].title;
    }
  }

  // Open Lecture Classroom: Opens the course curriculum video lectures (uploaded in Course Videos)
  const handleOpenLectureClassroom = () => {
    setMobileSidebarOpen(false);
    navigate(`/student/learn/${courseId}`);
  };

  const handleClosePlayer = () => {
    setSelectedRecording(null);
    if (searchParams.get('tab') === 'recording' || searchParams.get('play')) {
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.delete('tab');
        next.delete('play');
        return next;
      }, { replace: true });
    }
  };

  useEffect(() => {
    if (loading) return;
    if (rawTab === 'lecture' || rawTab === 'classroom') {
      handleOpenLectureClassroom();
    }
  }, [rawTab, loading, course]);

  // Open rating modal
  const handleOpenRatingModal = (recording, sessionTitle) => {
    setRatingModalRecording({ ...recording, sessionTitle });
    setModalRating(recording.userRating || 5);
    setModalComment(recording.userComment || '');
    setHoverRating(0);
  };

  // Submit rating
  const handleSubmitRating = async (e) => {
    e.preventDefault();
    if (!ratingModalRecording) return;
    setSubmittingRating(true);
    try {
      const saved = await rateRecording(ratingModalRecording.id, {
        rating: modalRating,
        comment: modalComment.trim() || null
      });
      toast.success('Your rating for this recording class has been saved!');
      setRatingModalRecording(null);

      // Optimistically update local review state
      if (saved) {
        saveSingleRecordingReviewLocally(ratingModalRecording.id, saved);
        setRecordingReviews(prev => {
          const list = Array.isArray(prev) ? [...prev] : [];
          const idx = list.findIndex(r => String(r.id) === String(saved.id));
          if (idx >= 0) list[idx] = saved;
          else list.unshift(saved);
          return list;
        });
      }

      await loadData(false);
      // Immediately refresh live reviews for the selected recording in player
      if (selectedRecording?.id) {
        getRecordingRatings(selectedRecording.id)
          .then(data => setRecordingReviews(data || []))
          .catch(() => { });
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to submit rating';
      toast.error(msg);
    } finally {
      setSubmittingRating(false);
    }
  };

  if (loading) {
    return (
      <div
        className="ot-dashboard-loading-container"
        style={{
          minHeight: '100vh',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--onetutor-background, #f8fafc)',
          padding: '40px 20px',
          boxSizing: 'border-box'
        }}
      >
        <div
          style={{
            maxWidth: '460px',
            width: '100%',
            background: '#ffffff',
            borderRadius: '24px',
            border: '1px solid #e2e8f0',
            boxShadow: '0 12px 36px rgba(90, 112, 211, 0.08)',
            padding: '44px 32px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            position: 'relative'
          }}
        >
          {/* Animated Logo / Icon with Pulse Ring */}
          <div style={{ position: 'relative', width: '84px', height: '84px', marginBottom: '24px' }}>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                border: '3px solid rgba(90, 112, 211, 0.15)',
                borderTopColor: '#5A70D3',
                animation: 'ot-spin 1s linear infinite'
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: '6px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, rgba(90, 112, 211, 0.12) 0%, rgba(90, 112, 211, 0.04) 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden'
              }}
            >
              <img
                src={oneTutorBrandImg}
                alt="OneTutor"
                style={{ width: '42px', height: '42px', objectFit: 'contain' }}
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'flex';
                }}
              />
              <i
                className="fa-solid fa-graduation-cap"
                style={{ fontSize: '1.8rem', color: '#5A70D3', display: 'none' }}
              />
            </div>
          </div>

          <h2
            style={{
              fontSize: '1.28rem',
              fontWeight: 800,
              color: '#0f172a',
              margin: '0 0 8px 0',
              letterSpacing: '-0.3px'
            }}
          >
            Loading Course Space...
          </h2>

          <p
            style={{
              fontSize: '0.88rem',
              color: '#64748b',
              margin: '0 0 24px 0',
              lineHeight: 1.55,
              maxWidth: '340px'
            }}
          >
            Preparing your live interactive classes, attendance records, and curriculum telemetry.
          </p>

          {/* Smooth Gradient Shimmer Progress Line */}
          <div
            style={{
              width: '100%',
              maxWidth: '260px',
              height: '5px',
              background: '#f1f5f9',
              borderRadius: '999px',
              overflow: 'hidden',
              position: 'relative'
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                width: '45%',
                background: 'linear-gradient(90deg, #5A70D3, #818cf8, #5A70D3)',
                borderRadius: '999px',
                animation: 'ot-shimmer 1.4s ease-in-out infinite'
              }}
            />
          </div>

          {/* Cloud sync hint if taking more than 3.5 seconds */}
          {loadingSlow && (
            <div
              style={{
                marginTop: '22px',
                padding: '8px 14px',
                background: 'rgba(90, 112, 211, 0.06)',
                borderRadius: '8px',
                fontSize: '0.78rem',
                color: '#5A70D3',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <i className="fa-solid fa-cloud-arrow-down fa-bounce" />
              <span>Connecting to live services... Almost ready!</span>
            </div>
          )}

          {/* Navigation fallback */}
          <div style={{ marginTop: '26px' }}>
            <Link
              to="/student/my-courses"
              style={{
                fontSize: '0.82rem',
                color: '#94a3b8',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontWeight: 600,
                transition: 'color 0.15s ease'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = '#5A70D3')}
              onMouseLeave={(e) => (e.currentTarget.style.color = '#94a3b8')}
            >
              <i className="fa-solid fa-arrow-left" style={{ fontSize: '0.75rem' }} />
              <span>Back to My Learning</span>
            </Link>
          </div>
        </div>

        <style>{`
          @keyframes ot-spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
          @keyframes ot-shimmer {
            0% { left: -50%; }
            50% { left: 50%; }
            100% { left: 110%; }
          }
        `}</style>
      </div>
    );
  }

  if (!loading && (!course || loadError)) {
    return (
      <div
        className="ot-dashboard-error-container"
        style={{
          minHeight: '100vh',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--onetutor-background, #f8fafc)',
          padding: '40px 20px',
          boxSizing: 'border-box'
        }}
      >
        <div
          style={{
            maxWidth: '460px',
            width: '100%',
            background: '#ffffff',
            borderRadius: '24px',
            border: '1px solid #e2e8f0',
            boxShadow: '0 12px 36px rgba(11, 31, 58, 0.08)',
            padding: '44px 32px',
            textAlign: 'center'
          }}
        >
          <div
            style={{
              width: '68px',
              height: '68px',
              borderRadius: '50%',
              background: 'rgba(239, 68, 68, 0.1)',
              color: '#ef4444',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.9rem',
              margin: '0 auto 20px auto'
            }}
          >
            <i className="fa-solid fa-triangle-exclamation" />
          </div>

          <h2 style={{ fontSize: '1.28rem', fontWeight: 800, color: '#0f172a', margin: '0 0 10px 0' }}>
            Course Space Unavailable
          </h2>

          <p style={{ color: '#64748b', fontSize: '0.9rem', marginBottom: '26px', lineHeight: 1.55 }}>
            {loadError || "We couldn't retrieve this course's dashboard. The course may be unpublished, deleted, or your session has expired."}
          </p>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => loadData(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '11px 22px',
                borderRadius: '10px',
                border: 'none',
                background: '#5A70D3',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(90, 112, 211, 0.25)'
              }}
            >
              <i className="fa-solid fa-rotate-right" />
              <span>Try Again</span>
            </button>
            <Link
              to="/student/my-courses"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '11px 22px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#334155',
                fontWeight: 700,
                fontSize: '0.88rem',
                textDecoration: 'none'
              }}
            >
              <i className="fa-solid fa-arrow-left" />
              <span>Back to My Learning</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const thumbUrl = resolveMediaUrl(course?.thumbnail || enrollment?.courseThumbnail || '');
  const batchLabel = enrollment?.batchName
    ? `${enrollment.batchName}${enrollment.batchCode ? ` • ${enrollment.batchCode}` : ''}`
    : 'Regular Batch';

  const isSessionLiveNow = liveActiveSessions.length > 0;

  // =========================================================================
  // VIEW MODE 0: DEDICATED FULL-SCREEN ASSESSMENT PORTAL
  // While a student is taking a quiz, hide the course sidebar/topbar entirely
  // so the exam-style AssessmentPlayer has the full viewport (no distractions,
  // no accidental navigation away from a timed test).
  // =========================================================================
  if (playingAssessment) {
    return (
      <div className="ot-assessment-fullscreen">
        <AssessmentPlayer
          contentId={playingAssessment.contentId}
          onClose={() => {
            setPlayingAssessment(null);
            fetchCourseAssessments();
          }}
          onLessonUnlocked={() => {
            fetchCourseAssessments();
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW MODE 1: DEDICATED VIDEO CLASSES STYLE RECORDING PLAYER
  // Matches LearningPage.jsx (.ot-learn-page, .ot-learn-container, .ot-learn-layout,
  // .ot-video-card, .ot-learn-action-bar, .ot-learn-tabs, .ot-course-content-sidebar)
  // =========================================================================
  if (selectedRecording) {
    const publishedReviews = recordingReviews.filter(r =>
      (!r.recordingId || String(r.recordingId) === String(selectedRecording.id)) &&
      (r.status || '').toLowerCase() === 'published'
    );
    const publishedReviewsWithComment = publishedReviews.filter(r => r.comment && r.comment.trim());
    const myReview = recordingReviews.find(r =>
      (!r.recordingId || String(r.recordingId) === String(selectedRecording.id)) &&
      user && (String(user.id) === String(r.studentId) || user.email === r.studentEmail)
    );
    const myPendingReview = myReview && (myReview.status || '').toLowerCase() !== 'published' ? myReview : null;

    // Public aggregate ratings strictly only count PUBLISHED reviews for this recording.
    const curTotalRatings = publishedReviews.length;
    const curAvgRating = publishedReviews.length > 0
      ? publishedReviews.reduce((sum, r) => sum + (r.rating || 0), 0) / publishedReviews.length
      : null;
    const curUserRating = myReview ? myReview.rating : (selectedRecording.userRating || null);

    // Overview & Resources for recording video matching course videos
    const recOverview = getRecordingOverview(
      selectedRecording.id,
      selectedRecording.description || selectedRecording.sessionDescription || '',
      selectedRecording.sessionId || selectedRecording.session?.id
    );
    const recCustomTitle = getRecordingCustomTitle(
      selectedRecording.id,
      selectedRecording.sessionTitle || 'Recording Replay',
      selectedRecording.sessionId || selectedRecording.session?.id
    );
    const recResources = getRecordingResources(
      selectedRecording.id,
      selectedRecording.subtitleUrl,
      selectedRecording.sessionId || selectedRecording.session?.id
    );

    // If current tab is resources but this recording has none, default to overview
    const effectiveVideoPlayerTab = (videoPlayerTab === 'resources' && recResources.length === 0)
      ? 'overview'
      : videoPlayerTab;

    return (
      <div className="ot-learn-page ot-dashboard-learn-page">
        <div className="ot-learn-container" style={{ paddingTop: '20px' }}>
          {/* 2-Column Responsive Grid Layout matching LearningPage */}
          <div className="ot-learn-layout">

            {/* ================================================================
                LEFT MAIN COLUMN: Video + Actions + Tabs + Tab Content
                ================================================================ */}
            <main className="ot-learn-main">
              {/* Video Viewport Card matching LearningPage style */}
              <RecordingVideoPlayer
                url={selectedRecording.url}
                title={recCustomTitle || selectedRecording.sessionTitle}
                courseName={course?.name || course?.title}
                subtitleUrl={selectedRecording.subtitleUrl}
                autoPlay={true}
                courseId={courseId}
                recordingData={selectedRecording}
                originUrl={`/student/courses/${courseId}/dashboard?tab=recordings&play=${selectedRecording.id || ''}`}
                onRestore={() => {
                  setSelectedRecording(selectedRecording);
                  setActiveTab('recordings');
                  setPlayingAssessment(null);
                }}
                onClose={handleClosePlayer}
                onPrev={hasPrevRecording ? playPrevRecording : undefined}
                onNext={hasNextRecording ? playNextRecording : undefined}
                onDurationDetected={(exactSecs) => {
                  if (exactSecs && exactSecs > 0) {
                    if (selectedRecording?.id) saveCachedVideoDuration(selectedRecording.id, exactSecs);
                    if (selectedRecording?.url) saveCachedVideoDuration(selectedRecording.url, exactSecs);
                    setVideoDurations(prev => ({
                      ...prev,
                      ...(selectedRecording?.id ? { [selectedRecording.id]: exactSecs } : {}),
                      ...(selectedRecording?.url ? { [selectedRecording.url]: exactSecs } : {}),
                      current: exactSecs
                    }));
                  }
                }}
              />

              {/* Action Bar below video */}
              <div className="ot-learn-action-bar">
                <div className="ot-learn-action-info">
                  <div className="ot-learn-action-top-row">
                    <span className="ot-lecture-section-pill">
                      <i className="fa-solid fa-layer-group" style={{ fontSize: '0.7rem', marginRight: '5px' }}></i>
                      {selectedRecording.batchName || batchLabel}
                    </span>
                    <span className="ot-now-playing-pill">
                      <i className="fa-solid fa-play" style={{ fontSize: '0.62rem', marginRight: '4px' }}></i>
                      Session Recording
                    </span>
                  </div>
                  <h2 className="ot-learn-lecture-title" title={recCustomTitle || selectedRecording.sessionTitle}>
                    {recCustomTitle || selectedRecording.sessionTitle}
                  </h2>
                  <div className="ot-learn-section-subtitle">
                    Session Recording {currentRecordingIndex + 1} of {allRecordings.length}
                    {selectedRecording.scheduledAt && (
                      <span style={{ marginLeft: '10px' }}>
                        • {new Date(selectedRecording.scheduledAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                      </span>
                    )}
                    {curTotalRatings > 0 && curAvgRating ? (
                      <span style={{ marginLeft: '10px', color: '#ca8a04', fontWeight: 700 }}>
                        • ★ {curAvgRating.toFixed(1)} ({curTotalRatings})
                      </span>
                    ) : (
                      <span style={{ marginLeft: '10px', color: '#94a3b8', fontWeight: 600 }}>
                        • ☆ Unrated
                      </span>
                    )}
                  </div>
                </div>

                <div className="ot-learn-action-controls">
                  {recResources.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (recResources.length === 1) {
                          toast.success(`Downloading "${recResources[0].name}"...`);
                          downloadResourceFile(recResources[0].url, recResources[0].name);
                        } else {
                          setVideoPlayerTab('resources');
                        }
                      }}
                      className="btn btn-secondary btn-sm"
                      style={{
                        background: 'rgba(90, 112, 211, 0.08)',
                        borderColor: 'rgba(90, 112, 211, 0.25)',
                        color: '#5A70D3',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 14px',
                        borderRadius: '8px',
                        cursor: 'pointer'
                      }}
                      title={recResources.length === 1 ? `Download ${recResources[0].name}` : `View and download all ${recResources.length} recording resources`}
                    >
                      <i className="fa-solid fa-download"></i>
                      <span>Resources ({recResources.length})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleOpenRatingModal(selectedRecording, selectedRecording.sessionTitle)}
                    className={`ot-completed-btn ${curUserRating ? 'is-completed' : 'is-incomplete'}`}
                    style={{
                      background: curUserRating ? 'rgba(234, 179, 8, 0.15)' : 'rgba(90, 112, 211, 0.1)',
                      borderColor: curUserRating ? 'rgba(234, 179, 8, 0.5)' : 'rgba(90, 112, 211, 0.3)',
                      color: curUserRating ? '#ca8a04' : '#5A70D3'
                    }}
                  >
                    <i className="fa-solid fa-star"></i>
                    <span>
                      {curUserRating
                        ? (myPendingReview ? `Rated ${curUserRating}★ (Pending)` : `Rated ${curUserRating}★`)
                        : 'Rate Recording'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Tabs Bar below Video */}
              <div className="ot-learn-tabs">
                <button
                  type="button"
                  className={`ot-learn-tab ${effectiveVideoPlayerTab === 'overview' ? 'active' : ''}`}
                  onClick={() => setVideoPlayerTab('overview')}
                >
                  <i className="fa-regular fa-file-lines"></i>
                  <span>Overview</span>
                </button>
                <button
                  type="button"
                  className={`ot-learn-tab ${effectiveVideoPlayerTab === 'notes' ? 'active' : ''}`}
                  onClick={() => setVideoPlayerTab('notes')}
                >
                  <i className="fa-regular fa-note-sticky"></i>
                  <span>Notes</span>
                </button>
                <button
                  type="button"
                  className={`ot-learn-tab ${effectiveVideoPlayerTab === 'community' ? 'active' : ''}`}
                  onClick={() => setVideoPlayerTab('community')}
                >
                  <i className="fa-solid fa-user-group"></i>
                  <span>Community</span>
                </button>
                {recResources.length > 0 && (
                  <button
                    type="button"
                    className={`ot-learn-tab ${effectiveVideoPlayerTab === 'resources' ? 'active' : ''}`}
                    onClick={() => setVideoPlayerTab('resources')}
                  >
                    <i className="fa-solid fa-download"></i>
                    <span>Resources</span>
                    <span className="ot-tab-badge">{recResources.length}</span>
                  </button>
                )}
              </div>

              {/* Tab Content Panel */}
              <div className="ot-learn-tab-content-wrap">
                {effectiveVideoPlayerTab === 'overview' && (
                  <div className="ot-curriculum-panel-card" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <div>
                      <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', margin: '0 0 6px 0' }}>
                        {recCustomTitle || selectedRecording.sessionTitle || 'Class Recording Replay'}
                      </h2>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '0.84rem', color: '#64748b', marginBottom: '14px' }}>
                        <span>Instructor: <strong style={{ color: '#0f172a' }}>OneTutor Academy</strong></span>
                        <span>Course: <strong style={{ color: '#0f172a' }}>{course?.name || course?.title || 'Interactive Live Track'}</strong></span>
                        <span>Batch: <strong style={{ color: '#5A70D3' }}>{selectedRecording.batchName || batchLabel}</strong></span>
                      </div>
                      <div style={{
                        color: '#334155',
                        fontSize: '0.94rem',
                        lineHeight: 1.7,
                        whiteSpace: 'pre-line',
                        background: '#f8fafc',
                        padding: '16px 20px',
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0'
                      }}>
                        {recOverview || cleanDescription(selectedRecording.description || selectedRecording.sessionDescription || '') || 'Join this recorded session replay to reinforce your concepts. This is an on-demand video recording of the live interactive classroom session conducted for this course.'}
                      </div>
                    </div>

                    <div className="ot-recording-overview-meta-grid">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <i className="fa-regular fa-calendar" style={{ color: '#5A70D3', fontSize: '1.1rem' }}></i>
                        <div>
                          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>Date Held</div>
                          <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                            {selectedRecording.scheduledAt ? new Date(selectedRecording.scheduledAt).toLocaleDateString() : 'Recorded Session'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <i className="fa-solid fa-users" style={{ color: '#5A70D3', fontSize: '1.1rem' }}></i>
                        <div>
                          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>Batch</div>
                          <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                            {selectedRecording.batchName || batchLabel}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <i className="fa-solid fa-download" style={{ color: '#5A70D3', fontSize: '1.1rem' }}></i>
                        <div>
                          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>Resources</div>
                          <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                            {recResources.length > 0 ? `${recResources.length} Downloadable File${recResources.length > 1 ? 's' : ''}` : 'None Attached'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <i className="fa-solid fa-closed-captioning" style={{ color: selectedRecording.subtitleUrl ? '#10b981' : '#94a3b8', fontSize: '1.1rem' }}></i>
                        <div>
                          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>Subtitles (CC)</div>
                          <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                            {selectedRecording.subtitleUrl ? 'English WebVTT' : 'Available on Player'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Rating Summary Card inside Overview */}
                    <div ref={ratingSectionRef} className={`ot-overview-rating-card ${curTotalRatings > 0 ? 'has-ratings' : 'no-ratings'}`}>
                      {curTotalRatings > 0 && curAvgRating ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                          <div style={{
                            minWidth: '56px',
                            height: '52px',
                            padding: '0 12px',
                            borderRadius: '12px',
                            background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.16) 0%, rgba(217, 119, 6, 0.08) 100%)',
                            border: '1px solid rgba(245, 158, 11, 0.32)',
                            color: '#b45309',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '1.75rem',
                            fontWeight: 900,
                            lineHeight: 1
                          }}>
                            {curAvgRating.toFixed(1)}
                          </div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '1rem', marginBottom: '4px' }}>
                              {renderStars(curAvgRating || 0, 5, hasReachedRatings)}
                              <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#b45309', marginLeft: '6px' }}>
                                {curAvgRating.toFixed(1)} / 5
                              </span>
                            </div>
                            <div style={{ fontSize: '0.8rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span>Based on {curTotalRatings} {curTotalRatings === 1 ? 'student rating' : 'student ratings'}</span>
                              {curUserRating && (
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  background: 'rgba(217, 119, 6, 0.12)',
                                  color: '#92400e',
                                  padding: '2px 8px',
                                  borderRadius: '6px',
                                  fontWeight: 700,
                                  fontSize: '0.74rem'
                                }}>
                                  <i className="fa-solid fa-circle-check" style={{ fontSize: '0.68rem', color: '#16a34a' }}></i>
                                  You rated: {curUserRating}★ {myPendingReview ? '(Awaiting approval)' : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                          <div style={{
                            width: '48px',
                            height: '48px',
                            borderRadius: '12px',
                            background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.12) 0%, rgba(217, 119, 6, 0.05) 100%)',
                            border: '1px solid rgba(245, 158, 11, 0.25)',
                            color: '#d97706',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '1.25rem',
                            flexShrink: 0
                          }}>
                            <i className="fa-solid fa-star"></i>
                          </div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '1rem', marginBottom: '4px' }}>
                              {renderStars(0, 5, hasReachedRatings)}
                              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#94a3b8', marginLeft: '6px' }}>
                                Unrated
                              </span>
                            </div>
                            <div style={{ fontSize: '0.8rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span>No student ratings yet &bull; Be the first to share your feedback!</span>
                              {curUserRating && (
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  background: 'rgba(217, 119, 6, 0.12)',
                                  color: '#92400e',
                                  padding: '2px 8px',
                                  borderRadius: '6px',
                                  fontWeight: 700,
                                  fontSize: '0.74rem'
                                }}>
                                  <i className="fa-solid fa-circle-check" style={{ fontSize: '0.68rem', color: '#16a34a' }}></i>
                                  You rated: {curUserRating}★ {myPendingReview ? '(Awaiting approval)' : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleOpenRatingModal(selectedRecording, selectedRecording.sessionTitle)}
                        className={`ot-rating-action-btn ${curUserRating ? 'btn-edit' : 'btn-rate'}`}
                        title={curUserRating ? "Edit your submitted rating and feedback" : "Rate this recording replay and write a review"}
                      >
                        <i className={curUserRating ? "fa-solid fa-pen-to-square" : "fa-solid fa-star"}></i>
                        <span>{curUserRating ? `Edit Rating (${curUserRating}★)` : 'Rate this Recording'}</span>
                      </button>
                    </div>

                    {/* Real Student Reviews & Feedback Testimonials Section */}
                    {(() => {
                      const publishedReviews = recordingReviews.filter(rev => {
                        const matchesRec = !rev.recordingId || String(rev.recordingId) === String(selectedRecording.id);
                        const st = (rev.status || '').toLowerCase();
                        return matchesRec && (st === 'published' || (!st && rev.rating));
                      });
                      const myPendingReview = recordingReviews.find(rev =>
                        (!rev.recordingId || String(rev.recordingId) === String(selectedRecording.id)) &&
                        user && (String(user.id) === String(rev.studentId) || user.email === rev.studentEmail) && (rev.status || '').toLowerCase() !== 'published'
                      );

                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '4px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                            <div>
                              <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <i className="fa-solid fa-comments" style={{ color: '#5A70D3' }}></i>
                                <span>Student Reviews & Feedback</span>
                              </h4>
                              <p style={{ margin: '3px 0 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                                Real ratings and testimonials shared by students for this class replay
                              </p>
                            </div>
                            <span style={{
                              fontSize: '0.76rem',
                              fontWeight: 700,
                              color: '#5A70D3',
                              background: 'rgba(90, 112, 211, 0.08)',
                              padding: '3px 10px',
                              borderRadius: '9999px'
                            }}>
                              {publishedReviews.length} {publishedReviews.length === 1 ? 'Review' : 'Reviews'}
                            </span>
                          </div>

                          {/* Notice for author if their review comment is still awaiting admin approval */}
                          {myPendingReview && (
                            <div style={{
                              padding: '12px 16px',
                              background: '#fffbeb',
                              border: '1px solid #fde68a',
                              borderRadius: '10px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '12px'
                            }}>
                              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'rgba(245, 158, 11, 0.15)', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                <i className="fa-solid fa-hourglass-half"></i>
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#92400e', marginBottom: '2px' }}>
                                  Your review comment is awaiting admin approval
                                </div>
                                <div style={{ fontSize: '0.8rem', color: '#b45309' }}>
                                  "{myPendingReview.comment}" &mdash; Your feedback is saved and will appear publicly once approved by an administrator.
                                </div>
                              </div>
                            </div>
                          )}

                          {loadingReviews ? (
                            <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '0.86rem' }}>
                              <i className="fa-solid fa-circle-notch fa-spin" style={{ marginRight: '6px' }}></i>
                              Loading student reviews…
                            </div>
                          ) : publishedReviews.length === 0 ? (
                            <div style={{
                              padding: '24px',
                              textAlign: 'center',
                              background: '#f8fafc',
                              borderRadius: '12px',
                              border: '1px dashed #cbd5e1'
                            }}>
                              <i className="fa-regular fa-comment-dots" style={{ fontSize: '1.8rem', color: '#94a3b8', marginBottom: '8px', display: 'block' }}></i>
                              <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                                No published student reviews yet
                              </div>
                              <div style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: '12px' }}>
                                Have you watched this recording? Be the first to share your rating and feedback!
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenRatingModal(selectedRecording, selectedRecording.sessionTitle)}
                                style={{
                                  padding: '7px 14px',
                                  borderRadius: '8px',
                                  background: '#5A70D3',
                                  color: '#ffffff',
                                  fontWeight: 700,
                                  fontSize: '0.82rem',
                                  border: 'none',
                                  cursor: 'pointer'
                                }}
                              >
                                <i className="fa-solid fa-star" style={{ marginRight: '5px' }}></i>
                                Write a Review
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                              {publishedReviews.map(rev => {
                                const isCurrentUser = user && (String(user.id) === String(rev.studentId) || user.email === rev.studentEmail);
                                return (
                                  <div
                                    key={rev.id}
                                    style={{
                                      padding: '14px 18px',
                                      background: isCurrentUser ? 'rgba(90, 112, 211, 0.04)' : '#ffffff',
                                      border: isCurrentUser ? '1px solid rgba(90, 112, 211, 0.3)' : '1px solid #e2e8f0',
                                      borderRadius: '12px',
                                      boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '8px'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <div style={{
                                          width: '32px',
                                          height: '32px',
                                          borderRadius: '50%',
                                          background: isCurrentUser ? '#5A70D3' : '#475569',
                                          color: '#ffffff',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          fontWeight: 800,
                                          fontSize: '0.82rem'
                                        }}>
                                          {(rev.studentName || 'S').charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                          <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <span>{rev.studentName || 'Student'}</span>
                                            {rev.isVerified && (
                                              <span style={{ fontSize: '0.68rem', fontWeight: 700, background: 'rgba(16, 185, 129, 0.12)', color: '#059669', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                <i className="fa-solid fa-circle-check" style={{ fontSize: '0.62rem' }}></i> Verified Student
                                              </span>
                                            )}
                                            {isCurrentUser && (
                                              <span style={{ fontSize: '0.68rem', fontWeight: 800, background: '#e0e7ff', color: '#4338ca', padding: '1px 6px', borderRadius: '4px' }}>
                                                You
                                              </span>
                                            )}
                                          </div>
                                          <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                                            {rev.createdAt ? new Date(rev.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''}
                                          </div>
                                        </div>
                                      </div>

                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <div style={{ display: 'flex', gap: '2px', fontSize: '0.82rem' }}>
                                          {renderStars(rev.rating || 5)}
                                        </div>
                                        <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#ca8a04' }}>
                                          {rev.rating}.0
                                        </span>
                                      </div>
                                    </div>

                                    {rev.comment ? (
                                      <p style={{ margin: '2px 0 0 42px', fontSize: '0.88rem', color: '#334155', lineHeight: 1.5 }}>
                                        "{rev.comment}"
                                      </p>
                                    ) : (
                                      <p style={{ margin: '2px 0 0 42px', fontSize: '0.82rem', color: '#64748b', fontStyle: 'italic', lineHeight: 1.5 }}>
                                        "Verified {rev.rating || 5}-star rating for this live class replay."
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {videoPlayerTab === 'notes' && (
                  <div className="ot-curriculum-panel-card">
                    <h3 className="ot-curriculum-panel-title" style={{ marginBottom: '8px' }}>
                      Session Notes & Personal Notebook
                    </h3>
                    <p className="ot-curriculum-panel-subtitle" style={{ marginBottom: '16px' }}>
                      Take quick notes while watching this recording class. Your notes are saved automatically in your browser.
                    </p>
                    <textarea
                      rows={6}
                      placeholder="Type your session notes, important timestamps, or key formulas here..."
                      defaultValue={localStorage.getItem(`onetutor_notes_${selectedRecording.id}`) || ''}
                      onChange={(e) => {
                        localStorage.setItem(`onetutor_notes_${selectedRecording.id}`, e.target.value);
                      }}
                      style={{
                        width: '100%',
                        padding: '14px',
                        borderRadius: '12px',
                        border: '1px solid #cbd5e1',
                        fontSize: '0.92rem',
                        lineHeight: 1.6,
                        outline: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                    <div style={{ marginTop: '10px', fontSize: '0.78rem', color: '#10b981', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <i className="fa-solid fa-circle-check"></i>
                      <span>Notes auto-save as you type.</span>
                    </div>
                  </div>
                )}

                {effectiveVideoPlayerTab === 'community' && (
                  <div className="ot-curriculum-panel-card" style={{ padding: 0, overflow: 'hidden', height: '520px', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ padding: '12px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <i className="fa-solid fa-comments" style={{ color: '#5A70D3' }}></i>
                        <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>
                          Course Discussion Channel
                        </span>
                      </div>
                      <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                        Live class chat with peers & instructors
                      </span>
                    </div>
                    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                      <ChatPanel
                        courseId={courseId}
                        courseName={course?.name || course?.title}
                        currentUser={user}
                        placeholder="Discuss this recorded class with peers…"
                      />
                    </div>
                  </div>
                )}

                {effectiveVideoPlayerTab === 'resources' && recResources.length > 0 && (
                  <div className="ot-curriculum-panel-card">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                      <div>
                        <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <i className="fa-solid fa-download" style={{ color: '#5A70D3' }}></i>
                          <span>Downloadable Class Resources & Materials</span>
                        </h3>
                        <p style={{ margin: '3px 0 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                          Recording slides, source code archives, PDF guides, and reference materials for this live session replay
                        </p>
                      </div>

                      {recResources.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            toast.success(`Starting download of all ${recResources.length} files…`);
                            recResources.forEach((res, i) => {
                              setTimeout(() => {
                                downloadResourceFile(res.url, res.name);
                              }, i * 350);
                            });
                          }}
                          style={{
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            color: '#5A70D3',
                            background: 'rgba(90, 112, 211, 0.08)',
                            border: '1px solid rgba(90, 112, 211, 0.25)',
                            borderRadius: '8px',
                            padding: '6px 14px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px'
                          }}
                        >
                          <i className="fa-solid fa-download"></i>
                          <span>Download All ({recResources.length})</span>
                        </button>
                      )}
                    </div>

                    {recResources.length === 0 && !selectedRecording.subtitleUrl ? (
                      <div style={{
                        padding: '36px 20px',
                        textAlign: 'center',
                        background: '#f8fafc',
                        borderRadius: '12px',
                        border: '1px dashed #cbd5e1'
                      }}>
                        <i className="fa-solid fa-folder-open" style={{ fontSize: '2rem', color: '#94a3b8', marginBottom: '10px', display: 'block' }}></i>
                        <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                          No Downloadable Resources Attached Yet
                        </div>
                        <div style={{ fontSize: '0.82rem', color: '#64748b', maxWidth: '420px', margin: '0 auto' }}>
                          The instructor has not uploaded supplementary PDFs, slide decks, or code repositories for this recorded class.
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {recResources.map((res) => {
                          const visual = getResourceVisual(res.type);
                          return (
                            <div
                              key={res.id}
                              className="ud-player-resource-card"
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '14px 18px',
                                background: '#f8fafc',
                                borderRadius: '12px',
                                border: '1px solid #e2e8f0',
                                gap: '12px',
                                transition: 'all 0.2s ease'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                <div style={{
                                  width: '38px',
                                  height: '38px',
                                  borderRadius: '10px',
                                  background: visual.bg,
                                  color: visual.color,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '1.05rem',
                                  flexShrink: 0
                                }}>
                                  <i className={visual.icon}></i>
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {res.name}
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px', fontSize: '0.74rem', color: '#64748b' }}>
                                    <span style={{
                                      background: visual.bg,
                                      color: visual.color,
                                      fontWeight: 700,
                                      padding: '1px 6px',
                                      borderRadius: '4px',
                                      fontSize: '0.68rem'
                                    }}>
                                      {visual.label}
                                    </span>
                                    {res.size && <span>• {res.size}</span>}
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  toast.success(`Downloading "${res.name}"...`);
                                  downloadResourceFile(res.url, res.name);
                                }}
                                className="ud-player-resource-dl"
                                style={{
                                  background: '#5A70D3',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: '8px',
                                  padding: '7px 16px',
                                  fontSize: '0.84rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  flexShrink: 0,
                                  boxShadow: '0 2px 6px rgba(90, 112, 211, 0.25)'
                                }}
                              >
                                <i className="fa-solid fa-download"></i>
                                <span>Download</span>
                              </button>
                            </div>
                          );
                        })}

                        {/* Optional WebVTT Subtitle Track Download if available */}
                        {selectedRecording.subtitleUrl && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '14px 18px',
                              background: 'rgba(16, 185, 129, 0.04)',
                              borderRadius: '12px',
                              border: '1px solid rgba(16, 185, 129, 0.25)',
                              gap: '12px'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <div style={{
                                width: '38px',
                                height: '38px',
                                borderRadius: '10px',
                                background: 'rgba(16, 185, 129, 0.15)',
                                color: '#10b981',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '1.05rem',
                                flexShrink: 0
                              }}>
                                <i className="fa-solid fa-closed-captioning"></i>
                              </div>
                              <div>
                                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>
                                  English Subtitles (WebVTT Stream)
                                </div>
                                <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                                  Synchronized closed-caption track for this class replay
                                </div>
                              </div>
                            </div>

                            <a
                              href={resolveMediaUrl(selectedRecording.subtitleUrl)}
                              target="_blank"
                              rel="noreferrer"
                              download
                              style={{
                                padding: '7px 16px',
                                borderRadius: '8px',
                                background: '#ffffff',
                                border: '1px solid #cbd5e1',
                                color: '#10b981',
                                fontWeight: 700,
                                fontSize: '0.84rem',
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                flexShrink: 0
                              }}
                            >
                              <i className="fa-solid fa-download"></i>
                              <span>Download VTT</span>
                            </a>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </main>

            {/* ================================================================
                RIGHT COLUMN: Floating "Course content" Card
                Matching LearningPage.jsx (.ot-course-content-sidebar)
                ================================================================ */}
            <aside className="ot-course-content-sidebar">
              <div className="ot-sidebar-header">
                <h3 className="ot-sidebar-title">Session Recordings</h3>
                <span className="ot-sidebar-meta">
                  {recordingSessions.length} {recordingSessions.length === 1 ? 'session' : 'sessions'} • {allRecordings.length} {allRecordings.length === 1 ? 'recording' : 'recordings'}
                </span>
              </div>

              {/* Sections Stack */}
              <div className="ot-sidebar-sections-stack">
                {recordingSessions.map((session, sIdx) => {
                  const isExpanded = expandedSections[session.id] !== false;
                  const isCurrentSession = (session.recordings || []).some(r => String(r.id) === String(selectedRecording?.id));
                  const sessionRecs = session.recordings || [];

                  return (
                    <div key={session.id} className={`ot-sidebar-section-card ${isCurrentSession ? 'is-active-section' : ''}`}>
                      <button
                        type="button"
                        className="ot-sidebar-section-btn"
                        onClick={() => setExpandedSections(prev => ({ ...prev, [session.id]: !isExpanded }))}
                      >
                        <div className="ot-sidebar-section-btn-left">
                          <div className={`ot-section-num-circle ${isCurrentSession ? 'active' : ''}`}>
                            {sIdx + 1}
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="ot-sidebar-sec-title">{session.title}</div>
                            <div className="ot-sidebar-sec-subtitle">
                              {sessionRecs.length} {sessionRecs.length === 1 ? 'recording' : 'recordings'}
                              {session.scheduledAt ? ` • ${new Date(session.scheduledAt).toLocaleDateString()}` : ''}
                            </div>
                          </div>
                        </div>
                        <i className={`fa-solid fa-chevron-${isExpanded ? 'up' : 'down'} ot-sidebar-chevron ${isCurrentSession ? 'active' : ''}`}></i>
                      </button>

                      {isExpanded && (
                        <div className="ot-sidebar-lectures-list">
                          {sessionRecs.map((rec, rIdx) => {
                            const isCurrent = String(rec.id) === String(selectedRecording?.id);
                            const isRated = Boolean(rec.userRating);

                            return (
                              <div
                                key={rec.id || rIdx}
                                className={`ot-sidebar-lecture-item ${isCurrent ? 'active' : ''}`}
                                onClick={() => {
                                  if (rec.id) {
                                    setSearchParams(p => {
                                      const next = new URLSearchParams(p);
                                      next.set('tab', 'recordings');
                                      next.set('play', rec.id);
                                      return next;
                                    }, { replace: true });
                                  }
                                  setSelectedRecording({
                                    ...rec,
                                    sessionId: session.id,
                                    url: rec.url || rec.recordingUrl,
                                    sessionTitle: session.title,
                                    courseName: course?.name || course?.title,
                                    description: session.description,
                                    subtitleUrl: rec.subtitleUrl || null,
                                    scheduledAt: session.scheduledAt,
                                    batchName: session.batchName
                                  });
                                }}
                              >
                                <div className="ot-sidebar-lecture-left">
                                  <div className={`ot-sidebar-check-box ${isCurrent || isRated ? 'checked' : ''}`}>
                                    {(isCurrent || isRated) && <i className="fa-solid fa-check"></i>}
                                  </div>
                                  <div className="ot-sidebar-lecture-info">
                                    <div className="ot-sidebar-lecture-name">
                                      {session.title}{sessionRecs.length > 1 ? ` - Part ${rIdx + 1}` : ''}
                                    </div>
                                    <div className="ot-sidebar-lecture-meta">
                                      <i className="fa-solid fa-play" style={{ fontSize: '9px', color: isCurrent ? '#5A70D3' : '#94a3b8' }}></i>
                                      <span>RECORDING</span>
                                      {(() => {
                                        const dur = getAccurateDuration(rec);
                                        if (!dur) return null;
                                        return (
                                          <>
                                            <span style={{ margin: '0 4px', color: '#cbd5e1' }}>•</span>
                                            <span className="ot-sidebar-lecture-duration">
                                              {formatVideoDuration(dur)}
                                            </span>
                                          </>
                                        );
                                      })()}
                                      {isCurrent ? (
                                        curTotalRatings > 0 && curAvgRating && (
                                          <>
                                            <span style={{ margin: '0 4px', color: '#cbd5e1' }}>•</span>
                                            <span style={{ color: '#ca8a04', fontWeight: 700 }}>
                                              ★ {curAvgRating.toFixed(1)}
                                            </span>
                                          </>
                                        )
                                      ) : (
                                        (() => {
                                          const stats = getRecordingRatingStats(rec.id, rec.averageRating ? Number(rec.averageRating) : null, rec.totalRatings || 0);
                                          return stats.totalRatings > 0 && stats.averageRating ? (
                                            <>
                                              <span style={{ margin: '0 4px', color: '#cbd5e1' }}>•</span>
                                              <span style={{ color: '#ca8a04', fontWeight: 700 }}>
                                                ★ {stats.averageRating.toFixed(1)}
                                              </span>
                                            </>
                                          ) : null;
                                        })()
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className="ot-sidebar-more-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenRatingModal(rec, session.title);
                                  }}
                                  title="Rate recording"
                                >
                                  <i className="fa-solid fa-ellipsis-vertical"></i>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>

          </div>
        </div>

        {/* Rating Modal also rendered here so it pops up cleanly when watching video */}
        {ratingModalRecording && (
          <div
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(15, 23, 42, 0.7)',
              backdropFilter: 'blur(4px)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px'
            }}
            onClick={() => setRatingModalRecording(null)}
          >
            <div
              style={{
                background: '#ffffff',
                borderRadius: '20px',
                maxWidth: '480px',
                width: '100%',
                padding: '28px',
                boxShadow: '0 25px 60px rgba(15, 23, 42, 0.25)',
                border: '1px solid #cbd5e1'
              }}
              onClick={e => e.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ width: '38px', height: '38px', borderRadius: '50%', background: 'rgba(234, 179, 8, 0.15)', color: '#ca8a04', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem' }}>
                    <i className="fa-solid fa-star"></i>
                  </span>
                  <div>
                    <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                      Rate Recording Class
                    </h3>
                    <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                      {ratingModalRecording.sessionTitle}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setRatingModalRecording(null)}
                  style={{ background: '#f1f5f9', border: 'none', width: '32px', height: '32px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              <form onSubmit={handleSubmitRating}>
                <div style={{ textAlign: 'center', margin: '20px 0 16px 0' }}>
                  <div style={{ fontSize: '0.86rem', color: '#475569', fontWeight: 600, marginBottom: '8px' }}>
                    How would you rate this recorded class session?
                  </div>
                  <div style={{ display: 'inline-flex', gap: '8px', fontSize: '2rem' }}>
                    {[1, 2, 3, 4, 5].map(star => {
                      const isFilled = star <= (hoverRating || modalRating);
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setModalRating(star)}
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', outline: 'none', transition: 'transform 0.12s ease' }}
                        >
                          <i className={`fa-${isFilled ? 'solid' : 'regular'} fa-star`} style={{ color: isFilled ? '#eab308' : '#cbd5e1' }} />
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ fontWeight: 800, color: '#ca8a04', marginTop: '6px', fontSize: '0.92rem' }}>
                    {modalRating === 5 ? '⭐⭐⭐⭐⭐ Exceptional (5 / 5)' :
                      modalRating === 4 ? '⭐⭐⭐⭐ Very Good (4 / 5)' :
                        modalRating === 3 ? '⭐⭐⭐ Good (3 / 5)' :
                          modalRating === 2 ? '⭐⭐ Fair (2 / 5)' : '⭐ Needs Improvement (1 / 5)'}
                  </div>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                    Feedback / Notes for the Instructor (Optional):
                  </label>
                  <textarea
                    value={modalComment}
                    onChange={e => setModalComment(e.target.value)}
                    placeholder="Share what you found helpful in this session, or topics you would like revisited..."
                    rows={3}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.88rem',
                      outline: 'none',
                      resize: 'vertical',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => setRatingModalRecording(null)}
                    style={{
                      padding: '9px 18px',
                      borderRadius: '8px',
                      background: '#f1f5f9',
                      border: 'none',
                      fontWeight: 700,
                      fontSize: '0.88rem',
                      color: '#475569',
                      cursor: 'pointer'
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={submittingRating}
                    style={{
                      padding: '9px 24px',
                      borderRadius: '8px',
                      background: '#5A70D3',
                      border: 'none',
                      fontWeight: 800,
                      fontSize: '0.88rem',
                      color: '#ffffff',
                      cursor: submittingRating ? 'not-allowed' : 'pointer',
                      boxShadow: '0 2px 8px rgba(90, 112, 211, 0.3)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    {submittingRating ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i>
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-check"></i>
                        <span>Submit Rating</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }


  // =========================================================================
  // VIEW MODE 2: MAIN COURSE WORKSPACE (Dedicated Course Sidebar Layout)
  // Left Sidebar: Brand, Course Identity, Course Spaces, Connect, Shortcuts,
  //               Resume Button & Student Profile.
  // Right Main:   Topbar with Breadcrumb, Telemetry Tag, Resume Action, and
  //               Tab Workspace Content.
  // =========================================================================
  return (
    <div
      className={`ot-course-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${(activeTab === 'community' || activeTab === 'doubts') ? 'community-tab-fullbleed community-tab-active' : ''}`}
      style={(activeTab === 'community' || activeTab === 'doubts') ? { height: '100vh', maxHeight: '100vh', overflow: 'hidden' } : {}}
    >
      {/* Mobile Backdrop Overlay */}
      {mobileSidebarOpen && (
        <div
          className="ot-course-backdrop"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Modern Dedicated Course Workspace Sidebar */}
      <aside
        className={`ot-course-sidebar ${sidebarCollapsed ? 'collapsed' : ''} ${mobileSidebarOpen ? 'mobile-open' : ''}`}
      >

        {/* 1. Sidebar Header: Brand + Title + Collapse/Close Toggle */}
        <div className="ot-course-sidebar-header" style={{ position: 'relative' }}>
          <Link
            to="/"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              textDecoration: 'none',
              justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
              width: sidebarCollapsed ? '100%' : 'auto'
            }}
            title="OneTutor Home"
          >
            {sidebarCollapsed ? (
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'rgba(90, 112, 211, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#5A70D3',
                fontSize: '1.2rem',
                flexShrink: 0,
                boxShadow: '0 1px 3px rgba(90, 112, 211, 0.15)'
              }}>
                <i className="fa-solid fa-graduation-cap"></i>
              </div>
            ) : (
              <>
                <span className="ot-brand-logo-wrap">
                  <img src={oneTutorBrandImg} alt="OneTutor" className="ot-brand-logo-img" style={{ height: '30px' }} />
                </span>
                <span style={{
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  background: 'rgba(90, 112, 211, 0.12)',
                  color: '#5A70D3',
                  padding: '3px 8px',
                  borderRadius: '9999px',
                  letterSpacing: '0.5px'
                }}>
                  COURSE SPACE
                </span>
              </>
            )}
          </Link>

          {/* Desktop Floating Border Collapse/Expand Button */}
          <button
            type="button"
            className="ot-course-sidebar-collapse-btn desktop-only"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <i className={`fa-solid fa-chevron-${sidebarCollapsed ? 'right' : 'left'}`}></i>
          </button>

          {/* Mobile Close Button */}
          <button
            type="button"
            className="ot-course-sidebar-close-btn mobile-only"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close menu"
            style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              width: '28px',
              height: '28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#64748b'
            }}
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* 2. Sidebar Body */}
        <div className="ot-course-sidebar-body">

          {/* Active Course Title & Plan Badge */}
          {!sidebarCollapsed && (
            <div style={{
              padding: '6px 8px 14px 8px',
              borderBottom: '1px solid #f1f5f9',
              marginBottom: '4px'
            }}>
              <div
                style={{
                  fontSize: '0.98rem',
                  fontWeight: 800,
                  color: '#0f172a',
                  lineHeight: 1.35,
                  wordBreak: 'break-word'
                }}
                title={course?.name || course?.title}
              >
                {course?.name || course?.title || 'Enrolled Course'}
              </div>
              {enrolledPlan && (
                <div style={{
                  marginTop: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  letterSpacing: '0.3px',
                  background: enrolledPlan.bgColor || 'rgba(90, 112, 211, 0.1)',
                  color: enrolledPlan.color || '#5A70D3',
                  border: `1px solid ${enrolledPlan.borderColor || 'rgba(90, 112, 211, 0.2)'}`
                }}>
                  <i className={enrolledPlan.icon} style={{ fontSize: '0.68rem' }}></i>
                  <span>{enrolledPlan.shortName || enrolledPlan.name}</span>
                </div>
              )}
            </div>
          )}

          {/* Nav Section 1: Shortcuts & Global Links (My Learning & Home Page) */}
          <div className="ot-course-nav-section">
            <div className="ot-course-section-label">Navigation</div>

            {/* My Learning Space */}
            <Link
              to="/student/my-courses"
              className="ot-course-nav-link"
              title="Return to My Learning Space"
              onClick={() => setMobileSidebarOpen(false)}
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-arrow-left"></i></span>
              <span className="ot-course-nav-text">My Learning</span>
            </Link>

            {/* Home / Index Page */}
            <Link
              to="/"
              className="ot-course-nav-link"
              title="Go to OneTutor Home"
              onClick={() => setMobileSidebarOpen(false)}
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-house"></i></span>
              <span className="ot-course-nav-text">Home Page</span>
            </Link>
          </div>

          {/* Nav Section 2: Course Dashboard Spaces */}
          <div className="ot-course-nav-section">
            <div className="ot-course-section-label">Course Spaces</div>

            {/* Dashboard Link */}
            <button
              type="button"
              className={`ot-course-nav-link ${activeTab === 'dashboard' ? 'active' : ''}`}
              onClick={() => { setActiveTab('dashboard'); setMobileSidebarOpen(false); }}
              title="Course Learning Dashboard"
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-chart-pie"></i></span>
              <span className="ot-course-nav-text">Dashboard</span>
            </button>

            {/* Attendance Link */}
            <button
              type="button"
              className={`ot-course-nav-link ${activeTab === 'attendance' ? 'active' : ''}`}
              onClick={() => { setActiveTab('attendance'); setMobileSidebarOpen(false); }}
              title="Attendance Records"
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-calendar-check"></i></span>
              <span className="ot-course-nav-text">Attendance</span>
              {attendance && (
                <span className={`ot-course-badge ${activeTab === 'attendance' ? 'active' : ''}`}>
                  {attendancePercentage}%
                </span>
              )}
            </button>

            {/* Live Classes Link */}
            <button
              type="button"
              className={`ot-course-nav-link ${activeTab === 'live' ? 'active' : ''}`}
              onClick={() => { setActiveTab('live'); setMobileSidebarOpen(false); }}
              title={!enrolledPlan?.allowsLive ? "Live Classes (Upgrade required)" : "Live Online Classroom"}
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-tower-broadcast"></i></span>
              <span className="ot-course-nav-text">Live Classes</span>
              {!enrolledPlan?.allowsLive ? (
                <span style={{ marginLeft: 'auto', fontSize: '0.72rem', color: '#94a3b8' }}>
                  <i className="fa-solid fa-lock"></i>
                </span>
              ) : isSessionLiveNow ? (
                <span className="ot-course-badge live-pulse">LIVE</span>
              ) : upcomingLiveCount > 0 ? (
                <span className={`ot-course-badge ${activeTab === 'live' ? 'active' : ''}`}>
                  {upcomingLiveCount}
                </span>
              ) : null}
            </button>

            {/* Recordings Link */}
            <button
              type="button"
              className={`ot-course-nav-link ${activeTab === 'recordings' || selectedRecording ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('recordings');
                setSelectedRecording(null);
                setMobileSidebarOpen(false);
              }}
              title={!enrolledPlan?.allowsRecordings ? "Recordings (Upgrade required)" : "Recorded Sessions"}
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-video"></i></span>
              <span className="ot-course-nav-text">Recordings</span>
              {!enrolledPlan?.allowsRecordings ? (
                <span style={{ marginLeft: 'auto', fontSize: '0.72rem', color: '#94a3b8' }}>
                  <i className="fa-solid fa-lock"></i>
                </span>
              ) : recordingSessions.length > 0 ? (
                <span className={`ot-course-badge ${activeTab === 'recordings' || selectedRecording ? 'active' : ''}`}>
                  {recordingSessions.length}
                </span>
              ) : null}
            </button>

            {/* Assessments Link (Permanent Course Spaces Nav Item) */}
            <button
              type="button"
              className={`ot-course-nav-link ${activeTab === 'assessments' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('assessments');
                setMobileSidebarOpen(false);
                fetchCourseAssessments();
              }}
              title="Course Assessments & Tests"
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-file-pen"></i></span>
              <span className="ot-course-nav-text">Assessments</span>
              {courseAssessments.length > 0 && (
                <span className={`ot-course-badge ${activeTab === 'assessments' ? 'active' : ''}`}>
                  {courseAssessments.length}
                </span>
              )}
            </button>

          </div>

          {/* Nav Section 2: Collaboration & Learning */}
          <div className="ot-course-nav-section">
            <div className="ot-course-section-label">Connect & Study</div>

            {/* Course Community Chat Tab */}
            <button
              type="button"
              className={`ot-course-nav-link ${activeTab === 'community' ? 'active' : ''}`}
              onClick={() => { setActiveTab('community'); setMobileSidebarOpen(false); }}
              title="Course Community Group Chat"
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-comments"></i></span>
              <span className="ot-course-nav-text">Community Chat</span>
            </button>

            {/* Doubt Clearance (Dedicated 1-on-1 Private Desk) */}
            <button
              type="button"
              className={`ot-course-nav-link ${activeTab === 'doubts' ? 'active' : ''}`}
              onClick={() => { setActiveTab('doubts'); setMobileSidebarOpen(false); }}
              title="Doubt Clearance • Private 1-on-1 with Instructors"
            >
              <span className="ot-course-nav-icon"><i className="fa-solid fa-circle-question"></i></span>
              <span className="ot-course-nav-text">Doubt Clearance</span>
              {unreadDoubtCount > 0 ? (
                <span className="ot-course-badge live-pulse" style={{ background: '#ef4444', color: '#ffffff', fontWeight: 800 }}>
                  {unreadDoubtCount > 99 ? '99+' : unreadDoubtCount}
                </span>
              ) : (
                <span className="ot-course-badge" style={{ background: '#ede9fe', color: '#6d28d9', fontWeight: 800 }}>1-on-1</span>
              )}
            </button>
          </div>

        </div>
      </aside>

      {/* Right Main Area */}
      <div
        className="ot-course-main-wrap"
        style={{
          marginLeft: sidebarCollapsed ? '78px' : '270px',
          width: sidebarCollapsed ? 'calc(100% - 78px)' : 'calc(100% - 270px)',
          minHeight: '100vh',
          height: (activeTab === 'community' || activeTab === 'doubts') ? '100vh' : 'auto',
          maxHeight: (activeTab === 'community' || activeTab === 'doubts') ? '100vh' : 'none',
          overflow: (activeTab === 'community' || activeTab === 'doubts') ? 'hidden' : 'visible',
          display: 'flex',
          flexDirection: 'column'
        }}
      >

        {/* Sticky Topbar Navigation Bar (Desktop and Mobile) */}
        <header className="ot-course-topbar">
          <div className="ot-course-topbar-left">
            <button
              type="button"
              className="ot-course-mobile-menu-btn"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open Course Navigation Menu"
              title="Open menu"
            >
              <i className="fa-solid fa-bars"></i>
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: '1.2rem',
                  fontWeight: 800,
                  color: '#0f172a',
                  letterSpacing: '-0.015em',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {playingAssessment ? (playingAssessment.title || playingAssessment.lessonTitle || 'Assessment Test') : (
                  activeTab === 'dashboard' ? 'Course Learning Dashboard' :
                  activeTab === 'recordings' ? 'Recordings & Video Replays' :
                  activeTab === 'live' ? 'Live Classes' :
                  activeTab === 'attendance' ? 'Attendance Records' :
                  activeTab === 'community' ? 'Community Chat' :
                  activeTab === 'doubts' ? 'Doubt Clearance' :
                  activeTab === 'assessments' ? 'Assessments & Tests' : 'Course Dashboard'
                )}
              </h1>
              {course?.title && (
                <span
                  className="desktop-only"
                  style={{
                    fontSize: '0.82rem',
                    color: '#64748b',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginLeft: '4px'
                  }}
                >
                  <span style={{ color: '#cbd5e1' }}>•</span>
                  <span style={{ maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {course.title}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* Account Profile at Right Side Corner */}
          <div className="ot-course-topbar-right" ref={profileMenuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setShowProfileMenu(prev => !prev)}
              aria-label="Account Profile Menu"
              title={user ? `${user.name || 'Account'} - Profile` : 'Account Profile'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '4px 12px 4px 5px',
                borderRadius: '9999px',
                border: '1px solid #e2e8f0',
                background: showProfileMenu ? '#f1f5f9' : '#ffffff',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={e => {
                e.currentTarget.style.borderColor = '#cbd5e1';
                e.currentTarget.style.background = '#f8fafc';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.borderColor = '#e2e8f0';
                e.currentTarget.style.background = showProfileMenu ? '#f1f5f9' : '#ffffff';
              }}
            >
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  background: '#5A70D3',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  flexShrink: 0
                }}
              >
                {user?.profileImage && !avatarImgError ? (
                  <img
                    src={user.profileImage}
                    alt={user.name || 'User'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarImgError(true)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : user ? (
                  userInitials
                ) : (
                  <i className="fa-solid fa-user" style={{ fontSize: '0.85rem' }}></i>
                )}
              </div>

              {user && (
                <span
                  className="desktop-only"
                  style={{
                    fontSize: '0.86rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    maxWidth: '130px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {user.name || 'Student'}
                </span>
              )}

              <i
                className="fa-solid fa-chevron-down"
                style={{
                  fontSize: '0.68rem',
                  color: '#64748b',
                  transition: 'transform 0.2s ease',
                  transform: showProfileMenu ? 'rotate(180deg)' : 'rotate(0deg)'
                }}
              ></i>
            </button>

            {/* Account Profile Dropdown */}
            {showProfileMenu && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: '230px',
                  background: '#ffffff',
                  borderRadius: '14px',
                  boxShadow: '0 10px 30px rgba(15, 23, 42, 0.16)',
                  border: '1px solid #e2e8f0',
                  padding: '8px 0',
                  zIndex: 2600,
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                {user ? (
                  <>
                    <div style={{ padding: '10px 16px 12px 16px', borderBottom: '1px solid #f1f5f9' }}>
                      <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {user.name || 'Student'}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {user.email}
                      </div>
                      <div style={{ marginTop: '6px' }}>
                        <span style={{ fontSize: '0.66rem', fontWeight: 800, background: 'rgba(90, 112, 211, 0.12)', color: '#5A70D3', padding: '2px 8px', borderRadius: '9999px', textTransform: 'uppercase' }}>
                          {user.role || 'STUDENT'}
                        </span>
                      </div>
                    </div>

                    <Link
                      to="/student/profile"
                      onClick={() => setShowProfileMenu(false)}
                      style={{
                        padding: '10px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        color: '#334155',
                        textDecoration: 'none',
                        fontSize: '0.86rem',
                        fontWeight: 600
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <i className="fa-solid fa-user-circle" style={{ color: '#5A70D3', width: '16px' }}></i>
                      <span>Account Profile</span>
                    </Link>

                    <Link
                      to="/student/my-courses"
                      onClick={() => setShowProfileMenu(false)}
                      style={{
                        padding: '10px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        color: '#334155',
                        textDecoration: 'none',
                        fontSize: '0.86rem',
                        fontWeight: 600
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <i className="fa-solid fa-graduation-cap" style={{ color: '#5A70D3', width: '16px' }}></i>
                      <span>My Learning</span>
                    </Link>

                    <div style={{ borderTop: '1px solid #f1f5f9', margin: '4px 0' }}></div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        logout();
                        navigate('/');
                      }}
                      style={{
                        padding: '10px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        color: '#ef4444',
                        background: 'none',
                        border: 'none',
                        width: '100%',
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontSize: '0.86rem',
                        fontWeight: 600
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#fef2f2'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <i className="fa-solid fa-arrow-right-from-bracket" style={{ color: '#ef4444', width: '16px' }}></i>
                      <span>Sign Out</span>
                    </button>
                  </>
                ) : (
                  <Link
                    to="/login"
                    onClick={() => setShowProfileMenu(false)}
                    style={{
                      padding: '10px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      color: '#5A70D3',
                      textDecoration: 'none',
                      fontSize: '0.86rem',
                      fontWeight: 700
                    }}
                  >
                    <i className="fa-solid fa-right-to-bracket"></i>
                    <span>Log In</span>
                  </Link>
                )}
              </div>
            )}
          </div>
        </header>

        <main
          className={`ot-course-content-main ${(activeTab === 'community' || activeTab === 'doubts') ? 'community-tab-fullbleed community-tab-active' : ''}`}
          style={{
            flex: 1,
            maxWidth: (activeTab === 'community' || activeTab === 'doubts') ? '100%' : '1360px',
            width: '100%',
            margin: (activeTab === 'community' || activeTab === 'doubts') ? '0' : '0 auto',
            padding: (activeTab === 'community' || activeTab === 'doubts') ? '0' : '24px 20px 60px 20px',
            height: (activeTab === 'community' || activeTab === 'doubts') ? 'calc(100vh - 64px)' : 'auto',
            maxHeight: (activeTab === 'community' || activeTab === 'doubts') ? 'calc(100vh - 64px)' : 'none',
            minHeight: (activeTab === 'community' || activeTab === 'doubts') ? 0 : 'auto',
            overflow: (activeTab === 'community' || activeTab === 'doubts') ? 'hidden' : 'visible',
            boxSizing: 'border-box',
            display: (activeTab === 'community' || activeTab === 'doubts') ? 'flex' : 'block',
            flexDirection: 'column'
          }}
        >

          {/* ===================================================================
            TAB 1: DASHBOARD (Comprehensive Learning & Attendance Telemetry)
            Shows: Upcoming live class count, Days Present, Days Absent, Total Live Sessions,
            Course Progress, Attendance Standing, Attendance Breakdown Bar, Curriculum & Attendance Log.
            Scoped strictly to this separate course only!
            =================================================================== */}
          {activeTab === 'dashboard' && showLiveAttendanceDashboard && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>

              {/* Dashboard Sub-Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <i className="fa-solid fa-chart-pie" style={{ color: '#5A70D3' }}></i>
                    <span>Course Learning Dashboard</span>
                  </h2>
                  <div style={{ fontSize: '0.86rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span>Live session telemetry, attendance records, and class replays</span>
                  </div>
                </div>
              </div>

              {/* 6 High-Utility POS KPI Telemetry Cards:
                1. Upcoming Live Classes Count
                2. Days Present
                3. Days Absent
                4. Total Live Class Sessions Count
                5. Course Progress %
                6. Attendance Standing % */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>

                {/* Metric 1: Upcoming Live Classes Count */}
                <div
                  onClick={() => setActiveTab('live')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '14px',
                    padding: '18px 20px',
                    border: isSessionLiveNow ? '2px solid #ef4444' : '1px solid #cbd5e1',
                    boxShadow: isSessionLiveNow ? '0 4px 18px rgba(239, 68, 68, 0.15)' : '0 2px 8px rgba(15, 23, 42, 0.03)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-2px)'}
                  onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Upcoming Live
                    </span>
                    <span style={{ width: '30px', height: '30px', borderRadius: '8px', background: isSessionLiveNow ? '#fee2e2' : 'rgba(239, 68, 68, 0.1)', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fa-solid fa-tower-broadcast" style={{ fontSize: '0.84rem' }}></i>
                    </span>
                  </div>
                  <div style={{ fontSize: '1.9rem', fontWeight: 900, color: isSessionLiveNow ? '#ef4444' : '#0f172a', lineHeight: 1.1, marginBottom: '4px' }}>
                    {isSessionLiveNow ? 'LIVE' : upcomingLiveCount}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{isSessionLiveNow ? 'Class in session' : 'Classes scheduled'}</span>
                    <span style={{ color: '#ef4444', fontWeight: 700 }}>Join →</span>
                  </div>
                </div>

                {/* Metric 2: Days Present */}
                <div
                  onClick={() => setActiveTab('attendance')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '14px',
                    padding: '18px 20px',
                    border: '1px solid #cbd5e1',
                    boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.borderColor = '#10b981'; }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Days Present
                    </span>
                    <span style={{ width: '30px', height: '30px', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fa-solid fa-user-check" style={{ fontSize: '0.84rem' }}></i>
                    </span>
                  </div>
                  <div style={{ fontSize: '1.9rem', fontWeight: 900, color: '#10b981', lineHeight: 1.1, marginBottom: '4px' }}>
                    {daysPresent}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Verified attendance</span>
                    <span style={{ color: '#10b981', fontWeight: 700 }}>Present</span>
                  </div>
                </div>

                {/* Metric 3: Days Absent */}
                <div
                  onClick={() => setActiveTab('attendance')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '14px',
                    padding: '18px 20px',
                    border: '1px solid #cbd5e1',
                    boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.borderColor = '#ef4444'; }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Days Absent
                    </span>
                    <span style={{ width: '30px', height: '30px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fa-solid fa-user-xmark" style={{ fontSize: '0.84rem' }}></i>
                    </span>
                  </div>
                  <div style={{ fontSize: '1.9rem', fontWeight: 900, color: daysAbsent > 0 ? '#ef4444' : '#64748b', lineHeight: 1.1, marginBottom: '4px' }}>
                    {daysAbsent}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{daysAbsent === 0 ? 'No absences' : 'Absent'}</span>
                    <span style={{ color: '#ef4444', fontWeight: 700 }}>{daysAbsent > 0 ? 'Absent' : 'Clean'}</span>
                  </div>
                </div>

                {/* Metric 4: Total Live Class Sessions Count */}
                <div
                  onClick={() => setActiveTab('live')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '14px',
                    padding: '18px 20px',
                    border: '1px solid #cbd5e1',
                    boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.borderColor = '#5A70D3'; }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Total Live Sessions
                    </span>
                    <span style={{ width: '30px', height: '30px', borderRadius: '8px', background: 'rgba(90, 112, 211, 0.1)', color: '#5A70D3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fa-solid fa-layer-group" style={{ fontSize: '0.84rem' }}></i>
                    </span>
                  </div>
                  <div style={{ fontSize: '1.9rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.1, marginBottom: '4px' }}>
                    {totalLiveClassSessions}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{totalHeldSessions} held • {upcomingLiveCount} upcoming</span>
                    <span style={{ color: '#5A70D3', fontWeight: 700 }}>Total</span>
                  </div>
                </div>

                {/* Metric 5: Attendance Standing % */}
                <div
                  onClick={() => setActiveTab('attendance')}
                  style={{
                    background: '#ffffff',
                    borderRadius: '14px',
                    padding: '18px 20px',
                    border: '1px solid #cbd5e1',
                    boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.borderColor = '#10b981'; }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Attendance Rate
                    </span>
                    <span style={{ width: '30px', height: '30px', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fa-solid fa-award" style={{ fontSize: '0.84rem' }}></i>
                    </span>
                  </div>
                  <div style={{ fontSize: '1.9rem', fontWeight: 900, color: attendancePercentage >= 75 ? '#10b981' : '#ef4444', lineHeight: 1.1, marginBottom: '4px' }}>
                    {attendancePercentage}%
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{attendancePercentage >= 75 ? '🟢 Eligible' : '⚠️ Warning'}</span>
                    <span style={{ color: '#10b981', fontWeight: 700 }}>Min 75%</span>
                  </div>
                </div>
              </div>

              {/* Course Live Session Attendance Log & Video Replays Workspace */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <style>{`
                  .ot-attendance-top-split {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 18px;
                    align-items: stretch;
                  }
                  @media (max-width: 960px) {
                    .ot-attendance-top-split {
                      grid-template-columns: 1fr;
                    }
                  }
                  @media (max-width: 640px) {
                    .ot-course-attendance-card {
                      padding: 14px 14px !important;
                      border-radius: 12px !important;
                    }
                    .ot-att-card-header {
                      margin-bottom: 12px !important;
                    }
                  }
                  @media (max-width: 440px) {
                    .ot-course-attendance-card {
                      padding: 12px 10px !important;
                    }
                    .ot-att-item-row {
                      padding: 8px 10px !important;
                      gap: 8px !important;
                    }
                    .ot-att-item-left {
                      gap: 8px !important;
                    }
                    .ot-att-item-right {
                      gap: 6px !important;
                    }
                  }
                `}</style>

                <div className="ot-attendance-top-split">
                  {/* Course Live Session Attendance Log (Strictly for THIS COURSE) */}
                  <div className="ot-course-attendance-card" style={{ background: '#ffffff', borderRadius: '16px', padding: '20px 22px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.03)', display: 'flex', flexDirection: 'column' }}>
                    <div className="ot-att-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', gap: '10px' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <h3 style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0f172a', margin: '0 0 2px 0', display: 'flex', alignItems: 'center', gap: '8px', lineHeight: 1.25 }}>
                          <i className="fa-solid fa-calendar-check" style={{ color: '#10b981', flexShrink: 0 }}></i>
                          <span>Live Class Attendance Records</span>
                        </h3>
                        <span style={{ fontSize: '0.76rem', color: '#64748b', display: 'block', lineHeight: 1.3 }}>
                          Attendance telemetry for this separate course only
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('attendance')}
                        style={{ background: 'none', border: 'none', color: '#5A70D3', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, padding: '2px 0' }}
                      >
                        Full Details →
                      </button>
                    </div>

                    {(!attendance?.sessions || attendance.sessions.length === 0) ? (
                      <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b', fontSize: '0.86rem' }}>
                        <i className="fa-regular fa-calendar" style={{ fontSize: '2rem', color: '#cbd5e1', marginBottom: '8px', display: 'block' }}></i>
                        No live class sessions held yet for this course.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {attendance.sessions.slice(0, 5).map((s, idx) => {
                          const isPresent = s.attendanceStatus === 'PRESENT';
                          const isUpcoming = s.attendanceStatus === 'UPCOMING';
                          const formattedDate = s.scheduledAt ? (
                            (() => {
                              const d = new Date(s.scheduledAt);
                              return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} • ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
                            })()
                          ) : '—';

                          return (
                            <div key={s.sessionId || idx} className="ot-att-item-row" style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '10px 14px',
                              borderRadius: '10px',
                              background: '#f8fafc',
                              border: '1px solid #edf2f7',
                              gap: '10px'
                            }}>
                              <div className="ot-att-item-left" style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                                <span style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '50%',
                                  background: isPresent ? 'rgba(16, 185, 129, 0.12)' : (isUpcoming ? '#e0f2fe' : '#fee2e2'),
                                  color: isPresent ? '#10b981' : (isUpcoming ? '#0284c7' : '#ef4444'),
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '0.8rem',
                                  flexShrink: 0
                                }}>
                                  <i className={`fa-solid ${isPresent ? 'fa-check' : (isUpcoming ? 'fa-clock' : 'fa-xmark')}`}></i>
                                </span>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div style={{
                                    fontSize: '0.86rem',
                                    fontWeight: 800,
                                    color: '#0f172a',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    lineHeight: 1.3
                                  }} title={s.sessionTitle}>
                                    {s.sessionTitle}
                                  </div>
                                  <div style={{
                                    fontSize: '0.74rem',
                                    color: '#64748b',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    marginTop: '1px'
                                  }}>
                                    {formattedDate}
                                  </div>
                                </div>
                              </div>

                              <div className="ot-att-item-right" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                <span style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  padding: '3px 8px',
                                  borderRadius: '9999px',
                                  background: isPresent ? 'rgba(16, 185, 129, 0.12)' : (isUpcoming ? '#e0f2fe' : '#fee2e2'),
                                  color: isPresent ? '#10b981' : (isUpcoming ? '#0284c7' : '#ef4444'),
                                  whiteSpace: 'nowrap'
                                }}>
                                  {isPresent ? 'Present' : (isUpcoming ? 'Upcoming' : 'Absent')}
                                </span>
                                {isUpcoming ? (
                                  <Link
                                    to={`/student/live-classroom/${s.sessionId}`}
                                    onClick={() => recordStudentAttendance(s.sessionId, user, { courseId: course?.id, sessionTitle: s.sessionTitle })}
                                    style={{ fontSize: '0.78rem', color: '#5A70D3', fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap' }}
                                  >
                                    Join →
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      // Watch in video classes style
                                      const matchingRec = allRecordings.find(r => String(r.sessionId) === String(s.sessionId)) || {
                                        id: null,
                                        sessionId: s.sessionId,
                                        sessionTitle: s.sessionTitle,
                                        courseName: course?.name || course?.title,
                                        description: s.description,
                                        url: s.meetingUrl || '',
                                        subtitleUrl: null
                                      };
                                      if (matchingRec.id) {
                                        setSearchParams(p => {
                                          const next = new URLSearchParams(p);
                                          next.set('tab', 'recordings');
                                          next.set('play', matchingRec.id);
                                          return next;
                                        }, { replace: true });
                                      }
                                      setSelectedRecording(matchingRec);
                                    }}
                                    style={{ background: 'none', border: 'none', fontSize: '0.78rem', color: '#5A70D3', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', padding: '2px 0' }}
                                  >
                                    Replay →
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Top 5 Performers Card (Cohort Leaderboard) */}
                  <div className="ot-course-attendance-card" style={{ background: '#ffffff', borderRadius: '16px', padding: '20px 22px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.03)', display: 'flex', flexDirection: 'column' }}>
                    <div className="ot-att-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', gap: '10px' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <h3 style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0f172a', margin: '0 0 2px 0', display: 'flex', alignItems: 'center', gap: '8px', lineHeight: 1.25 }}>
                          <i className="fa-solid fa-trophy" style={{ color: '#f59e0b', flexShrink: 0 }}></i>
                          <span>Top Performers</span>
                        </h3>
                        <span style={{ fontSize: '0.76rem', color: '#64748b', display: 'block', lineHeight: 1.3 }}>
                          Top 5 students ranked by attendance &amp; assessment marks
                        </span>
                      </div>
                      <span style={{
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        padding: '3px 9px',
                        borderRadius: '9999px',
                        background: 'rgba(90, 112, 211, 0.1)',
                        color: '#5A70D3',
                        whiteSpace: 'nowrap',
                        flexShrink: 0
                      }}>
                        Top 5
                      </span>
                    </div>

                    {topPerformers.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b', fontSize: '0.86rem' }}>
                        <i className="fa-solid fa-award" style={{ fontSize: '2rem', color: '#cbd5e1', marginBottom: '8px', display: 'block' }}></i>
                        Leaderboard will appear once sessions or assessments are recorded.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {topPerformers.slice(0, 5).map((st, idx) => {
                          const rankNum = st.rank || idx + 1;
                          const rankColors = {
                            1: { bg: 'rgba(245, 158, 11, 0.14)', color: '#d97706' },
                            2: { bg: 'rgba(100, 116, 139, 0.14)', color: '#475569' },
                            3: { bg: 'rgba(180, 83, 9, 0.12)', color: '#b45309' },
                          };
                          const rc = rankColors[rankNum] || { bg: 'rgba(90, 112, 211, 0.1)', color: '#5A70D3' };
                          const hasMarks = Number(st.assessmentTotalMarks || 0) > 0;
                          const hasAtt = Number(st.totalHeldSessions || 0) > 0;

                          return (
                            <div key={st.studentId || idx} className="ot-att-item-row" style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '10px 14px',
                              borderRadius: '10px',
                              background: st.isCurrentUser ? 'rgba(90, 112, 211, 0.06)' : '#f8fafc',
                              border: st.isCurrentUser ? '1px solid rgba(90, 112, 211, 0.28)' : '1px solid #edf2f7',
                              gap: '10px'
                            }}>
                              <div className="ot-att-item-left" style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                                <span style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '50%',
                                  background: rc.bg,
                                  color: rc.color,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '0.76rem',
                                  fontWeight: 800,
                                  flexShrink: 0
                                }}>
                                  #{rankNum}
                                </span>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div style={{
                                    fontSize: '0.86rem',
                                    fontWeight: 800,
                                    color: '#0f172a',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    minWidth: 0
                                  }}>
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {st.studentName}
                                    </span>
                                    {st.isCurrentUser && (
                                      <span style={{
                                        fontSize: '0.66rem',
                                        fontWeight: 800,
                                        padding: '1px 6px',
                                        borderRadius: '9999px',
                                        background: '#5A70D3',
                                        color: '#ffffff',
                                        flexShrink: 0
                                      }}>
                                        You
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '1px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {hasAtt ? `${st.attendedSessions}/${st.totalHeldSessions} sessions` : 'Enrolled student'}
                                    {hasMarks ? ` • ${st.assessmentObtainedMarks}/${st.assessmentTotalMarks} marks` : ''}
                                  </div>
                                </div>
                              </div>

                              <div className="ot-att-item-right" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                {hasAtt && (
                                  <span style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 800,
                                    padding: '3px 8px',
                                    borderRadius: '9999px',
                                    background: Number(st.attendancePercent) >= 75 ? 'rgba(16, 185, 129, 0.12)' : 'rgba(90, 112, 211, 0.1)',
                                    color: Number(st.attendancePercent) >= 75 ? '#059669' : '#5A70D3',
                                    whiteSpace: 'nowrap'
                                  }}>
                                    {Math.round(st.attendancePercent)}% Att
                                  </span>
                                )}
                                {hasMarks && (
                                  <span style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 800,
                                    padding: '3px 8px',
                                    borderRadius: '9999px',
                                    background: 'rgba(245, 158, 11, 0.12)',
                                    color: '#b45309',
                                    whiteSpace: 'nowrap'
                                  }}>
                                    {Math.round(st.assessmentScorePercent)}% Score
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                  {/* Recorded Replays Teaser */}
                  <div className="ot-course-attendance-card" style={{ background: '#ffffff', borderRadius: '16px', padding: '20px 22px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.03)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '0.94rem', color: '#0f172a' }}>
                        <i className="fa-solid fa-video" style={{ color: '#5A70D3' }}></i>
                        <span>Live Session Recordings</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('recordings')}
                        style={{ background: 'none', border: 'none', color: '#5A70D3', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        Watch &amp; Rate ({recordingSessions.length}) →
                      </button>
                    </div>
                    <p style={{ fontSize: '0.82rem', color: '#64748b', margin: 0 }}>
                      Stream full replays of live classes for this course in the session recordings player.
                    </p>
                  </div>

              </div>

            </div>
          )}

          {/* ===================================================================
            TAB 1b: DASHBOARD (VIDEO COURSE) — progress tracking + Resume Learning
            =================================================================== */}
          {activeTab === 'dashboard' && !showLiveAttendanceDashboard && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>

              <div>
                <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <i className="fa-solid fa-chart-line" style={{ color: '#059669' }}></i>
                  <span>Your Learning Progress</span>
                </h2>
                <div style={{ fontSize: '0.86rem', color: '#64748b' }}>
                  Self-paced video lectures — pick up right where you left off.
                </div>
              </div>

              {/* Resume Learning Hero Card */}
              <div
                style={{
                  background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
                  borderRadius: '18px',
                  padding: '28px',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '20px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flex: '1 1 320px' }}>
                  {/* Progress ring */}
                  <div
                    style={{
                      width: '84px',
                      height: '84px',
                      borderRadius: '50%',
                      flexShrink: 0,
                      background: `conic-gradient(#10b981 ${progressPercent * 3.6}deg, rgba(255,255,255,0.12) 0deg)`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <div
                      style={{
                        width: '66px',
                        height: '66px',
                        borderRadius: '50%',
                        background: '#0f172a',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexDirection: 'column'
                      }}
                    >
                      <span style={{ fontSize: '1.15rem', fontWeight: 900 }}>{progressPercent}%</span>
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#94a3b8', marginBottom: '4px' }}>
                      {progressPercent >= 100 ? 'Course completed' : nextSectionTitle ? `Up next · ${nextSectionTitle}` : 'Up next'}
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>
                      {progressPercent >= 100 ? 'You\'ve finished every lesson 🎉' : (nextLesson?.title || 'Start your first lesson')}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: '#cbd5e1', marginTop: '4px' }}>
                      {completedLessons} of {totalLessons} lessons completed
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleOpenLectureClassroom}
                  style={{
                    padding: '14px 26px',
                    borderRadius: '12px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #10b981, #059669)',
                    color: '#ffffff',
                    fontWeight: 800,
                    fontSize: '0.96rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    boxShadow: '0 8px 20px rgba(16, 185, 129, 0.35)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <i className="fa-solid fa-circle-play"></i>
                  <span>{progressPercent >= 100 ? 'Watch Again' : completedLessons > 0 ? 'Resume Learning' : 'Start Learning'}</span>
                </button>
              </div>

              {/* Progress bar */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', fontWeight: 700, color: '#0f172a', marginBottom: '10px' }}>
                  <span>Overall course progress</span>
                  <span>{progressPercent}%</span>
                </div>
                <div style={{ height: '10px', width: '100%', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${progressPercent}%`, background: 'linear-gradient(90deg, #10b981, #059669)', transition: 'width 0.3s ease' }} />
                </div>
              </div>

              {/* Syllabus Checklist */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px' }}>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', marginBottom: '14px' }}>
                  Course Sections
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {(course?.sections || []).map((sec) => {
                    const secTotal = sec.contents?.length || 0;
                    const secDone = (sec.contents || []).filter(c => progress?.completedContentIds?.includes(c.id)).length;
                    const secPct = secTotal > 0 ? Math.round((secDone / secTotal) * 100) : 0;
                    return (
                      <div
                        key={sec.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '12px 14px',
                          borderRadius: '10px',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '50%',
                              background: secPct >= 100 ? '#10b981' : '#e2e8f0',
                              color: secPct >= 100 ? '#ffffff' : '#64748b',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '0.74rem',
                              flexShrink: 0
                            }}
                          >
                            {secPct >= 100 ? <i className="fa-solid fa-check"></i> : `${secPct}%`}
                          </span>
                          <span style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>{sec.title}</span>
                        </div>
                        <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>{secDone}/{secTotal} lessons</span>
                      </div>
                    );
                  })}
                  {(!course?.sections || course.sections.length === 0) && (
                    <div style={{ fontSize: '0.84rem', color: '#94a3b8', textAlign: 'center', padding: '12px' }}>
                      No sections published yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================
            TAB 2: ATTENDANCE (Comprehensive History & Verification)
            =================================================================== */}
          {activeTab === 'attendance' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
              {/* Top Metric Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
                <div style={{ background: '#ffffff', borderRadius: '14px', padding: '20px', border: '1px solid #cbd5e1', boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)' }}>
                  <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>Overall Attendance</div>
                  <div style={{ fontSize: '2.2rem', fontWeight: 900, color: attendancePercentage >= 75 ? '#10b981' : '#ef4444' }}>
                    {attendancePercentage}%
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
                    {attendancePercentage >= 75 ? '🟢 Meets eligibility criteria' : '⚠️ Below 75% target'}
                  </div>
                </div>

                <div style={{ background: '#ffffff', borderRadius: '14px', padding: '20px', border: '1px solid #cbd5e1', boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)' }}>
                  <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>Classes Held</div>
                  <div style={{ fontSize: '2.2rem', fontWeight: 900, color: '#0f172a' }}>
                    {totalHeldSessions}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
                    Total scheduled live sessions held
                  </div>
                </div>

                <div style={{ background: '#ffffff', borderRadius: '14px', padding: '20px', border: '1px solid #cbd5e1', boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)' }}>
                  <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>Days Present</div>
                  <div style={{ fontSize: '2.2rem', fontWeight: 900, color: '#10b981' }}>
                    {daysPresent}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#10b981', marginTop: '4px' }}>
                    Verified presence recorded
                  </div>
                </div>

                <div style={{ background: '#ffffff', borderRadius: '14px', padding: '20px', border: '1px solid #cbd5e1', boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)' }}>
                  <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>Days Absent</div>
                  <div style={{ fontSize: '2.2rem', fontWeight: 900, color: daysAbsent > 0 ? '#ef4444' : '#64748b' }}>
                    {daysAbsent}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
                    Replays available in Recordings
                  </div>
                </div>
              </div>

              {/* Attendance History Table */}
              <div style={{ background: '#ffffff', borderRadius: '16px', padding: '24px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.03)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f172a', margin: '0 0 4px 0' }}>
                      Live Session Attendance Records
                    </h3>
                    <p style={{ fontSize: '0.86rem', color: '#64748b', margin: 0 }}>
                      Attendance is automatically recorded whenever you enter a live session classroom for this course.
                    </p>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', fontWeight: 700 }}>
                    <span style={{ color: '#10b981', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <i className="fa-solid fa-circle-check"></i> Present
                    </span>
                    <span style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '12px' }}>
                      <i className="fa-solid fa-circle-xmark"></i> Absent
                    </span>
                  </div>
                </div>

                {(!attendance?.sessions || attendance.sessions.length === 0) ? (
                  <div style={{ textAlign: 'center', padding: '48px 16px', color: '#64748b' }}>
                    <i className="fa-regular fa-calendar-check" style={{ fontSize: '2.5rem', color: '#cbd5e1', marginBottom: '12px', display: 'block' }}></i>
                    <h4 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', color: '#0f172a', fontWeight: 800 }}>No live class records yet</h4>
                    <p style={{ margin: 0, fontSize: '0.88rem' }}>Live class sessions for this batch will appear here once held.</p>
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
                      <thead>
                        <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#475569', fontSize: '0.8rem', textTransform: 'uppercase' }}>
                          <th style={{ padding: '12px 14px' }}>Session Topic</th>
                          <th style={{ padding: '12px 14px' }}>Date &amp; Time</th>
                          <th style={{ padding: '12px 14px' }}>Status</th>
                          <th style={{ padding: '12px 14px' }}>Attended At</th>
                          <th style={{ padding: '12px 14px', textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attendance.sessions.map((s, idx) => {
                          const isPresent = s.attendanceStatus === 'PRESENT';
                          const isUpcoming = s.attendanceStatus === 'UPCOMING';
                          return (
                            <tr key={s.sessionId || idx} style={{ borderBottom: '1px solid #f1f5f9', transition: 'background 0.15s ease' }}>
                              <td style={{ padding: '14px', fontWeight: 700, color: '#0f172a' }}>
                                {s.sessionTitle}
                              </td>
                              <td style={{ padding: '14px', color: '#64748b' }}>
                                {s.scheduledAt ? new Date(s.scheduledAt).toLocaleString() : '—'}
                              </td>
                              <td style={{ padding: '14px' }}>
                                {isPresent ? (
                                  <span style={{
                                    background: 'rgba(16, 185, 129, 0.12)',
                                    color: '#10b981',
                                    padding: '4px 10px',
                                    borderRadius: '9999px',
                                    fontWeight: 800,
                                    fontSize: '0.76rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                  }}>
                                    <i className="fa-solid fa-circle-check"></i> Present
                                  </span>
                                ) : isUpcoming ? (
                                  <span style={{
                                    background: '#e0f2fe',
                                    color: '#0284c7',
                                    padding: '4px 10px',
                                    borderRadius: '9999px',
                                    fontWeight: 700,
                                    fontSize: '0.76rem'
                                  }}>
                                    Scheduled
                                  </span>
                                ) : (
                                  <span style={{
                                    background: '#fee2e2',
                                    color: '#ef4444',
                                    padding: '4px 10px',
                                    borderRadius: '9999px',
                                    fontWeight: 800,
                                    fontSize: '0.76rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                  }}>
                                    <i className="fa-solid fa-circle-xmark"></i> Absent
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '14px', color: '#64748b' }}>
                                {s.attendedAt ? new Date(s.attendedAt).toLocaleTimeString() : '—'}
                              </td>
                              <td style={{ padding: '14px', textAlign: 'right' }}>
                                {isUpcoming ? (
                                  <Link
                                    to={`/student/live-classroom/${s.sessionId}`}
                                    onClick={() => recordStudentAttendance(s.sessionId, user, { courseId: course?.id, sessionTitle: s.sessionTitle })}
                                    style={{ color: '#5A70D3', fontWeight: 700, textDecoration: 'none' }}
                                  >
                                    Join Class
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      // Open in video classes style
                                      const matchingRec = allRecordings.find(r => String(r.sessionId) === String(s.sessionId)) || {
                                        id: null,
                                        sessionId: s.sessionId,
                                        sessionTitle: s.sessionTitle,
                                        courseName: course?.name || course?.title,
                                        description: s.description,
                                        url: s.meetingUrl || '',
                                        subtitleUrl: null
                                      };
                                      if (matchingRec.id) {
                                        setSearchParams(p => {
                                          const next = new URLSearchParams(p);
                                          next.set('tab', 'recordings');
                                          next.set('play', matchingRec.id);
                                          return next;
                                        }, { replace: true });
                                      }
                                      setSelectedRecording(matchingRec);
                                    }}
                                    style={{ background: 'none', border: 'none', color: '#5A70D3', fontWeight: 700, cursor: 'pointer' }}
                                  >
                                    Watch Recording →
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================================================================
            TAB 3: LIVE CLASSES
            =================================================================== */}
          {activeTab === 'live' && (
            !enrolledPlan?.allowsLive ? (
              <div style={{
                background: '#ffffff',
                borderRadius: '20px',
                padding: '48px 32px',
                textAlign: 'center',
                border: '1px solid #e2e8f0',
                boxShadow: '0 4px 20px rgba(15, 23, 42, 0.04)',
                maxWidth: '680px',
                margin: '20px auto'
              }}>
                <div style={{
                  width: '68px',
                  height: '68px',
                  borderRadius: '50%',
                  background: 'rgba(239, 68, 68, 0.1)',
                  color: '#ef4444',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.8rem',
                  margin: '0 auto 20px auto'
                }}>
                  <i className="fa-solid fa-tower-broadcast"></i>
                </div>
                <span style={{
                  display: 'inline-block',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  background: '#fee2e2',
                  color: '#b91c1c',
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  marginBottom: '10px'
                }}>
                  Plan Restriction · {enrolledPlan?.name || 'Recordings Only'}
                </span>
                <h2 style={{ fontSize: '1.4rem', fontWeight: 900, color: '#0f172a', margin: '0 0 10px 0' }}>
                  Live Interactive Classes are Locked
                </h2>
                <p style={{ fontSize: '0.92rem', color: '#64748b', lineHeight: 1.6, margin: '0 0 24px 0' }}>
                  Your current enrollment is on the <strong>{enrolledPlan?.name || 'Recording Videos Only'}</strong> plan. To join scheduled live classes, interact with your tutor in real-time, and get live attendance credit, upgrade to a plan that includes live classroom sessions.
                </p>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      const target = PLAN_DEFINITIONS.find(p => p.id === PLAN_TYPES.FULL_ACCESS);
                      setUpgradeTargetPlan(target);
                      setShowUpgradeModal(true);
                    }}
                    className="btn btn-primary"
                    style={{
                      background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
                      padding: '12px 24px',
                      fontWeight: 800,
                      borderRadius: '12px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}
                  >
                    <i className="fa-solid fa-crown"></i>
                    <span>Upgrade to Live + Recordings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('recordings')}
                    className="btn btn-secondary"
                    style={{ padding: '12px 20px', borderRadius: '12px' }}
                  >
                    <i className="fa-solid fa-video" style={{ marginRight: '6px' }}></i>
                    <span>Watch Recordings</span>
                  </button>
                </div>
              </div>
            ) : (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <i className="fa-solid fa-tower-broadcast" style={{ color: '#ef4444' }}></i>
                    <span>Live &amp; Upcoming Classes</span>
                  </h2>
                  <p style={{ fontSize: '0.88rem', color: '#64748b', margin: 0 }}>
                    Interactive live sessions scheduled for your batch. Enter classroom to participate with the tutor.
                  </p>
                </div>
              </div>

              {upcomingSessions.length === 0 ? (
                <div style={{ background: '#ffffff', borderRadius: '16px', padding: '48px 24px', border: '1px dashed #cbd5e1', textAlign: 'center', color: '#64748b' }}>
                  <i className="fa-solid fa-calendar-xmark" style={{ fontSize: '2.5rem', color: '#cbd5e1', marginBottom: '12px', display: 'block' }}></i>
                  <h3 style={{ margin: '0 0 6px 0', fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>No live classes currently scheduled</h3>
                  <p style={{ margin: 0, fontSize: '0.9rem' }}>Check back soon! Tutors post live classroom sessions before each scheduled module.</p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
                  {upcomingSessions.map(s => {
                    const eff = getLiveEffectiveStatus(s);
                    const isLive = eff === 'live';
                    return (
                      <div
                        key={s.id}
                        style={{
                          background: '#ffffff',
                          borderRadius: '16px',
                          padding: '24px',
                          border: isLive ? '2px solid #ef4444' : '1px solid #cbd5e1',
                          boxShadow: isLive ? '0 8px 30px rgba(239, 68, 68, 0.15)' : '0 4px 16px rgba(15, 23, 42, 0.03)',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between'
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                            {isLive ? (
                              <span style={{ background: '#fee2e2', color: '#ef4444', padding: '4px 12px', borderRadius: '9999px', fontSize: '0.78rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                <i className="fa-solid fa-bolt"></i> LIVE NOW
                              </span>
                            ) : (
                              <span style={{ background: '#E8EBFA', color: '#5A70D3', padding: '4px 12px', borderRadius: '9999px', fontSize: '0.78rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                <i className="fa-regular fa-clock"></i> Upcoming Class
                              </span>
                            )}

                            {s.batchName && (
                              <span style={{ fontSize: '0.76rem', color: '#0284c7', background: '#e0f2fe', padding: '3px 8px', borderRadius: '9999px', fontWeight: 700 }}>
                                {s.batchName}
                              </span>
                            )}
                          </div>

                          <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', marginBottom: '8px', lineHeight: 1.3 }}>
                            {s.title}
                          </h3>

                          {cleanDescription(s.description) && (
                            <p style={{ fontSize: '0.88rem', color: '#64748b', lineHeight: 1.45, marginBottom: '16px' }}>
                              {cleanDescription(s.description)}
                            </p>
                          )}

                          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '12px 14px', marginBottom: '20px', fontSize: '0.84rem', color: '#334155' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <i className="fa-regular fa-calendar" style={{ color: '#5A70D3' }}></i>
                              <span><strong>Scheduled:</strong> {new Date(s.scheduledAt).toLocaleString()}</span>
                            </div>
                            {s.endTime && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                                <i className="fa-regular fa-clock" style={{ color: '#5A70D3' }}></i>
                                <span><strong>Ends:</strong> {new Date(s.endTime).toLocaleTimeString()}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <Link
                          to={`/student/live-classroom/${s.id}`}
                          onClick={() => recordStudentAttendance(s.id, user, { courseId: s.courseId || course?.id, batchId: s.batchId, sessionTitle: s.title })}
                          style={{
                            width: '100%',
                            height: '44px',
                            borderRadius: '10px',
                            background: isLive ? '#ef4444' : '#5A70D3',
                            color: '#ffffff',
                            fontWeight: 800,
                            fontSize: '0.92rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '8px',
                            textDecoration: 'none',
                            boxShadow: isLive ? '0 4px 14px rgba(239, 68, 68, 0.4)' : '0 4px 14px rgba(90, 112, 211, 0.25)',
                            transition: 'all 0.18s ease'
                          }}
                        >
                          <i className={`fa-solid ${isLive ? 'fa-bolt' : 'fa-video'}`}></i>
                          <span>{isLive ? 'Join Live Classroom Now' : 'Enter Live Classroom'}</span>
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )
        )}

          {/* ===================================================================
            TAB 4: RECORDINGS (MINIMAL & PROFESSIONAL SCALABLE RECORDED CLASSES)
            =================================================================== */}
          {activeTab === 'recordings' && (
            !enrolledPlan?.allowsRecordings ? (
              <div style={{
                background: '#ffffff',
                borderRadius: '20px',
                padding: '48px 32px',
                textAlign: 'center',
                border: '1px solid #e2e8f0',
                boxShadow: '0 4px 20px rgba(15, 23, 42, 0.04)',
                maxWidth: '680px',
                margin: '20px auto'
              }}>
                <div style={{
                  width: '68px',
                  height: '68px',
                  borderRadius: '50%',
                  background: 'rgba(90, 112, 211, 0.1)',
                  color: '#5A70D3',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.8rem',
                  margin: '0 auto 20px auto'
                }}>
                  <i className="fa-solid fa-film"></i>
                </div>
                <span style={{
                  display: 'inline-block',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  background: '#e0f2fe',
                  color: '#0369a1',
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  marginBottom: '10px'
                }}>
                  Plan Restriction · {enrolledPlan?.name || 'Live Sessions Only'}
                </span>
                <h2 style={{ fontSize: '1.4rem', fontWeight: 900, color: '#0f172a', margin: '0 0 10px 0' }}>
                  Session Recordings are Locked
                </h2>
                <p style={{ fontSize: '0.92rem', color: '#64748b', lineHeight: 1.6, margin: '0 0 24px 0' }}>
                  Your current enrollment is on the <strong>{enrolledPlan?.name || 'Live Sessions Only'}</strong> plan. To access all on-demand Full HD video replays, lesson notes, and study recordings at your own pace, upgrade your enrollment to a plan with recording access.
                </p>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      const target = PLAN_DEFINITIONS.find(p => p.id === PLAN_TYPES.FULL_ACCESS);
                      setUpgradeTargetPlan(target);
                      setShowUpgradeModal(true);
                    }}
                    className="btn btn-primary"
                    style={{
                      background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
                      padding: '12px 24px',
                      fontWeight: 800,
                      borderRadius: '12px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}
                  >
                    <i className="fa-solid fa-crown"></i>
                    <span>Upgrade to Live + Recordings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('live')}
                    className="btn btn-secondary"
                    style={{ padding: '12px 20px', borderRadius: '12px' }}
                  >
                    <i className="fa-solid fa-tower-broadcast" style={{ marginRight: '6px' }}></i>
                    <span>Go to Live Classes</span>
                  </button>
                </div>
              </div>
            ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Header Strip with Counter */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <i className="fa-solid fa-video" style={{ color: '#5A70D3' }}></i>
                    <span>Recorded Classes</span>
                  </h2>
                  <p style={{ fontSize: '0.86rem', color: '#64748b', margin: 0 }}>
                    Stream full HD replays with subtitles, track your progression, and rate class sessions.
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    background: '#E8EBFA',
                    color: '#5A70D3',
                    padding: '4px 12px',
                    borderRadius: '9999px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}>
                    <i className="fa-solid fa-film"></i>
                    <span>{recordingSessions.length} {recordingSessions.length === 1 ? 'Class' : 'Classes'}</span>
                  </span>
                </div>
              </div>

              {/* Quick Search & Sort Filter Toolbar */}
              {recordingSessions.length > 0 && (
                <div className="ot-recordings-toolbar">
                  {/* Search Box */}
                  <div className="ot-recording-search-box">
                    <i className="fa-solid fa-magnifying-glass" style={{ color: '#94a3b8', fontSize: '0.85rem' }}></i>
                    <input
                      type="text"
                      className="ot-recording-search-input"
                      placeholder="Search recorded classes by title or topic..."
                      value={recordingSearch}
                      onChange={(e) => setRecordingSearch(e.target.value)}
                    />
                    {recordingSearch && (
                      <button
                        type="button"
                        onClick={() => setRecordingSearch('')}
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8', padding: '0 2px' }}
                        title="Clear search"
                      >
                        <i className="fa-solid fa-xmark"></i>
                      </button>
                    )}
                  </div>

                  {/* Right Controls: Sort */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>Sort:</span>
                    <select
                      value={recordingSort}
                      onChange={(e) => setRecordingSort(e.target.value)}
                      style={{
                        fontSize: '0.8rem',
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#334155',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <option value="newest">Newest First</option>
                      <option value="oldest">Oldest First</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Empty State */}
              {recordingSessions.length === 0 ? (
                <div style={{ background: '#ffffff', borderRadius: '14px', padding: '48px 24px', border: '1px dashed #cbd5e1', textAlign: 'center', color: '#64748b' }}>
                  <i className="fa-solid fa-film" style={{ fontSize: '2.5rem', color: '#cbd5e1', marginBottom: '12px', display: 'block' }}></i>
                  <h3 style={{ margin: '0 0 6px 0', fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>No session recordings available yet</h3>
                  <p style={{ margin: 0, fontSize: '0.9rem' }}>Recordings will appear here after live classes conclude.</p>
                </div>
              ) : displayedRecordings.length === 0 ? (
                <div style={{ background: '#ffffff', borderRadius: '14px', padding: '36px 20px', border: '1px solid #e2e8f0', textAlign: 'center', color: '#64748b' }}>
                  <i className="fa-solid fa-magnifying-glass" style={{ fontSize: '2rem', color: '#cbd5e1', marginBottom: '10px', display: 'block' }}></i>
                  <h3 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>No recordings match "{recordingSearch}"</h3>
                  <p style={{ margin: '0 0 12px 0', fontSize: '0.85rem' }}>Try searching with a different title or keyword.</p>
                  <button
                    type="button"
                    onClick={() => setRecordingSearch('')}
                    className="btn btn-sm btn-secondary"
                    style={{ fontWeight: 700 }}
                  >
                    Clear Search
                  </button>
                </div>
              ) : (
                /* =========================================================
                   SIMPLE & CLEAN RECORDED CLASSES LIST
                   ========================================================= */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {displayedRecordings.map((s, idx) => {
                    const primaryRec = (s.recordings && s.recordings[0]) || { id: null, sessionId: s.id, url: s.recordingUrl, sessionTitle: s.title };
                    const stats = getRecordingRatingStats(primaryRec.id, primaryRec.averageRating ? Number(primaryRec.averageRating) : null, primaryRec.totalRatings || 0);
                    const totalRatings = stats.totalRatings;
                    const avgRating = stats.averageRating;
                    const userRating = primaryRec.userRating;
                    const dur = getAccurateDuration(primaryRec) || primaryRec.duration;

                    const openPlayer = () => {
                      if (primaryRec.id) {
                        setSearchParams(p => {
                          const next = new URLSearchParams(p);
                          next.set('tab', 'recordings');
                          next.set('play', primaryRec.id);
                          return next;
                        }, { replace: true });
                      }
                      setSelectedRecording({
                        ...primaryRec,
                        id: primaryRec.id,
                        sessionId: s.id,
                        url: primaryRec.url || primaryRec.recordingUrl,
                        sessionTitle: s.title,
                        courseName: course?.name || course?.title,
                        description: s.description,
                        subtitleUrl: primaryRec.subtitleUrl || null,
                        scheduledAt: s.scheduledAt,
                        batchName: s.batchName
                      });
                    };

                    return (
                      <div
                        key={s.id}
                        className="ot-recording-row"
                        onClick={openPlayer}
                        title={`Watch ${s.title}`}
                      >
                        {/* Left: Index & Play Icon */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#94a3b8', width: '22px', textAlign: 'center' }}>
                            #{idx + 1}
                          </span>
                          <div className="ot-recording-row-play-icon">
                            <i className="fa-solid fa-play"></i>
                          </div>
                        </div>

                        {/* Middle: Title & Date / Duration / Rating */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <h4 style={{
                            fontSize: '0.94rem',
                            fontWeight: 700,
                            color: '#0f172a',
                            margin: '0 0 3px 0',
                            lineHeight: 1.35,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}>
                            {s.title}
                          </h4>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: '#64748b', flexWrap: 'wrap' }}>
                            <span>{formatSessionDate(s.scheduledAt)}</span>
                            {dur ? (
                              <>
                                <span style={{ color: '#cbd5e1' }}>•</span>
                                <span>{formatVideoDuration(dur)}</span>
                              </>
                            ) : null}

                            <span style={{ color: '#cbd5e1' }}>•</span>
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenRatingModal(primaryRec, s.title);
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                cursor: 'pointer',
                                color: totalRatings > 0 || userRating ? '#b45309' : '#64748b',
                                background: totalRatings > 0 || userRating ? '#fef3c7' : 'rgba(15, 23, 42, 0.05)',
                                padding: '1px 6px',
                                borderRadius: '5px',
                                fontWeight: 700,
                                fontSize: '0.72rem',
                                transition: 'all 0.15s ease'
                              }}
                              title="Click to rate this class"
                            >
                              <i className="fa-solid fa-star" style={{ color: totalRatings > 0 || userRating ? '#f59e0b' : '#94a3b8', fontSize: '0.65rem' }}></i>
                              <span>
                                {totalRatings > 0
                                  ? `${avgRating ? avgRating.toFixed(1) : '5.0'} (${totalRatings})`
                                  : userRating
                                  ? `${userRating}★`
                                  : 'Rate'}
                              </span>
                            </span>
                          </div>

                          {/* Multiple Parts if session has > 1 recordings */}
                          {s.recordings && s.recordings.length > 1 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>Parts:</span>
                              {s.recordings.map((r, rIdx) => (
                                <button
                                  key={r.id || rIdx}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (r.id) {
                                      setSearchParams(p => {
                                        const next = new URLSearchParams(p);
                                        next.set('tab', 'recordings');
                                        next.set('play', r.id);
                                        return next;
                                      }, { replace: true });
                                    }
                                    setSelectedRecording({
                                      ...r,
                                      id: r.id,
                                      sessionId: s.id,
                                      url: r.url || r.recordingUrl,
                                      sessionTitle: `${s.title} (Part ${rIdx + 1})`,
                                      courseName: course?.name || course?.title,
                                      description: s.description,
                                      subtitleUrl: r.subtitleUrl || null,
                                      scheduledAt: s.scheduledAt,
                                      batchName: s.batchName
                                    });
                                  }}
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    background: '#f1f5f9',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    color: '#334155',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                  }}
                                >
                                  <i className="fa-solid fa-play" style={{ fontSize: '0.55rem', color: '#5A70D3' }}></i>
                                  <span>Part {rIdx + 1}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Right: Watch Replay Button */}
                        <div style={{ flexShrink: 0 }}>
                          <button
                            type="button"
                            className="ot-recording-row-watch-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              openPlayer();
                            }}
                          >
                            <i className="fa-solid fa-play" style={{ fontSize: '0.65rem' }}></i>
                            <span>Watch</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )
        )}

          {/* ===================================================================
            TAB: COMMUNITY CHAT (WhatsApp Style Hub: Pure Group Community Chat)
            =================================================================== */}
          {activeTab === 'community' && (
            <CourseCommunityWhatsAppView
              initialCourseId={courseId}
              currentCourse={course}
              currentUser={user}
            />
          )}

          {/* ===================================================================
            TAB: DOUBT CLEARANCE (Dedicated 1-on-1 Private Doubt Clearance Desk)
            =================================================================== */}
          {activeTab === 'doubts' && (
            <div style={{
              height: '100%',
              maxHeight: '100%',
              minHeight: 0,
              flex: 1,
              background: '#ffffff',
              borderRadius: 0,
              border: 'none',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column'
            }}>
              <StudentTutorDoubtView
                initialCourseId={courseId}
                currentCourse={course}
                currentUser={user}
              />
            </div>
          )}

          {/* ===================================================================
            TAB: ASSESSMENTS (Chapter Quizzes & Practice Tests)
            =================================================================== */}
          {activeTab === 'assessments' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
              {playingAssessment ? (
                <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', overflow: 'hidden', minHeight: '600px' }}>
                  <AssessmentPlayer
                    contentId={playingAssessment.contentId}
                    onClose={() => {
                      setPlayingAssessment(null);
                      fetchCourseAssessments();
                    }}
                    onLessonUnlocked={() => {
                      fetchCourseAssessments();
                    }}
                  />
                </div>
              ) : (
                <>
                  {/* Top Assessment Overview Card */}
                  <div style={{ background: '#ffffff', borderRadius: '16px', padding: '24px 28px', border: '1px solid #cbd5e1', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.03)' }}>
                    <div>
                      <h2 style={{ fontSize: '1.4rem', fontWeight: 900, color: '#0f172a', margin: '0 0 6px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <i className="fa-solid fa-file-pen" style={{ color: '#5A70D3' }}></i>
                        <span>Course Assessments &amp; Tests</span>
                      </h2>
                      <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
                        Test your skills and verify course mastery with chapter quizzes designed for {course?.name || course?.title || 'this course'}.
                      </p>
                    </div>

                    {/* Progress Stats Summary */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px', marginTop: '20px' }}>
                      <div style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Available Tests</div>
                        <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#0f172a', marginTop: '2px' }}>{courseAssessments.length}</div>
                      </div>

                      <div style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Tests Cleared</div>
                        <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#10b981', marginTop: '2px' }}>
                          {courseAssessments.filter(a => a.userStatus?.passed).length}
                        </div>
                      </div>

                      <div style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Pending / Incomplete</div>
                        <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#6366f1', marginTop: '2px' }}>
                          {courseAssessments.filter(a => !a.userStatus?.passed).length}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Assessments Cards Grid */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    {loadingAssessments ? (
                      <div style={{ background: '#ffffff', borderRadius: '16px', padding: '40px', textAlign: 'center', color: '#5A70D3' }}>
                        <i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: '2rem', marginBottom: '10px', display: 'block' }}></i>
                        <span>Loading assessments...</span>
                      </div>
                    ) : courseAssessments.length === 0 ? (
                      <div style={{ background: '#ffffff', borderRadius: '16px', padding: '48px 20px', textAlign: 'center', color: '#64748b', border: '1px solid #cbd5e1' }}>
                        <i className="fa-regular fa-clipboard" style={{ fontSize: '2.5rem', color: '#cbd5e1', marginBottom: '12px', display: 'block' }}></i>
                        <h4 style={{ margin: '0 0 6px', fontSize: '1.05rem', color: '#0f172a', fontWeight: 800 }}>No assessments available yet</h4>
                        <p style={{ margin: 0, fontSize: '0.88rem' }}>Check back soon as instructors add quizzes and practice tests.</p>
                      </div>
                    ) : (
                      courseAssessments.map((ass, idx) => {
                        const status = ass.userStatus || {};
                        const isPassed = status.passed;
                        const isCompleted = status.completed;
                        const isInProgress = status.activeAttemptId != null;

                        return (
                          <div
                            key={ass.id || ass.contentId || idx}
                            style={{
                              background: '#ffffff',
                              borderRadius: '14px',
                              padding: '20px 24px',
                              border: isPassed ? '1px solid #bbf7d0' : '1px solid #e2e8f0',
                              boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              flexWrap: 'wrap',
                              gap: '16px',
                              transition: 'transform 0.15s ease, box-shadow 0.15s ease'
                            }}
                          >
                            <div style={{ flex: 1, minWidth: '260px' }}>
                              <h3 style={{ margin: '0 0 8px 0', fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
                                {ass.lessonTitle}
                              </h3>

                              <div style={{ fontSize: '0.8rem', color: '#64748b', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px' }}>
                                <span><i className="fa-solid fa-list-check" style={{ marginRight: '5px', color: '#5A70D3' }} />{ass.totalQuestions} Questions</span>
                                <span><i className="fa-solid fa-bullseye" style={{ marginRight: '5px', color: '#10b981' }} />Pass Target: {ass.passPercentage}%</span>
                                {ass.timerEnabled && (
                                  <span><i className="fa-regular fa-clock" style={{ marginRight: '5px', color: '#64748b' }} />{ass.timerDurationMinutes} mins</span>
                                )}
                                {isCompleted && (
                                  <span style={{ fontWeight: 800, color: isPassed ? '#10b981' : '#ef4444' }}>
                                    Best Score: {status.bestScore}/{ass.totalQuestions} ({status.bestPercentage}%)
                                  </span>
                                )}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
                              {isPassed ? (
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 12px',
                                  borderRadius: '9999px',
                                  background: 'rgba(16, 185, 129, 0.12)',
                                  color: '#10b981',
                                  fontWeight: 800,
                                  fontSize: '0.8rem'
                                }}>
                                  <i className="fa-solid fa-circle-check" /> Passed
                                </span>
                              ) : isCompleted ? (
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 12px',
                                  borderRadius: '9999px',
                                  background: '#fee2e2',
                                  color: '#ef4444',
                                  fontWeight: 800,
                                  fontSize: '0.8rem'
                                }}>
                                  <i className="fa-solid fa-circle-xmark" /> Needs Retake
                                </span>
                              ) : isInProgress ? (
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 12px',
                                  borderRadius: '9999px',
                                  background: '#e0f2fe',
                                  color: '#0284c7',
                                  fontWeight: 800,
                                  fontSize: '0.8rem'
                                }}>
                                  <i className="fa-solid fa-hourglass-half" /> In Progress
                                </span>
                              ) : (
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 12px',
                                  borderRadius: '9999px',
                                  background: '#f1f5f9',
                                  color: '#64748b',
                                  fontWeight: 700,
                                  fontSize: '0.8rem'
                                }}>
                                  Not Attempted
                                </span>
                              )}

                              {ass.totalQuestions === 0 ? (
                                <button
                                  type="button"
                                  disabled
                                  className="btn btn-secondary btn-sm"
                                  style={{
                                    padding: '8px 18px',
                                    fontWeight: 700,
                                    fontSize: '0.85rem',
                                    cursor: 'not-allowed',
                                    opacity: 0.65
                                  }}
                                >
                                  Questions Coming Soon
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setPlayingAssessment(ass)}
                                  className="btn btn-primary btn-sm"
                                  style={{
                                    background: isPassed ? '#10b981' : '#5A70D3',
                                    borderColor: isPassed ? '#10b981' : '#5A70D3',
                                    padding: '8px 18px',
                                    fontWeight: 700,
                                    fontSize: '0.85rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px'
                                  }}
                                >
                                  {isInProgress ? 'Resume Test →' : isPassed ? 'Review / Retake →' : isCompleted ? 'Retake Test →' : 'Attend Test →'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {/* ===================================================================
          3. RECORDING RATING MODAL DIALOG
          =================================================================== */}
      {ratingModalRecording && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(6px)',
            zIndex: 2000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
          onClick={() => setRatingModalRecording(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '20px',
              maxWidth: '480px',
              width: '100%',
              padding: '28px',
              boxShadow: '0 25px 60px rgba(15, 23, 42, 0.25)',
              border: '1px solid #cbd5e1'
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ width: '38px', height: '38px', borderRadius: '50%', background: 'rgba(234, 179, 8, 0.15)', color: '#ca8a04', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem' }}>
                  <i className="fa-solid fa-star"></i>
                </span>
                <div>
                  <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                    Rate Recording Class
                  </h3>
                  <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                    {ratingModalRecording.sessionTitle}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setRatingModalRecording(null)}
                style={{ background: '#f1f5f9', border: 'none', width: '32px', height: '32px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitRating}>
              {/* Interactive Star Selector */}
              <div style={{ textAlign: 'center', margin: '20px 0 16px 0' }}>
                <div style={{ fontSize: '0.86rem', color: '#475569', fontWeight: 600, marginBottom: '8px' }}>
                  How would you rate this recorded class session?
                </div>
                <div style={{ display: 'inline-flex', gap: '8px', fontSize: '2rem' }}>
                  {[1, 2, 3, 4, 5].map(star => {
                    const isFilled = star <= (hoverRating || modalRating);
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setModalRating(star)}
                        onMouseEnter={() => setHoverRating(star)}
                        onMouseLeave={() => setHoverRating(0)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', outline: 'none', transition: 'transform 0.12s ease' }}
                      >
                        <i className={`fa-${isFilled ? 'solid' : 'regular'} fa-star`} style={{ color: isFilled ? '#eab308' : '#cbd5e1' }} />
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontWeight: 800, color: '#ca8a04', marginTop: '6px', fontSize: '0.92rem' }}>
                  {modalRating === 5 ? '⭐⭐⭐⭐⭐ Exceptional (5 / 5)' :
                    modalRating === 4 ? '⭐⭐⭐⭐ Very Good (4 / 5)' :
                      modalRating === 3 ? '⭐⭐⭐ Good (3 / 5)' :
                        modalRating === 2 ? '⭐⭐ Fair (2 / 5)' : '⭐ Needs Improvement (1 / 5)'}
                </div>
              </div>

              {/* Review / Comment textarea */}
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  Feedback / Notes for the Instructor (Optional):
                </label>
                <textarea
                  value={modalComment}
                  onChange={e => setModalComment(e.target.value)}
                  placeholder="Share what you found helpful in this session, or topics you would like revisited..."
                  rows={3}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.88rem',
                    outline: 'none',
                    resize: 'vertical',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setRatingModalRecording(null)}
                  style={{
                    padding: '9px 18px',
                    borderRadius: '8px',
                    background: '#f1f5f9',
                    border: 'none',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    color: '#475569',
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={submittingRating}
                  style={{
                    padding: '9px 24px',
                    borderRadius: '8px',
                    background: '#5A70D3',
                    border: 'none',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    color: '#ffffff',
                    cursor: submittingRating ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 8px rgba(90, 112, 211, 0.3)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  {submittingRating ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-check"></i>
                      <span>Submit Rating</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Course Selling Plan Upgrade Modal */}
      {showUpgradeModal && course && (
        <CoursePaymentModal
          course={course}
          isOpen={showUpgradeModal}
          selectedPlan={upgradeTargetPlan}
          onClose={() => setShowUpgradeModal(false)}
          onSuccess={() => {
            setShowUpgradeModal(false);
            toast.success('Your plan has been upgraded successfully!');
            window.location.reload();
          }}
        />
      )}
    </div>
  );
}
