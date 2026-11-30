import { createContext, useContext, useMemo } from 'react';
import { getCourse } from '../services/api';
import { buildCourseSummary } from '../utils/courseSummary';
import { useResource } from './useResource';

const CourseContext = createContext(null);

// Loads GET /api/course once for the whole app (Overview stats + assessment names used by the gradebook).
export function CourseProvider({ children }) {
  const resource = useResource(({ signal }) => getCourse({ signal }));

  const value = useMemo(() => {
    const course = resource.data;
    return {
      ...resource,
      course,
      summary: course ? buildCourseSummary(course) : null,
      assessmentsById: course ? Object.fromEntries(course.assessments.map((a) => [a.id, a])) : {},
    };
  }, [resource]);

  return <CourseContext.Provider value={value}>{children}</CourseContext.Provider>;
}

export function useCourse() {
  const value = useContext(CourseContext);
  if (!value) throw new Error('useCourse must be used inside <CourseProvider>');
  return value;
}
