/**
 * Picture-in-Picture (PiP) State Manager
 * Ensures that clicking Chrome's "Back to tab" button on a floating PiP window
 * returns focus to the tab AND navigates/restores the user to the exact video screen
 * and continues playing the video.
 */

const PIP_STORAGE_KEY = 'onetutor_active_pip';
const PIP_RESTORE_KEY = 'onetutor_pip_restore';

let activePipSession = null;

/**
 * Returns the configured base path, e.g. "/LMS" on GitHub Pages or "" in local dev
 */
export function getBasePath() {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  return base; // e.g. "/LMS" or ""
}

/**
 * Normalizes any URL, absolute path or full href into a clean router path
 * that React Router understands (relative to basename, without domain or BASE_URL).
 * e.g. "https://valari-technologies.github.io/LMS/student/courses/1/dashboard?tab=recordings"
 *   => "/student/courses/1/dashboard?tab=recordings"
 */
export function toRouterPath(pathOrUrl) {
  if (!pathOrUrl || typeof pathOrUrl !== 'string') return '/';

  let p = pathOrUrl;
  try {
    if (p.startsWith('http://') || p.startsWith('https://')) {
      const parsed = new URL(p);
      p = parsed.pathname + parsed.search + parsed.hash;
    }
  } catch (e) {}

  const base = getBasePath();
  if (base && p.startsWith(base)) {
    p = p.slice(base.length);
  }
  if (!p.startsWith('/')) {
    p = '/' + p;
  }
  return p;
}

/**
 * Converts a clean router path into a full path with BASE_URL included
 * for native browser navigation (e.g. window.location.assign).
 * e.g. "/student/courses/1/dashboard" => "/LMS/student/courses/1/dashboard"
 */
export function toFullPath(routerPath) {
  const clean = toRouterPath(routerPath);
  const base = getBasePath();
  return (base + clean).replace(/\/+/g, '/');
}

/**
 * Get active PiP session
 */
export function getActivePiPSession() {
  if (activePipSession) return activePipSession;
  try {
    const raw = sessionStorage.getItem(PIP_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return null;
}

/**
 * Get pending video restore data after "Back to tab"
 */
export function getPipRestoreData() {
  if (typeof window !== 'undefined' && window.__onetutor_pip_restore) {
    return window.__onetutor_pip_restore;
  }
  try {
    const raw = sessionStorage.getItem(PIP_RESTORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return null;
}

export function clearPipRestoreData() {
  if (typeof window !== 'undefined') {
    delete window.__onetutor_pip_restore;
  }
  try {
    sessionStorage.removeItem(PIP_RESTORE_KEY);
  } catch (e) {}
}

export function clearActivePiPSession() {
  activePipSession = null;
  try {
    sessionStorage.removeItem(PIP_STORAGE_KEY);
  } catch (e) {}
}

/**
 * Safely seeks a video element to restoreSec and ensures playback continues.
 */
export function seekAndContinuePlayback(videoEl, restoreSec) {
  if (!videoEl) return;
  const targetTime = Number(restoreSec);

  const executePlay = () => {
    try {
      if (!isNaN(targetTime) && targetTime > 0) {
        videoEl.currentTime = targetTime;
      }
      const playPromise = videoEl.play();
      if (playPromise !== undefined) {
        playPromise.catch(err => {
          console.warn('[PiP Manager] Autoplay policy prevented immediate playback:', err);
        });
      }
    } catch (e) {
      console.warn('[PiP Manager] Error seeking video:', e);
    }
  };

  if (videoEl.readyState >= 1) {
    executePlay();
  } else {
    videoEl.addEventListener('loadedmetadata', executePlay, { once: true });
    videoEl.addEventListener('canplay', executePlay, { once: true });
  }
}

/**
 * Registers an HTML5 video element with PiP tracking.
 */
export function registerPiPElement(videoElement, sessionData = {}) {
  if (!videoElement) return () => {};

  const handleEnterPiP = () => {
    const cleanOrigin = toRouterPath(sessionData.originUrl || (window.location.pathname + window.location.search));
    activePipSession = {
      originUrl: cleanOrigin,
      routerPath: cleanOrigin,
      courseId: sessionData.courseId,
      contentId: sessionData.contentId,
      recordingData: sessionData.recordingData,
      title: sessionData.title,
      currentTime: videoElement ? videoElement.currentTime : 0,
      timestamp: Date.now()
    };

    window.__onetutor_pip_session = activePipSession;
    try {
      sessionStorage.setItem(PIP_STORAGE_KEY, JSON.stringify(activePipSession));
    } catch (e) {}

    console.log('[PiP Manager] Video entered Picture-in-Picture:', activePipSession);
  };

  const handleLeavePiP = () => {
    console.log('[PiP Manager] Video left Picture-in-Picture. Restoring video screen...');

    // 1. Focus the main browser window/tab
    if (typeof window !== 'undefined' && window.focus) {
      try {
        window.focus();
      } catch (e) {}
    }

    const lastTime = videoElement ? videoElement.currentTime : (activePipSession?.currentTime || 0);

    // 2. Allow browser 60ms to update focus and paused state
    setTimeout(() => {
      const session = activePipSession || getActivePiPSession();
      const currentRouterPath = toRouterPath(window.location.pathname + window.location.search);
      const targetRouterPath = session?.routerPath ? toRouterPath(session.routerPath) : null;

      // Save restore intent for both same-page and cross-route navigation
      const restorePayload = {
        routerPath: targetRouterPath,
        currentTime: lastTime,
        autoPlay: true,
        courseId: session?.courseId,
        contentId: session?.contentId,
        recordingData: session?.recordingData,
        timestamp: Date.now()
      };

      window.__onetutor_pip_restore = restorePayload;
      try {
        sessionStorage.setItem(PIP_RESTORE_KEY, JSON.stringify(restorePayload));
      } catch (e) {}

      // A. If video element is already in DOM: scroll into view and continue playing!
      if (videoElement && document.body.contains(videoElement)) {
        try {
          videoElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}
        seekAndContinuePlayback(videoElement, lastTime);
      }

      // B. If an onRestore callback was passed:
      if (typeof sessionData.onRestore === 'function') {
        try {
          sessionData.onRestore(restorePayload);
        } catch (e) {
          console.warn('[PiP Manager] onRestore error:', e);
        }
      }

      // C. If the user navigated away from the video screen (e.g. to Home "/" or Assessments):
      // Navigate right back to the video screen!
      if (targetRouterPath && currentRouterPath !== targetRouterPath) {
        console.log(`[PiP Manager] Navigating back to video screen: ${targetRouterPath} (currently on ${currentRouterPath})`);

        window.dispatchEvent(new CustomEvent('onetutor:pip:restore', {
          detail: restorePayload
        }));

        if (typeof window.__onetutor_navigate === 'function') {
          window.__onetutor_navigate(targetRouterPath);
        } else {
          window.location.assign(toFullPath(targetRouterPath));
        }
      }

      // D. Broadcast global event so any active container can handle restore
      window.dispatchEvent(new CustomEvent('onetutor:pip:leave', {
        detail: restorePayload
      }));

      // Clear session after slight delay
      setTimeout(() => {
        clearActivePiPSession();
      }, 500);
    }, 60);
  };

  videoElement.addEventListener('enterpictureinpicture', handleEnterPiP);
  videoElement.addEventListener('leavepictureinpicture', handleLeavePiP);

  return () => {
    videoElement.removeEventListener('enterpictureinpicture', handleEnterPiP);
    videoElement.removeEventListener('leavepictureinpicture', handleLeavePiP);
  };
}
