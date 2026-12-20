import assert from 'node:assert/strict';
import test from 'node:test';
import type { Course, UserProfile } from '../src/types';
import { filterCoursesAssignedToLecturer } from '../src/utils/lecturerCourses';

const makeCourse = (id: string, lecturerId: string, lecturerName: string): Course => ({
  id,
  class_code: `CLS-${id}`,
  class_name: `Class ${id}`,
  subject: 'Computer Science',
  lecturer: lecturerName,
  room: 'A-101',
  capacity: 40,
  schedule: '',
  code: `CLS-${id}`,
  title: `Class ${id}`,
  department: 'Engineering',
  credits: 3,
  lecturerName,
  lecturerId,
  enrolledCount: 0,
  progressPercent: 0,
  semester: 'Fall 2026',
  bannerColor: 'bg-indigo-600',
  description: '',
});

const lecturer: UserProfile = {
  id: 'lecturer-1',
  full_name: 'Alex Nguyen',
  name: 'Alex Nguyen',
  email: 'alex@example.edu',
  role: 'lecturer',
  department: 'Engineering',
  avatarUrl: '',
  status: 'active',
  joinedDate: '',
};

test('returns only classes assigned to the lecturer and uses exact-name fallback when the class has no lecturer ID', () => {
  const courses = [
    makeCourse('1', 'lecturer-1', 'Different name'),
    makeCourse('2', 'lecturer-2', 'Alex Nguyen'),
    makeCourse('3', '', '  ALEX NGUYEN '),
  ];

  assert.deepEqual(
    filterCoursesAssignedToLecturer(courses, lecturer).map((course) => course.id),
    ['1', '3'],
  );
});

test('returns no classes when there is no signed-in lecturer', () => {
  assert.deepEqual(filterCoursesAssignedToLecturer([makeCourse('1', 'lecturer-1', 'Alex Nguyen')]), []);
});
