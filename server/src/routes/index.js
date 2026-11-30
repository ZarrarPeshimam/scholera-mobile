import { Router } from 'express';
import courseRoutes from './course.routes.js';
import { createStudentsRouter } from './students.routes.js';

export function createApiRouter(options) {
  const router = Router();

  router.use('/course', courseRoutes);
  router.use('/students', createStudentsRouter(options));

  return router;
}
