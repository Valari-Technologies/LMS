import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  authorizeVideoByRef,
  parseSecureVideoRef,
  resolveBackendStreamUrl,
} from '../api/videos';
import { getQualityVideoUrl, resolveMediaUrl } from '../utils/mediaUtils';

function appendQualityParam(url, quality) {
  if (!url || !quality || quality === 'high') return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}quality=${encodeURIComponent(quality)}`;
}

function selectHlsLevel(hls, levels, quality) {
  if (!hls || !Array.isArray(levels) || levels.length === 0) return;
  if (quality === 'high') {
    hls.currentLevel = -1; // Adaptive / highest quality
    return;
  }
  const targetMaxHeight = quality === 'low' ? 360 : 480;
  let bestIdx = 0;
  let bestHeight = -1;
  levels.forEach((lvl, idx) => {
    const h = lvl.height || 0;
    if (h <= targetMaxHeight && h >= bestHeight) {
      bestHeight = h;
      bestIdx = idx;
    }
  });
  hls.currentLevel = bestIdx;
}

/**
 * Coordinates short-lived backend authorization, token refresh before expiry,
 * HLS.js playback with automatic byte-range MP4 fallback, and quality switching
 * for protected course lessons, live recordings, and admin media previews.
 */
export function useSecureVideoPlayback({
  videoRef,
  sourceRef,
  elementKey,
  courseId,
  quality = 'high',
  pendingRestoreRef,
  onStreamError,
}) {
  const [authData, setAuthData] = useState(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState(null);

  const hlsRef = useRef(null);
  const fellBackRef = useRef(false);
  const qualityRef = useRef(quality);
  qualityRef.current = quality;

  const onStreamErrorRef = useRef(onStreamError);
  onStreamErrorRef.current = onStreamError;

  // Step 1: Obtain & automatically refresh short-lived playback authorization for secure-video:// refs
  useEffect(() => {
    const parsed = parseSecureVideoRef(sourceRef);
    setAuthError(null);
    fellBackRef.current = false;

    if (!parsed) {
      setAuthData(null);
      setAuthLoading(false);
      return;
    }

    let cancelled = false;
    let refreshTimer = null;

    const requestAuthorization = async (isRefresh = false) => {
      if (!isRefresh) {
        setAuthLoading(true);
      }
      try {
        const data = await authorizeVideoByRef({
          kind: parsed.kind,
          id: parsed.id,
          courseId,
        });
        if (cancelled) return;

        // During silent token renewal, keep playback position seamlessly intact
        if (isRefresh && videoRef.current && pendingRestoreRef) {
          const vid = videoRef.current;
          pendingRestoreRef.current = {
            currentTime: vid.currentTime || 0,
            wasPlaying: !vid.paused,
          };
        }

        setAuthData(data);
        setAuthError(null);
        setAuthLoading(false);

        const ttlSec = Number(data?.ttlSeconds || 300);
        const refreshDelayMs = Math.max(20, ttlSec - 45) * 1000;
        refreshTimer = setTimeout(() => {
          requestAuthorization(true);
        }, refreshDelayMs);
      } catch (err) {
        if (cancelled) return;
        setAuthLoading(false);
        const msg =
          err?.response?.data?.message ||
          err?.response?.data?.error?.message ||
          'Unable to authorize secure video playback.';
        setAuthError(msg);
        onStreamErrorRef.current?.(msg, err);
      }
    };

    requestAuthorization(false);

    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
    };
  }, [sourceRef, courseId, elementKey]);

  // Step 2: Attach either HLS / fallback proxy URL (for secure videos) or direct resolved URL
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const cleanupHls = () => {
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {}
        hlsRef.current = null;
      }
    };

    const parsed = parseSecureVideoRef(sourceRef);
    if (!parsed) {
      cleanupHls();
      if (!sourceRef) {
        videoEl.removeAttribute('src');
        return;
      }
      const lower = String(sourceRef).toLowerCase();
      if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
        return;
      }
      const directUrl = getQualityVideoUrl(resolveMediaUrl(sourceRef), quality);
      if (videoEl.src !== directUrl) {
        videoEl.src = directUrl;
      }
      return;
    }

    if (!authData) {
      return;
    }

    if (authData.externalUrl) {
      cleanupHls();
      videoEl.src = authData.externalUrl;
      return;
    }

    const useFallbackSource = () => {
      if (!authData.fallbackUrl) return;
      const srcUrl = appendQualityParam(resolveBackendStreamUrl(authData.fallbackUrl), qualityRef.current);
      if (videoEl.src !== srcUrl) {
        videoEl.src = srcUrl;
      }
    };

    // If HLS already exists for this authData (e.g. only quality changed), switch HLS level without reloading manifest
    if (hlsRef.current && !fellBackRef.current && authData.hlsUrl) {
      selectHlsLevel(hlsRef.current, hlsRef.current.levels, quality);
      return;
    }

    cleanupHls();

    if (authData.hlsUrl && !fellBackRef.current && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        manifestLoadingMaxRetry: 0,
      });
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
        selectHlsLevel(hls, data?.levels || [], qualityRef.current);
        if (pendingRestoreRef?.current && videoEl) {
          const { currentTime, wasPlaying } = pendingRestoreRef.current;
          pendingRestoreRef.current = null;
          if (currentTime > 0) videoEl.currentTime = currentTime;
          if (wasPlaying) videoEl.play().catch(() => {});
        }
      });

      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data?.fatal) return;
        const statusCode = data?.response?.code;
        if (statusCode === 403) {
          cleanupHls();
          const deniedMsg = 'Access restricted for this video stream.';
          setAuthError(deniedMsg);
          onStreamErrorRef.current?.(deniedMsg);
          return;
        }
        // Fallback smoothly to Range-enabled /source endpoint if HLS manifest is not ready yet (404) or fails
        const resumeTime = videoEl.currentTime || 0;
        const wasPlaying = !videoEl.paused;
        cleanupHls();
        if (!fellBackRef.current && authData.fallbackUrl) {
          fellBackRef.current = true;
          if (resumeTime > 0 && pendingRestoreRef) {
            pendingRestoreRef.current = { currentTime: resumeTime, wasPlaying };
          }
          useFallbackSource();
        }
      });

      hls.loadSource(resolveBackendStreamUrl(authData.hlsUrl));
      hls.attachMedia(videoEl);
    } else if (
      authData.hlsUrl &&
      !fellBackRef.current &&
      videoEl.canPlayType('application/vnd.apple.mpegurl')
    ) {
      videoEl.src = resolveBackendStreamUrl(authData.hlsUrl);
    } else {
      useFallbackSource();
    }

    return cleanupHls;
  }, [authData, sourceRef, quality, elementKey]);

  return {
    authData,
    authLoading,
    authError,
    watermarkText: authData?.watermarkText || null,
  };
}
