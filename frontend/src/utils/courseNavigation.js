/**
 * Routing helpers for launching enrolled courses based on their courseType:
 * - 'video' courses open directly in the video player (/student/learn/:courseId)
 * - 'live' courses open in the live course dashboard (/student/courses/:courseId/dashboard)
 */

export function isVideoCourse(courseOrType) {
  if (!courseOrType) return false;
  const raw = typeof courseOrType === 'string'
    ? courseOrType
    : (courseOrType.courseType ?? courseOrType.type ?? '');
  return String(raw).trim().toLowerCase() === 'video';
}

export function getCourseLaunchPath(courseOrId, maybeCourseType) {
  const isObj = courseOrId && typeof courseOrId === 'object';
  const id = isObj ? (courseOrId.courseId ?? courseOrId.id) : courseOrId;
  const type = isObj ? (courseOrId.courseType ?? courseOrId.type) : maybeCourseType;
  if (!id) return '/student/my-courses';
  return isVideoCourse(type)
    ? `/student/learn/${id}`
    : `/student/courses/${id}/dashboard`;
}
