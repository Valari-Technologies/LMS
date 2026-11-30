/**
 * Picture-in-Picture (PiP) State Manager
 * Ensures that clicking Chrome's "Back to tab" button on a floating PiP window
 * returns focus to the tab AND navigates/restores the user to the exact video page.
 */

let activePipSession = null;

export function getActivePiPSession() {
  if (activePipSession) return activePipSession;
  try {
    const raw = sessionStorage.getItem('onetutor_active_pip');
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return null;
}

export function clearActivePiPSession() {
  activePipSession = null;
  try {
    sessionStorage.removeItem('onetutor_active_pip');
  } catch (e) {}
}

export function registerPiPElement(videoElement, sessionData = {}) {
  if (!videoElement) return () => {};

  const handleEnterPiP = () => {
    const currentUrl = window.location.pathname + window.location.search;
    activePipSession = {
      originUrl: sessionData.originUrl || currentUrl,
      courseId: sessionData.courseId,
      contentId: sessionData.contentId,
      recordingData: sessionData.recordingData,
      title: sessionData.title,
      timestamp: Date.now()
    };

    window.__onetutor_pip_session = activePipSession;
    try {
      sessionStorage.setItem('onetutor_active_pip', JSON.stringify(activePipSession));
    } catch (e) {}

    console.log('[PiP Manager] Video entered Picture-in-Picture:', activePipSession);
  };

  const handleLeavePiP = () => {
    console.log('[PiP Manager] Video left Picture-in-Picture. Checking Back to tab intent...');

    // 1. Focus the main browser window/tab
    if (typeof window !== 'undefined' && window.focus) {
      window.focus();
    }

    // 2. Allow browser 60ms to update focus and paused state
    setTimeout(() => {
      const session = activePipSession || getActivePiPSession();

      // Check if tab is focused or video is playing (standard indicator of "Back to tab" in Chrome)
      const isFocused = typeof document !== 'undefined' && document.hasFocus && document.hasFocus();
      const isPlaying = videoElement && !videoElement.paused;
      const currentUrl = window.location.pathname + window.location.search;
      const hasUrlMismatch = session && session.originUrl && session.originUrl !== currentUrl;

      // If "Back to tab" was clicked or URL has diverged from video page
      if (isFocused || isPlaying || hasUrlMismatch) {
        console.log('[PiP Manager] Restoring video page view for session:', session);

        // A. If an onRestore callback was passed and element is still mounted
        if (typeof sessionData.onRestore === 'function') {
          try {
            sessionData.onRestore();
          } catch (e) {
            console.warn('[PiP Manager] onRestore error:', e);
          }
        }

        // B. If video element is still in DOM, scroll it smoothly into view
        if (videoElement && document.body.contains(videoElement)) {
          try {
            videoElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } catch (e) {}
        }

        // C. If URL has diverged from origin video page, navigate back to origin
        if (session && session.originUrl && currentUrl !== session.originUrl) {
          console.log(`[PiP Manager] Navigating back to video origin: ${session.originUrl} (was on ${currentUrl})`);
          
          window.dispatchEvent(new CustomEvent('onetutor:pip:restore', {
            detail: session
          }));

          if (typeof window.__onetutor_navigate === 'function') {
            window.__onetutor_navigate(session.originUrl);
          } else {
            window.location.assign(session.originUrl);
          }
        }

        // D. Dispatch leave event with detail so listening components (e.g. StudentCourseDashboardPage) can restore player state
        window.dispatchEvent(new CustomEvent('onetutor:pip:leave', {
          detail: session
        }));
      }

      // Cleanup session after restore
      clearActivePiPSession();
    }, 60);
  };

  videoElement.addEventListener('enterpictureinpicture', handleEnterPiP);
  videoElement.addEventListener('leavepictureinpicture', handleLeavePiP);

  return () => {
    videoElement.removeEventListener('enterpictureinpicture', handleEnterPiP);
    videoElement.removeEventListener('leavepictureinpicture', handleLeavePiP);
  };
}
