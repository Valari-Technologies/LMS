import { api } from './client';
import { emitSyncEvent, SYNC_EVENTS } from '../utils/syncEvents';
import { cachedGet, invalidateCache } from '../utils/requestCache';

export async function browseCourses(params = {}) {
  const key = `courses:browse:${JSON.stringify(params)}`;
  return cachedGet(key, async () => {
    const res = await api.get('/courses', { params });
    return res.data.data;
  }, { ttlMs: 10000 });
}

export async function listAdminCourses(params = {}) {
  const res = await api.get('/courses/admin/all', { params });
  return res.data.data;
}

export async function getCourse(id) {
  const key = `courses:detail:${id}`;
  return cachedGet(key, async () => {
    const res = await api.get(`/courses/${id}`);
    return res.data.data;
  }, { ttlMs: 5000 });
}

export async function previewCourse(id) {
  const res = await api.get(`/courses/${id}/preview`);
  return res.data.data;
}

export async function createCourse(payload) {
  const res = await api.post('/courses', payload);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function updateCourse(id, payload) {
  const res = await api.put(`/courses/${id}`, payload);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function publishCourse(id) {
  const res = await api.post(`/courses/${id}/publish`);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function unpublishCourse(id) {
  const res = await api.post(`/courses/${id}/unpublish`);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function archiveCourse(id) {
  const res = await api.post(`/courses/${id}/archive`);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function unarchiveCourse(id) {
  const res = await api.post(`/courses/${id}/unarchive`);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function duplicateCourse(id) {
  const res = await api.post(`/courses/${id}/duplicate`);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function approveCourseEdits(id) {
  const res = await api.post(`/courses/${id}/approve-edits`);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

export async function rejectCourseEdits(id) {
  const res = await api.post(`/courses/${id}/reject-edits`);
  invalidateCache('courses:');
  emitSyncEvent(SYNC_EVENTS.COURSES_CHANGED);
  return res.data.data;
}

