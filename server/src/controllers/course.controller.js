import { getCourseOverview } from '../services/course.service.js';

export function getCourse(req, res) {
  res.json({ data: getCourseOverview() });
}
