import { Router } from 'express';
import { getStudent, getStudents } from '../controllers/students.controller.js';
import { simulateLatency } from '../middleware/latency.js';

export function createStudentsRouter({ studentDetailDelayMs, studentDetailJitterMs }) {
  const router = Router();

  router.get('/', getStudents);

  // Only the single-student endpoint is slow (~5s), as the assignment requires.
  router.get('/:id', simulateLatency({ delayMs: studentDetailDelayMs, jitterMs: studentDetailJitterMs }), getStudent);

  return router;
}
