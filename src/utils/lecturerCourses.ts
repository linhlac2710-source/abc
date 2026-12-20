import type { Course, UserProfile } from '../types';

export const filterCoursesAssignedToLecturer = (
  courses: Course[],
  lecturer?: UserProfile | null,
): Course[] => {
  if (!lecturer) return [];

  const lecturerId = String(lecturer.id || '').trim();
  const lecturerName = String(lecturer.full_name || lecturer.name || '').trim().toLowerCase();

  return courses.filter((course) => {
    const courseLecturerId = String(course.lecturerId || '').trim();
    if (lecturerId && courseLecturerId) return courseLecturerId === lecturerId;

    return Boolean(
      lecturerName &&
      [course.lecturer, course.lecturerName]
        .some((name) => String(name || '').trim().toLowerCase() === lecturerName)
    );
  });
};
