import { api } from './client';

const BACKEND_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1').replace(/\/api\/v1\/?$/, '');

export function parseSecureVideoRef(mediaRef) {
  if (!mediaRef || typeof mediaRef !== 'string') return null;
  const trimmed = mediaRef.trim();
  const lessonMatch = trimmed.match(/^secure-video:\/\/lesson\/(\d+)/i);
  if (lessonMatch) {
    return { kind: 'lesson', id: Number(lessonMatch[1]) };
  }
  const recordingMatch = trimmed.match(/^secure-video:\/\/recording\/(\d+)/i);
  if (recordingMatch) {
    return { kind: 'recording', id: Number(recordingMatch[1]) };
  }
  const mediaMatch = trimmed.match(/^secure-video:\/\/media\/(\d+)/i);
  if (mediaMatch) {
    return { kind: 'media', id: Number(mediaMatch[1]) };
  }
  return null;
}

export function isSecureVideoRef(mediaRef) {
  return parseSecureVideoRef(mediaRef) !== null;
}

export function resolveBackendStreamUrl(pathOrUrl) {
  if (!pathOrUrl || typeof pathOrUrl !== 'string') return '';
  const trimmed = pathOrUrl.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${BACKEND_BASE}${cleanPath}`;
}

export async function authorizeLessonVideo(contentId, courseId) {
  const params = courseId ? { courseId } : undefined;
  const res = await api.post(`/videos/lessons/${contentId}/authorize`, courseId ? { courseId: Number(courseId) } : {}, { params });
  return res.data.data;
}

export async function authorizeRecordingVideo(recordingId, courseId) {
  const params = courseId ? { courseId } : undefined;
  const res = await api.post(`/videos/recordings/${recordingId}/authorize`, courseId ? { courseId: Number(courseId) } : {}, { params });
  return res.data.data;
}

export async function authorizeMediaVideo(mediaAssetId) {
  const res = await api.post(`/videos/media/${mediaAssetId}/authorize`, {});
  return res.data.data;
}

export async function authorizeVideoByRef({ kind, id, courseId }) {
  if (kind === 'lesson') {
    return authorizeLessonVideo(id, courseId);
  }
  if (kind === 'recording') {
    return authorizeRecordingVideo(id, courseId);
  }
  if (kind === 'media') {
    return authorizeMediaVideo(id);
  }
  throw new Error(`Unsupported secure video kind: ${kind}`);
}
